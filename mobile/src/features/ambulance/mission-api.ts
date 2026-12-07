/**
 * Ambulance mission, transport, location, prehospital and sender-handover
 * calls (P16.07-B) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the expected version exactly as last read. Nothing is retried here.
 *
 * Handover submission and clarification REVALIDATE first: immediately before
 * the command is sent, the current authoritative handover (and, for the
 * submission, the transport) is read again; if the handover, its destination,
 * its revision or the mission version differ from what the user reviewed, the
 * command is NOT sent and the result is a version conflict (refresh, never an
 * automatic resubmission). The server still enforces the expected versions.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import { toCommandId } from './ambulance-contracts';
import {
  toEncounterRead,
  toEvidence,
  toHandoverRead,
  toMission,
  toMissionEvent,
  toObservation,
  toPositionRead,
  toRevision,
  toSceneRead,
  toTransport,
  toTransportEvent,
  type AmbulanceMission,
  type AmbulanceTransport,
  type CancelReason,
  type ClarificationAnswer,
  type DeclineReason,
  type EvidenceKind,
  type HandoverRevision,
  type MissionCurrentFilter,
  type MissionEvent,
  type MissionPositionRead,
  type MissionSceneRead,
  type MissionStatus,
  type PositionObservation,
  type PrearrivalKind,
  type PrehospitalEncounterRead,
  type PrehospitalEvidence,
  type SceneRecordSource,
  type SenderHandoverRead,
  type SupportKind,
  type TransportEvent,
} from './mission-contracts';

type PageRequest = { cursor: string | null; limit: number };

export type MissionFilter = { readonly current: MissionCurrentFilter | null; readonly status: MissionStatus | null };
/** An exact measurement-time window (UTC instants, `from` before `to`). */
export type TrajectoryWindow = { readonly from: string; readonly to: string };

type Versioned = { readonly missionId: string; readonly version: number };

/** One logical P16.07-B mutation (contract operations only). */
export type MissionAction =
  | { readonly kind: 'createMission'; readonly shiftId: string; readonly reference: string }
  | ({ readonly kind: 'accept' } & Versioned)
  | ({ readonly kind: 'decline'; readonly reason: DeclineReason } & Versioned)
  | ({ readonly kind: 'reassign'; readonly shiftId: string } & Versioned)
  | ({ readonly kind: 'cancel'; readonly reason: CancelReason } & Versioned)
  | ({ readonly kind: 'depart' } & Versioned)
  | ({
      readonly kind: 'recordScene';
      readonly latitude: number | null;
      readonly longitude: number | null;
      readonly accuracyMeters: number | null;
      readonly address: string | null;
      readonly source: SceneRecordSource;
    } & Versioned)
  | ({ readonly kind: 'arriveScene' } & Versioned)
  | ({ readonly kind: 'requestSupport'; readonly support: SupportKind } & Versioned)
  | { readonly kind: 'withdrawSupport'; readonly supportRequestId: string; readonly version: number }
  | { readonly kind: 'publishPosition'; readonly missionId: string; readonly latitude: number; readonly longitude: number; readonly accuracyMeters: number; readonly measuredAt: string }
  | ({ readonly kind: 'registerEncounter'; readonly patientId: string | null } & Versioned)
  | ({ readonly kind: 'pickUp' } & Versioned)
  | ({ readonly kind: 'recordEvidence'; readonly evidence: EvidenceKind; readonly occurredAt: string; readonly supersedesId: string | null; readonly retracted: boolean } & Versioned)
  | ({ readonly kind: 'noTransport' } & Versioned)
  | ({ readonly kind: 'startTransport' } & Versioned)
  | ({ readonly kind: 'selectDestination'; readonly receivingHospitalId: string } & Versioned)
  | ({ readonly kind: 'setEstimate'; readonly destinationSelectionId: string; readonly arrivalEstimate: string; readonly uncertaintySeconds: number | null } & Versioned)
  | ({ readonly kind: 'prearrival'; readonly destinationSelectionId: string; readonly declaration: PrearrivalKind } & Versioned)
  | ({ readonly kind: 'arriveDestination'; readonly destinationSelectionId: string } & Versioned)
  | ({ readonly kind: 'prepareHandover' } & Versioned)
  | ({ readonly kind: 'submitHandover'; readonly handoverId: string } & Versioned)
  | { readonly kind: 'clarifyHandover'; readonly missionId: string; readonly handoverVersion: number; readonly incomingVersion: number; readonly answer: ClarificationAnswer }
  | ({ readonly kind: 'complete' } & Versioned);

