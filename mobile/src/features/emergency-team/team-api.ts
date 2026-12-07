/**
 * Emergency Team calls (P16.07-D) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the expected versions exactly as last read. Nothing is retried here.
 *
 * Consequential acts RE-READ first (`REVALIDATED_TEAM_ACTIONS`): immediately
 * before the command is sent, the authoritative state is read again; if the
 * incoming version, the handover version, the effective review, the current
 * team / room the user decided to replace, or the specialist request version
 * differs from what the user reviewed, the command is NOT sent and the result
 * is a version conflict (refresh, never an automatic resubmission). The
 * acceptance in particular is never sent from stale state: it is re-read and
 * verified against the CURRENT reviewed handover version first. The server
 * still enforces every expected version (a 409 is shown the same way).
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
  MESSAGES_MAX,
  toAlertSnapshot,
  toAssignment,
  toHandoverEvidence,
  toIncomingCase,
  toIncomingRow,
  toMember,
  toMessageSnapshot,
  toPersonnel,
  toReceivingEvent,
  toReceivingHandover,
  toReservation,
  toResourceOf,
  toReview,
  toRevision,
  toTracking,
  toTransferReceipt,
  type AlertAction,
  type ArrivalObservationKind,
  type HandoverEvidence,
  type HandoverIdentity,
  type HandoverReview,
  type HandoverRevision,
  type IncomingCase,
  type IncomingCaseRow,
  type OfferDecision,
  type PreparationKind,
  type PreparationResult,
  type ReceivingAlert,
  type ReceivingEvent,
  type ReceivingMessage,
  type ReceivingMessageKind,
  type ReceivingPersonnel,
  type ReleaseResource,
  type ResourceKind,
  type ResourceOf,
  type ReviewReason,
  type RoomReservation,
  type RoomType,
  type SpecialistResponse,
  type TeamAssignment,
  type TeamDuty,
  type TeamMember,
  type Tracking,
  type TransferReceipt,
} from './team-contracts';

type PageRequest = { cursor: string | null; limit: number };
type Ref = { readonly incomingId: string };
/** The incoming-case version a body carries, as last read. */
type Versioned = Ref & { readonly version: number };

/** The review body variants: REVIEWED carries no reason; a clarification request or a deferral carries one. */
export type ReviewDecision = { readonly action: 'REVIEWED' } | { readonly action: 'CLARIFICATION_REQUIRED' | 'DEFERRED'; readonly reason: ReviewReason };
export type RosterChange = { readonly action: 'ADD'; readonly staffId: string; readonly duty: TeamDuty; readonly required: boolean } | { readonly action: 'REMOVE'; readonly staffId: string };

