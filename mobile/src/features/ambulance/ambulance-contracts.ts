/**
 * Runtime validation and projection of the 29 P16.07-A Ambulance operations
 * (fleet, crews, personnel, shifts, readiness and recovery) of the pinned
 * INT-01 OpenAPI (backend commit ea0aa30c, SHA-256 6fdc76ba…8805; digest:
 * docs/p16-07/CONTRACT_DIGEST.md).
 *
 * Every projection accepts exactly the published shape (required fields,
 * enums, uuid / instant / version formats, bounded text) and drops unknown
 * fields. Nothing here derives readiness or availability: those are the
 * server's `availability`, `recoveryRequired` and `readyForConfirmation`
 * values, shown as returned.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isBoundedText, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

/** `availability` of a vehicle (listAmbulanceVehicles / getAmbulanceVehicle). */
export const VEHICLE_AVAILABILITIES = ['OFF_DUTY', 'INSPECTION_REQUIRED', 'AVAILABLE', 'RESERVED', 'ON_MISSION', 'RECOVERY_REQUIRED', 'UNAVAILABLE', 'MAINTENANCE'] as const;
export type VehicleAvailability = (typeof VEHICLE_AVAILABILITIES)[number];
/** `state` filter of vehicles, crews and fleet types (default ACTIVE). */
export const RECORD_STATES = ['ACTIVE', 'RETIRED', 'ALL'] as const;
export type RecordState = (typeof RECORD_STATES)[number];
/** `state` filter of shifts (default CURRENT). */
export const SHIFT_STATES = ['CURRENT', 'CLOSED', 'ALL'] as const;
export type ShiftState = (typeof SHIFT_STATES)[number];
/** `state` filter of crew memberships (default CURRENT). */
export const MEMBERSHIP_STATES = ['CURRENT', 'HISTORY'] as const;
export type MembershipState = (typeof MEMBERSHIP_STATES)[number];
export const CREW_DUTIES = ['DRIVER', 'CLINICIAN'] as const;
export type CrewDuty = (typeof CREW_DUTIES)[number];
export const OPERATIONAL_ROLES = ['AMBULANCE_DRIVER', 'PARAMEDIC', 'EMERGENCY_DOCTOR', 'EMERGENCY_NURSE'] as const;
export type OperationalRole = (typeof OPERATIONAL_ROLES)[number];
/** Inspection `checks` values and inspection item `result`. */
export const CHECK_RESULTS = ['PASS', 'FAILED', 'MISSING'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
/** `maintenance` command states. */
export const MAINTENANCE_STATES = ['MAINTENANCE', 'OFF_DUTY'] as const;
export type MaintenanceState = (typeof MAINTENANCE_STATES)[number];
/** `operational-restriction` command states. */
export const RESTRICTION_STATES = ['UNAVAILABLE', 'INSPECTION_REQUIRED'] as const;
export type RestrictionState = (typeof RESTRICTION_STATES)[number];
export const RECOVERY_DISPOSITIONS = ['COMPLETED', 'NO_TRANSPORT'] as const;
export type RecoveryDisposition = (typeof RECOVERY_DISPOSITIONS)[number];
/** `eventType` of listAmbulanceVehicleHistory. */
export const VEHICLE_EVENT_TYPES = [
  'ambulance.fleet.vehicle_registered',
  'ambulance.fleet.vehicle_retired',
  'ambulance.vehicle.availability',
  'ambulance.vehicle.readiness_confirmed',
  'ambulance.mission.assigned',
  'ambulance.mission.accepted',
  'ambulance.mission.declined',
  'ambulance.mission.en_route_to_scene',
  'ambulance.mission.cancelled',
] as const;
export type VehicleEventType = (typeof VEHICLE_EVENT_TYPES)[number];

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isVehicleAvailability = oneOf(VEHICLE_AVAILABILITIES);
const isDuty = oneOf(CREW_DUTIES);
const isOperationalRole = oneOf(OPERATIONAL_ROLES);
const isCheckResult = oneOf(CHECK_RESULTS);
const isDisposition = oneOf(RECOVERY_DISPOSITIONS);
const isVehicleEventType = oneOf(VEHICLE_EVENT_TYPES);

/** Published code pattern of vehicles, crews, fleet types and requirements: `^[A-Z0-9][A-Z0-9_-]{0,31}$`. */
export const isAmbulanceCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(v);
/** Published label rule for writes: 1..120, no leading/trailing space, no control characters. */
export const isAmbulanceLabel = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 120 && /^(?!\s)(?!.*\p{Cc}).*\S$/u.test(v);
const isLabel = (v: unknown): v is string => isBoundedText(v, 120);
/** Staff codes are published as plain strings; bounded here for presentation. */
const isStaffCode = (v: unknown): v is string => isBoundedText(v, 64);
const isZoneText = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;

// ---------------------------------------------------------------- records

export type AmbulanceVehicle = {
  readonly vehicleId: string;
  readonly typeId: string;
  readonly code: string;
  readonly label: string;
  readonly createdAt: Instant;
  /** Administrative state: retired or not. */
  readonly retiredAt: Instant | null;
  /** Operational availability exactly as the server evaluated it. */
  readonly availability: VehicleAvailability;
  readonly version: number;
  readonly currentShiftId: string | null;
  readonly currentMissionId: string | null;
};
export type VehicleEvent = { readonly eventId: string; readonly eventType: VehicleEventType; readonly occurredAt: Instant };
export type FleetType = { readonly typeId: string; readonly code: string; readonly label: string; readonly createdAt: Instant; readonly retiredAt: Instant | null };
export type AmbulanceCrew = { readonly crewId: string; readonly code: string; readonly label: string; readonly createdAt: Instant; readonly retiredAt: Instant | null; readonly eligible: boolean };
export type CrewMember = {
  readonly crewId: string;
  readonly membershipId: string;
  readonly staffId: string;
  readonly staffCode: string;
  readonly duty: CrewDuty;
  readonly lead: boolean;
  readonly eligible: boolean;
  readonly joinedAt: Instant;
  readonly endedAt: Instant | null;
};
export type AmbulancePersonnel = {
  readonly staffId: string;
  readonly staffCode: string;
  readonly eligibleDriver: boolean;
  readonly eligibleClinician: boolean;
  readonly operationalRoles: readonly OperationalRole[];
  readonly currentCrewId: string | null;
  readonly currentShiftId: string | null;
};
export type AmbulanceShift = {
  readonly shiftId: string;
  readonly vehicleId: string;
  readonly crewId: string;
  readonly openedAt: Instant;
  readonly closedAt: Instant | null;
  readonly timeZone: string;
  readonly vehicleVersion: number;
};
export type ChecklistRequirement = { readonly requirementId: string; readonly code: string; readonly label: string; readonly mandatory: boolean };
export type AmbulanceInspection = {
  readonly shiftId: string;
  readonly inspectionId: string;
  readonly cleaned: boolean;
  readonly restocked: boolean;
  readonly vehicleVersion: number;
  readonly recordedAt: Instant;
};
export type InspectionItem = ChecklistRequirement & { readonly result: CheckResult };
export type AmbulanceRecovery = {
  readonly shiftId: string;
  readonly vehicleId: string;
  readonly version: number;
  readonly recoveryRequired: boolean;
  readonly readyForConfirmation: boolean;
  readonly previousRecovery: { readonly missionId: string; readonly disposition: RecoveryDisposition; readonly releasedAt: Instant } | null;
  readonly inspection: { readonly inspectionId: string; readonly cleaned: boolean; readonly restocked: boolean; readonly recordedAt: Instant } | null;
};

// ---------------------------------------------------------------- projections

export function toVehicle(v: unknown): AmbulanceVehicle | null {
  if (!isObject(v) || !isBackendUuid(v.vehicleId) || !isBackendUuid(v.typeId) || !isAmbulanceCode(v.code) || !isLabel(v.label)) return null;
  if (!isInstant(v.createdAt) || !isNullableInstant(v.retiredAt) || !isVehicleAvailability(v.availability) || !isVersion(v.version)) return null;
  if (!isNullableUuid(v.currentShiftId) || !isNullableUuid(v.currentMissionId)) return null;
  return {
    vehicleId: v.vehicleId,
    typeId: v.typeId,
    code: v.code,
    label: v.label,
    createdAt: v.createdAt,
    retiredAt: v.retiredAt,
    availability: v.availability,
    version: v.version,
    currentShiftId: v.currentShiftId,
    currentMissionId: v.currentMissionId,
  };
}

export function toVehicleEvent(v: unknown): VehicleEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isVehicleEventType(v.eventType) || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, eventType: v.eventType, occurredAt: v.occurredAt };
}

