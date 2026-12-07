/**
 * Emergency Dispatch calls (P16.07-C) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the expected versions exactly as last read. Nothing is retried here.
 *
 * Consequential acts RE-READ first (assign, link, reassign, cancel, sharing
 * offer and revoke, classification attestation, closure): immediately before
 * the command is sent, the authoritative case (and, where the body names
 * them, the mission or the exact grant) is read again; if a version, the
 * classifier designation, the destination or the grant differs from what the
 * user reviewed, the command is NOT sent and the result is a version
 * conflict (refresh, never an automatic resubmission). The server still
 * enforces every expected version.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { toCommandId } from '../ambulance/ambulance-contracts';
import { createMissionApi, staleHandoverFailure } from '../ambulance/mission-api';
import { toObservation, toPositionRead, toTransport, type AmbulanceTransport, type MissionPositionRead, type PositionObservation, type SupportKind } from '../ambulance/mission-contracts';
import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toAmbulanceSnapshot,
  toCase,
  toDispatchEvent,
  toDispatchMission,
  toIncidentLocation,
  toMessageSnapshot,
  toSharingRead,
  type AvailableAmbulance,
  type CaseOutcome,
  type CasePriority,
  type CaseStateFilter,
  type ClassificationAttestation,
  type DispatchCancelReason,
  type DispatchCase,
  type DispatchEvent,
  type DispatchMessage,
  type DispatchMissionRow,
  type IncidentLocation,
  type LocationDetailSource,
  type MessageContext,
  type MessageKind,
  type SharingRead,
  SNAPSHOT_MAX,
} from './dispatch-contracts';

type PageRequest = { cursor: string | null; limit: number };
export type TrajectoryWindow = { readonly from: string; readonly to: string };

/** One incident location revision as the contract's three body variants. */
export type IncidentLocationInput =
  | { readonly source: 'UNKNOWN' }
  | { readonly source: LocationDetailSource; readonly latitude: number; readonly longitude: number; readonly accuracyMeters: number | null; readonly description: string | null }
  | { readonly source: LocationDetailSource; readonly description: string };

type CaseRef = { readonly caseId: string };
type MissionRef = CaseRef & { readonly missionId: string };
/** Both versions a mission-scoped dispatch body carries, as last read. */
type BothVersions = MissionRef & { readonly caseVersion: number; readonly missionVersion: number };

/** One logical P16.07-C mutation (contract operations only). */
export type DispatchAction =
  | { readonly kind: 'registerCase'; readonly reference: string; readonly priority: CasePriority | null }
  | (CaseRef & { readonly kind: 'coordinate'; readonly version: number; readonly priority: CasePriority; readonly classifierStaffId: string | null })
  /** `designation` is the classifier the doctor reviewed (re-checked before sending; not part of the body). */
  | (CaseRef & { readonly kind: 'classify'; readonly version: number; readonly attestation: ClassificationAttestation; readonly designation: string | null })
  | (CaseRef & { readonly kind: 'recordLocation'; readonly version: number; readonly location: IncidentLocationInput })
  | (CaseRef & { readonly kind: 'assign'; readonly caseVersion: number; readonly reference: string; readonly shiftId: string })
  | (BothVersions & { readonly kind: 'link' })
  | (BothVersions & { readonly kind: 'reassign'; readonly shiftId: string })
  | (BothVersions & { readonly kind: 'cancel'; readonly reason: DispatchCancelReason })
  | (BothVersions & { readonly kind: 'support'; readonly support: SupportKind; readonly resolve: boolean })
  | (BothVersions & { readonly kind: 'offer'; readonly destinationId: string })
  | (MissionRef & { readonly kind: 'revoke'; readonly grantId: string; readonly version: number })
  | (MissionRef & { readonly kind: 'send'; readonly version: number; readonly context: MessageContext; readonly message: MessageKind })
  | (MissionRef & { readonly kind: 'acknowledge'; readonly messageId: string })
  | (CaseRef & { readonly kind: 'close'; readonly version: number; readonly outcome: CaseOutcome });

export type DispatchActionResult = { readonly id: string };

/** Actions that re-read the authoritative state immediately before sending. */
export const REVALIDATED_ACTIONS: readonly DispatchAction['kind'][] = ['assign', 'link', 'reassign', 'cancel', 'offer', 'revoke', 'classify', 'close'];

const idResult = (r: ApiResult<{ readonly data: unknown }>): ApiResult<DispatchActionResult> => (r.ok ? { ...r, data: { id: toCommandId(r.data.data)! } } : r);
const idValidate = resourceValidator(toCommandId);

/** The local refusal of a stale consequential command (detected by re-reading BEFORE sending; nothing was sent). */
export const staleDispatchFailure = staleHandoverFailure;

/** Body of recordEmergencyDispatchLocation: optional fields are omitted, never sent as null. */
export function locationBody(version: number, l: IncidentLocationInput): Record<string, unknown> {
  if (l.source === 'UNKNOWN') return { version, source: 'UNKNOWN' };
  if (!('latitude' in l)) return { version, source: l.source, description: l.description };
  return {
    version,
    source: l.source,
    latitude: l.latitude,
    longitude: l.longitude,
    ...(l.accuracyMeters !== null ? { accuracyMeters: l.accuracyMeters } : {}),
    ...(l.description !== null ? { description: l.description } : {}),
  };
}