/** One logical P16.07-D mutation (contract operations only). */
export type TeamAction =
  | (Versioned & { readonly kind: 'respondToOffer'; readonly decision: OfferDecision })
  | (Versioned & { readonly kind: 'processAlert'; readonly reportId: string; readonly action: AlertAction })
  | (Versioned & { readonly kind: 'observeArrival'; readonly observation: ArrivalObservationKind })
  /** `replacing` = the current assignment the user saw (null = none); re-checked, not part of the body. */
  | (Versioned & { readonly kind: 'assignTeam'; readonly teamId: string; readonly replacing: string | null })
  | (Versioned & { readonly kind: 'acknowledgeAssignment' })
  | { readonly kind: 'declareAvailability'; readonly availableUntil: string | null }
  /** `replacing` = the current reservation the user explicitly replaces (null = a first reservation). */
  | (Versioned & { readonly kind: 'reserveRoom'; readonly roomId: string; readonly replacing: string | null })
  | (Versioned & { readonly kind: 'assignPreparation'; readonly definitionId: string; readonly staffId: string })
  | (Versioned & { readonly kind: 'recordPreparation'; readonly preparationId: string; readonly result: PreparationResult })
  | (Versioned & { readonly kind: 'confirmReadiness' })
  | (Versioned & { readonly kind: 'release'; readonly resource: ReleaseResource })
  | (Versioned & { readonly kind: 'requestSpecialist'; readonly specializationId: string })
  /** `version` here is the SPECIALIST REQUEST version. */
  | (Ref & { readonly kind: 'assignSpecialist'; readonly requestId: string; readonly version: number; readonly staffId: string })
  | (Ref & { readonly kind: 'cancelSpecialist'; readonly requestId: string; readonly version: number })
  | (Ref & { readonly kind: 'respondSpecialist'; readonly requestId: string; readonly version: number; readonly status: SpecialistResponse })
  | (Versioned & { readonly kind: 'review'; readonly handoverVersion: number; readonly decision: ReviewDecision })
  | (Versioned & { readonly kind: 'accept'; readonly handoverVersion: number })
  | (Ref & { readonly kind: 'send'; readonly caseId: string; readonly missionId: string; readonly missionVersion: number; readonly message: ReceivingMessageKind })
  | (Ref & { readonly kind: 'acknowledgeMessage'; readonly messageId: string })
  | { readonly kind: 'configureUnit'; readonly departmentId: string; readonly roomType: RoomType | null; readonly specialistRequired: boolean }
  | { readonly kind: 'configureTeam'; readonly code: string }
  | { readonly kind: 'configureMember'; readonly teamId: string; readonly change: RosterChange }
  | { readonly kind: 'configurePreparation'; readonly code: string; readonly preparationKind: PreparationKind; readonly mandatory: boolean };

export type TeamActionResult = { readonly id: string };

/** Actions that re-read the authoritative state immediately before sending. */
export const REVALIDATED_TEAM_ACTIONS: readonly TeamAction['kind'][] = ['respondToOffer', 'assignTeam', 'reserveRoom', 'confirmReadiness', 'release', 'assignSpecialist', 'cancelSpecialist', 'review', 'accept'];

const idResult = (r: ApiResult<{ readonly data: unknown }>): ApiResult<TeamActionResult> => (r.ok ? { ...r, data: { id: toCommandId(r.data.data)! } } : r);
const idValidate = resourceValidator(toCommandId);

/** The local refusal of a stale consequential command (detected by re-reading BEFORE sending; nothing was sent). */
export const staleTeamFailure = staleHandoverFailure;

/**
 * The acceptance may be sent only for the CURRENT reviewed handover: same
 * incoming version and handover version as reviewed, no pending
 * clarification, and an effective REVIEWED review of exactly that version.
 */
export function acceptableAt(e: HandoverEvidence, version: number, handoverVersion: number): boolean {
  return e.version === version && e.handoverVersion === handoverVersion && !e.clarificationRequired && e.effectiveReview?.action === 'REVIEWED' && e.effectiveReview.handoverVersion === handoverVersion;
}

/** Body of reviewEmergencyReceivingHandover (the published `oneOf`): REVIEWED never carries a reason. */
export function reviewBody(version: number, handoverVersion: number, d: ReviewDecision): Record<string, unknown> {
  return d.action === 'REVIEWED' ? { version, handoverVersion, action: 'REVIEWED' } : { version, handoverVersion, action: d.action, reason: d.reason };
}

