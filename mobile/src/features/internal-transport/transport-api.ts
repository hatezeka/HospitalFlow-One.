/**
 * Internal Transport calls (P16.08-A) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the request `version` (and the effective `planId` / submission /
 * placement where published) exactly as last read. Nothing is retried here.
 *
 * Consequential acts RE-READ first (`REVALIDATED_TRANSPORT_ACTIONS`):
 * immediately before sending, the request is read again; if its version
 * differs from the one the user reviewed, the command is NOT sent and the
 * result is a local version conflict (refresh, never an automatic
 * resubmission). The server still enforces every expected version (a 409
 * EXPECTED_VERSION_CONFLICT is shown the same way). An unknown outcome is
 * never guessed: the runner offers "send the same again" (same key, so the
 * server replays the stored result) or a refresh that re-reads.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { toCommandId } from '../ambulance/ambulance-contracts';
import { staleHandoverFailure } from '../ambulance/mission-api';
import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toAssignment,
  toDestination,
  toEquipment,
  toEvent,
  toModeCatalog,
  toPlan,
  toReservationView,
  toTransportRequest,
  toWorker,
  type AssignmentDecision,
  type CreatePurpose,
  type Destination,
  type DestinationReservation,
  type EscalationReason,
  type RequestView,
  type TransportAssignment,
  type TransportEquipment,
  type TransportEvent,
  type TransportKind,
  type TransportModeRow,
  type TransportPlan,
  type TransportRequest,
  type TransportWorker,
} from './transport-contracts';

export type PageRequest = { readonly cursor: string | null; readonly limit: number };
type Ref = { readonly requestId: string };
/** The REQUEST version a body carries, as last read. */
type Versioned = Ref & { readonly version: number };

/** Body of createInternalTransportRequest (published fields only; nothing defaulted on the client except the published `destinationBedId: null`). */
export type CreateTransportDraft = {
  readonly patientId: string;
  readonly encounterId: string;
  readonly expectedLocationId: string;
  readonly destinationRoomId: string;
  readonly destinationBedId: string | null;
  readonly modeId: string;
  readonly kind: TransportKind;
  readonly purpose: CreatePurpose;
  readonly requestedAt: string | null;
};

/** One logical P16.08-A mutation (contract operations only). */
export type TransportAction =
  | { readonly kind: 'create'; readonly draft: CreateTransportDraft }
  | (Versioned & { readonly kind: 'reschedule'; readonly destinationRoomId: string; readonly destinationBedId: string | null; readonly requestedAt: string | null })
  | (Versioned & { readonly kind: 'createReturn'; readonly modeId: string; readonly requestedAt: string | null })
  /** `replace` = an effective (offered / accepted) assignment was shown and is explicitly replaced. */
  | (Versioned & { readonly kind: 'assign'; readonly workerStaffId: string; readonly replace: boolean })
  | (Versioned & { readonly kind: 'respond'; readonly assignmentId: string; readonly decision: AssignmentDecision })
  | (Versioned & { readonly kind: 'reserveEquipment'; readonly equipmentId: string })
  | (Versioned & { readonly kind: 'releaseEquipment' })
  | (Versioned & { readonly kind: 'evaluateDestination' })
  | (Versioned & { readonly kind: 'reserveDestination'; readonly planId: string })
  | (Versioned & { readonly kind: 'pickup'; readonly planId: string })
  | (Versioned & { readonly kind: 'start' })
  | (Versioned & { readonly kind: 'arrival'; readonly planId: string; readonly roomId: string })
  | (Versioned & { readonly kind: 'submitHandover'; readonly receivingStaffId: string })
  | (Versioned & { readonly kind: 'confirmHandover'; readonly submissionId: string })
  | (Versioned & { readonly kind: 'careTransfer'; readonly expectedLocationId: string })
  | (Versioned & { readonly kind: 'complete' })
  | (Versioned & { readonly kind: 'cancel' })
  | (Versioned & { readonly kind: 'escalate'; readonly reason: EscalationReason })
  | (Versioned & { readonly kind: 'resolveEscalation'; readonly escalationId: string });

export type TransportActionKind = TransportAction['kind'];
export type TransportActionResult = { readonly id: string };

/**
 * Consequential acts: each asks for confirmation on screen AND re-reads the
 * request immediately before sending (stale = not sent).
 */