export function toFleetType(v: unknown): FleetType | null {
  if (!isObject(v) || !isBackendUuid(v.typeId) || !isAmbulanceCode(v.code) || !isLabel(v.label) || !isInstant(v.createdAt) || !isNullableInstant(v.retiredAt)) return null;
  return { typeId: v.typeId, code: v.code, label: v.label, createdAt: v.createdAt, retiredAt: v.retiredAt };
}

export function toCrew(v: unknown): AmbulanceCrew | null {
  if (!isObject(v) || !isBackendUuid(v.crewId) || !isAmbulanceCode(v.code) || !isLabel(v.label) || !isInstant(v.createdAt) || !isNullableInstant(v.retiredAt)) return null;
  if (typeof v.eligible !== 'boolean') return null;
  return { crewId: v.crewId, code: v.code, label: v.label, createdAt: v.createdAt, retiredAt: v.retiredAt, eligible: v.eligible };
}

export function toCrewMember(v: unknown): CrewMember | null {
  if (!isObject(v) || !isBackendUuid(v.crewId) || !isBackendUuid(v.membershipId) || !isBackendUuid(v.staffId) || !isStaffCode(v.staffCode) || !isDuty(v.duty)) return null;
  if (typeof v.lead !== 'boolean' || typeof v.eligible !== 'boolean' || !isInstant(v.joinedAt) || !isNullableInstant(v.endedAt)) return null;
  return { crewId: v.crewId, membershipId: v.membershipId, staffId: v.staffId, staffCode: v.staffCode, duty: v.duty, lead: v.lead, eligible: v.eligible, joinedAt: v.joinedAt, endedAt: v.endedAt };
}

