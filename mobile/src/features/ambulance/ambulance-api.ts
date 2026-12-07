/**
 * Ambulance fleet, crew, shift, readiness and recovery calls (P16.07-A)
 * through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and, where the schema has one, the expected `version` exactly as last
 * read. Nothing is retried here. Mission operations (P16.07-B) extend this
 * module with their own actions.
 */
import { useMemo } from 'react';

import type { ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toCommandId,
  toCrew,
  toCrewMember,
  toFleetType,
  toInspection,
  toInspectionItem,
  toPersonnel,
  toRecovery,
  toRequirement,
  toShift,
  toVehicle,
  toVehicleEvent,
  type AmbulanceCrew,
  type AmbulanceInspection,
  type AmbulancePersonnel,
  type AmbulanceRecovery,
  type AmbulanceShift,
  type AmbulanceVehicle,
  type CheckResult,
  type ChecklistRequirement,
  type CrewDuty,
  type CrewMember,
  type FleetType,
  type InspectionItem,
  type MaintenanceState,
  type MembershipState,
  type RecordState,
  type RestrictionState,
  type ShiftState,
  type VehicleAvailability,
  type VehicleEvent,
} from './ambulance-contracts';

type PageRequest = { cursor: string | null; limit: number };

/** Inspection evidence: one published result per checklist requirement id, plus the two crew attestations. */
export type InspectionEvidence = {
  readonly cleaned: boolean;
  readonly restocked: boolean;
  readonly checks: Readonly<Record<string, CheckResult>>;
};

/** One logical P16.07-A mutation (contract operations only). */
export type AmbulanceAction =
  | { readonly kind: 'registerVehicle'; readonly code: string; readonly label: string; readonly typeId: string }
  | { readonly kind: 'maintenance'; readonly vehicleId: string; readonly version: number; readonly state: MaintenanceState }
  | { readonly kind: 'restriction'; readonly vehicleId: string; readonly version: number; readonly state: RestrictionState }
  | { readonly kind: 'retireVehicle'; readonly vehicleId: string; readonly version: number }
  | { readonly kind: 'createFleetType'; readonly code: string; readonly label: string }
  | { readonly kind: 'createRequirement'; readonly typeId: string; readonly code: string; readonly label: string; readonly mandatory: boolean }
  | { readonly kind: 'registerCrew'; readonly code: string; readonly label: string }
  | { readonly kind: 'assignDriver'; readonly crewId: string; readonly staffId: string }
  | { readonly kind: 'assignClinician'; readonly crewId: string; readonly staffId: string; readonly lead: boolean }
  | { readonly kind: 'removeMember'; readonly crewId: string; readonly staffId: string }
  | { readonly kind: 'retireCrew'; readonly crewId: string }
  | { readonly kind: 'activateShift'; readonly vehicleId: string; readonly crewId: string; readonly version: number }
  | { readonly kind: 'completeShift'; readonly shiftId: string; readonly version: number }
  | ({ readonly kind: 'recordInspection'; readonly shiftId: string; readonly version: number } & InspectionEvidence)
  | { readonly kind: 'confirmReadiness'; readonly shiftId: string; readonly version: number }
  | ({ readonly kind: 'recordRecoveryInspection'; readonly shiftId: string; readonly version: number } & InspectionEvidence)
  | { readonly kind: 'confirmRecovery'; readonly shiftId: string; readonly version: number };

export type AmbulanceActionResult = { readonly id: string };

export type VehicleFilter = { readonly state: RecordState; readonly availability: VehicleAvailability | null; readonly typeId: string | null };
export type ShiftFilter = { readonly state: ShiftState; readonly vehicleId: string | null; readonly crewId: string | null };

const idResult = (r: ApiResult<{ readonly data: unknown }>): ApiResult<AmbulanceActionResult> => (r.ok ? { ...r, data: { id: toCommandId(r.data.data)! } } : r);
const idValidate = resourceValidator(toCommandId);
const evidenceBody = (a: InspectionEvidence & { readonly version: number }) => ({ version: a.version, cleaned: a.cleaned, restocked: a.restocked, checks: { ...a.checks } });