export function createTeamApi(call: HospitalCall) {
  const caseRead = async (incomingId: string): Promise<ApiResult<IncomingCase>> =>
    mapResource(await call('getEmergencyReceivingCase', { pathParams: { incomingId }, validate: resourceValidator(toIncomingCase) }), toIncomingCase);
  const evidence = async (incomingId: string): Promise<ApiResult<HandoverEvidence>> =>
    mapResource(await call('getEmergencyReceivingHandoverEvidence', { pathParams: { incomingId }, validate: resourceValidator(toHandoverEvidence) }), toHandoverEvidence);
  const resourcesPage =
    <K extends ResourceKind>(incomingId: string, kind: K) =>
    (request: PageRequest): Promise<CursorPage<ResourceOf<K>>> =>
      pageOf(call('listEmergencyReceivingResources', { pathParams: { incomingId }, query: { ...pageQuery(request.cursor, request.limit), kind }, validate: pageValidator(toResourceOf(kind)) }), toResourceOf(kind));

  /** The CURRENT version of one specialist request (bounded walk over its resource pages). */
  async function specialistVersion(incomingId: string, requestId: string): Promise<ApiResult<number | null>> {
    const page = (cursor: string | null) =>
      call('listEmergencyReceivingResources', { pathParams: { incomingId }, query: { ...pageQuery(cursor, 100), kind: 'SPECIALIST_REQUEST' }, validate: pageValidator(toResourceOf('SPECIALIST_REQUEST')) });
    let cursor: string | null = null;
    for (let pages = 0; pages < 20; pages += 1) {
      const r = await page(cursor);
      if (!r.ok) return r;
      const hit = r.data.data.find((x) => x.resourceId === requestId);
      if (hit || !r.data.meta.pagination.hasMore) return { ...r, data: hit ? hit.version : null };
      cursor = r.data.meta.pagination.nextCursor;
    }
    return staleTeamFailure();
  }

  /**
   * Re-read immediately before a consequential act (never a resubmission):
   * null = the reviewed state is still the authoritative one; otherwise the
   * read failure, or the local stale-version refusal.
   */
  async function revalidate(a: TeamAction): Promise<ApiFailure | null> {
    if (a.kind === 'review' || a.kind === 'accept') {
      const e = await evidence(a.incomingId);
      if (!e.ok) return e;
      const same = a.kind === 'accept' ? acceptableAt(e.data, a.version, a.handoverVersion) : e.data.version === a.version && e.data.handoverVersion === a.handoverVersion && !e.data.clarificationRequired;
      return same ? null : staleTeamFailure();
    }
    if (a.kind === 'assignSpecialist' || a.kind === 'cancelSpecialist') {
      const v = await specialistVersion(a.incomingId, a.requestId);
      if (!v.ok) return v;
      return v.data === a.version ? null : staleTeamFailure();
    }
    if ('version' in a && 'incomingId' in a) {
      const c = await caseRead(a.incomingId);
      if (!c.ok) return c;
      if (c.data.version !== a.version) return staleTeamFailure();
      if (a.kind === 'assignTeam' && c.data.teamAssignmentId !== a.replacing) return staleTeamFailure();
      if (a.kind === 'reserveRoom' && c.data.roomReservationId !== a.replacing) return staleTeamFailure();
    }
    return null;
  }

  async function send(a: TeamAction, idempotencyKey: string): Promise<ApiResult<TeamActionResult>> {
    const at = 'incomingId' in a ? { incomingId: a.incomingId } : { incomingId: '' };
    switch (a.kind) {
      case 'respondToOffer':
        return idResult(await call('respondToEmergencyReceivingOffer', { idempotencyKey, pathParams: at, body: { version: a.version, decision: a.decision }, validate: idValidate }));
      case 'processAlert':
        return idResult(await call('processEmergencyReceivingAlert', { idempotencyKey, pathParams: { ...at, reportId: a.reportId }, body: { version: a.version, action: a.action }, validate: idValidate }));
      case 'observeArrival':
        return idResult(await call('observeEmergencyReceivingArrival', { idempotencyKey, pathParams: at, body: { version: a.version, observation: a.observation }, validate: idValidate }));
      case 'assignTeam':
        return idResult(await call('assignEmergencyReceivingTeam', { idempotencyKey, pathParams: at, body: { version: a.version, teamId: a.teamId }, validate: idValidate }));
      case 'acknowledgeAssignment':
        return idResult(await call('acknowledgeEmergencyReceivingAssignment', { idempotencyKey, pathParams: at, body: { version: a.version }, validate: idValidate }));
      case 'declareAvailability':
        return idResult(await call('declareEmergencyReceivingAvailability', { idempotencyKey, body: { availableUntil: a.availableUntil }, validate: idValidate }));
      case 'reserveRoom':
        // `replace` is sent only for an explicit replacement of the reservation the user saw.
        return idResult(
          await call('reserveEmergencyReceivingRoom', { idempotencyKey, pathParams: at, body: { version: a.version, roomId: a.roomId, ...(a.replacing ? { replace: true } : {}) }, validate: idValidate }),
        );
      case 'assignPreparation':
        return idResult(await call('assignEmergencyReceivingPreparation', { idempotencyKey, pathParams: at, body: { version: a.version, definitionId: a.definitionId, staffId: a.staffId }, validate: idValidate }));
      case 'recordPreparation':
        return idResult(await call('recordEmergencyReceivingPreparation', { idempotencyKey, pathParams: { ...at, preparationId: a.preparationId }, body: { version: a.version, result: a.result }, validate: idValidate }));
      case 'confirmReadiness':
        return idResult(await call('confirmEmergencyReceivingReadiness', { idempotencyKey, pathParams: at, body: { version: a.version }, validate: idValidate }));
      case 'release':
        return idResult(await call('releaseEmergencyReceivingResources', { idempotencyKey, pathParams: at, body: { version: a.version, resource: a.resource }, validate: idValidate }));
      case 'requestSpecialist':
        return idResult(await call('requestEmergencyReceivingSpecialist', { idempotencyKey, pathParams: at, body: { version: a.version, specializationId: a.specializationId }, validate: idValidate }));
      case 'assignSpecialist':
        return idResult(await call('assignEmergencyReceivingSpecialist', { idempotencyKey, pathParams: { ...at, requestId: a.requestId }, body: { version: a.version, staffId: a.staffId }, validate: idValidate }));
      case 'cancelSpecialist':
        return idResult(await call('cancelEmergencyReceivingSpecialist', { idempotencyKey, pathParams: { ...at, requestId: a.requestId }, body: { version: a.version }, validate: idValidate }));
      case 'respondSpecialist':
        return idResult(await call('respondToEmergencyReceivingSpecialist', { idempotencyKey, pathParams: { ...at, requestId: a.requestId }, body: { version: a.version, status: a.status }, validate: idValidate }));
      case 'review':
        return idResult(await call('reviewEmergencyReceivingHandover', { idempotencyKey, pathParams: at, body: reviewBody(a.version, a.handoverVersion, a.decision) as never, validate: idValidate }));
      case 'accept':
        return idResult(await call('acceptEmergencyReceivingHandover', { idempotencyKey, pathParams: at, body: { version: a.version, handoverVersion: a.handoverVersion }, validate: idValidate }));
      case 'send':
        return idResult(
          await call('sendEmergencyReceivingMessage', { idempotencyKey, pathParams: at, body: { caseId: a.caseId, missionId: a.missionId, missionVersion: a.missionVersion, kind: a.message }, validate: idValidate }),
        );
      case 'acknowledgeMessage':
        return idResult(await call('acknowledgeEmergencyReceivingMessage', { idempotencyKey, pathParams: { ...at, messageId: a.messageId }, body: {}, validate: idValidate }));
      case 'configureUnit':
        return idResult(await call('configureEmergencyReceivingUnit', { idempotencyKey, body: { departmentId: a.departmentId, roomType: a.roomType, specialistRequired: a.specialistRequired }, validate: idValidate }));
      case 'configureTeam':
        return idResult(await call('configureEmergencyReceivingTeam', { idempotencyKey, body: { code: a.code }, validate: idValidate }));
      case 'configureMember':
        return idResult(await call('configureEmergencyReceivingTeamMember', { idempotencyKey, pathParams: { teamId: a.teamId }, body: { ...a.change } as never, validate: idValidate }));
      case 'configurePreparation':
        return idResult(await call('configureEmergencyReceivingPreparation', { idempotencyKey, body: { code: a.code, kind: a.preparationKind, mandatory: a.mandatory }, validate: idValidate }));
    }
  }

  const paged =
    <T,>(project: (v: unknown) => T | null, load: (request: PageRequest) => Promise<ApiResult<never>>) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(request), project);

  return {
    // ---- incoming queue and case
    casesPage: (request: PageRequest): Promise<CursorPage<IncomingCaseRow>> =>
      pageOf(call('listEmergencyReceivingCases', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toIncomingRow) }), toIncomingRow),
    case: caseRead,
    historyPage: (incomingId: string) =>
      paged<ReceivingEvent>(toReceivingEvent, (request) => call('listEmergencyReceivingHistory', { pathParams: { incomingId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toReceivingEvent) }) as never),

    // ---- alerts, tracking
    alerts: async (incomingId: string): Promise<ApiResult<readonly ReceivingAlert[]>> => {
      const r = await call('listEmergencyReceivingAlerts', { pathParams: { incomingId }, validate: resourceValidator(toAlertSnapshot) });
      return r.ok ? { ...r, data: toAlertSnapshot(r.data.data)!.items } : r;
    },
    tracking: async (incomingId: string): Promise<ApiResult<Tracking>> => mapResource(await call('getEmergencyReceivingTracking', { pathParams: { incomingId }, validate: resourceValidator(toTracking) }), toTracking),

    // ---- team
    assignmentsPage: (incomingId: string) =>
      paged<TeamAssignment>(toAssignment, (request) => call('listEmergencyReceivingAssignments', { pathParams: { incomingId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toAssignment) }) as never),
    membersPage: (incomingId: string, assignmentId: string) =>
      paged<TeamMember>(toMember, (request) => call('listEmergencyReceivingMembers', { pathParams: { incomingId, assignmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toMember) }) as never),
    personnelPage: paged<ReceivingPersonnel>(toPersonnel, (request) => call('listEmergencyReceivingPersonnel', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toPersonnel) }) as never),

    // ---- resources and reservations
    resourcesPage,
    reservationsPage: (incomingId: string) =>
      paged<RoomReservation>(toReservation, (request) => call('listEmergencyReceivingReservations', { pathParams: { incomingId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toReservation) }) as never),

    // ---- handover
    handoversPage: paged<HandoverIdentity>(toReceivingHandover, (request) => call('listEmergencyReceivingHandovers', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toReceivingHandover) }) as never),
    evidence,
    reviewsPage: (incomingId: string) =>
      paged<HandoverReview>(toReview, (request) => call('listEmergencyReceivingHandoverReviews', { pathParams: { incomingId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toReview) }) as never),
    revisionsPage: (incomingId: string) =>
      paged<HandoverRevision>(toRevision, (request) => call('listEmergencyReceivingHandoverRevisions', { pathParams: { incomingId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toRevision) }) as never),
    transfer: async (incomingId: string): Promise<ApiResult<TransferReceipt>> =>
      mapResource(await call('getEmergencyReceivingTransfer', { pathParams: { incomingId }, validate: resourceValidator(toTransferReceipt) }), toTransferReceipt),

    // ---- messages: a bounded snapshot bound to the linked case and mission
    messages: async (incomingId: string, caseId: string, missionId: string): Promise<ApiResult<readonly ReceivingMessage[]>> => {
      const r = await call('listEmergencyReceivingMessages', { pathParams: { incomingId }, query: { limit: String(MESSAGES_MAX), caseId, missionId }, validate: resourceValidator(toMessageSnapshot) });
      return r.ok ? { ...r, data: toMessageSnapshot(r.data.data)!.items } : r;
    },

    /** Runs ONE logical action with its Idempotency-Key. Consequential acts re-read first. Never retries. */
    run: async (a: TeamAction, idempotencyKey: string): Promise<ApiResult<TeamActionResult>> => {
      if (REVALIDATED_TEAM_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type TeamApi = ReturnType<typeof createTeamApi>;

export function useTeamApi(): TeamApi {
  const call = useHospitalApi();
  return useMemo(() => createTeamApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameTeamAction = (a: TeamAction, b: TeamAction): boolean => samePayload(a, b);