export function toPersonnel(v: unknown): AmbulancePersonnel | null {
  if (!isObject(v) || !isBackendUuid(v.staffId) || !isStaffCode(v.staffCode) || typeof v.eligibleDriver !== 'boolean' || typeof v.eligibleClinician !== 'boolean') return null;
  if (!Array.isArray(v.operationalRoles) || v.operationalRoles.length > 4 || !v.operationalRoles.every(isOperationalRole)) return null;
  if (!isNullableUuid(v.currentCrewId) || !isNullableUuid(v.currentShiftId)) return null;
  return {
    staffId: v.staffId,
    staffCode: v.staffCode,
    eligibleDriver: v.eligibleDriver,
    eligibleClinician: v.eligibleClinician,
    operationalRoles: [...(v.operationalRoles as OperationalRole[])],
    currentCrewId: v.currentCrewId,
    currentShiftId: v.currentShiftId,
  };
}

export function toShift(v: unknown): AmbulanceShift | null {
  if (!isObject(v) || !isBackendUuid(v.shiftId) || !isBackendUuid(v.vehicleId) || !isBackendUuid(v.crewId) || !isInstant(v.openedAt) || !isNullableInstant(v.closedAt)) return null;
  if (!isZoneText(v.timeZone) || !isVersion(v.vehicleVersion)) return null;
  return { shiftId: v.shiftId, vehicleId: v.vehicleId, crewId: v.crewId, openedAt: v.openedAt, closedAt: v.closedAt, timeZone: v.timeZone, vehicleVersion: v.vehicleVersion };
}

export function toRequirement(v: unknown): ChecklistRequirement | null {
  if (!isObject(v) || !isBackendUuid(v.requirementId) || !isAmbulanceCode(v.code) || !isLabel(v.label) || typeof v.mandatory !== 'boolean') return null;
  return { requirementId: v.requirementId, code: v.code, label: v.label, mandatory: v.mandatory };
}