export const CONSEQUENTIAL_TRANSPORT_ACTIONS: readonly TransportActionKind[] = [
  'reschedule',
  'assign',
  'releaseEquipment',
  'reserveDestination',
  'pickup',
  'confirmHandover',
  'careTransfer',
  'complete',
  'cancel',
  'resolveEscalation',
];
export const REVALIDATED_TRANSPORT_ACTIONS = CONSEQUENTIAL_TRANSPORT_ACTIONS;

const idResult = (r: ApiResult<{ readonly data: unknown }>): ApiResult<TransportActionResult> => (r.ok ? { ...r, data: { id: toCommandId(r.data.data)! } } : r);
const idValidate = resourceValidator(toCommandId);

/** The local refusal of a stale consequential command (detected by re-reading BEFORE sending; nothing was sent). */
export const staleTransportFailure = staleHandoverFailure;

/** Body of createInternalTransportRequest; `destinationBedId` is sent explicitly (published default null). */
export function createBody(d: CreateTransportDraft) {
  return {
    patientId: d.patientId,
    encounterId: d.encounterId,
    expectedLocationId: d.expectedLocationId,
    destinationRoomId: d.destinationRoomId,
    destinationBedId: d.destinationBedId,
    modeId: d.modeId,
    kind: d.kind,
    purpose: d.purpose,
    requestedAt: d.requestedAt,
  };
}