export function createAmbulanceApi(call: HospitalCall) {
  return {
    // ---- fleet
    vehiclesPage:
      (filter: VehicleFilter) =>
      (request: PageRequest): Promise<CursorPage<AmbulanceVehicle>> =>
        pageOf(
          call('listAmbulanceVehicles', {
            query: { ...pageQuery(request.cursor, request.limit), state: filter.state, ...(filter.availability ? { availability: filter.availability } : {}), ...(filter.typeId ? { typeId: filter.typeId } : {}) },
            validate: pageValidator(toVehicle),
          }),
          toVehicle,
        ),
    vehicle: async (vehicleId: string): Promise<ApiResult<AmbulanceVehicle>> =>
      mapResource(await call('getAmbulanceVehicle', { pathParams: { vehicleId }, validate: resourceValidator(toVehicle) }), toVehicle),
    vehicleHistoryPage:
      (vehicleId: string) =>
      (request: PageRequest): Promise<CursorPage<VehicleEvent>> =>
        pageOf(call('listAmbulanceVehicleHistory', { pathParams: { vehicleId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toVehicleEvent) }), toVehicleEvent),
    fleetTypesPage:
      (state: RecordState) =>
      (request: PageRequest): Promise<CursorPage<FleetType>> =>
        pageOf(call('listAmbulanceFleetTypes', { query: { ...pageQuery(request.cursor, request.limit), state }, validate: pageValidator(toFleetType) }), toFleetType),

    // ---- crews and personnel
    crewsPage:
      (state: RecordState) =>
      (request: PageRequest): Promise<CursorPage<AmbulanceCrew>> =>
        pageOf(call('listAmbulanceCrews', { query: { ...pageQuery(request.cursor, request.limit), state }, validate: pageValidator(toCrew) }), toCrew),
    crewMembersPage:
      (crewId: string, state: MembershipState) =>
      (request: PageRequest): Promise<CursorPage<CrewMember>> =>
        pageOf(call('listAmbulanceCrewMembers', { pathParams: { crewId }, query: { ...pageQuery(request.cursor, request.limit), state }, validate: pageValidator(toCrewMember) }), toCrewMember),
    personnelPage:
      (duty: CrewDuty | null) =>
      (request: PageRequest): Promise<CursorPage<AmbulancePersonnel>> =>
        pageOf(call('listEligibleAmbulancePersonnel', { query: { ...pageQuery(request.cursor, request.limit), ...(duty ? { duty } : {}) }, validate: pageValidator(toPersonnel) }), toPersonnel),
    ownPersonnel: async (): Promise<ApiResult<AmbulancePersonnel>> => mapResource(await call('getOwnAmbulancePersonnel', { validate: resourceValidator(toPersonnel) }), toPersonnel),

    // ---- shifts, readiness, recovery
    shiftsPage:
      (filter: ShiftFilter) =>
      (request: PageRequest): Promise<CursorPage<AmbulanceShift>> =>
        pageOf(
          call('listAmbulanceShifts', {
            query: { ...pageQuery(request.cursor, request.limit), state: filter.state, ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}), ...(filter.crewId ? { crewId: filter.crewId } : {}) },
            validate: pageValidator(toShift),
          }),
          toShift,
        ),
    shift: async (shiftId: string): Promise<ApiResult<AmbulanceShift>> => mapResource(await call('getAmbulanceShift', { pathParams: { shiftId }, validate: resourceValidator(toShift) }), toShift),
    checklistPage:
      (shiftId: string) =>
      (request: PageRequest): Promise<CursorPage<ChecklistRequirement>> =>
        pageOf(call('listAmbulanceReadinessChecklist', { pathParams: { shiftId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toRequirement) }), toRequirement),
    inspectionsPage:
      (shiftId: string) =>
      (request: PageRequest): Promise<CursorPage<AmbulanceInspection>> =>
        pageOf(call('listAmbulanceInspections', { pathParams: { shiftId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toInspection) }), toInspection),
    inspectionItemsPage:
      (shiftId: string, inspectionId: string) =>
      (request: PageRequest): Promise<CursorPage<InspectionItem>> =>
        pageOf(
          call('listAmbulanceInspectionItems', { pathParams: { shiftId, inspectionId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toInspectionItem) }),
          toInspectionItem,
        ),
    recovery: async (shiftId: string): Promise<ApiResult<AmbulanceRecovery>> =>
      mapResource(await call('getAmbulanceRecovery', { pathParams: { shiftId }, validate: resourceValidator(toRecovery) }), toRecovery),

    /** Runs ONE logical action with its Idempotency-Key. Never retries. */
    run: async (a: AmbulanceAction, idempotencyKey: string): Promise<ApiResult<AmbulanceActionResult>> => {
      switch (a.kind) {
        case 'registerVehicle':
          return idResult(await call('registerAmbulanceVehicle', { idempotencyKey, body: { code: a.code, label: a.label, typeId: a.typeId }, validate: idValidate }));
        case 'maintenance':
          return idResult(await call('setAmbulanceMaintenanceState', { idempotencyKey, pathParams: { vehicleId: a.vehicleId }, body: { version: a.version, state: a.state }, validate: idValidate }));
        case 'restriction':
          return idResult(await call('setAmbulanceOperationalRestriction', { idempotencyKey, pathParams: { vehicleId: a.vehicleId }, body: { version: a.version, state: a.state }, validate: idValidate }));
        case 'retireVehicle':
          return idResult(await call('retireAmbulanceVehicle', { idempotencyKey, pathParams: { vehicleId: a.vehicleId }, body: { version: a.version }, validate: idValidate }));
        case 'createFleetType':
          return idResult(await call('createAmbulanceFleetType', { idempotencyKey, body: { code: a.code, label: a.label }, validate: idValidate }));
        case 'createRequirement':
          return idResult(
            await call('createAmbulanceEquipmentRequirement', { idempotencyKey, pathParams: { typeId: a.typeId }, body: { code: a.code, label: a.label, mandatory: a.mandatory }, validate: idValidate }),
          );
        case 'registerCrew':
          return idResult(await call('registerAmbulanceCrew', { idempotencyKey, body: { code: a.code, label: a.label }, validate: idValidate }));
        case 'assignDriver':
          return idResult(
            await call('changeAmbulanceCrewMembership', { idempotencyKey, pathParams: { crewId: a.crewId }, body: { action: 'ASSIGN', staffId: a.staffId, duty: 'DRIVER', lead: false }, validate: idValidate }),
          );
        case 'assignClinician':
          return idResult(
            await call('changeAmbulanceCrewMembership', { idempotencyKey, pathParams: { crewId: a.crewId }, body: { action: 'ASSIGN', staffId: a.staffId, duty: 'CLINICIAN', lead: a.lead }, validate: idValidate }),
          );
        case 'removeMember':
          return idResult(await call('changeAmbulanceCrewMembership', { idempotencyKey, pathParams: { crewId: a.crewId }, body: { action: 'REMOVE', staffId: a.staffId }, validate: idValidate }));
        case 'retireCrew':
          return idResult(await call('retireAmbulanceCrew', { idempotencyKey, pathParams: { crewId: a.crewId }, body: {}, validate: idValidate }));
        case 'activateShift':
          return idResult(await call('activateAmbulanceShift', { idempotencyKey, body: { version: a.version, vehicleId: a.vehicleId, crewId: a.crewId }, validate: idValidate }));
        case 'completeShift':
          return idResult(await call('completeAmbulanceShift', { idempotencyKey, pathParams: { shiftId: a.shiftId }, body: { version: a.version }, validate: idValidate }));
        case 'recordInspection':
          return idResult(await call('recordAmbulanceInspection', { idempotencyKey, pathParams: { shiftId: a.shiftId }, body: evidenceBody(a), validate: idValidate }));
        case 'confirmReadiness':
          return idResult(await call('confirmAmbulanceReadiness', { idempotencyKey, pathParams: { shiftId: a.shiftId }, body: { version: a.version }, validate: idValidate }));
        case 'recordRecoveryInspection':
          return idResult(await call('recordAmbulanceRecoveryInspection', { idempotencyKey, pathParams: { shiftId: a.shiftId }, body: evidenceBody(a), validate: idValidate }));
        case 'confirmRecovery':
          return idResult(await call('confirmAmbulanceRecovery', { idempotencyKey, pathParams: { shiftId: a.shiftId }, body: { version: a.version }, validate: idValidate }));
      }
    },
  };
}

export type AmbulanceApi = ReturnType<typeof createAmbulanceApi>;

export function useAmbulanceApi(): AmbulanceApi {
  const call = useHospitalApi();
  return useMemo(() => createAmbulanceApi(call), [call]);
}

/**
 * Same logical mutation ⇔ the same payload, compared structurally with a
 * canonical key order (inspection checks are a map). Only then is the
 * Idempotency-Key reused.
 */
export const sameAmbulanceAction = (a: AmbulanceAction, b: AmbulanceAction): boolean => samePayload(a, b);