export function toInspection(v: unknown): AmbulanceInspection | null {
  if (!isObject(v) || !isBackendUuid(v.shiftId) || !isBackendUuid(v.inspectionId) || typeof v.cleaned !== 'boolean' || typeof v.restocked !== 'boolean') return null;
  if (!isVersion(v.vehicleVersion) || !isInstant(v.recordedAt)) return null;
  return { shiftId: v.shiftId, inspectionId: v.inspectionId, cleaned: v.cleaned, restocked: v.restocked, vehicleVersion: v.vehicleVersion, recordedAt: v.recordedAt };
}

export function toInspectionItem(v: unknown): InspectionItem | null {
  const r = toRequirement(v);
  if (!r || !isObject(v) || !isCheckResult(v.result)) return null;
  return { ...r, result: v.result };
}

export function toRecovery(v: unknown): AmbulanceRecovery | null {
  if (!isObject(v) || !isBackendUuid(v.shiftId) || !isBackendUuid(v.vehicleId) || !isVersion(v.version)) return null;
  if (typeof v.recoveryRequired !== 'boolean' || typeof v.readyForConfirmation !== 'boolean') return null;
  let previousRecovery: AmbulanceRecovery['previousRecovery'] = null;
  if (v.previousRecovery !== null) {
    const p = v.previousRecovery;
    if (!isObject(p) || !isBackendUuid(p.missionId) || !isDisposition(p.disposition) || !isInstant(p.releasedAt)) return null;
    previousRecovery = { missionId: p.missionId, disposition: p.disposition, releasedAt: p.releasedAt };
  }
  let inspection: AmbulanceRecovery['inspection'] = null;
  if (v.inspection !== null) {
    const i = v.inspection;
    if (!isObject(i) || !isBackendUuid(i.inspectionId) || typeof i.cleaned !== 'boolean' || typeof i.restocked !== 'boolean' || !isInstant(i.recordedAt)) return null;
    inspection = { inspectionId: i.inspectionId, cleaned: i.cleaned, restocked: i.restocked, recordedAt: i.recordedAt };
  }
  return { shiftId: v.shiftId, vehicleId: v.vehicleId, version: v.version, recoveryRequired: v.recoveryRequired, readyForConfirmation: v.readyForConfirmation, previousRecovery, inspection };
}

/** Every P16.07-A command answers `{ id: uuid }`. */
export const toCommandId = idOf('id');

// ---------------------------------------------------------------- operation inventory

/** The 29 P16.07-A operations, by screen concern. The 37 mission operations belong to P16.07-B. */
export const AMBULANCE_A_OPERATIONS = {
  crews: 'listAmbulanceCrews',
  registerCrew: 'registerAmbulanceCrew',
  crewMembers: 'listAmbulanceCrewMembers',
  changeMembership: 'changeAmbulanceCrewMembership',
  retireCrew: 'retireAmbulanceCrew',
  fleetTypes: 'listAmbulanceFleetTypes',
  createFleetType: 'createAmbulanceFleetType',
  createRequirement: 'createAmbulanceEquipmentRequirement',
  personnel: 'listEligibleAmbulancePersonnel',
  ownPersonnel: 'getOwnAmbulancePersonnel',
  shifts: 'listAmbulanceShifts',
  activateShift: 'activateAmbulanceShift',
  shift: 'getAmbulanceShift',
  checklist: 'listAmbulanceReadinessChecklist',
  completeShift: 'completeAmbulanceShift',
  inspections: 'listAmbulanceInspections',
  recordInspection: 'recordAmbulanceInspection',
  inspectionItems: 'listAmbulanceInspectionItems',
  confirmReadiness: 'confirmAmbulanceReadiness',
  recovery: 'getAmbulanceRecovery',
  confirmRecovery: 'confirmAmbulanceRecovery',
  recordRecoveryInspection: 'recordAmbulanceRecoveryInspection',
  vehicles: 'listAmbulanceVehicles',
  registerVehicle: 'registerAmbulanceVehicle',
  vehicle: 'getAmbulanceVehicle',
  vehicleHistory: 'listAmbulanceVehicleHistory',
  maintenance: 'setAmbulanceMaintenanceState',
  restriction: 'setAmbulanceOperationalRestriction',
  retireVehicle: 'retireAmbulanceVehicle',
} as const satisfies Record<string, OperationId>;

export type AmbulanceAOperationKey = keyof typeof AMBULANCE_A_OPERATIONS;