export function createDispatchApi(call: HospitalCall) {
  const ambulanceMissions = createMissionApi(call);
  const caseRead = async (caseId: string): Promise<ApiResult<DispatchCase>> =>
    mapResource(await call('getEmergencyDispatchCase', { pathParams: { caseId }, validate: resourceValidator(toCase) }), toCase);
  const mission = async (caseId: string, missionId: string): Promise<ApiResult<AmbulanceTransport>> =>
    mapResource(await call('getEmergencyDispatchMission', { pathParams: { caseId, missionId }, validate: resourceValidator(toTransport) }), toTransport);
  const grant = async (caseId: string, missionId: string): Promise<ApiResult<SharingRead>> =>
    mapResource(await call('getEmergencyDispatchGrant', { pathParams: { caseId, missionId }, validate: resourceValidator(toSharingRead) }), toSharingRead);

  /**
   * Re-read immediately before a consequential act (never a resubmission):
   * null = the reviewed state is still the authoritative one; otherwise the
   * read failure, or the local stale-version refusal.
   */
  async function revalidate(a: DispatchAction): Promise<ApiFailure | null> {
    const caseVersion = 'caseVersion' in a ? a.caseVersion : a.kind === 'close' || a.kind === 'classify' ? a.version : null;
    if (caseVersion !== null && 'caseId' in a) {
      const c = await caseRead(a.caseId);
      if (!c.ok) return c;
      if (c.data.version !== caseVersion) return staleDispatchFailure();
      if (a.kind === 'classify' && c.data.classifierStaffId !== a.designation) return staleDispatchFailure();
    }
    if (a.kind === 'reassign' || a.kind === 'cancel' || a.kind === 'offer') {
      const m = await mission(a.caseId, a.missionId);
      if (!m.ok) return m;
      if (m.data.version !== a.missionVersion) return staleDispatchFailure();
      if (a.kind === 'offer' && m.data.destination?.destinationSelectionId !== a.destinationId) return staleDispatchFailure();
    }
    if (a.kind === 'link') {
      // The mission is not linked yet: its version is the ambulance mission read.
      const m = await ambulanceMissions.mission(a.missionId);
      if (!m.ok) return m;
      if (m.data.version !== a.missionVersion) return staleDispatchFailure();
    }
    if (a.kind === 'revoke') {
      const g = await grant(a.caseId, a.missionId);
      if (!g.ok) return g;
      if (!g.data.grant || g.data.grant.grantId !== a.grantId || g.data.grant.version !== a.version) return staleDispatchFailure();
    }
    return null;
  }

  async function send(a: DispatchAction, idempotencyKey: string): Promise<ApiResult<DispatchActionResult>> {
    const mp = 'missionId' in a ? { caseId: a.caseId, missionId: a.missionId } : { caseId: '', missionId: '' };
    const both = 'missionVersion' in a ? { caseVersion: a.caseVersion, missionVersion: a.missionVersion } : { caseVersion: 0, missionVersion: 0 };
    switch (a.kind) {
      case 'registerCase':
        return idResult(
          await call('registerEmergencyDispatchCase', { idempotencyKey, body: { reference: a.reference, patientIdentity: 'UNKNOWN', ...(a.priority ? { priority: a.priority } : {}) }, validate: idValidate }),
        );
      case 'coordinate':
        return idResult(
          await call('coordinateEmergencyDispatchCase', { idempotencyKey, pathParams: { caseId: a.caseId }, body: { version: a.version, priority: a.priority, classifierStaffId: a.classifierStaffId }, validate: idValidate }),
        );
      case 'classify':
        return idResult(await call('recordEmergencyDispatchClassification', { idempotencyKey, pathParams: { caseId: a.caseId }, body: { version: a.version, attestation: a.attestation }, validate: idValidate }));
      case 'recordLocation':
        return idResult(await call('recordEmergencyDispatchLocation', { idempotencyKey, pathParams: { caseId: a.caseId }, body: locationBody(a.version, a.location) as never, validate: idValidate }));
      case 'assign':
        return idResult(await call('assignEmergencyDispatchMission', { idempotencyKey, pathParams: { caseId: a.caseId }, body: { caseVersion: a.caseVersion, reference: a.reference, shiftId: a.shiftId }, validate: idValidate }));
      case 'link':
        return idResult(await call('linkEmergencyDispatchMission', { idempotencyKey, pathParams: { caseId: a.caseId }, body: { ...both, missionId: a.missionId }, validate: idValidate }));
      case 'reassign':
        return idResult(await call('reassignEmergencyDispatchMission', { idempotencyKey, pathParams: mp, body: { ...both, shiftId: a.shiftId }, validate: idValidate }));
      case 'cancel':
        return idResult(await call('cancelEmergencyDispatchMission', { idempotencyKey, pathParams: mp, body: { ...both, reason: a.reason }, validate: idValidate }));
      case 'support':
        return idResult(await call('coordinateEmergencyDispatchSupport', { idempotencyKey, pathParams: mp, body: { ...both, kind: a.support, resolve: a.resolve }, validate: idValidate }));
      case 'offer':
        return idResult(await call('offerEmergencyDispatchSharing', { idempotencyKey, pathParams: mp, body: { ...both, destinationId: a.destinationId }, validate: idValidate }));
      case 'revoke':
        return idResult(await call('revokeEmergencyDispatchSharing', { idempotencyKey, pathParams: { ...mp, grantId: a.grantId }, body: { version: a.version }, validate: idValidate }));
      case 'send':
        return idResult(await call('sendEmergencyDispatchMessage', { idempotencyKey, pathParams: mp, body: { version: a.version, context: a.context, kind: a.message }, validate: idValidate }));
      case 'acknowledge':
        return idResult(await call('acknowledgeEmergencyDispatchMessage', { idempotencyKey, pathParams: { ...mp, messageId: a.messageId }, body: {}, validate: idValidate }));
      case 'close':
        return idResult(await call('closeEmergencyDispatchCase', { idempotencyKey, pathParams: { caseId: a.caseId }, body: { version: a.version, outcome: a.outcome }, validate: idValidate }));
    }
  }

  return {
    // ---- cases
    casesPage:
      (state: CaseStateFilter) =>
      (request: PageRequest): Promise<CursorPage<DispatchCase>> =>
        pageOf(call('listEmergencyDispatchCases', { query: { ...pageQuery(request.cursor, request.limit), state }, validate: pageValidator(toCase) }), toCase),
    case: caseRead,
    historyPage:
      (caseId: string) =>
      (request: PageRequest): Promise<CursorPage<DispatchEvent>> =>
        pageOf(call('listEmergencyDispatchHistory', { pathParams: { caseId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDispatchEvent) }), toDispatchEvent),
    locationsPage:
      (caseId: string) =>
      (request: PageRequest): Promise<CursorPage<IncidentLocation>> =>
        pageOf(call('listEmergencyDispatchLocations', { pathParams: { caseId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toIncidentLocation) }), toIncidentLocation),

    // ---- resources: a bounded snapshot, as returned (never inferred readiness)
    ambulances: async (): Promise<ApiResult<readonly AvailableAmbulance[]>> => {
      const r = await call('listEmergencyDispatchAmbulances', { query: { limit: String(SNAPSHOT_MAX) }, validate: resourceValidator(toAmbulanceSnapshot) });
      return r.ok ? { ...r, data: toAmbulanceSnapshot(r.data.data)!.items } : r;
    },

    // ---- missions
    missionsPage:
      (caseId: string) =>
      (request: PageRequest): Promise<CursorPage<DispatchMissionRow>> =>
        pageOf(call('listEmergencyDispatchMissions', { pathParams: { caseId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDispatchMission) }), toDispatchMission),
    mission,
    position: async (caseId: string, missionId: string): Promise<ApiResult<MissionPositionRead>> =>
      mapResource(await call('getEmergencyDispatchPosition', { pathParams: { caseId, missionId }, validate: resourceValidator(toPositionRead) }), toPositionRead),
    /** Exactly the contract query: `from` / `to` (measurement time), opaque cursor, limit. Backend order is kept. */
    trajectoryPage:
      (caseId: string, missionId: string, window: TrajectoryWindow) =>
      (request: PageRequest): Promise<CursorPage<PositionObservation>> =>
        pageOf(
          call('listEmergencyDispatchTrajectory', { pathParams: { caseId, missionId }, query: { ...pageQuery(request.cursor, request.limit), from: window.from, to: window.to }, validate: pageValidator(toObservation) }),
          toObservation,
        ),
    /** Unlinked missions to attach (P16.07-B read, current missions only). */
    linkableMissionsPage: ambulanceMissions.missionsPage({ current: 'true', status: null }),
    ambulanceMission: ambulanceMissions.mission,

    // ---- sharing and messages
    grant,
    messages: async (caseId: string, missionId: string, context: MessageContext): Promise<ApiResult<readonly DispatchMessage[]>> => {
      const r = await call('listEmergencyDispatchMessages', { pathParams: { caseId, missionId }, query: { limit: String(SNAPSHOT_MAX), context }, validate: resourceValidator(toMessageSnapshot) });
      return r.ok ? { ...r, data: toMessageSnapshot(r.data.data)!.items } : r;
    },

    /** Runs ONE logical action with its Idempotency-Key. Consequential acts re-read first. Never retries. */
    run: async (a: DispatchAction, idempotencyKey: string): Promise<ApiResult<DispatchActionResult>> => {
      if (REVALIDATED_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type DispatchApi = ReturnType<typeof createDispatchApi>;

export function useDispatchApi(): DispatchApi {
  const call = useHospitalApi();
  return useMemo(() => createDispatchApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameDispatchAction = (a: DispatchAction, b: DispatchAction): boolean => samePayload(a, b);