export function createTransportApi(call: HospitalCall) {
  const request = async (requestId: string): Promise<ApiResult<TransportRequest>> =>
    mapResource(await call('getInternalTransportRequest', { pathParams: { requestId }, validate: resourceValidator(toTransportRequest) }), toTransportRequest);

  /** Re-read before a consequential act: null = the reviewed version is still the authoritative one. */
  async function revalidate(a: TransportAction): Promise<ApiFailure | null> {
    if (!('requestId' in a)) return null;
    const r = await request(a.requestId);
    if (!r.ok) return r;
    return r.data.version === a.version ? null : staleTransportFailure();
  }

  /** Sends ONE logical action with its key. No revalidation, no retry (used by `run`, and directly by contract tests). */
  async function send(a: TransportAction, idempotencyKey: string): Promise<ApiResult<TransportActionResult>> {
    if (a.kind === 'create') return idResult(await call('createInternalTransportRequest', { idempotencyKey, body: createBody(a.draft), validate: idValidate }));
    const at = { requestId: a.requestId };
    const v = { version: a.version };
    switch (a.kind) {
      case 'reschedule':
        return idResult(await call('rescheduleInternalTransport', { idempotencyKey, pathParams: at, body: { ...v, destinationRoomId: a.destinationRoomId, destinationBedId: a.destinationBedId, requestedAt: a.requestedAt }, validate: idValidate }));
      case 'createReturn':
        return idResult(await call('createInternalTransportReturn', { idempotencyKey, pathParams: at, body: { ...v, modeId: a.modeId, requestedAt: a.requestedAt }, validate: idValidate }));
      case 'assign':
        return idResult(await call('assignInternalTransportWorker', { idempotencyKey, pathParams: at, body: { ...v, workerStaffId: a.workerStaffId, replace: a.replace }, validate: idValidate }));
      case 'respond':
        return idResult(await call('respondToInternalTransportAssignment', { idempotencyKey, pathParams: { ...at, assignmentId: a.assignmentId }, body: { ...v, decision: a.decision }, validate: idValidate }));
      case 'reserveEquipment':
        return idResult(await call('reserveInternalTransportEquipment', { idempotencyKey, pathParams: at, body: { ...v, equipmentId: a.equipmentId }, validate: idValidate }));
      case 'releaseEquipment':
        return idResult(await call('releaseInternalTransportEquipment', { idempotencyKey, pathParams: at, body: v, validate: idValidate }));
      case 'evaluateDestination':
        return idResult(await call('evaluateInternalTransportDestination', { idempotencyKey, pathParams: at, body: v, validate: idValidate }));
      case 'reserveDestination':
        return idResult(await call('reserveInternalTransportDestination', { idempotencyKey, pathParams: at, body: { ...v, planId: a.planId }, validate: idValidate }));
      case 'pickup':
        return idResult(await call('confirmInternalTransportPickup', { idempotencyKey, pathParams: at, body: { ...v, planId: a.planId }, validate: idValidate }));
      case 'start':
        return idResult(await call('startInternalTransportMovement', { idempotencyKey, pathParams: at, body: v, validate: idValidate }));
      case 'arrival':
        return idResult(await call('confirmInternalTransportArrival', { idempotencyKey, pathParams: at, body: { ...v, planId: a.planId, roomId: a.roomId }, validate: idValidate }));
      case 'submitHandover':
        return idResult(await call('submitInternalTransportHandover', { idempotencyKey, pathParams: at, body: { ...v, receivingStaffId: a.receivingStaffId }, validate: idValidate }));
      case 'confirmHandover':
        return idResult(await call('confirmInternalTransportHandover', { idempotencyKey, pathParams: at, body: { ...v, submissionId: a.submissionId }, validate: idValidate }));
      case 'careTransfer':
        return idResult(await call('applyInternalTransportCareLocationTransfer', { idempotencyKey, pathParams: at, body: { ...v, expectedLocationId: a.expectedLocationId }, validate: idValidate }));
      case 'complete':
        return idResult(await call('completeInternalTransportRequest', { idempotencyKey, pathParams: at, body: v, validate: idValidate }));
      case 'cancel':
        return idResult(await call('cancelInternalTransportRequest', { idempotencyKey, pathParams: at, body: v, validate: idValidate }));
      case 'escalate':
        return idResult(await call('escalateInternalTransportRequest', { idempotencyKey, pathParams: at, body: { ...v, reason: a.reason }, validate: idValidate }));
      case 'resolveEscalation':
        return idResult(await call('resolveInternalTransportEscalation', { idempotencyKey, pathParams: { ...at, escalationId: a.escalationId }, body: v, validate: idValidate }));
    }
  }

  const sub =
    <T,>(project: (v: unknown) => T | null, load: (requestId: string, request: PageRequest) => Promise<ApiResult<never>>) =>
    (requestId: string) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(requestId, request), project);

  return {
    // ---- catalogs
    modes: async (): Promise<ApiResult<readonly TransportModeRow[]>> => {
      const r = await call('listInternalTransportModes', { validate: resourceValidator(toModeCatalog) });
      return r.ok ? { ...r, data: toModeCatalog(r.data.data)!.items } : r;
    },
    equipmentPage: (request: PageRequest): Promise<CursorPage<TransportEquipment>> =>
      pageOf(call('listInternalTransportEquipment', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toEquipment) }), toEquipment),

    // ---- requests
    requestsPage:
      (view: RequestView) =>
      (request: PageRequest): Promise<CursorPage<TransportRequest>> =>
        pageOf(call('listInternalTransportRequests', { query: { ...pageQuery(request.cursor, request.limit), view }, validate: pageValidator(toTransportRequest) }), toTransportRequest),
    request,

    // ---- destination
    destination: async (requestId: string): Promise<ApiResult<Destination>> =>
      mapResource(await call('getInternalTransportDestination', { pathParams: { requestId }, validate: resourceValidator(toDestination) }), toDestination),
    destinationReservation: async (requestId: string): Promise<ApiResult<DestinationReservation | null>> => {
      const r = await call('getInternalTransportDestinationReservation', { pathParams: { requestId }, validate: resourceValidator(toReservationView) });
      return r.ok ? { ...r, data: toReservationView(r.data.data)!.reservation } : r;
    },

    // ---- per-request collections
    workersPage: sub<TransportWorker>(toWorker, (requestId, q) => call('listInternalTransportWorkers', { pathParams: { requestId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toWorker) }) as never),
    assignmentsPage: sub<TransportAssignment>(toAssignment, (requestId, q) => call('listInternalTransportAssignments', { pathParams: { requestId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toAssignment) }) as never),
    eventsPage: sub<TransportEvent>(toEvent, (requestId, q) => call('listInternalTransportEvents', { pathParams: { requestId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toEvent) }) as never),
    plansPage: sub<TransportPlan>(toPlan, (requestId, q) => call('listInternalTransportPlans', { pathParams: { requestId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toPlan) }) as never),

    send,
    /** Runs ONE logical action with its Idempotency-Key. Consequential acts re-read first. Never retries. */
    run: async (a: TransportAction, idempotencyKey: string): Promise<ApiResult<TransportActionResult>> => {
      if (REVALIDATED_TRANSPORT_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type TransportApi = ReturnType<typeof createTransportApi>;

export function useTransportApi(): TransportApi {
  const call = useHospitalApi();
  return useMemo(() => createTransportApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameTransportAction = (a: TransportAction, b: TransportAction): boolean => samePayload(a, b);