export type MissionActionResult = { readonly id: string };

const idResult = (r: ApiResult<{ readonly data: unknown }>): ApiResult<MissionActionResult> => (r.ok ? { ...r, data: { id: toCommandId(r.data.data)! } } : r);
const idValidate = resourceValidator(toCommandId);

/**
 * The local refusal of a stale handover command: a version conflict that was
 * detected by re-reading BEFORE sending. Nothing was sent (`outcomeUnknown`
 * false), so the runner asks for a refresh and never resubmits by itself.
 */
export const staleHandoverFailure = (): ApiFailure => ({
  ok: false,
  kind: 'invalidRequest',
  status: null,
  error: toPresentableError({ error: { code: 'EXPECTED_VERSION_CONFLICT' } }),
  outcomeUnknown: false,
  requestId: null,
});

export function createMissionApi(call: HospitalCall) {
  const mission = async (missionId: string): Promise<ApiResult<AmbulanceMission>> =>
    mapResource(await call('getAmbulanceMission', { pathParams: { missionId }, validate: resourceValidator(toMission) }), toMission);
  const transport = async (missionId: string): Promise<ApiResult<AmbulanceTransport>> =>
    mapResource(await call('getAmbulanceTransport', { pathParams: { missionId }, validate: resourceValidator(toTransport) }), toTransport);
  const handover = async (missionId: string): Promise<ApiResult<SenderHandoverRead>> =>
    mapResource(await call('getAmbulanceTransportHandover', { pathParams: { missionId }, validate: resourceValidator(toHandoverRead) }), toHandoverRead);

  /**
   * Revalidation immediately before a handover command (never a resubmission):
   * null = the reviewed state is still the authoritative one; otherwise the
   * read failure, or the local stale-version refusal.
   */
  async function revalidate(a: Extract<MissionAction, { kind: 'submitHandover' | 'clarifyHandover' }>): Promise<ApiFailure | null> {
    const h = await handover(a.missionId);
    if (!h.ok) return h;
    const current = h.data.handover;
    if (a.kind === 'clarifyHandover') {
      const rev = current?.receivingRevision ?? null;
      const same = !!current && current.clarificationRequired && current.transferredAt === null && rev?.handoverVersion === a.handoverVersion && rev.incomingVersion === a.incomingVersion;
      return same ? null : staleHandoverFailure();
    }
    const tr = await transport(a.missionId);
    if (!tr.ok) return tr;
    const same =
      !!current &&
      current.handoverId === a.handoverId &&
      current.submittedAt === null &&
      tr.data.version === a.version &&
      tr.data.destination?.destinationSelectionId === current.destinationSelectionId &&
      tr.data.destination.arrived;
    return same ? null : staleHandoverFailure();
  }

  return {
    // ---- missions
    missionsPage:
      (filter: MissionFilter) =>
      (request: PageRequest): Promise<CursorPage<AmbulanceMission>> =>
        pageOf(
          call('listAmbulanceMissions', {
            query: { ...pageQuery(request.cursor, request.limit), ...(filter.current ? { current: filter.current } : {}), ...(filter.status ? { status: filter.status } : {}) },
            validate: pageValidator(toMission),
          }),
          toMission,
        ),
    mission,
    missionHistoryPage:
      (missionId: string) =>
      (request: PageRequest): Promise<CursorPage<MissionEvent>> =>
        pageOf(call('listAmbulanceMissionHistory', { pathParams: { missionId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toMissionEvent) }), toMissionEvent),

    // ---- transport
    transport,
    transportEventsPage:
      (missionId: string) =>
      (request: PageRequest): Promise<CursorPage<TransportEvent>> =>
        pageOf(call('listAmbulanceTransportEvents', { pathParams: { missionId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toTransportEvent) }), toTransportEvent),

    // ---- scene and position
    scene: async (missionId: string): Promise<ApiResult<MissionSceneRead>> =>
      mapResource(await call('getAmbulanceMissionScene', { pathParams: { missionId }, validate: resourceValidator(toSceneRead) }), toSceneRead),
    position: async (missionId: string): Promise<ApiResult<MissionPositionRead>> =>
      mapResource(await call('getAmbulanceMissionPosition', { pathParams: { missionId }, validate: resourceValidator(toPositionRead) }), toPositionRead),
    /** Exactly the contract query: `from` and `to` (measurement time), opaque cursor, limit. Backend order is kept. */
    trajectoryPage:
      (missionId: string, window: TrajectoryWindow) =>
      (request: PageRequest): Promise<CursorPage<PositionObservation>> =>
        pageOf(
          call('listAmbulanceMissionTrajectory', { pathParams: { missionId }, query: { ...pageQuery(request.cursor, request.limit), from: window.from, to: window.to }, validate: pageValidator(toObservation) }),
          toObservation,
        ),

    // ---- prehospital (clinical crew)
    encounter: async (missionId: string): Promise<ApiResult<PrehospitalEncounterRead>> =>
      mapResource(await call('getAmbulancePrehospitalEncounter', { pathParams: { missionId }, validate: resourceValidator(toEncounterRead) }), toEncounterRead),
    evidencePage:
      (missionId: string) =>
      (request: PageRequest): Promise<CursorPage<PrehospitalEvidence>> =>
        pageOf(call('listAmbulancePrehospitalEvidence', { pathParams: { missionId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toEvidence) }), toEvidence),

    // ---- sender handover
    handover,
    handoverRevisionsPage:
      (missionId: string) =>
      (request: PageRequest): Promise<CursorPage<HandoverRevision>> =>
        pageOf(call('listAmbulanceTransportHandoverRevisions', { pathParams: { missionId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toRevision) }), toRevision),

    /** Runs ONE logical action with its Idempotency-Key. Never retries. */
    run: async (a: MissionAction, idempotencyKey: string): Promise<ApiResult<MissionActionResult>> => {
      const missionPath = 'missionId' in a ? { missionId: a.missionId } : { missionId: '' };
      switch (a.kind) {
        case 'createMission':
          return idResult(await call('createAmbulanceMission', { idempotencyKey, body: { shiftId: a.shiftId, reference: a.reference }, validate: idValidate }));
        case 'accept':
          return idResult(await call('acceptAmbulanceMission', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'decline':
          return idResult(await call('declineAmbulanceMission', { idempotencyKey, pathParams: missionPath, body: { version: a.version, reason: a.reason }, validate: idValidate }));
        case 'reassign':
          return idResult(await call('reassignAmbulanceMission', { idempotencyKey, pathParams: missionPath, body: { version: a.version, shiftId: a.shiftId }, validate: idValidate }));
        case 'cancel':
          return idResult(await call('cancelAmbulanceMission', { idempotencyKey, pathParams: missionPath, body: { version: a.version, reason: a.reason }, validate: idValidate }));
        case 'depart':
          return idResult(await call('departOnAmbulanceMission', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'recordScene':
          return idResult(
            await call('recordAmbulanceMissionScene', {
              idempotencyKey,
              pathParams: missionPath,
              body: { version: a.version, latitude: a.latitude, longitude: a.longitude, accuracyMeters: a.accuracyMeters, address: a.address, source: a.source },
              validate: idValidate,
            }),
          );
        case 'arriveScene':
          return idResult(await call('arriveAtAmbulanceMissionScene', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'requestSupport':
          return idResult(await call('requestAmbulanceMissionSupport', { idempotencyKey, pathParams: missionPath, body: { version: a.version, kind: a.support }, validate: idValidate }));
        case 'withdrawSupport':
          return idResult(await call('withdrawAmbulanceMissionSupport', { idempotencyKey, pathParams: { supportRequestId: a.supportRequestId }, body: { version: a.version }, validate: idValidate }));
        case 'publishPosition':
          return idResult(
            await call('publishAmbulanceMissionPosition', {
              idempotencyKey,
              pathParams: missionPath,
              body: { latitude: a.latitude, longitude: a.longitude, accuracyMeters: a.accuracyMeters, measuredAt: a.measuredAt },
              validate: idValidate,
            }),
          );
        case 'registerEncounter':
          return idResult(await call('registerAmbulancePrehospitalEncounter', { idempotencyKey, pathParams: missionPath, body: { version: a.version, patientId: a.patientId }, validate: idValidate }));
        case 'pickUp':
          return idResult(await call('pickUpAmbulancePatient', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'recordEvidence': {
          const body = { version: a.version, occurredAt: a.occurredAt, supersedesId: a.supersedesId, retracted: a.retracted };
          return a.evidence === 'ASSESSMENT'
            ? idResult(await call('recordAmbulancePrehospitalAssessment', { idempotencyKey, pathParams: missionPath, body, validate: idValidate }))
            : idResult(await call('recordAmbulancePrehospitalIntervention', { idempotencyKey, pathParams: missionPath, body, validate: idValidate }));
        }
        case 'noTransport':
          return idResult(await call('endAmbulanceMissionWithoutTransport', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'startTransport':
          return idResult(await call('startAmbulanceTransport', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'selectDestination':
          return idResult(await call('selectAmbulanceTransportDestination', { idempotencyKey, pathParams: missionPath, body: { version: a.version, receivingHospitalId: a.receivingHospitalId }, validate: idValidate }));
        case 'setEstimate':
          return idResult(
            await call('setAmbulanceTransportEstimate', {
              idempotencyKey,
              pathParams: missionPath,
              body: { version: a.version, destinationSelectionId: a.destinationSelectionId, arrivalEstimate: a.arrivalEstimate, uncertaintySeconds: a.uncertaintySeconds },
              validate: idValidate,
            }),
          );
        case 'prearrival':
          return idResult(
            await call('submitAmbulanceTransportPrearrival', {
              idempotencyKey,
              pathParams: missionPath,
              body: { version: a.version, destinationSelectionId: a.destinationSelectionId, kind: a.declaration },
              validate: idValidate,
            }),
          );
        case 'arriveDestination':
          return idResult(
            await call('arriveAtAmbulanceTransportDestination', { idempotencyKey, pathParams: missionPath, body: { version: a.version, destinationSelectionId: a.destinationSelectionId }, validate: idValidate }),
          );
        case 'prepareHandover':
          return idResult(await call('prepareAmbulanceTransportHandover', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
        case 'submitHandover': {
          const stale = await revalidate(a);
          if (stale) return stale;
          return idResult(await call('submitAmbulanceTransportHandover', { idempotencyKey, pathParams: missionPath, body: { version: a.version, handoverId: a.handoverId }, validate: idValidate }));
        }
        case 'clarifyHandover': {
          const stale = await revalidate(a);
          if (stale) return stale;
          return idResult(
            await call('clarifyAmbulanceTransportHandover', {
              idempotencyKey,
              pathParams: missionPath,
              body: { handoverVersion: a.handoverVersion, incomingVersion: a.incomingVersion, answer: a.answer },
              validate: idValidate,
            }),
          );
        }
        case 'complete':
          return idResult(await call('completeAmbulanceTransport', { idempotencyKey, pathParams: missionPath, body: { version: a.version }, validate: idValidate }));
      }
    },
  };
}

export type MissionApi = ReturnType<typeof createMissionApi>;

export function useMissionApi(): MissionApi {
  const call = useHospitalApi();
  return useMemo(() => createMissionApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameMissionAction = (a: MissionAction, b: MissionAction): boolean => samePayload(a, b);
