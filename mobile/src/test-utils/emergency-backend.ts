/**
 * Labelled MOCK: ONE contract-shaped synthetic backend for the 130 P16.07
 * operations (Ambulance, Emergency Dispatch, Emergency Team) of the pinned
 * INT-01 snapshot (ea0aa30c), behind a fake `fetch` given to the REAL typed
 * client (`createApiClient`).
 *
 * Subpackages extend THIS file and share its state:
 *   P16.07-A  fleet types, requirements, vehicles, crews, personnel, shifts,
 *             inspections, readiness, recovery (implemented below);
 *   P16.07-B  missions, transport, location, prehospital, sender handover
 *             (implemented below): the mission handlers move the SAME vehicle
 *             and shift that A activated (`vehicleFlow`); `receiving.*` are labelled
 *             stand-ins for the Emergency Team acceptance that P16.07-D replaces;
 *   P16.07-C  Emergency Dispatch (implemented below): cases, incident locations,
 *             priority / classifier designation / human attestation, mission
 *             assignment and linking on B's SAME `missions` state
 *             (`origin: 'DISPATCH'`, reserving A's shifts and vehicles),
 *             sharing grants per mission destination (consumable by D through
 *             `sharing.*`), structured dispatch ⇄ crew messages, support,
 *             closure obligations and the minimized case timeline;
 *   P16.07-D  Emergency Team (implemented below): incoming cases derived from
 *             C's sharing grants (`sharingReceiving`), offer response, alerts,
 *             tracking, human arrival observations, team / room / preparation /
 *             specialist resources, backend-evaluated readiness, handover review
 *             and the exact-version acceptance that transfers responsibility on
 *             B's SAME mission state (`receivingFlow`, `sharingFlow.transfer`),
 *             structured receiving messages, the minimized case timeline and the
 *             unit / team / preparation configuration.
 * An operation without a handler answers 500 INTERNAL_ERROR and is listed
 * in `unimplemented`, so a missing handler is never mistaken for a rule.
 *
 * Enforced for every operation:
 *  - routing through the generated `OPERATIONS` table (method + path template);
 *  - `X-Hospital-Id` membership of the acting principal (403 HOSPITAL_ACCESS_DENIED);
 *  - `x-authorization` ALL/ANY per hospital (403 PERMISSION_DENIED);
 *  - Idempotency-Key replay (same key + same body → same reply; other body →
 *    409 IDEMPOTENCY_CONFLICT);
 *  - opaque cursors bound to operation, hospital, actor and filters
 *    (400 CURSOR_INVALID), limit 1..100;
 *  - request schemas (required fields, patterns, enums, const discriminators,
 *    no additional properties → 400 REQUEST_VALIDATION_FAILED);
 *  - expected versions (409 EXPECTED_VERSION_CONFLICT) and the lifecycle
 *    preconditions read from the operation summaries (409 BUSINESS_STATE_CONFLICT).
 * Where a summary leaves a precondition open, the rule chosen HERE is a mock
 * assumption, listed in docs/p16-07/AMBULANCE_LIFECYCLE.md § Open questions.
 * It is NOT PostgreSQL and proves nothing about real concurrency or the real
 * backend. All identifiers use the reserved synthetic `5e700000-` prefix; no
 * real person, vehicle registration or place is represented.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { satisfiesRequirements } from '@/navigation/operation-access';
import { createApiClient, type ApiClient } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

export const EM_API_BASE = 'https://api.hf1-emergency.invalid';
const PREFIX = '5e700000-0000-4000-8000-';
const fixed = (n: string) => `${PREFIX}${n.padStart(12, '0')}`;

export const EM = {
  h1: fixed('a1'),
  h2: fixed('a2'),
  m1: fixed('b1'),
  m2: fixed('b2'),
  typeAls: fixed('7001'),
  reqDefib: fixed('7101'),
  reqOxygen: fixed('7102'),
  reqSplint: fixed('7103'),
  vehicle1: fixed('7201'),
  vehicle2: fixed('7202'),
  driver1: fixed('7301'),
  driver2: fixed('7302'),
  clinician1: fixed('7311'),
  clinician2: fixed('7312'),
  clinician3: fixed('7313'),
  noDuty: fixed('7321'),
  staffH2: fixed('7391'),
  typeH2: fixed('7901'),
  vehicleH2: fixed('7902'),
  /** P16.07-B: an authorized synthetic patient of h1 (identifier only), and one of h2. */
  patient1: fixed('7601'),
  patientH2: fixed('7691'),
  /** P16.07-B: an active synthetic receiving hospital outside the actor memberships, and an inactive one. */
  receiving: fixed('a3'),
  receivingInactive: fixed('a4'),
  /** P16.07-C: synthetic emergency doctors (authorized classifiers, not ambulance personnel). */
  edoctor: fixed('7401'),
  edoctor2: fixed('7402'),
  /** P16.07-D: departments of the receiving hospitals (EM.receiving: ED and another; EM.h2: ED). */
  deptEd: fixed('8001'),
  deptOther: fixed('8002'),
  deptH2: fixed('8091'),
  /** P16.07-D: synthetic receiving professionals (identifiers only). */
  rdoctor: fixed('8101'),
  rdoctor2: fixed('8102'),
  rnurse: fixed('8111'),
  rnurse2: fixed('8112'),
  rcoord: fixed('8121'),
  rspecialist: fixed('8131'),
  rother: fixed('8141'),
  rstaffH2: fixed('8191'),
  /** P16.07-D: synthetic rooms, preparation definitions, specializations and team rosters. */
  room1: fixed('8201'),
  room2: fixed('8202'),
  roomOccupied: fixed('8203'),
  roomExam: fixed('8204'),
  roomOther: fixed('8205'),
  prepRoom: fixed('8301'),
  prepMonitor: fixed('8302'),
  prepOptional: fixed('8303'),
  specCardio: fixed('8401'),
  specTrauma: fixed('8402'),
  teamA: fixed('8501'),
  teamB: fixed('8502'),
} as const;

export type EmActor = {
  readonly name: string;
  /** Effective permission codes per hospital. */
  readonly codes: Readonly<Record<string, readonly string[]>>;
  /** Staff identity of a crew member (own personnel, crew membership checks). */
  readonly staffId?: string;
};

/** Codes of each synthetic actor: exactly what their operations require. */
export const EM_CODES = {
  fleetManager: ['ambulance.fleet.read', 'ambulance.fleet.manage'],
  availabilityManager: ['ambulance.fleet.read', 'ambulance.availability.manage'],
  crewManager: ['ambulance.fleet.read', 'ambulance.crew.manage'],
  shiftManager: ['ambulance.fleet.read', 'ambulance.shift.manage', 'ambulance.crew.manage'],
  /** Crew member who inspects and may ask for the readiness / recovery evaluation. */
  crewLead: ['ambulance.fleet.read', 'ambulance.crew.operate', 'ambulance.equipment.inspect', 'ambulance.readiness.confirm'],
  /** Crew member who inspects only. */
  crewMember: ['ambulance.fleet.read', 'ambulance.crew.operate', 'ambulance.equipment.inspect'],
  /** P16.07-B: dispatch owner of standalone missions (create, reassign, cancel) with the history and location reads. */
  missionDispatcher: ['ambulance.fleet.read', 'ambulance.mission.assign', 'ambulance.history.read', 'ambulance.location.read'],
  /** P16.07-B: every crew-side mission code (the server additionally checks crew, lead and clinician context). */
  missionCrew: [
    'ambulance.fleet.read',
    'ambulance.crew.operate',
    'ambulance.equipment.inspect',
    'ambulance.readiness.confirm',
    'ambulance.mission.read.assigned',
    'ambulance.mission.respond',
    'ambulance.mission.execute',
    'ambulance.mission.complete',
    'ambulance.location.read',
    'ambulance.location.publish',
    'ambulance.support.request',
    'ambulance.destination.manage',
    'ambulance.eta.update',
    'ambulance.prearrival.submit',
    'ambulance.clinical.read',
    'ambulance.patient.register',
    'ambulance.assessment.record',
    'ambulance.intervention.record',
    'ambulance.handover.submit',
  ],
  /** P16.07-B: a driver's mission codes (no clinical, handover or completion codes). */
  missionDriver: [
    'ambulance.fleet.read',
    'ambulance.crew.operate',
    'ambulance.equipment.inspect',
    'ambulance.mission.read.assigned',
    'ambulance.mission.respond',
    'ambulance.mission.execute',
    'ambulance.location.read',
    'ambulance.location.publish',
    'ambulance.support.request',
    'ambulance.eta.update',
    'ambulance.prearrival.submit',
  ],
  /**
   * P16.07-C: the dispatcher. Several dispatch operations require codes from BOTH domains
   * (`emergency.*` AND `ambulance.*`); no case closure and no classification code.
   */
  dispatcher: [
    'emergency.case.read',
    'emergency.case.create',
    'emergency.case.manage',
    'emergency.location.verify',
    'emergency.resource.read',
    'emergency.mission.assign',
    'emergency.sharing.manage',
    'emergency.communication',
    'emergency.support.coordinate',
    'emergency.audit.read',
    'ambulance.mission.assign',
    'ambulance.mission.read.assigned',
    'ambulance.location.read',
  ],
  /** P16.07-C: the separate closing authority (closure is not transport completion). */
  dispatchSupervisor: ['emergency.case.read', 'emergency.case.close', 'emergency.audit.read', 'ambulance.mission.read.assigned'],
  /** P16.07-C: an emergency doctor who may record the human assessment attestation when designated. */
  emergencyDoctor: ['emergency.case.read', 'emergency.classification.record'],
  /**
   * P16.07-D (receiving hospital): the emergency doctor of the receiving team: reads and
   * acknowledges offers, observes arrival, reviews and ACCEPTS the handover (acceptance needs
   * BOTH `emergency.handover.accept` AND `emergency.responsibility.transfer`), messages the crew.
   */
  receivingDoctor: [
    'emergency.incoming.read',
    'emergency.incoming.acknowledge',
    'emergency.team.acknowledge',
    'emergency.arrival.confirm',
    'emergency.handover.review',
    'emergency.handover.accept',
    'emergency.responsibility.transfer',
    'emergency.communication',
  ],
  /** P16.07-D: the emergency nurse: acknowledgement, arrival observation and room / equipment preparation; no review or acceptance. */
  receivingNurse: [
    'emergency.incoming.read',
    'emergency.incoming.acknowledge',
    'emergency.team.acknowledge',
    'emergency.arrival.confirm',
    'emergency.room.prepare',
    'emergency.equipment.prepare',
    'emergency.communication',
  ],
  /** P16.07-D: the team coordinator: team, room, readiness, specialists and release. */
  teamCoordinator: [
    'emergency.incoming.read',
    'emergency.incoming.acknowledge',
    'emergency.team.acknowledge',
    'emergency.team.assign',
    'emergency.room.reserve',
    'emergency.readiness.confirm',
    'emergency.specialist.manage',
    'emergency.communication',
  ],
  /** P16.07-D: the unit administrator (configuration only). */
  unitAdministrator: ['emergency.resources.configure'],
  /** P16.07-D: a consulted specialist (reads the case it is assigned to and responds). */
  specialist: ['emergency.incoming.read', 'emergency.specialist.respond'],
} as const;

export type SyntheticRequest = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
export type Reply = { status: number; body?: unknown } | 'network';

const NOW = Date.parse('2027-03-27T22:00:00.000Z');

// ---------------------------------------------------------------- shared state shapes

type FleetTypeRow = { hospitalId: string; typeId: string; code: string; label: string; createdAt: string; retiredAt: string | null };
type RequirementRow = { typeId: string; requirementId: string; code: string; label: string; mandatory: boolean };
type VehicleEvent = { eventId: string; eventType: string; occurredAt: string };
export type VehicleRow = {
  hospitalId: string;
  vehicleId: string;
  typeId: string;
  code: string;
  label: string;
  createdAt: string;
  retiredAt: string | null;
  availability: string;
  version: number;
  currentShiftId: string | null;
  currentMissionId: string | null;
  events: VehicleEvent[];
  /** Last mission release (set through `fleet.releaseMission`). */
  lastRelease: { shiftId: string; missionId: string; disposition: 'COMPLETED' | 'NO_TRANSPORT'; releasedAt: string } | null;
};
type PersonnelRow = { hospitalId: string; staffId: string; staffCode: string; eligibleDriver: boolean; eligibleClinician: boolean; operationalRoles: string[] };
type CrewRow = { hospitalId: string; crewId: string; code: string; label: string; createdAt: string; retiredAt: string | null };
type MembershipRow = { crewId: string; membershipId: string; staffId: string; duty: 'DRIVER' | 'CLINICIAN'; lead: boolean; joinedAt: string; endedAt: string | null };
export type ShiftRow = { hospitalId: string; shiftId: string; vehicleId: string; crewId: string; openedAt: string; closedAt: string | null; timeZone: string };
type InspectionRow = {
  shiftId: string;
  inspectionId: string;
  kind: 'READINESS' | 'RECOVERY';
  cleaned: boolean;
  restocked: boolean;
  vehicleVersion: number;
  recordedAt: string;
  results: Record<string, 'PASS' | 'FAILED' | 'MISSING'>;
};

type EventRow = { eventId: string; eventType: string; occurredAt: string };
type ObservationRow = { observationId: string; latitude: number; longitude: number; accuracyMeters: number; measuredAt: string; receivedAt: string; source: 'CREW_DEVICE' };
type EvidenceRow = {
  evidenceId: string;
  encounterId: string;
  authorStaffId: string;
  kind: 'ASSESSMENT' | 'INTERVENTION';
  occurredAt: string;
  recordedAt: string;
  supersedesId: string | null;
  retracted: boolean;
  effective: boolean;
};
export type SupportRow = { hospitalId: string; supportRequestId: string; missionId: string; kind: string; requesterStaffId: string; openedAt: string; withdrawnAt: string | null };
export type HandoverRow = {
  handoverId: string;
  destinationSelectionId: string;
  preparedAt: string;
  submittedAt: string | null;
  transferredAt: string | null;
  clarificationRequired: boolean;
  receivingRevision: { handoverVersion: number; incomingVersion: number } | null;
  /** `revisionId` / `senderStaffId` are published only on the receiving revisions read (P16.07-D). */
  revisions: { handoverVersion: number; answer: 'EVIDENCE_REVIEWED' | 'UNABLE_TO_CLARIFY' | null; recordedAt: string; revisionId: string; senderStaffId: string }[];
};
export type MissionRow = {
  hospitalId: string;
  missionId: string;
  reference: string;
  /** Standalone (P16.07-B createAmbulanceMission) or dispatch-linked (P16.07-C). */
  origin: 'STANDALONE' | 'DISPATCH';
  status: string;
  reason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  assignment: { assignmentId: string; vehicleId: string; shiftId: string; crewId: string; assignedAt: string } | null;
  allocationEndedAt: string | null;
  history: EventRow[];
  transportEvents: EventRow[];
  scene: { locationId: string; latitude: number | null; longitude: number | null; accuracyMeters: number | null; address: string | null; source: string; recordedAt: string } | null;
  positions: ObservationRow[];
  encounter: { encounterId: string; patientId: string; recordedAt: string } | null;
  custody: 'NONE' | 'ASSOCIATED' | 'IN_AMBULANCE_CUSTODY' | 'TRANSFERRED';
  transferredAt: string | null;
  destination: { destinationSelectionId: string; receivingHospitalId: string; arrived: boolean; arrivalEstimate: string | null; estimatedAt: string | null; uncertaintySeconds: number | null } | null;
  evidence: EvidenceRow[];
  handover: HandoverRow | null;
};

// P16.07-C
type DispatchEventRow = { eventId: string; eventType: string; resourceId: string; occurredAt: string };
type LocationRow = { locationId: string; revision: number; source: 'UNKNOWN' | 'REPORT' | 'DISPATCH_VERIFICATION'; latitude: number | null; longitude: number | null; accuracyMeters: number | null; description: string | null; recordedAt: string };
export type CaseRow = {
  hospitalId: string;
  caseId: string;
  reference: string;
  status: 'REPORTED' | 'COORDINATING' | 'CLOSED' | 'CANCELLED';
  priority: string;
  version: number;
  classifierStaffId: string | null;
  /** The attestation keeps its (unpublished) author for MOCK assertions only. */
  classification: { revision: number; attestation: string; recordedAt: string; authorStaffId: string } | null;
  outcome: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  locations: LocationRow[];
  history: DispatchEventRow[];
};
/** A mission linked to ONE case (assigned through dispatch or attached later); earlier allocations are kept. */
export type LinkRow = { caseId: string; missionId: string; linkedAt: string; locationId: string; previousAllocations: { vehicleId: string; shiftId: string; crewId: string; endedAt: string }[] };
/** Sender-side sharing grant for ONE mission destination (`destinationId` = the destination selection). */
export type GrantRow = {
  hospitalId: string;
  grantId: string;
  caseId: string;
  missionId: string;
  destinationId: string;
  receivingHospitalId: string;
  status: 'OFFERED' | 'ACKNOWLEDGED' | 'REVOKED' | 'SUPERSEDED' | 'TRANSFERRED';
  version: number;
  createdAt: string;
  endedAt: string | null;
  /** Set by the receiving acknowledgement (P16.07-D); not part of the dispatch grant read. */
  acknowledgedAt?: string | null;
};
/** P16.07-D adds the RECEIVING side (bound to one incoming case); the dispatch reads never show it (their enum is DISPATCH / CREW). */
export type MessageRow = {
  messageId: string;
  caseId: string;
  missionId: string;
  origin: 'DISPATCH' | 'CREW' | 'RECEIVING';
  audience: 'DISPATCH' | 'CREW' | 'RECEIVING';
  kind: string;
  recordedAt: string;
  acknowledgedAt: string | null;
  incomingId?: string;
};

// P16.07-D
export type ReceivingUnitRow = { hospitalId: string; departmentId: string; roomType: string | null; specialistRequired: boolean };
export type ReceivingStaffRow = { hospitalId: string; staffId: string; departmentId: string; emergencyDoctor: boolean; emergencyNurse: boolean; specializations: string[] };
export type ReceivingTeamRow = { hospitalId: string; teamId: string; departmentId: string; code: string; members: Map<string, { duty: 'COORDINATOR' | 'PHYSICIAN' | 'NURSE'; required: boolean }> };
export type ReceivingRoomRow = { hospitalId: string; roomId: string; departmentId: string; code: string; roomType: string; occupied: boolean };
export type PreparationDefinitionRow = { hospitalId: string; definitionId: string; departmentId: string; code: string; kind: 'ROOM' | 'EQUIPMENT'; mandatory: boolean };
type CaseMemberRow = { memberId: string; staffId: string; duty: 'COORDINATOR' | 'PHYSICIAN' | 'NURSE'; required: boolean; acknowledgedAt: string | null; releasedAt: string | null };
type AssignmentRow = { assignmentId: string; teamId: string; assignedByStaffId: string; createdAt: string; releasedAt: string | null; members: CaseMemberRow[] };
type ReservationRow = { reservationId: string; roomId: string; reservedByStaffId: string; createdAt: string; releasedAt: string | null };
type PreparationRow = { preparationId: string; definitionId: string; assignedStaffId: string; result: 'PASS' | 'FAILED' | 'UNAVAILABLE' | null; recordedAt: string | null; reservationId: string | null; supersededAt: string | null };
type SpecialistRow = { requestId: string; specializationId: string; assignedStaffId: string | null; status: 'REQUESTED' | 'ASSIGNED' | 'ACCEPTED' | 'RESOLVED' | 'CANCELLED'; version: number };
type ArrivalRow = { observationId: string; observation: 'OBSERVED' | 'DISCREPANCY'; observedAt: string; staffId: string; declaredPhase: string; readyAtObservation: boolean };
type ReviewRow = { reviewId: string; handoverVersion: number; incomingVersion: number; reviewerStaffId: string; action: 'REVIEWED' | 'CLARIFICATION_REQUIRED' | 'DEFERRED'; reason: string | null; recordedAt: string };
/** One destination-specific incoming case, derived from ONE sender sharing grant (`grantId`). */
export type IncomingRow = {
  hospitalId: string;
  incomingId: string;
  grantId: string;
  departmentId: string;
  version: number;
  createdAt: string;
  acknowledgedAt: string | null;
  /** P16.08 (ETR:92): the receiving operator who acknowledged the offer (null when acknowledged by a test hook). */
  acknowledgedByStaffId: string | null;
  declinedAt: string | null;
  ready: boolean;
  assignments: AssignmentRow[];
  reservations: ReservationRow[];
  preparations: PreparationRow[];
  specialists: SpecialistRow[];
  arrivals: ArrivalRow[];
  reviews: ReviewRow[];
  alerts: Map<string, { receivedAt: string | null; acknowledgedAt: string | null }>;
  history: DispatchEventRow[];
  transfer: { transferId: string; patientId: string; encounterId: string; transferredAt: string; acceptedByStaffId: string } | null;
};
/** A crew pre-arrival or nearby declaration for one destination selection (read by the receiving alerts). */
export type PrearrivalReportRow = { reportId: string; missionId: string; destinationSelectionId: string; kind: 'PRE_ARRIVAL' | 'NEARBY'; recordedAt: string };

type Ctx = { readonly op: OperationId; readonly req: SyntheticRequest; readonly p: Record<string, string>; readonly b: Record<string, unknown>; readonly q: URLSearchParams; readonly hospitalId: string };
type Handler = (ctx: Ctx) => Reply;

// ---------------------------------------------------------------- request schema checks

const UUID = /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;
const CODE = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isCode = (v: unknown): v is string => typeof v === 'string' && CODE.test(v);
const isLabel = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 120 && /^(?!\s)(?!.*\p{Cc}).*\S$/u.test(v);
const isVersion = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 2147483647;
const onlyKeys = (b: Record<string, unknown>, keys: readonly string[]) => Object.keys(b).every((k) => keys.includes(k)) && keys.every((k) => k in b);

export function createEmergencyBackend(options: { readonly actor: EmActor; readonly zones?: Readonly<Record<string, string>> }) {
  let actor = options.actor;
  const zones: Record<string, string> = { [EM.h1]: 'Europe/Berlin', [EM.h2]: 'Asia/Tokyo', [EM.receiving]: 'Europe/Berlin', ...options.zones };
  const calls: SyntheticRequest[] = [];
  const unimplemented: OperationId[] = [];
  const faults: { match: (r: SyntheticRequest) => boolean; fault: (r: SyntheticRequest) => Reply | undefined; once: boolean }[] = [];
  const idem = new Map<string, { body: string; reply: Reply }>();
  let seq = 0;
  const id = (block: string) => `${PREFIX}${block}${String(++seq).padStart(12 - block.length, '0')}`;
  let clock = NOW;
  /** Every recorded fact gets its own instant, one second after the previous one. */
  const tick = () => new Date((clock += 1000)).toISOString();

  // ---------------------------------------------------------------- data
  const fleetTypes = new Map<string, FleetTypeRow>([
    [EM.typeAls, { hospitalId: EM.h1, typeId: EM.typeAls, code: 'ALS', label: 'Advanced life support (synthetic)', createdAt: '2027-01-01T08:00:00.000Z', retiredAt: null }],
    [EM.typeH2, { hospitalId: EM.h2, typeId: EM.typeH2, code: 'BLS', label: 'Basic life support (synthetic)', createdAt: '2027-01-01T08:00:00.000Z', retiredAt: null }],
  ]);
  const requirements = new Map<string, RequirementRow>([
    [EM.reqDefib, { typeId: EM.typeAls, requirementId: EM.reqDefib, code: 'DEFIB', label: 'Defibrillator', mandatory: true }],
    [EM.reqOxygen, { typeId: EM.typeAls, requirementId: EM.reqOxygen, code: 'OXYGEN', label: 'Oxygen supply', mandatory: true }],
    [EM.reqSplint, { typeId: EM.typeAls, requirementId: EM.reqSplint, code: 'SPLINT', label: 'Splint set', mandatory: false }],
  ]);
  const vehicle = (hospitalId: string, vehicleId: string, typeId: string, code: string, label: string): VehicleRow => ({
    hospitalId,
    vehicleId,
    typeId,
    code,
    label,
    createdAt: '2027-01-02T08:00:00.000Z',
    retiredAt: null,
    availability: 'OFF_DUTY',
    version: 1,
    currentShiftId: null,
    currentMissionId: null,
    events: [{ eventId: fixed(`e${vehicleId.slice(-4)}`), eventType: 'ambulance.fleet.vehicle_registered', occurredAt: '2027-01-02T08:00:00.000Z' }],
    lastRelease: null,
  });
  const vehicles = new Map<string, VehicleRow>([
    [EM.vehicle1, vehicle(EM.h1, EM.vehicle1, EM.typeAls, 'AMB-01', 'Synthetic unit one')],
    [EM.vehicle2, vehicle(EM.h1, EM.vehicle2, EM.typeAls, 'AMB-02', 'Synthetic unit two')],
    [EM.vehicleH2, vehicle(EM.h2, EM.vehicleH2, EM.typeH2, 'EAST-01', 'Synthetic east unit')],
  ]);
  const personnel = new Map<string, PersonnelRow>(
    (
      [
        [EM.driver1, 'DRV-01', true, false, ['AMBULANCE_DRIVER']],
        [EM.driver2, 'DRV-02', true, false, ['AMBULANCE_DRIVER']],
        [EM.clinician1, 'CLN-01', false, true, ['PARAMEDIC']],
        [EM.clinician2, 'CLN-02', false, true, ['EMERGENCY_NURSE']],
        [EM.clinician3, 'CLN-03', true, true, ['EMERGENCY_DOCTOR', 'AMBULANCE_DRIVER']],
        [EM.noDuty, 'STF-09', false, false, []],
      ] as const
    ).map(([staffId, staffCode, eligibleDriver, eligibleClinician, roles]) => [staffId, { hospitalId: EM.h1, staffId, staffCode, eligibleDriver, eligibleClinician, operationalRoles: [...roles] }]),
  );
  personnel.set(EM.staffH2, { hospitalId: EM.h2, staffId: EM.staffH2, staffCode: 'EST-01', eligibleDriver: true, eligibleClinician: true, operationalRoles: ['PARAMEDIC'] });
  const crews = new Map<string, CrewRow>();
  const memberships = new Map<string, MembershipRow>();
  const shifts = new Map<string, ShiftRow>();
  const inspections = new Map<string, InspectionRow>();
  // P16.07-B
  const missions = new Map<string, MissionRow>();
  const supportRequests = new Map<string, SupportRow>();
  /** Authorized synthetic patients per hospital (identifiers only). */
  const patients = new Map<string, string>([
    [EM.patient1, EM.h1],
    [EM.patientH2, EM.h2],
  ]);
  /** Mock rule: active receiving hospitals (destination contract). */
  const receivingHospitals = new Set<string>([EM.h1, EM.h2, EM.receiving]);
  // P16.07-C
  const cases = new Map<string, CaseRow>();
  /** missionId → link (a mission belongs to at most one case: mock rule). */
  const links = new Map<string, LinkRow>();
  const grants = new Map<string, GrantRow>();
  const messages = new Map<string, MessageRow>();
  /** Mock rule: staff the hospital authorizes as emergency classifiers (designation targets). */
  const classifiers = new Set<string>([EM.edoctor, EM.edoctor2, EM.clinician3]);
  // P16.07-D
  const prearrivals = new Map<string, PrearrivalReportRow>();

  // ---------------------------------------------------------------- envelopes
  const meta = () => ({ requestId: id('0000b') });
  const resource = (data: unknown): Reply => ({ status: 200, body: { data, meta: meta() } });
  const created = (rowId: string): Reply => resource({ id: rowId });
  const error = (status: number, code: string): Reply => ({ status, body: { error: { code, message: code }, meta: meta() } });
  const invalid = () => error(400, 'REQUEST_VALIDATION_FAILED');
  const notFound = () => error(404, 'RESOURCE_NOT_FOUND');
  const conflict = () => error(409, 'BUSINESS_STATE_CONFLICT');
  const stale = () => error(409, 'EXPECTED_VERSION_CONFLICT');

  function page<T>(rows: readonly T[], req: SyntheticRequest, op: string): Reply {
    const rawLimit = req.query.get('limit') ?? '20';
    if (!/^(?:0|-?[1-9]\d*)$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) return invalid();
    const limit = Number(rawLimit);
    const scopeQuery = new URLSearchParams([...req.query.entries()].filter(([k]) => k !== 'cursor' && k !== 'limit').sort());
    const scope = btoa(`${op}|${req.headers['X-Hospital-Id']}|${actor.name}|${scopeQuery.toString()}`).replace(/=+$/, '');
    let start = 0;
    const cursor = req.query.get('cursor');
    if (cursor !== null) {
      const m = /^e1\.(\d+)\.(.+)$/.exec(cursor);
      if (!m || m[2] !== scope) return error(400, 'CURSOR_INVALID');
      start = Number(m[1]);
    }
    const slice = rows.slice(start, start + limit);
    const hasMore = start + limit < rows.length;
    return { status: 200, body: { data: slice, meta: { ...meta(), pagination: { limit, hasMore, nextCursor: hasMore ? `e1.${start + limit}.${scope}` : null } } } };
  }

  // ---------------------------------------------------------------- derived facts (never stored twice)
  const holds = (hospitalId: string, code: string) => (actor.codes[hospitalId] ?? []).includes(code);
  const currentMembers = (crewId: string) => [...memberships.values()].filter((m) => m.crewId === crewId && m.endedAt === null);
  const openShiftOfCrew = (crewId: string) => [...shifts.values()].find((s) => s.crewId === crewId && s.closedAt === null) ?? null;
  const currentCrewOf = (staffId: string) => [...memberships.values()].find((m) => m.staffId === staffId && m.endedAt === null)?.crewId ?? null;
  const memberEligible = (m: MembershipRow) => {
    const staff = personnel.get(m.staffId);
    return !!staff && (m.duty === 'DRIVER' ? staff.eligibleDriver : staff.eligibleClinician);
  };
  /** Mock rule: an active crew with an eligible driver and an eligible clinician lead. */
  const crewEligible = (c: CrewRow) => {
    const members = currentMembers(c.crewId).filter(memberEligible);
    return c.retiredAt === null && members.some((m) => m.duty === 'DRIVER') && members.some((m) => m.duty === 'CLINICIAN' && m.lead);
  };
  const crewRow = (c: CrewRow) => ({ crewId: c.crewId, code: c.code, label: c.label, createdAt: c.createdAt, retiredAt: c.retiredAt, eligible: crewEligible(c) });
  const memberRow = (m: MembershipRow) => ({ ...m, staffCode: personnel.get(m.staffId)!.staffCode, eligible: memberEligible(m) });
  const personnelRow = (s: PersonnelRow) => {
    const crewId = currentCrewOf(s.staffId);
    return { staffId: s.staffId, staffCode: s.staffCode, eligibleDriver: s.eligibleDriver, eligibleClinician: s.eligibleClinician, operationalRoles: s.operationalRoles, currentCrewId: crewId, currentShiftId: crewId ? (openShiftOfCrew(crewId)?.shiftId ?? null) : null };
  };
  const vehicleRow = (v: VehicleRow) => ({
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
  });
  const shiftRow = (s: ShiftRow) => ({ shiftId: s.shiftId, vehicleId: s.vehicleId, crewId: s.crewId, openedAt: s.openedAt, closedAt: s.closedAt, timeZone: s.timeZone, vehicleVersion: vehicles.get(s.vehicleId)!.version });
  const requirementsOf = (typeId: string) => [...requirements.values()].filter((r) => r.typeId === typeId);
  const requirementRow = (r: RequirementRow) => ({ requirementId: r.requirementId, code: r.code, label: r.label, mandatory: r.mandatory });
  const setAvailability = (v: VehicleRow, availability: string, eventType = 'ambulance.vehicle.availability') => {
    v.availability = availability;
    v.version += 1;
    v.events.push({ eventId: id('0e'), eventType, occurredAt: tick() });
  };
  /** Mock rule: evidence counts when both attestations hold and every mandatory requirement passed. */
  const evidenceComplete = (i: InspectionRow, typeId: string) => i.cleaned && i.restocked && requirementsOf(typeId).every((r) => !r.mandatory || i.results[r.requirementId] === 'PASS');
  const latestInspection = (shiftId: string, kind: InspectionRow['kind'], after?: string) =>
    [...inspections.values()].filter((i) => i.shiftId === shiftId && i.kind === kind && (!after || i.recordedAt > after)).sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1))[0] ?? null;

  const inHospital = <T extends { hospitalId: string }>(row: T | undefined, hospitalId: string): T | null => (row && row.hospitalId === hospitalId ? row : null);
  /** The acting staff member is a CURRENT member of the shift's crew ("the caller's active shift"). */
  const actorOnCrew = (s: ShiftRow) => !!actor.staffId && currentMembers(s.crewId).some((m) => m.staffId === actor.staffId);
  /** P16.08: the acting staff member is the CURRENT clinician lead of the shift's crew ("udhëheqësi i turnit"). */
  const actorLeadsShift = (s: ShiftRow) => !!actor.staffId && currentMembers(s.crewId).some((m) => m.staffId === actor.staffId && m.duty === 'CLINICIAN' && m.lead);
  /** A crew is visible to a manager, or to an operator who is or was a member of it. */
  const crewVisible = (c: CrewRow) => holds(c.hospitalId, 'ambulance.crew.manage') || (!!actor.staffId && [...memberships.values()].some((m) => m.crewId === c.crewId && m.staffId === actor.staffId));

  function recovery(s: ShiftRow) {
    const v = vehicles.get(s.vehicleId)!;
    const release = v.lastRelease && v.lastRelease.shiftId === s.shiftId ? v.lastRelease : null;
    const recoveryRequired = v.currentShiftId === s.shiftId && v.availability === 'RECOVERY_REQUIRED';
    const insp = release ? latestInspection(s.shiftId, 'RECOVERY', release.releasedAt) : null;
    return {
      shiftId: s.shiftId,
      vehicleId: v.vehicleId,
      version: v.version,
      recoveryRequired,
      readyForConfirmation: recoveryRequired && !!insp && insp.vehicleVersion === v.version && evidenceComplete(insp, v.typeId),
      previousRecovery: release ? { missionId: release.missionId, disposition: release.disposition, releasedAt: release.releasedAt } : null,
      inspection: insp ? { inspectionId: insp.inspectionId, cleaned: insp.cleaned, restocked: insp.restocked, recordedAt: insp.recordedAt } : null,
    };
  }

  function checksValid(b: Record<string, unknown>, typeId: string): boolean {
    if (!onlyKeys(b, ['version', 'cleaned', 'restocked', 'checks']) || !isVersion(b.version) || typeof b.cleaned !== 'boolean' || typeof b.restocked !== 'boolean') return false;
    const checks = b.checks;
    if (!checks || typeof checks !== 'object' || Array.isArray(checks)) return false;
    const entries = Object.entries(checks as Record<string, unknown>);
    if (!entries.every(([k, v]) => isUuid(k) && (v === 'PASS' || v === 'FAILED' || v === 'MISSING'))) return false;
    // Mock rule: exactly one result for every requirement of the vehicle type.
    const ids = requirementsOf(typeId).map((r) => r.requirementId).sort();
    return JSON.stringify(entries.map(([k]) => k).sort()) === JSON.stringify(ids);
  }

  function recordInspection(kind: InspectionRow['kind'], s: ShiftRow, b: Record<string, unknown>): Reply {
    const v = vehicles.get(s.vehicleId)!;
    if (!checksValid(b, v.typeId)) return invalid();
    if (b.version !== v.version) return stale();
    const row: InspectionRow = {
      shiftId: s.shiftId,
      inspectionId: id('7a'),
      kind,
      cleaned: b.cleaned as boolean,
      restocked: b.restocked as boolean,
      vehicleVersion: v.version,
      recordedAt: tick(),
      results: { ...(b.checks as Record<string, 'PASS' | 'FAILED' | 'MISSING'>) },
    };
    inspections.set(row.inspectionId, row);
    return created(row.inspectionId);
  }

  // ---------------------------------------------------------------- P16.07-A handlers
  const ambulanceFleetHandlers: Partial<Record<OperationId, Handler>> = {
    // ---- fleet types and requirements
    listAmbulanceFleetTypes: ({ req, op, q, hospitalId }) => {
      const state = q.get('state') ?? 'ACTIVE';
      if (!['ACTIVE', 'RETIRED', 'ALL'].includes(state)) return invalid();
      const rows = [...fleetTypes.values()].filter((t) => t.hospitalId === hospitalId && (state === 'ALL' || (state === 'ACTIVE') === (t.retiredAt === null)));
      return page(rows.map((t) => ({ typeId: t.typeId, code: t.code, label: t.label, createdAt: t.createdAt, retiredAt: t.retiredAt })), req, op);
    },
    createAmbulanceFleetType: ({ b, hospitalId }) => {
      if (!onlyKeys(b, ['code', 'label']) || !isCode(b.code) || !isLabel(b.label)) return invalid();
      if ([...fleetTypes.values()].some((t) => t.hospitalId === hospitalId && t.code === b.code)) return conflict();
      const row: FleetTypeRow = { hospitalId, typeId: id('70'), code: b.code, label: b.label, createdAt: tick(), retiredAt: null };
      fleetTypes.set(row.typeId, row);
      return created(row.typeId);
    },
    createAmbulanceEquipmentRequirement: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['code', 'label', 'mandatory']) || !isCode(b.code) || !isLabel(b.label) || typeof b.mandatory !== 'boolean') return invalid();
      const type = inHospital(fleetTypes.get(p.typeId), hospitalId);
      if (!type) return notFound();
      if (type.retiredAt || requirementsOf(type.typeId).some((r) => r.code === b.code)) return conflict();
      const row: RequirementRow = { typeId: type.typeId, requirementId: id('71'), code: b.code, label: b.label, mandatory: b.mandatory };
      requirements.set(row.requirementId, row);
      return created(row.requirementId);
    },

    // ---- vehicles
    listAmbulanceVehicles: ({ req, op, q, hospitalId }) => {
      const state = q.get('state') ?? 'ACTIVE';
      const availability = q.get('availability');
      const typeId = q.get('typeId');
      if (!['ACTIVE', 'RETIRED', 'ALL'].includes(state) || (typeId !== null && !isUuid(typeId))) return invalid();
      if (availability !== null && !['OFF_DUTY', 'INSPECTION_REQUIRED', 'AVAILABLE', 'RESERVED', 'ON_MISSION', 'RECOVERY_REQUIRED', 'UNAVAILABLE', 'MAINTENANCE'].includes(availability)) return invalid();
      const rows = [...vehicles.values()].filter(
        (v) =>
          v.hospitalId === hospitalId &&
          (state === 'ALL' || (state === 'ACTIVE') === (v.retiredAt === null)) &&
          (!availability || v.availability === availability) &&
          (!typeId || v.typeId === typeId),
      );
      return page(rows.map(vehicleRow), req, op);
    },
    registerAmbulanceVehicle: ({ b, hospitalId }) => {
      if (!onlyKeys(b, ['code', 'label', 'typeId']) || !isCode(b.code) || !isLabel(b.label) || !isUuid(b.typeId)) return invalid();
      const type = inHospital(fleetTypes.get(b.typeId), hospitalId);
      if (!type) return notFound();
      if (type.retiredAt || [...vehicles.values()].some((v) => v.hospitalId === hospitalId && v.code === b.code)) return conflict();
      const at = tick();
      const row: VehicleRow = { ...vehicle(hospitalId, id('72'), type.typeId, b.code, b.label), createdAt: at, events: [] };
      row.events.push({ eventId: id('0e'), eventType: 'ambulance.fleet.vehicle_registered', occurredAt: at });
      vehicles.set(row.vehicleId, row);
      return created(row.vehicleId);
    },
    getAmbulanceVehicle: ({ p, hospitalId }) => {
      const v = inHospital(vehicles.get(p.vehicleId), hospitalId);
      return v ? resource(vehicleRow(v)) : notFound();
    },
    listAmbulanceVehicleHistory: ({ req, op, p, hospitalId }) => {
      const v = inHospital(vehicles.get(p.vehicleId), hospitalId);
      return v ? page([...v.events].reverse(), req, op) : notFound();
    },
    setAmbulanceMaintenanceState: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version', 'state']) || !isVersion(b.version) || (b.state !== 'MAINTENANCE' && b.state !== 'OFF_DUTY')) return invalid();
      const v = inHospital(vehicles.get(p.vehicleId), hospitalId);
      if (!v) return notFound();
      if (b.version !== v.version) return stale();
      // "Enter or leave vehicle maintenance while off duty."
      const from = b.state === 'MAINTENANCE' ? 'OFF_DUTY' : 'MAINTENANCE';
      if (v.retiredAt || v.availability !== from) return conflict();
      setAvailability(v, b.state);
      return created(v.vehicleId);
    },
    setAmbulanceOperationalRestriction: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version', 'state']) || !isVersion(b.version) || (b.state !== 'UNAVAILABLE' && b.state !== 'INSPECTION_REQUIRED')) return invalid();
      const v = inHospital(vehicles.get(p.vehicleId), hospitalId);
      if (!v) return notFound();
      if (b.version !== v.version) return stale();
      // Mock assumption: an active vehicle in service on a shift, not reserved or on a mission.
      // P16.08 (FCM:36 "pa rikuperim"): never during RECOVERY_REQUIRED (not in the allowed list → 409).
      if (v.retiredAt || !v.currentShiftId || !['AVAILABLE', 'INSPECTION_REQUIRED', 'UNAVAILABLE'].includes(v.availability) || v.availability === b.state) return conflict();
      setAvailability(v, b.state);
      return created(v.vehicleId);
    },
    retireAmbulanceVehicle: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version']) || !isVersion(b.version)) return invalid();
      const v = inHospital(vehicles.get(p.vehicleId), hospitalId);
      if (!v) return notFound();
      if (b.version !== v.version) return stale();
      // "Retire an off-duty ambulance while retaining its history."
      if (v.retiredAt || v.availability !== 'OFF_DUTY') return conflict();
      v.retiredAt = tick();
      v.version += 1;
      v.events.push({ eventId: id('0e'), eventType: 'ambulance.fleet.vehicle_retired', occurredAt: v.retiredAt });
      return created(v.vehicleId);
    },

    // ---- crews and personnel
    listAmbulanceCrews: ({ req, op, q, hospitalId }) => {
      const state = q.get('state') ?? 'ACTIVE';
      if (!['ACTIVE', 'RETIRED', 'ALL'].includes(state)) return invalid();
      const rows = [...crews.values()].filter((c) => c.hospitalId === hospitalId && crewVisible(c) && (state === 'ALL' || (state === 'ACTIVE') === (c.retiredAt === null)));
      return page(rows.map(crewRow), req, op);
    },
    registerAmbulanceCrew: ({ b, hospitalId }) => {
      if (!onlyKeys(b, ['code', 'label']) || !isCode(b.code) || !isLabel(b.label)) return invalid();
      if ([...crews.values()].some((c) => c.hospitalId === hospitalId && c.code === b.code)) return conflict();
      const row: CrewRow = { hospitalId, crewId: id('73'), code: b.code, label: b.label, createdAt: tick(), retiredAt: null };
      crews.set(row.crewId, row);
      return created(row.crewId);
    },
    listAmbulanceCrewMembers: ({ req, op, q, p, hospitalId }) => {
      const state = q.get('state') ?? 'CURRENT';
      if (!['CURRENT', 'HISTORY'].includes(state)) return invalid();
      const c = inHospital(crews.get(p.crewId), hospitalId);
      if (!c || !crewVisible(c)) return notFound();
      const rows = [...memberships.values()].filter((m) => m.crewId === c.crewId && (state === 'CURRENT' ? m.endedAt === null : m.endedAt !== null));
      return page(rows.map(memberRow), req, op);
    },
    changeAmbulanceCrewMembership: ({ b, p, hospitalId }) => {
      const assignDriver = b.action === 'ASSIGN' && b.duty === 'DRIVER' && b.lead === false && onlyKeys(b, ['action', 'staffId', 'duty', 'lead']);
      const assignClinician = b.action === 'ASSIGN' && b.duty === 'CLINICIAN' && typeof b.lead === 'boolean' && onlyKeys(b, ['action', 'staffId', 'duty', 'lead']);
      const remove = b.action === 'REMOVE' && onlyKeys(b, ['action', 'staffId']);
      if (!(assignDriver || assignClinician || remove) || !isUuid(b.staffId)) return invalid();
      const c = inHospital(crews.get(p.crewId), hospitalId);
      const staff = inHospital(personnel.get(b.staffId), hospitalId);
      if (!c || !staff) return notFound();
      // "Assign eligible personnel or end membership outside active shifts."
      if (c.retiredAt || openShiftOfCrew(c.crewId)) return conflict();
      if (remove) {
        const m = currentMembers(c.crewId).find((x) => x.staffId === staff.staffId);
        if (!m) return conflict();
        m.endedAt = tick();
        return created(m.membershipId);
      }
      const duty = b.duty as 'DRIVER' | 'CLINICIAN';
      const eligible = duty === 'DRIVER' ? staff.eligibleDriver : staff.eligibleClinician;
      if (!eligible || currentCrewOf(staff.staffId) !== null) return conflict();
      // Mock assumption: one current lead per crew.
      if (b.lead === true && currentMembers(c.crewId).some((m) => m.lead)) return conflict();
      const row: MembershipRow = { crewId: c.crewId, membershipId: id('74'), staffId: staff.staffId, duty, lead: b.lead as boolean, joinedAt: tick(), endedAt: null };
      memberships.set(row.membershipId, row);
      return created(row.membershipId);
    },
    retireAmbulanceCrew: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, [])) return invalid();
      const c = inHospital(crews.get(p.crewId), hospitalId);
      if (!c) return notFound();
      // "Retire a crew after ending its active responsibilities."
      if (c.retiredAt || openShiftOfCrew(c.crewId)) return conflict();
      const at = tick();
      c.retiredAt = at;
      for (const m of currentMembers(c.crewId)) m.endedAt = at;
      return created(c.crewId);
    },
    listEligibleAmbulancePersonnel: ({ req, op, q, hospitalId }) => {
      const duty = q.get('duty');
      if (duty !== null && duty !== 'DRIVER' && duty !== 'CLINICIAN') return invalid();
      const rows = [...personnel.values()].filter((s) => s.hospitalId === hospitalId && (duty === 'DRIVER' ? s.eligibleDriver : duty === 'CLINICIAN' ? s.eligibleClinician : s.eligibleDriver || s.eligibleClinician));
      return page(rows.map(personnelRow), req, op);
    },
    getOwnAmbulancePersonnel: ({ hospitalId }) => {
      const s = actor.staffId ? inHospital(personnel.get(actor.staffId), hospitalId) : null;
      return s ? resource(personnelRow(s)) : notFound();
    },

    // ---- shifts
    listAmbulanceShifts: ({ req, op, q, hospitalId }) => {
      const state = q.get('state') ?? 'CURRENT';
      const vehicleId = q.get('vehicleId');
      const crewId = q.get('crewId');
      if (!['CURRENT', 'CLOSED', 'ALL'].includes(state) || (vehicleId !== null && !isUuid(vehicleId)) || (crewId !== null && !isUuid(crewId))) return invalid();
      const rows = [...shifts.values()].filter(
        (s) => s.hospitalId === hospitalId && (state === 'ALL' || (state === 'CURRENT') === (s.closedAt === null)) && (!vehicleId || s.vehicleId === vehicleId) && (!crewId || s.crewId === crewId),
      );
      return page(rows.map(shiftRow), req, op);
    },
    activateAmbulanceShift: ({ b, hospitalId }) => {
      if (!onlyKeys(b, ['version', 'vehicleId', 'crewId']) || !isVersion(b.version) || !isUuid(b.vehicleId) || !isUuid(b.crewId)) return invalid();
      const v = inHospital(vehicles.get(b.vehicleId), hospitalId);
      const c = inHospital(crews.get(b.crewId), hospitalId);
      if (!v || !c) return notFound();
      if (b.version !== v.version) return stale();
      // "Create an active shift for an eligible crew and off-duty vehicle."
      if (v.retiredAt || v.availability !== 'OFF_DUTY' || !crewEligible(c) || openShiftOfCrew(c.crewId)) return conflict();
      const s: ShiftRow = { hospitalId, shiftId: id('75'), vehicleId: v.vehicleId, crewId: c.crewId, openedAt: tick(), closedAt: null, timeZone: zones[hospitalId] };
      shifts.set(s.shiftId, s);
      v.currentShiftId = s.shiftId;
      // An activated shift is NOT readiness: the vehicle waits for its inspection.
      setAvailability(v, 'INSPECTION_REQUIRED');
      return created(s.shiftId);
    },
    getAmbulanceShift: ({ p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      return s ? resource(shiftRow(s)) : notFound();
    },
    completeAmbulanceShift: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version']) || !isVersion(b.version)) return invalid();
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s) return notFound();
      const v = vehicles.get(s.vehicleId)!;
      if (b.version !== v.version) return stale();
      // "Close a shift free of mission and recovery obligations."
      if (s.closedAt || ['RESERVED', 'ON_MISSION', 'RECOVERY_REQUIRED'].includes(v.availability) || v.currentMissionId) return conflict();
      s.closedAt = tick();
      v.currentShiftId = null;
      setAvailability(v, 'OFF_DUTY');
      return created(s.shiftId);
    },

    // ---- readiness
    listAmbulanceReadinessChecklist: ({ req, op, p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      // "List equipment requirements for the caller's active shift."
      if (!s || s.closedAt || !actorOnCrew(s)) return notFound();
      return page(requirementsOf(vehicles.get(s.vehicleId)!.typeId).map(requirementRow), req, op);
    },
    listAmbulanceInspections: ({ req, op, p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s || !actorOnCrew(s)) return notFound();
      const rows = [...inspections.values()]
        .filter((i) => i.shiftId === s.shiftId)
        .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1))
        .map((i) => ({ shiftId: i.shiftId, inspectionId: i.inspectionId, cleaned: i.cleaned, restocked: i.restocked, vehicleVersion: i.vehicleVersion, recordedAt: i.recordedAt }));
      return page(rows, req, op);
    },
    recordAmbulanceInspection: ({ b, p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s || !actorOnCrew(s)) return notFound();
      const v = vehicles.get(s.vehicleId)!;
      if (s.closedAt || v.currentShiftId !== s.shiftId) return conflict();
      const reply = checksValid(b, v.typeId) ? (b.version !== v.version ? stale() : v.availability !== 'INSPECTION_REQUIRED' ? conflict() : null) : invalid();
      return reply ?? recordInspection('READINESS', s, b);
    },
    listAmbulanceInspectionItems: ({ req, op, p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      const i = inspections.get(p.inspectionId);
      if (!s || !actorOnCrew(s) || !i || i.shiftId !== s.shiftId) return notFound();
      const rows = requirementsOf(vehicles.get(s.vehicleId)!.typeId)
        .filter((r) => r.requirementId in i.results)
        .map((r) => ({ ...requirementRow(r), result: i.results[r.requirementId] }));
      return page(rows, req, op);
    },
    confirmAmbulanceReadiness: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version']) || !isVersion(b.version)) return invalid();
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s || !actorOnCrew(s)) return notFound();
      // P16.08 (FCM:44 "udhëheqës", FCM:57 "Udhëheqësi verifikon gatishmërinë"): only the clinician LEAD of the
      // shift's crew; another crew member holding the code is refused 403 (FCM:59), outside the crew 404.
      if (!actorLeadsShift(s)) return error(403, 'PERMISSION_DENIED');
      const v = vehicles.get(s.vehicleId)!;
      if (b.version !== v.version) return stale();
      // "Evaluate prerequisites for initial ambulance readiness": evidence recorded at the CURRENT
      // vehicle version, both attestations, every mandatory requirement PASS, an eligible crew.
      const latest = latestInspection(s.shiftId, 'READINESS');
      const ok = !s.closedAt && v.currentShiftId === s.shiftId && v.availability === 'INSPECTION_REQUIRED' && !!latest && latest.vehicleVersion === v.version && evidenceComplete(latest, v.typeId) && crewEligible(crews.get(s.crewId)!);
      if (!ok) return conflict();
      setAvailability(v, 'AVAILABLE', 'ambulance.vehicle.readiness_confirmed');
      return created(s.shiftId);
    },

    // ---- recovery
    getAmbulanceRecovery: ({ p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s || !actorOnCrew(s)) return notFound();
      return resource(recovery(s));
    },
    recordAmbulanceRecoveryInspection: ({ b, p, hospitalId }) => {
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s || !actorOnCrew(s)) return notFound();
      const v = vehicles.get(s.vehicleId)!;
      const reply = checksValid(b, v.typeId) ? (b.version !== v.version ? stale() : !recovery(s).recoveryRequired ? conflict() : null) : invalid();
      return reply ?? recordInspection('RECOVERY', s, b);
    },
    confirmAmbulanceRecovery: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version']) || !isVersion(b.version)) return invalid();
      const s = inHospital(shifts.get(p.shiftId), hospitalId);
      if (!s || !actorOnCrew(s)) return notFound();
      // P16.08 (ATH:44 "Udhëheqësi i turnit", ATH:100 AMB-TRANS-16 "E refuzon … nga shoferi"): shift lead only.
      if (!actorLeadsShift(s)) return error(403, 'PERMISSION_DENIED');
      const v = vehicles.get(s.vehicleId)!;
      if (b.version !== v.version) return stale();
      // "Return a vehicle to service through the native readiness assessment."
      if (!recovery(s).readyForConfirmation) return conflict();
      setAvailability(v, 'AVAILABLE');
      return created(s.shiftId);
    },
  };

  // ---------------------------------------------------------------- P16.07-B: vehicle transitions owned by the mission lifecycle
  /**
   * The mission handlers move the SAME vehicle and shift that P16.07-A
   * activated (these replace A's former `fleet.*` test hooks):
   *   AVAILABLE → RESERVED (create / reassign) → ON_MISSION (depart)
   *   → RECOVERY_REQUIRED (completion or no-transport; never directly AVAILABLE),
   *   RESERVED → AVAILABLE (decline / cancel / reassign away before departure).
   */
  const vehicleFlow = {
    reserve(v: VehicleRow, missionId: string) {
      v.currentMissionId = missionId;
      setAvailability(v, 'RESERVED');
    },
    depart(v: VehicleRow) {
      setAvailability(v, 'ON_MISSION');
    },
    freeReservation(v: VehicleRow) {
      v.currentMissionId = null;
      setAvailability(v, 'AVAILABLE');
    },
    release(v: VehicleRow, disposition: 'COMPLETED' | 'NO_TRANSPORT') {
      v.lastRelease = { shiftId: v.currentShiftId!, missionId: v.currentMissionId!, disposition, releasedAt: tick() };
      v.currentMissionId = null;
      setAvailability(v, 'RECOVERY_REQUIRED');
    },
  };

  // ---------------------------------------------------------------- P16.07-C: sharing grants owned by the mission destination
  const caseEvent = (c: CaseRow, eventType: string, resourceId: string) => c.history.push({ eventId: id('0d'), eventType, resourceId, occurredAt: tick() });
  /** Grants of a mission that have not ended. */
  const activeGrants = (missionId: string) => [...grants.values()].filter((g) => g.missionId === missionId && (g.status === 'OFFERED' || g.status === 'ACKNOWLEDGED'));
  /**
   * Mock rules (published grant statuses SUPERSEDED / TRANSFERRED): a
   * destination change ends the grant of the earlier destination
   * (SUPERSEDED); the receiving acceptance of the current destination ends
   * its grant as TRANSFERRED. Each change advances the grant version.
   */
  const sharingFlow = {
    end(g: GrantRow, status: GrantRow['status']) {
      g.status = status;
      g.endedAt = tick();
      g.version += 1;
      const c = cases.get(g.caseId);
      if (c && status === 'SUPERSEDED') caseEvent(c, 'emergency.sharing.superseded', g.grantId);
      // P16.08 (ETR:137): the receiving allocation of an ended (not transferred) grant is released by the server.
      if (status === 'SUPERSEDED' || status === 'REVOKED') releaseOnGrantEnd(g);
    },
    supersede(m: MissionRow) {
      for (const g of activeGrants(m.missionId)) sharingFlow.end(g, 'SUPERSEDED');
    },
    transfer(m: MissionRow) {
      for (const g of activeGrants(m.missionId)) if (g.destinationId === m.destination?.destinationSelectionId) sharingFlow.end(g, 'TRANSFERRED');
    },
  };

  // ---------------------------------------------------------------- P16.07-B: missions, transport, location, prehospital, sender handover
  /** ATH:50 (P16.08): a position is stale once its MEASUREMENT is more than 60 seconds old on the server clock. */
  const POSITION_STALE_MS = 60_000;
  /** ATH:52 (P16.08): an effective ETA is at most five minutes old and its arrival is still in the future (or now). */
  const ETA_STALE_MS = 300_000;
  /** ATH:50: a trajectory window `[from, to)` spans at most 24 hours. */
  const MAX_WINDOW_MS = 86_400_000;
  /** ATH:48: a measurement is stored from 24 hours before receipt up to two minutes after it. */
  const MEASURED_BEFORE_RECEIPT_MS = 86_400_000;
  const MEASURED_AFTER_RECEIPT_MS = 120_000;
  /** ATH:48: the assignment window opens two minutes before the assignment instant. */
  const ASSIGNMENT_WINDOW_LEAD_MS = 120_000;
  /** ATH:50: DESCENDING by `measured_at`, then `received_at`, then the UUID. */
  const trajectoryOrder = (a: ObservationRow, b: ObservationRow) =>
    Date.parse(b.measuredAt) - Date.parse(a.measuredAt) || Date.parse(b.receivedAt) - Date.parse(a.receivedAt) || (a.observationId < b.observationId ? 1 : a.observationId > b.observationId ? -1 : 0);
  const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;
  const isRequestInstant = (v: unknown): v is string => typeof v === 'string' && INSTANT.test(v) && !v.startsWith('0000-') && !v.endsWith('-00:00') && Number.isFinite(Date.parse(v));
  const iso = (v: string) => new Date(Date.parse(v)).toISOString();
  const isNum = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  const isAccuracy = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10000;
  const isAddress = (v: unknown) => typeof v === 'string' && v.length >= 1 && v.length <= 200 && /^(?!\s)(?!.*\p{Cc}).*\S$/u.test(v);
  const CLOSED = ['DECLINED', 'CANCELLED', 'NO_TRANSPORT', 'COMPLETED'];
  const DEPARTED = ['EN_ROUTE_TO_SCENE', 'AT_SCENE', 'PATIENT_ENCOUNTER', 'PICKED_UP', 'TRANSPORTING', 'AT_HOSPITAL', 'HANDOVER_PENDING'];
  const WITH_PATIENT = ['PATIENT_ENCOUNTER', 'PICKED_UP', 'TRANSPORTING', 'AT_HOSPITAL', 'HANDOVER_PENDING'];
  const forbidden = () => error(403, 'PERMISSION_DENIED');

  /** The actor's CURRENT membership row in the mission's assigned crew. */
  const crewRowOf = (m: MissionRow) => (m.assignment && actor.staffId ? (currentMembers(m.assignment.crewId).find((x) => x.staffId === actor.staffId) ?? null) : null);
  /** Mock rule: assigned readers see missions of their current crew; history readers see every mission of the hospital. */
  const missionVisible = (m: MissionRow) => holds(m.hospitalId, 'ambulance.history.read') || holds(m.hospitalId, 'ambulance.mission.assign') || crewRowOf(m) !== null;
  const missionIn = (missionId: string, hospitalId: string) => {
    const m = inHospital(missions.get(missionId), hospitalId);
    return m && missionVisible(m) ? m : null;
  };
  /** Mission command preamble: visible (404), crew context (403), expected version (409). */
  function crewCommand(ctx: Ctx, need: 'crew' | 'lead' | 'clinician', keys: readonly string[]): { m: MissionRow } | { reply: Reply } {
    if (!onlyKeys(ctx.b, keys) || ('version' in ctx.b && !isVersion(ctx.b.version))) return { reply: invalid() };
    const m = missionIn(ctx.p.missionId, ctx.hospitalId);
    if (!m) return { reply: notFound() };
    const row = crewRowOf(m);
    // Mock rule: crew acts need a current member; clinical acts a clinician. The clinician LEAD: acceptance /
    // decline (FCM:47) and, P16.08 (ATH:28, 30, 33, 38–42), pickup, destination, pre-arrival, handover
    // prepare / submit / clarify, completion and no-transport.
    if (!row || (need === 'lead' && !(row.duty === 'CLINICIAN' && row.lead)) || (need === 'clinician' && row.duty !== 'CLINICIAN')) return { reply: forbidden() };
    if ('version' in ctx.b && ctx.b.version !== m.version) return { reply: stale() };
    return { m };
  }
  function ownerCommand(ctx: Ctx, keys: readonly string[]): { m: MissionRow } | { reply: Reply } {
    if (!onlyKeys(ctx.b, keys) || !isVersion(ctx.b.version)) return { reply: invalid() };
    const m = inHospital(missions.get(ctx.p.missionId), ctx.hospitalId);
    if (!m) return { reply: notFound() };
    if (ctx.b.version !== m.version) return { reply: stale() };
    return { m };
  }
  const touch = (m: MissionRow) => {
    m.version += 1;
    m.updatedAt = tick();
  };
  const historyEvent = (m: MissionRow, eventType: string) => {
    const e = { eventId: id('0f'), eventType, occurredAt: tick() };
    m.history.push(e);
    if (m.assignment) vehicles.get(m.assignment.vehicleId)!.events.push({ ...e, eventId: id('0e') });
  };
  const transportEvent = (m: MissionRow, eventType: string) => m.transportEvents.push({ eventId: id('0f'), eventType, occurredAt: tick() });
  const missionRow = (m: MissionRow) => ({
    missionId: m.missionId,
    reference: m.reference,
    status: m.status,
    reason: m.reason,
    version: m.version,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    closedAt: m.closedAt,
    assignment: m.assignment ? { ...m.assignment } : null,
  });
  const openSupport = (m: MissionRow) => [...supportRequests.values()].filter((s) => s.missionId === m.missionId && s.withdrawnAt === null);
  // ATH:52: older than five minutes, or an arrival already in the past of the read instant → no longer effective.
  const etaStatus = (d: NonNullable<MissionRow['destination']>) =>
    !d.arrivalEstimate || !d.estimatedAt ? 'UNAVAILABLE' : clock - Date.parse(d.estimatedAt) > ETA_STALE_MS || Date.parse(d.arrivalEstimate) < clock ? 'STALE' : 'CURRENT';
  const transportRow = (m: MissionRow) => ({
    missionId: m.missionId,
    status: m.status,
    version: m.version,
    closedAt: m.closedAt,
    custody: m.custody,
    transferredAt: m.transferredAt,
    openSupportRequests: openSupport(m).length,
    allocation: m.assignment ? { vehicleId: m.assignment.vehicleId, shiftId: m.assignment.shiftId, assignedAt: m.assignment.assignedAt, endedAt: m.allocationEndedAt } : null,
    destination: m.destination
      ? {
          destinationSelectionId: m.destination.destinationSelectionId,
          receivingHospitalId: m.destination.receivingHospitalId,
          arrived: m.destination.arrived,
          etaStatus: etaStatus(m.destination),
          arrivalEstimate: m.destination.arrivalEstimate,
          estimateSource: m.destination.arrivalEstimate ? 'CREW_ESTIMATE' : null,
          estimatedAt: m.destination.estimatedAt,
          uncertaintySeconds: m.destination.uncertaintySeconds,
        }
      : null,
  });
  /** Effective position: the latest MEASUREMENT (not the latest receipt) not after the read instant (ATH:50). */
  const effectivePosition = (m: MissionRow) => {
    const latest = m.positions.filter((o) => Date.parse(o.measuredAt) <= clock).sort(trajectoryOrder)[0];
    return latest ? { ...latest, stale: clock - Date.parse(latest.measuredAt) > POSITION_STALE_MS } : null;
  };
  /** Shift whose vehicle the server evaluated AVAILABLE ("eligible shift and vehicle"): readiness is never implied. */
  const eligibleShift = (shiftId: unknown, hospitalId: string) => {
    const s = isUuid(shiftId) ? inHospital(shifts.get(shiftId), hospitalId) : null;
    if (!s) return { reply: notFound() } as const;
    const v = vehicles.get(s.vehicleId)!;
    if (s.closedAt || v.currentShiftId !== s.shiftId || v.availability !== 'AVAILABLE' || v.currentMissionId || !crewEligible(crews.get(s.crewId)!)) return { reply: conflict() } as const;
    return { s, v } as const;
  };
  /** A new ASSIGNED mission reserving the eligible shift's vehicle (standalone, P16.07-B, or dispatch-created, P16.07-C). */
  function newMission(hospitalId: string, reference: string, origin: MissionRow['origin'], e: { s: ShiftRow; v: VehicleRow }): MissionRow {
    const at = tick();
    const m: MissionRow = {
      hospitalId,
      missionId: id('76'),
      reference,
      origin,
      status: 'ASSIGNED',
      reason: null,
      version: 1,
      createdAt: at,
      updatedAt: at,
      closedAt: null,
      assignment: { assignmentId: id('78'), vehicleId: e.v.vehicleId, shiftId: e.s.shiftId, crewId: e.s.crewId, assignedAt: at },
      allocationEndedAt: null,
      history: [],
      transportEvents: [],
      scene: null,
      positions: [],
      encounter: null,
      custody: 'NONE',
      transferredAt: null,
      destination: null,
      evidence: [],
      handover: null,
    };
    missions.set(m.missionId, m);
    vehicleFlow.reserve(e.v, m.missionId);
    historyEvent(m, 'ambulance.mission.assigned');
    return m;
  }
  const endAllocation = (m: MissionRow) => {
    m.allocationEndedAt = tick();
  };
  const closeMission = (m: MissionRow, status: string, reason: string | null) => {
    m.status = status;
    m.reason = reason;
    m.closedAt = tick();
    endAllocation(m);
  };
  function recordEvidence(kind: EvidenceRow['kind'], ctx: Ctx): Reply {
    const r = crewCommand(ctx, 'clinician', ['version', 'occurredAt', 'supersedesId', 'retracted']);
    if ('reply' in r) return r.reply;
    const { m } = r;
    const b = ctx.b;
    if (!isRequestInstant(b.occurredAt) || !(b.supersedesId === null || isUuid(b.supersedesId)) || typeof b.retracted !== 'boolean') return invalid();
    // Mock rules: a retraction targets an earlier row; nothing occurs after it was recorded.
    if ((b.retracted && b.supersedesId === null) || Date.parse(b.occurredAt) > clock + 60_000) return invalid();
    if (!m.encounter || !WITH_PATIENT.includes(m.status)) return conflict();
    let superseded: EvidenceRow | null = null;
    if (b.supersedesId !== null) {
      superseded = m.evidence.find((e) => e.evidenceId === b.supersedesId) ?? null;
      // Only the effective, non-retracted row of the same kind can be corrected.
      if (!superseded || superseded.kind !== kind || !superseded.effective || superseded.retracted) return conflict();
    }
    const row: EvidenceRow = {
      evidenceId: id('77'),
      encounterId: m.encounter.encounterId,
      authorStaffId: actor.staffId!,
      kind,
      occurredAt: iso(b.occurredAt),
      recordedAt: tick(),
      supersedesId: superseded?.evidenceId ?? null,
      retracted: b.retracted,
      effective: true,
    };
    // Append-only: the earlier row stays, only its `effective` flag changes.
    if (superseded) superseded.effective = false;
    m.evidence.push(row);
    touch(m);
    return created(row.evidenceId);
  }

  const missionHandlers: Partial<Record<OperationId, Handler>> = {
    // ---- missions
    listAmbulanceMissions: ({ req, op, q, hospitalId }) => {
      const current = q.get('current');
      const status = q.get('status');
      if ((current !== null && current !== 'true' && current !== 'false') || (status !== null && ![...CLOSED, ...DEPARTED, 'ASSIGNED', 'ACCEPTED'].includes(status))) return invalid();
      const rows = [...missions.values()]
        .filter((m) => m.hospitalId === hospitalId && missionVisible(m) && (current === null || (current === 'true') === (m.closedAt === null)) && (!status || m.status === status))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.missionId < b.missionId ? 1 : -1));
      return page(rows.map(missionRow), req, op);
    },
    createAmbulanceMission: ({ b, hospitalId }) => {
      if (!onlyKeys(b, ['shiftId', 'reference']) || !isUuid(b.shiftId) || !isCode(b.reference)) return invalid();
      const e = eligibleShift(b.shiftId, hospitalId);
      if ('reply' in e) return e.reply!;
      // Mock assumption: a reference is unique among the open missions of the hospital.
      if ([...missions.values()].some((m) => m.hospitalId === hospitalId && m.closedAt === null && m.reference === b.reference)) return conflict();
      return created(newMission(hospitalId, b.reference, 'STANDALONE', e).missionId);
    },
    getAmbulanceMission: ({ p, hospitalId }) => {
      const m = missionIn(p.missionId, hospitalId);
      return m ? resource(missionRow(m)) : notFound();
    },
    acceptAmbulanceMission: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version']);
      if ('reply' in r) return r.reply;
      if (r.m.status !== 'ASSIGNED') return conflict();
      r.m.status = 'ACCEPTED';
      touch(r.m);
      historyEvent(r.m, 'ambulance.mission.accepted');
      return created(r.m.missionId);
    },
    declineAmbulanceMission: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version', 'reason']);
      if ('reply' in r) return r.reply;
      if (ctx.b.reason !== 'CREW_UNAVAILABLE' && ctx.b.reason !== 'RESOURCE_UNAVAILABLE') return invalid();
      if (r.m.status !== 'ASSIGNED') return conflict();
      closeMission(r.m, 'DECLINED', ctx.b.reason);
      touch(r.m);
      vehicleFlow.freeReservation(vehicles.get(r.m.assignment!.vehicleId)!);
      historyEvent(r.m, 'ambulance.mission.declined');
      return created(r.m.missionId);
    },
    reassignAmbulanceMission: (ctx) => {
      const r = ownerCommand(ctx, ['version', 'shiftId']);
      if ('reply' in r) return r.reply;
      if (!isUuid(ctx.b.shiftId)) return invalid();
      // "Replace the reservation of a standalone mission before acceptance."
      if (r.m.origin !== 'STANDALONE' || r.m.status !== 'ASSIGNED' || r.m.assignment!.shiftId === ctx.b.shiftId) return conflict();
      const e = eligibleShift(ctx.b.shiftId, ctx.hospitalId);
      if ('reply' in e) return e.reply!;
      vehicleFlow.freeReservation(vehicles.get(r.m.assignment!.vehicleId)!);
      vehicleFlow.reserve(e.v, r.m.missionId);
      r.m.assignment = { assignmentId: id('78'), vehicleId: e.v.vehicleId, shiftId: e.s.shiftId, crewId: e.s.crewId, assignedAt: tick() };
      touch(r.m);
      historyEvent(r.m, 'ambulance.mission.assigned');
      return created(r.m.missionId);
    },
    cancelAmbulanceMission: (ctx) => {
      const r = ownerCommand(ctx, ['version', 'reason']);
      if ('reply' in r) return r.reply;
      if (ctx.b.reason !== 'DISPATCH_WITHDRAWN' && ctx.b.reason !== 'RESOURCE_UNAVAILABLE') return invalid();
      // "Cancel an eligible standalone mission" — mock assumption: before departure.
      if (r.m.origin !== 'STANDALONE' || (r.m.status !== 'ASSIGNED' && r.m.status !== 'ACCEPTED')) return conflict();
      // P16.08 (FCM:50 → native `advance_mission('CANCELLED')`, which DSP:69 says protects unresolved support):
      // refused 409 while a support request is open; nothing is resolved implicitly.
      if (openSupport(r.m).length > 0) return conflict();
      closeMission(r.m, 'CANCELLED', ctx.b.reason);
      touch(r.m);
      vehicleFlow.freeReservation(vehicles.get(r.m.assignment!.vehicleId)!);
      historyEvent(r.m, 'ambulance.mission.cancelled');
      return created(r.m.missionId);
    },
    departOnAmbulanceMission: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version']);
      if ('reply' in r) return r.reply;
      if (r.m.status !== 'ACCEPTED') return conflict();
      r.m.status = 'EN_ROUTE_TO_SCENE';
      touch(r.m);
      vehicleFlow.depart(vehicles.get(r.m.assignment!.vehicleId)!);
      historyEvent(r.m, 'ambulance.mission.en_route_to_scene');
      return created(r.m.missionId);
    },

    // ---- scene and position
    getAmbulanceMissionScene: ({ p, hospitalId }) => {
      const m = missionIn(p.missionId, hospitalId);
      // "for the authorized active assignment"
      if (!m || m.closedAt) return notFound();
      return resource({ missionId: m.missionId, scene: m.scene ? { ...m.scene } : null });
    },
    recordAmbulanceMissionScene: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version', 'latitude', 'longitude', 'accuracyMeters', 'address', 'source']);
      if ('reply' in r) return r.reply;
      const b = ctx.b;
      const coords = b.latitude !== null || b.longitude !== null;
      // "Supply a coordinate pair or an address. Accuracy requires both coordinates."
      const okCoords = coords ? isNum(b.latitude, -90, 90) && isNum(b.longitude, -180, 180) : true;
      const okAccuracy = b.accuracyMeters === null || (coords && isAccuracy(b.accuracyMeters));
      const okAddress = b.address === null || isAddress(b.address);
      if (!okCoords || !okAccuracy || !okAddress || (!coords && b.address === null) || (b.source !== 'CREW_REPORT' && b.source !== 'CREW_CONFIRMED')) return invalid();
      if (r.m.status !== 'EN_ROUTE_TO_SCENE' && r.m.status !== 'AT_SCENE') return conflict();
      r.m.scene = {
        locationId: id('79'),
        latitude: b.latitude as number | null,
        longitude: b.longitude as number | null,
        accuracyMeters: b.accuracyMeters as number | null,
        address: b.address as string | null,
        source: b.source,
        recordedAt: tick(),
      };
      touch(r.m);
      return created(r.m.scene.locationId);
    },
    arriveAtAmbulanceMissionScene: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version']);
      if ('reply' in r) return r.reply;
      // Arrival is this explicit act; no position ever implies it.
      if (r.m.status !== 'EN_ROUTE_TO_SCENE') return conflict();
      r.m.status = 'AT_SCENE';
      touch(r.m);
      transportEvent(r.m, 'ambulance.mission.at_scene');
      return created(r.m.missionId);
    },
    getAmbulanceMissionPosition: ({ p, hospitalId }) => {
      const m = missionIn(p.missionId, hospitalId);
      if (!m || m.closedAt) return notFound();
      return resource({ missionId: m.missionId, position: effectivePosition(m) });
    },
    publishAmbulanceMissionPosition: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['latitude', 'longitude', 'accuracyMeters', 'measuredAt']);
      if ('reply' in r) return r.reply;
      const b = ctx.b;
      if (!isNum(b.latitude, -90, 90) || !isNum(b.longitude, -180, 180) || !isAccuracy(b.accuracyMeters) || !isRequestInstant(b.measuredAt)) return invalid();
      // ATH:48 (P16.08): stored from 24 hours before receipt up to two minutes after it, and after the opening of
      // the assignment window (two minutes before the assignment instant).
      const measured = Date.parse(b.measuredAt);
      const windowOpens = Date.parse(r.m.assignment!.assignedAt) - ASSIGNMENT_WINDOW_LEAD_MS;
      if (measured > clock + MEASURED_AFTER_RECEIPT_MS || measured < clock - MEASURED_BEFORE_RECEIPT_MS || measured <= windowOpens) return invalid();
      if (!DEPARTED.includes(r.m.status)) return conflict();
      const o: ObservationRow = {
        observationId: id('7b'),
        latitude: b.latitude as number,
        longitude: b.longitude as number,
        accuracyMeters: b.accuracyMeters as number,
        measuredAt: iso(b.measuredAt),
        receivedAt: tick(),
        source: 'CREW_DEVICE',
      };
      r.m.positions.push(o);
      // A position never changes status, arrival or custody.
      return created(o.observationId);
    },
    listAmbulanceMissionTrajectory: ({ req, op, p, q, hospitalId }) => {
      const from = q.get('from');
      const to = q.get('to');
      if (!isRequestInstant(from) || !isRequestInstant(to)) return invalid();
      const f = Date.parse(from);
      const t = Date.parse(to);
      if (t <= f || t - f > MAX_WINDOW_MS) return invalid();
      const m = missionIn(p.missionId, hospitalId);
      if (!m || m.closedAt) return notFound();
      // ATH:50 (P16.08): half-open `[from, to)`, DESCENDING by measured_at, received_at and UUID.
      const rows = m.positions.filter((o) => Date.parse(o.measuredAt) >= f && Date.parse(o.measuredAt) < t).sort(trajectoryOrder);
      return page(rows, req, op);
    },

    // ---- support requests
    requestAmbulanceMissionSupport: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version', 'kind']);
      if ('reply' in r) return r.reply;
      if (!['AMBULANCE', 'CLINICAL_PERSONNEL', 'EQUIPMENT', 'RECEIVING_COORDINATION'].includes(ctx.b.kind as string)) return invalid();
      // Mock rule: one open request per kind (so at most the published 4), on an accepted, open mission.
      if (r.m.closedAt || r.m.status === 'ASSIGNED' || openSupport(r.m).some((s) => s.kind === ctx.b.kind)) return conflict();
      const s: SupportRow = { hospitalId: r.m.hospitalId, supportRequestId: id('7c'), missionId: r.m.missionId, kind: ctx.b.kind as string, requesterStaffId: actor.staffId!, openedAt: tick(), withdrawnAt: null };
      supportRequests.set(s.supportRequestId, s);
      touch(r.m);
      transportEvent(r.m, 'ambulance.support.requested');
      return created(s.supportRequestId);
    },
    withdrawAmbulanceMissionSupport: ({ b, p, hospitalId }) => {
      if (!onlyKeys(b, ['version']) || !isVersion(b.version)) return invalid();
      const s = inHospital(supportRequests.get(p.supportRequestId), hospitalId);
      const m = s ? missionIn(s.missionId, hospitalId) : null;
      if (!s || !m) return notFound();
      const row = crewRowOf(m);
      // "under the native requester or crew lead authority"
      if (actor.staffId !== s.requesterStaffId && !(row && row.duty === 'CLINICIAN' && row.lead)) return forbidden();
      // Mock assumption: the expected version is the mission version.
      if (b.version !== m.version) return stale();
      if (s.withdrawnAt) return conflict();
      s.withdrawnAt = tick();
      touch(m);
      transportEvent(m, 'ambulance.support.withdrawn');
      return created(s.supportRequestId);
    },

    // ---- prehospital
    getAmbulancePrehospitalEncounter: (ctx) => {
      const m = missionIn(ctx.p.missionId, ctx.hospitalId);
      if (!m) return notFound();
      if (crewRowOf(m)?.duty !== 'CLINICIAN') return forbidden();
      return resource({ missionId: m.missionId, encounter: m.encounter ? { ...m.encounter } : null });
    },
    registerAmbulancePrehospitalEncounter: (ctx) => {
      const r = crewCommand(ctx, 'clinician', ['version', 'patientId']);
      if ('reply' in r) return r.reply;
      const pid = ctx.b.patientId;
      if (!(pid === null || isUuid(pid))) return invalid();
      if (pid !== null && patients.get(pid) !== ctx.hospitalId) return notFound();
      if (r.m.status !== 'AT_SCENE' || r.m.encounter) return conflict();
      // `null`: an explicitly unverified prehospital identity, registered under a new synthetic identifier.
      r.m.encounter = { encounterId: id('7d'), patientId: pid ?? id('7e'), recordedAt: tick() };
      r.m.custody = 'ASSOCIATED';
      r.m.status = 'PATIENT_ENCOUNTER';
      touch(r.m);
      transportEvent(r.m, 'ambulance.mission.patient_encounter');
      return created(r.m.encounter.encounterId);
    },
    pickUpAmbulancePatient: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version']);
      if ('reply' in r) return r.reply;
      if (r.m.status !== 'PATIENT_ENCOUNTER' || r.m.custody !== 'ASSOCIATED') return conflict();
      // Crew custody. NOT clinical responsibility transfer (that is the receiving acceptance).
      r.m.custody = 'IN_AMBULANCE_CUSTODY';
      r.m.status = 'PICKED_UP';
      touch(r.m);
      transportEvent(r.m, 'ambulance.mission.picked_up');
      return created(r.m.missionId);
    },
    listAmbulancePrehospitalEvidence: ({ req, op, p, hospitalId }) => {
      const m = missionIn(p.missionId, hospitalId);
      if (!m) return notFound();
      if (crewRowOf(m)?.duty !== 'CLINICIAN') return forbidden();
      return page(m.evidence.map((e) => ({ ...e })), req, op);
    },
    recordAmbulancePrehospitalAssessment: (ctx) => recordEvidence('ASSESSMENT', ctx),
    recordAmbulancePrehospitalIntervention: (ctx) => recordEvidence('INTERVENTION', ctx),
    endAmbulanceMissionWithoutTransport: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version']);
      if ('reply' in r) return r.reply;
      // "the native no-patient outcome": at the scene, nobody associated.
      if (r.m.status !== 'AT_SCENE' || r.m.custody !== 'NONE') return conflict();
      closeMission(r.m, 'NO_TRANSPORT', 'NO_PATIENT_ASSUMED');
      touch(r.m);
      vehicleFlow.release(vehicles.get(r.m.assignment!.vehicleId)!, 'NO_TRANSPORT');
      transportEvent(r.m, 'ambulance.mission.no_transport');
      return created(r.m.missionId);
    },

    // ---- transport
    getAmbulanceTransport: ({ p, hospitalId }) => {
      const m = missionIn(p.missionId, hospitalId);
      return m ? resource(transportRow(m)) : notFound();
    },
    startAmbulanceTransport: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version']);
      if ('reply' in r) return r.reply;
      if (r.m.status !== 'PICKED_UP' || r.m.custody !== 'IN_AMBULANCE_CUSTODY') return conflict();
      r.m.status = 'TRANSPORTING';
      touch(r.m);
      transportEvent(r.m, 'ambulance.mission.transporting');
      return created(r.m.missionId);
    },
    selectAmbulanceTransportDestination: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version', 'receivingHospitalId']);
      if ('reply' in r) return r.reply;
      if (!isUuid(ctx.b.receivingHospitalId)) return invalid();
      if (!['PATIENT_ENCOUNTER', 'PICKED_UP', 'TRANSPORTING'].includes(r.m.status) || r.m.destination?.arrived) return conflict();
      if (!receivingHospitals.has(ctx.b.receivingHospitalId)) return conflict();
      // P16.07-C: a destination change (diversion) ends the sharing grant of the earlier destination.
      sharingFlow.supersede(r.m);
      // A new selection supersedes the earlier one; its estimate does not carry over.
      r.m.destination = { destinationSelectionId: id('7f'), receivingHospitalId: ctx.b.receivingHospitalId, arrived: false, arrivalEstimate: null, estimatedAt: null, uncertaintySeconds: null };
      touch(r.m);
      transportEvent(r.m, 'ambulance.destination.selected');
      return created(r.m.destination.destinationSelectionId);
    },
    setAmbulanceTransportEstimate: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version', 'destinationSelectionId', 'arrivalEstimate', 'uncertaintySeconds']);
      if ('reply' in r) return r.reply;
      const b = ctx.b;
      if (!isUuid(b.destinationSelectionId) || !isRequestInstant(b.arrivalEstimate) || !(b.uncertaintySeconds === null || (Number.isInteger(b.uncertaintySeconds) && isNum(b.uncertaintySeconds, 0, 86400)))) return invalid();
      const d = r.m.destination;
      if (r.m.status !== 'TRANSPORTING' || !d || d.destinationSelectionId !== b.destinationSelectionId || d.arrived) return conflict();
      d.arrivalEstimate = iso(b.arrivalEstimate);
      d.uncertaintySeconds = b.uncertaintySeconds as number | null;
      d.estimatedAt = tick();
      touch(r.m);
      transportEvent(r.m, 'ambulance.transport.eta_updated');
      return created(d.destinationSelectionId);
    },
    submitAmbulanceTransportPrearrival: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version', 'destinationSelectionId', 'kind']);
      if ('reply' in r) return r.reply;
      if (!isUuid(ctx.b.destinationSelectionId) || (ctx.b.kind !== 'PRE_ARRIVAL' && ctx.b.kind !== 'NEARBY')) return invalid();
      const d = r.m.destination;
      if (r.m.status !== 'TRANSPORTING' || !d || d.destinationSelectionId !== ctx.b.destinationSelectionId || d.arrived) return conflict();
      // A declaration; NOT arrival.
      touch(r.m);
      transportEvent(r.m, ctx.b.kind === 'PRE_ARRIVAL' ? 'ambulance.transport.pre_arrival' : 'ambulance.transport.nearby');
      // P16.07-D: the receiving side reads it as an alert for this destination selection.
      const report: PrearrivalReportRow = { reportId: id('d1'), missionId: r.m.missionId, destinationSelectionId: d.destinationSelectionId, kind: ctx.b.kind, recordedAt: tick() };
      prearrivals.set(report.reportId, report);
      return created(d.destinationSelectionId);
    },
    arriveAtAmbulanceTransportDestination: (ctx) => {
      const r = crewCommand(ctx, 'crew', ['version', 'destinationSelectionId']);
      if ('reply' in r) return r.reply;
      if (!isUuid(ctx.b.destinationSelectionId)) return invalid();
      const d = r.m.destination;
      if (r.m.status !== 'TRANSPORTING' || !d || d.destinationSelectionId !== ctx.b.destinationSelectionId || d.arrived) return conflict();
      // Human-confirmed arrival. Not handover, not responsibility transfer.
      d.arrived = true;
      r.m.status = 'AT_HOSPITAL';
      touch(r.m);
      transportEvent(r.m, 'ambulance.mission.at_hospital');
      return created(d.destinationSelectionId);
    },

    // ---- sender handover
    getAmbulanceTransportHandover: (ctx) => {
      const m = missionIn(ctx.p.missionId, ctx.hospitalId);
      if (!m) return notFound();
      if (crewRowOf(m)?.duty !== 'CLINICIAN') return forbidden();
      const h = m.handover;
      return resource({
        missionId: m.missionId,
        handover: h
          ? {
              handoverId: h.handoverId,
              destinationSelectionId: h.destinationSelectionId,
              preparedAt: h.preparedAt,
              submittedAt: h.submittedAt,
              transferredAt: h.transferredAt,
              clarificationRequired: h.clarificationRequired,
              receivingRevision: h.receivingRevision ? { ...h.receivingRevision } : null,
            }
          : null,
      });
    },
    prepareAmbulanceTransportHandover: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version']);
      if ('reply' in r) return r.reply;
      // "for the confirmed arrival"; a prepared, unsubmitted record may be prepared again (it is superseded).
      if (r.m.status !== 'AT_HOSPITAL' || !r.m.destination?.arrived || r.m.handover?.submittedAt) return conflict();
      r.m.handover = {
        handoverId: id('80'),
        destinationSelectionId: r.m.destination.destinationSelectionId,
        preparedAt: tick(),
        submittedAt: null,
        transferredAt: null,
        clarificationRequired: false,
        receivingRevision: null,
        revisions: [],
      };
      touch(r.m);
      transportEvent(r.m, 'ambulance.handover.prepared');
      return created(r.m.handover.handoverId);
    },
    submitAmbulanceTransportHandover: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version', 'handoverId']);
      if ('reply' in r) return r.reply;
      if (!isUuid(ctx.b.handoverId)) return invalid();
      const h = r.m.handover;
      // Only the CURRENT prepared record for the CURRENT destination; a superseded one never.
      if (r.m.status !== 'AT_HOSPITAL' || !h || h.handoverId !== ctx.b.handoverId || h.submittedAt || h.destinationSelectionId !== r.m.destination?.destinationSelectionId) return conflict();
      h.submittedAt = tick();
      h.receivingRevision = { handoverVersion: 1, incomingVersion: 0 };
      h.revisions.push({ handoverVersion: 1, answer: null, recordedAt: h.submittedAt, revisionId: id('d0'), senderStaffId: actor.staffId! });
      r.m.status = 'HANDOVER_PENDING';
      touch(r.m);
      transportEvent(r.m, 'ambulance.handover.submitted');
      transportEvent(r.m, 'ambulance.mission.handover_pending');
      return created(h.handoverId);
    },
    clarifyAmbulanceTransportHandover: (ctx) => {
      if (!onlyKeys(ctx.b, ['handoverVersion', 'incomingVersion', 'answer']) || !isVersion(ctx.b.handoverVersion) || (ctx.b.handoverVersion as number) < 1 || !isVersion(ctx.b.incomingVersion)) return invalid();
      if (ctx.b.answer !== 'EVIDENCE_REVIEWED' && ctx.b.answer !== 'UNABLE_TO_CLARIFY') return invalid();
      const r = crewCommand(ctx, 'lead', ['handoverVersion', 'incomingVersion', 'answer']);
      if ('reply' in r) return r.reply;
      const h = r.m.handover;
      if (!h || !h.submittedAt || h.transferredAt || !h.receivingRevision) return conflict();
      if (h.receivingRevision.handoverVersion !== ctx.b.handoverVersion || h.receivingRevision.incomingVersion !== ctx.b.incomingVersion) return stale();
      if (!h.clarificationRequired) return conflict();
      const next = h.receivingRevision.handoverVersion + 1;
      h.receivingRevision = { handoverVersion: next, incomingVersion: h.receivingRevision.incomingVersion };
      h.clarificationRequired = false;
      h.revisions.push({ handoverVersion: next, answer: ctx.b.answer, recordedAt: tick(), revisionId: id('d0'), senderStaffId: actor.staffId! });
      touch(r.m);
      transportEvent(r.m, 'emergency.handover.clarified');
      return created(h.handoverId);
    },
    listAmbulanceTransportHandoverRevisions: ({ req, op, p, hospitalId }) => {
      const m = missionIn(p.missionId, hospitalId);
      if (!m) return notFound();
      if (crewRowOf(m)?.duty !== 'CLINICIAN') return forbidden();
      if (!m.handover) return notFound();
      return page(m.handover.revisions.map((x) => ({ handoverVersion: x.handoverVersion, answer: x.answer, recordedAt: x.recordedAt })), req, op);
    },
    completeAmbulanceTransport: (ctx) => {
      const r = crewCommand(ctx, 'lead', ['version']);
      if ('reply' in r) return r.reply;
      // "after committed responsibility transfer and closed obligations"
      if (r.m.status !== 'HANDOVER_PENDING' || r.m.custody !== 'TRANSFERRED' || !r.m.transferredAt || openSupport(r.m).length > 0) return conflict();
      closeMission(r.m, 'COMPLETED', null);
      touch(r.m);
      // Completion is NOT renewed availability: the vehicle needs recovery.
      vehicleFlow.release(vehicles.get(r.m.assignment!.vehicleId)!, 'COMPLETED');
      transportEvent(r.m, 'ambulance.mission.completed');
      return created(r.m.missionId);
    },

    // ---- history
    listAmbulanceMissionHistory: ({ req, op, p, hospitalId }) => {
      const m = inHospital(missions.get(p.missionId), hospitalId);
      return m ? page([...m.history].reverse(), req, op) : notFound();
    },
    listAmbulanceTransportEvents: ({ req, op, p, hospitalId }) => {
      const m = inHospital(missions.get(p.missionId), hospitalId);
      return m ? page([...m.transportEvents].reverse(), req, op) : notFound();
    },
  };

  /**
   * The receiving acts on B's SAME mission state (P16.07-D). The Emergency Team
   * handlers `reviewEmergencyReceivingHandover` (clarification request) and
   * `acceptEmergencyReceivingHandover` call these; nothing else changes the
   * sender's clarification state, custody or clinical responsibility.
   */
  const receivingFlow = {
    /** The receiving side asks the sender a clarification; the revision pair carries the incoming version it was asked at. */
    requestClarification(m: MissionRow, incomingVersion: number): void {
      const h = m.handover!;
      h.clarificationRequired = true;
      h.receivingRevision = { handoverVersion: h.receivingRevision!.handoverVersion, incomingVersion };
    },
    /** Acceptance of the exact current version: responsibility transfers ATOMICALLY with the grant (backend state). */
    accept(m: MissionRow): string {
      const h = m.handover!;
      h.transferredAt = tick();
      m.transferredAt = h.transferredAt;
      m.custody = 'TRANSFERRED';
      touch(m);
      transportEvent(m, 'emergency.responsibility.transferred');
      // P16.07-C: the grant of the accepted destination is TRANSFERRED (ended).
      sharingFlow.transfer(m);
      return h.transferredAt;
    },
  };
  /** The sharing grant of the mission's CURRENT destination that has not ended: the published receiving path. */
  const receivingPathOf = (m: MissionRow) => activeGrants(m.missionId).find((g) => g.destinationId === m.destination?.destinationSelectionId) ?? null;

  /**
   * Labelled MOCK stand-ins kept ONLY for missions WITHOUT a published
   * receiving path. The contract reaches the receiving acceptance only through
   * an incoming case, i.e. a sharing grant of a dispatch case for the current
   * destination; a standalone P16.07-B mission (or a linked mission whose
   * destination was never offered) has none (open question,
   * docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md). Both delegate to `receivingFlow`
   * (the same state transition as the real handlers) and REFUSE when a grant
   * exists: then the Emergency Team operations must be used.
   */
  const receiving = {
    requestClarification(missionId: string): void {
      const m = missions.get(missionId)!;
      const h = m.handover;
      if (!h || !h.submittedAt || h.transferredAt || !h.receivingRevision) throw new Error('MOCK: no submitted handover to clarify');
      if (receivingPathOf(m)) throw new Error('MOCK: this mission has a published receiving path; use reviewEmergencyReceivingHandover');
      receivingFlow.requestClarification(m, h.receivingRevision.incomingVersion + 1);
    },
    acceptHandover(missionId: string, handoverVersion: number): void {
      const m = missions.get(missionId)!;
      const h = m.handover;
      if (!h || !h.submittedAt || h.transferredAt || h.clarificationRequired || h.receivingRevision?.handoverVersion !== handoverVersion) throw new Error('MOCK: handover not acceptable at this version');
      if (receivingPathOf(m)) throw new Error('MOCK: this mission has a published receiving path; use acceptEmergencyReceivingHandover');
      receivingFlow.accept(m);
    },
  };

  // ---------------------------------------------------------------- P16.07-C: Emergency Dispatch
  /**
   * Mock rules of this section (the contract publishes only summaries; each
   * is listed in docs/p16-07/EMERGENCY_DISPATCH_LIFECYCLE.md § MOCK assumptions):
   *  - registration creates location revision 0 with source UNKNOWN (every linked
   *    mission row publishes a required `locationId`);
   *  - a command whose body carries the case version advances it; REPORTED becomes
   *    COORDINATING on the first coordination, assignment or link;
   *  - only the DESIGNATED classifier records the attestation (403 otherwise);
   *  - a linked mission is dispatch-governed (`origin: 'DISPATCH'`), so the
   *    standalone cancel / reassign of P16.07-B refuse it;
   *  - dispatch cancellation follows the native window (ASSIGNED / ACCEPTED),
   *    reassignment the native "before acceptance" (ASSIGNED);
   *  - the message `version` is the mission version; messages do not advance it;
   *  - closure needs every linked mission closed, no open support, no held
   *    allocation and no grant that has not ended. REPORT_WITHDRAWN → CANCELLED.
   */
  const OPEN_CASE = ['REPORTED', 'COORDINATING'];
  const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
  const DETAIL_SOURCES = ['REPORT', 'DISPATCH_VERIFICATION'];
  const isDescription = isAddress;
  /** Only published keys; every required key present. */
  const keysOk = (b: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) =>
    Object.keys(b).every((k) => required.includes(k) || optional.includes(k)) && required.every((k) => k in b);
  const createdNew = (rowId: string): Reply => ({ status: 201, body: { data: { id: rowId }, meta: meta() } });
  const parseLimit = (q: URLSearchParams): number | null => {
    const raw = q.get('limit') ?? '20';
    return /^(?:0|-?[1-9]\d*)$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 100 ? Number(raw) : null;
  };
  const caseIn = (caseId: string, hospitalId: string) => inHospital(cases.get(caseId), hospitalId);
  const isOpenCase = (c: CaseRow) => OPEN_CASE.includes(c.status);
  const touchCase = (c: CaseRow) => {
    c.version += 1;
    c.updatedAt = tick();
  };
  const coordinating = (c: CaseRow) => {
    if (c.status === 'REPORTED') c.status = 'COORDINATING';
  };
  const currentLocation = (c: CaseRow) => [...c.locations].sort((a, b) => b.revision - a.revision)[0];
  const caseRow = (c: CaseRow) => ({
    caseId: c.caseId,
    reference: c.reference,
    status: c.status,
    priority: c.priority,
    version: c.version,
    classifierStaffId: c.classifierStaffId,
    classification: c.classification ? { revision: c.classification.revision, attestation: c.classification.attestation, recordedAt: c.classification.recordedAt } : null,
    outcome: c.outcome,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    closedAt: c.closedAt,
  });
  /** The latest grant of the mission's CURRENT destination (any status), or none. */
  const currentGrant = (m: MissionRow) =>
    m.destination ? ([...grants.values()].filter((g) => g.missionId === m.missionId && g.destinationId === m.destination!.destinationSelectionId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0] ?? null) : null;
  const allocationHeld = (m: MissionRow) => !!m.assignment && m.allocationEndedAt === null;
  const linkedRow = (l: LinkRow) => {
    const m = missions.get(l.missionId)!;
    return {
      missionId: m.missionId,
      version: m.version,
      status: m.status,
      linkedAt: l.linkedAt,
      locationId: l.locationId,
      // Mock rule: an encounter with an authorized patient is VERIFIED, an explicitly unverified one TEMPORARY.
      patientIdentity: !m.encounter ? 'UNKNOWN' : patients.has(m.encounter.patientId) ? 'VERIFIED' : 'TEMPORARY',
      destinationId: m.destination?.destinationSelectionId ?? null,
      grantId: currentGrant(m)?.grantId ?? null,
      openSupport: openSupport(m).length,
      activeAllocation: allocationHeld(m) ? { vehicleId: m.assignment!.vehicleId, shiftId: m.assignment!.shiftId, crewId: m.assignment!.crewId } : null,
    };
  };
  /** The case (404) and a mission linked to THAT case (404). */
  function linkedIn(ctx: Ctx): { c: CaseRow; m: MissionRow; l: LinkRow } | { reply: Reply } {
    const c = caseIn(ctx.p.caseId, ctx.hospitalId);
    const l = links.get(ctx.p.missionId);
    const m = l && c && l.caseId === c.caseId ? inHospital(missions.get(l.missionId), ctx.hospitalId) : null;
    return c && l && m ? { c, m, l } : { reply: notFound() };
  }
  /** Mission-scoped dispatch command preamble: schema (400), linked (404), case version, mission version (409). */
  function bothVersions(ctx: Ctx, required: readonly string[], valid: (b: Record<string, unknown>) => boolean, optional: readonly string[] = []): { c: CaseRow; m: MissionRow; l: LinkRow } | { reply: Reply } {
    const b = ctx.b;
    if (!keysOk(b, ['caseVersion', 'missionVersion', ...required], optional) || !isVersion(b.caseVersion) || !isVersion(b.missionVersion) || !valid(b)) return { reply: invalid() };
    const r = linkedIn(ctx);
    if ('reply' in r) return r;
    if (b.caseVersion !== r.c.version || b.missionVersion !== r.m.version) return { reply: stale() };
    if (!isOpenCase(r.c)) return { reply: conflict() };
    return r;
  }
  /** Message sides: the CREW side is a current member of the assigned crew; the DISPATCH side reads the case. */
  const sideAllowed = (m: MissionRow, side: unknown, hospitalId: string) => (side === 'CREW' ? crewRowOf(m) !== null : side === 'DISPATCH' && holds(hospitalId, 'emergency.case.read'));
  /** Mock rule: the capability filter is a fleet type identifier. */
  const capabilityOk = (capabilityId: unknown, v: VehicleRow) => capabilityId === undefined || v.typeId === capabilityId;
  /** Linking hands the mission to dispatch and records the location revision it was linked with. */
  const link = (c: CaseRow, m: MissionRow): LinkRow => {
    const l: LinkRow = { caseId: c.caseId, missionId: m.missionId, linkedAt: tick(), locationId: currentLocation(c).locationId, previousAllocations: [] };
    links.set(m.missionId, l);
    m.origin = 'DISPATCH';
    return l;
  };

  const dispatchHandlers: Partial<Record<OperationId, Handler>> = {
    // ---- resources
    listEmergencyDispatchAmbulances: ({ q, hospitalId }) => {
      const limit = parseLimit(q);
      const capabilityId = q.get('capabilityId');
      if (limit === null || (capabilityId !== null && !isUuid(capabilityId))) return invalid();
      // "eligible ambulances and active shifts": exactly the shifts a mission could reserve now.
      const items = [...shifts.values()]
        .filter((s) => s.hospitalId === hospitalId && !('reply' in eligibleShift(s.shiftId, hospitalId)) && capabilityOk(capabilityId ?? undefined, vehicles.get(s.vehicleId)!))
        .slice(0, limit)
        .map((s) => ({ vehicleId: s.vehicleId, vehicleCode: vehicles.get(s.vehicleId)!.code, shiftId: s.shiftId, crewId: s.crewId }));
      return resource({ items });
    },

    // ---- cases
    listEmergencyDispatchCases: ({ req, op, q, hospitalId }) => {
      const state = q.get('state') ?? 'OPEN';
      if (state !== 'OPEN' && state !== 'ALL') return invalid();
      const rows = [...cases.values()]
        .filter((c) => c.hospitalId === hospitalId && (state === 'ALL' || isOpenCase(c)))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.caseId < b.caseId ? 1 : -1));
      return page(rows.map(caseRow), req, op);
    },
    registerEmergencyDispatchCase: ({ b, hospitalId }) => {
      if (!keysOk(b, ['reference'], ['priority', 'patientIdentity']) || !isCode(b.reference)) return invalid();
      if (('priority' in b && !PRIORITIES.includes(b.priority as string)) || ('patientIdentity' in b && b.patientIdentity !== 'UNKNOWN')) return invalid();
      // Mock assumption: a reference is unique among the open cases of the hospital.
      if ([...cases.values()].some((c) => c.hospitalId === hospitalId && isOpenCase(c) && c.reference === b.reference)) return conflict();
      const at = tick();
      const c: CaseRow = {
        hospitalId,
        caseId: id('90'),
        reference: b.reference,
        status: 'REPORTED',
        priority: (b.priority as string | undefined) ?? 'NORMAL',
        version: 1,
        classifierStaffId: null,
        classification: null,
        outcome: null,
        createdAt: at,
        updatedAt: at,
        closedAt: null,
        locations: [{ locationId: id('91'), revision: 0, source: 'UNKNOWN', latitude: null, longitude: null, accuracyMeters: null, description: null, recordedAt: at }],
        history: [],
      };
      cases.set(c.caseId, c);
      caseEvent(c, 'emergency.case.registered', c.caseId);
      return createdNew(c.caseId);
    },
    getEmergencyDispatchCase: ({ p, hospitalId }) => {
      const c = caseIn(p.caseId, hospitalId);
      return c ? resource(caseRow(c)) : notFound();
    },
    coordinateEmergencyDispatchCase: ({ b, p, hospitalId }) => {
      if (!keysOk(b, ['version', 'priority', 'classifierStaffId']) || !isVersion(b.version) || !PRIORITIES.includes(b.priority as string) || !(b.classifierStaffId === null || isUuid(b.classifierStaffId))) return invalid();
      const c = caseIn(p.caseId, hospitalId);
      if (!c) return notFound();
      if (b.version !== c.version) return stale();
      // "the authorized emergency classifier": mock set of authorized classifiers.
      if (!isOpenCase(c) || (b.classifierStaffId !== null && !classifiers.has(b.classifierStaffId))) return conflict();
      c.priority = b.priority as string;
      c.classifierStaffId = b.classifierStaffId as string | null;
      coordinating(c);
      touchCase(c);
      caseEvent(c, 'emergency.case.coordinated', c.caseId);
      return created(c.caseId);
    },
    recordEmergencyDispatchClassification: ({ b, p, hospitalId }) => {
      if (!keysOk(b, ['version', 'attestation']) || !isVersion(b.version) || (b.attestation !== 'UNKNOWN' && b.attestation !== 'HUMAN_ASSESSMENT_RECORDED')) return invalid();
      const c = caseIn(p.caseId, hospitalId);
      if (!c) return notFound();
      if (!c.classifierStaffId || !isOpenCase(c)) return conflict();
      // "by the designated emergency doctor": nobody else, whatever their codes.
      if (actor.staffId !== c.classifierStaffId) return forbidden();
      if (b.version !== c.version) return stale();
      c.classification = { revision: (c.classification?.revision ?? 0) + 1, attestation: b.attestation, recordedAt: tick(), authorStaffId: actor.staffId };
      touchCase(c);
      caseEvent(c, 'emergency.classification.recorded', c.caseId);
      return created(c.caseId);
    },
    closeEmergencyDispatchCase: ({ b, p, hospitalId }) => {
      if (!keysOk(b, ['version', 'outcome']) || !isVersion(b.version) || !['COORDINATION_FINISHED', 'REFERRED_EXTERNALLY', 'REPORT_WITHDRAWN'].includes(b.outcome as string)) return invalid();
      const c = caseIn(p.caseId, hospitalId);
      if (!c) return notFound();
      if (b.version !== c.version) return stale();
      // "after all mandatory obligations are resolved": transport completion alone never closes the case.
      const linked = [...links.values()].filter((l) => l.caseId === c.caseId).map((l) => missions.get(l.missionId)!);
      const open = linked.some((m) => m.closedAt === null || openSupport(m).length > 0 || allocationHeld(m) || activeGrants(m.missionId).length > 0);
      if (!isOpenCase(c) || open) return conflict();
      c.status = b.outcome === 'REPORT_WITHDRAWN' ? 'CANCELLED' : 'CLOSED';
      c.outcome = b.outcome as string;
      touchCase(c);
      c.closedAt = c.updatedAt;
      caseEvent(c, 'emergency.case.closed', c.caseId);
      return created(c.caseId);
    },
    listEmergencyDispatchHistory: ({ req, op, p, hospitalId }) => {
      const c = caseIn(p.caseId, hospitalId);
      return c ? page([...c.history].reverse(), req, op) : notFound();
    },

    // ---- incident locations
    listEmergencyDispatchLocations: ({ req, op, p, hospitalId }) => {
      const c = caseIn(p.caseId, hospitalId);
      return c ? page([...c.locations].sort((a, b) => b.revision - a.revision).map((l) => ({ ...l })), req, op) : notFound();
    },
    recordEmergencyDispatchLocation: ({ b, p, hospitalId }) => {
      const unknown = keysOk(b, ['version', 'source']) && b.source === 'UNKNOWN';
      const coords =
        keysOk(b, ['version', 'source', 'latitude', 'longitude'], ['accuracyMeters', 'description']) &&
        DETAIL_SOURCES.includes(b.source as string) &&
        isNum(b.latitude, -90, 90) &&
        isNum(b.longitude, -180, 180) &&
        (!('accuracyMeters' in b) || (Number.isInteger(b.accuracyMeters) && isNum(b.accuracyMeters, 1, 100000))) &&
        (!('description' in b) || isDescription(b.description));
      const described = keysOk(b, ['version', 'source', 'description']) && DETAIL_SOURCES.includes(b.source as string) && isDescription(b.description);
      if (!isVersion(b.version) || !(unknown || coords || described)) return invalid();
      const c = caseIn(p.caseId, hospitalId);
      if (!c) return notFound();
      if (b.version !== c.version) return stale();
      if (!isOpenCase(c)) return conflict();
      const row: LocationRow = {
        locationId: id('91'),
        revision: currentLocation(c).revision + 1,
        source: b.source as LocationRow['source'],
        latitude: coords ? (b.latitude as number) : null,
        longitude: coords ? (b.longitude as number) : null,
        accuracyMeters: coords && 'accuracyMeters' in b ? (b.accuracyMeters as number) : null,
        description: 'description' in b ? (b.description as string) : null,
        recordedAt: tick(),
      };
      c.locations.push(row);
      touchCase(c);
      caseEvent(c, 'emergency.location.recorded', row.locationId);
      return created(row.locationId);
    },

    // ---- missions
    listEmergencyDispatchMissions: ({ req, op, p, hospitalId }) => {
      const c = caseIn(p.caseId, hospitalId);
      if (!c) return notFound();
      const rows = [...links.values()].filter((l) => l.caseId === c.caseId).sort((a, b) => (a.linkedAt < b.linkedAt ? 1 : -1));
      return page(rows.map(linkedRow), req, op);
    },
    assignEmergencyDispatchMission: ({ b, p, hospitalId }) => {
      if (!keysOk(b, ['caseVersion', 'reference', 'shiftId'], ['capabilityId']) || !isVersion(b.caseVersion) || !isCode(b.reference) || !isUuid(b.shiftId) || ('capabilityId' in b && !isUuid(b.capabilityId))) return invalid();
      const c = caseIn(p.caseId, hospitalId);
      if (!c) return notFound();
      if (b.caseVersion !== c.version) return stale();
      if (!isOpenCase(c)) return conflict();
      // "reserve an eligible active shift": the SAME rule as P16.07-B (server-evaluated AVAILABLE, eligible crew).
      const e = eligibleShift(b.shiftId, hospitalId);
      if ('reply' in e) return e.reply!;
      if (!capabilityOk(b.capabilityId, e.v)) return conflict();
      if ([...missions.values()].some((m) => m.hospitalId === hospitalId && m.closedAt === null && m.reference === b.reference)) return conflict();
      const m = newMission(hospitalId, b.reference, 'DISPATCH', e);
      // Mock rule: the crew starts from the dispatch report of the current incident location (if it has one).
      const loc = currentLocation(c);
      if (loc.source !== 'UNKNOWN') {
        m.scene = { locationId: id('79'), latitude: loc.latitude, longitude: loc.longitude, accuracyMeters: loc.accuracyMeters !== null && loc.accuracyMeters <= 10000 ? loc.accuracyMeters : null, address: loc.description, source: 'DISPATCH_REPORT', recordedAt: tick() };
      }
      link(c, m);
      coordinating(c);
      touchCase(c);
      caseEvent(c, 'emergency.mission.assigned', m.missionId);
      return createdNew(m.missionId);
    },
    linkEmergencyDispatchMission: ({ b, p, hospitalId }) => {
      if (!keysOk(b, ['caseVersion', 'missionVersion', 'missionId']) || !isVersion(b.caseVersion) || !isVersion(b.missionVersion) || !isUuid(b.missionId)) return invalid();
      const c = caseIn(p.caseId, hospitalId);
      const m = inHospital(missions.get(b.missionId), hospitalId);
      if (!c || !m) return notFound();
      if (b.caseVersion !== c.version || b.missionVersion !== m.version) return stale();
      // "an authorized existing mission": open and not linked to any case.
      if (!isOpenCase(c) || m.closedAt !== null || links.has(m.missionId)) return conflict();
      link(c, m);
      coordinating(c);
      touchCase(c);
      caseEvent(c, 'emergency.mission.linked', m.missionId);
      return created(m.missionId);
    },
    getEmergencyDispatchMission: (ctx) => {
      const r = linkedIn(ctx);
      return 'reply' in r ? r.reply : resource(transportRow(r.m));
    },
    cancelEmergencyDispatchMission: (ctx) => {
      const r = bothVersions(ctx, ['reason'], (b) => b.reason === 'DISPATCH_WITHDRAWN' || b.reason === 'RESOURCE_UNAVAILABLE');
      if ('reply' in r) return r.reply;
      // "only while its native lifecycle permits cancellation": before departure (as P16.07-B).
      if (r.m.status !== 'ASSIGNED' && r.m.status !== 'ACCEPTED') return conflict();
      // P16.08 (DSP:69, DSP:107): the native lifecycle protects unresolved support → 409 while any is open.
      if (openSupport(r.m).length > 0) return conflict();
      closeMission(r.m, 'CANCELLED', ctx.b.reason as string);
      touch(r.m);
      vehicleFlow.freeReservation(vehicles.get(r.m.assignment!.vehicleId)!);
      historyEvent(r.m, 'ambulance.mission.cancelled');
      sharingFlow.supersede(r.m);
      touchCase(r.c);
      caseEvent(r.c, 'emergency.mission.cancelled', r.m.missionId);
      return created(r.m.missionId);
    },
    reassignEmergencyDispatchMission: (ctx) => {
      const r = bothVersions(ctx, ['shiftId'], (b) => isUuid(b.shiftId) && (!('capabilityId' in b) || isUuid(b.capabilityId)), ['capabilityId']);
      if ('reply' in r) return r.reply;
      // "an eligible mission": before acceptance (as P16.07-B), another shift.
      if (r.m.status !== 'ASSIGNED' || r.m.assignment!.shiftId === ctx.b.shiftId) return conflict();
      const e = eligibleShift(ctx.b.shiftId, ctx.hospitalId);
      if ('reply' in e) return e.reply!;
      if (!capabilityOk(ctx.b.capabilityId, e.v)) return conflict();
      const before = r.m.assignment!;
      vehicleFlow.freeReservation(vehicles.get(before.vehicleId)!);
      vehicleFlow.reserve(e.v, r.m.missionId);
      // "while preserving assignment history"
      r.l.previousAllocations.push({ vehicleId: before.vehicleId, shiftId: before.shiftId, crewId: before.crewId, endedAt: tick() });
      r.m.assignment = { assignmentId: id('78'), vehicleId: e.v.vehicleId, shiftId: e.s.shiftId, crewId: e.s.crewId, assignedAt: tick() };
      touch(r.m);
      historyEvent(r.m, 'ambulance.mission.assigned');
      touchCase(r.c);
      caseEvent(r.c, 'emergency.mission.reassigned', r.m.missionId);
      return created(r.m.missionId);
    },
    coordinateEmergencyDispatchSupport: (ctx) => {
      const r = bothVersions(ctx, ['kind', 'resolve'], (b) => ['AMBULANCE', 'CLINICAL_PERSONNEL', 'EQUIPMENT', 'RECEIVING_COORDINATION'].includes(b.kind as string) && typeof b.resolve === 'boolean');
      if ('reply' in r) return r.reply;
      if (r.m.closedAt !== null) return conflict();
      const open = openSupport(r.m).find((s) => s.kind === ctx.b.kind);
      if (ctx.b.resolve) {
        if (!open) return conflict();
        open.withdrawnAt = tick();
        touch(r.m);
        transportEvent(r.m, 'ambulance.support.withdrawn');
        touchCase(r.c);
        caseEvent(r.c, 'emergency.support.resolved', open.supportRequestId);
        return created(open.supportRequestId);
      }
      // Mock rule (as P16.07-B): one open request per kind, so at most the published 4.
      if (open) return conflict();
      const s: SupportRow = { hospitalId: r.m.hospitalId, supportRequestId: id('7c'), missionId: r.m.missionId, kind: ctx.b.kind as string, requesterStaffId: actor.staffId ?? `dispatch:${actor.name}`, openedAt: tick(), withdrawnAt: null };
      supportRequests.set(s.supportRequestId, s);
      touch(r.m);
      transportEvent(r.m, 'ambulance.support.requested');
      touchCase(r.c);
      caseEvent(r.c, 'emergency.support.requested', s.supportRequestId);
      return created(s.supportRequestId);
    },

    // ---- position and trajectory (the SAME observations the crew published, P16.07-B)
    getEmergencyDispatchPosition: (ctx) => {
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      // "of the authorized active mission"
      if (r.m.closedAt) return notFound();
      return resource({ missionId: r.m.missionId, position: effectivePosition(r.m) });
    },
    listEmergencyDispatchTrajectory: (ctx) => {
      const from = ctx.q.get('from');
      const to = ctx.q.get('to');
      if (!isRequestInstant(from) || !isRequestInstant(to)) return invalid();
      const f = Date.parse(from);
      const t = Date.parse(to);
      if (t <= f || t - f > MAX_WINDOW_MS) return invalid();
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      if (r.m.closedAt) return notFound();
      // ATH:50 (P16.08): half-open `[from, to)`, DESCENDING by measured_at, received_at and UUID.
      const rows = r.m.positions.filter((o) => Date.parse(o.measuredAt) >= f && Date.parse(o.measuredAt) < t).sort(trajectoryOrder);
      return page(rows, ctx.req, ctx.op);
    },

    // ---- destination sharing (sender side)
    getEmergencyDispatchGrant: (ctx) => {
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      const g = currentGrant(r.m);
      return resource({
        caseId: r.c.caseId,
        missionId: r.m.missionId,
        destination: r.m.destination ? { destinationId: r.m.destination.destinationSelectionId, receivingHospitalId: r.m.destination.receivingHospitalId } : null,
        grant: g ? { grantId: g.grantId, status: g.status, scope: 'EMERGENCY_COORDINATION_V1', version: g.version, createdAt: g.createdAt, endedAt: g.endedAt } : null,
      });
    },
    offerEmergencyDispatchSharing: (ctx) => {
      const r = bothVersions(ctx, ['destinationId'], (b) => isUuid(b.destinationId));
      if ('reply' in r) return r.reply;
      const d = r.m.destination;
      // "for the current authorized destination": exactly the current selection, no grant that has not ended.
      if (r.m.closedAt !== null || !d || d.destinationSelectionId !== ctx.b.destinationId || activeGrants(r.m.missionId).length > 0) return conflict();
      const g: GrantRow = {
        hospitalId: r.m.hospitalId,
        grantId: id('92'),
        caseId: r.c.caseId,
        missionId: r.m.missionId,
        destinationId: d.destinationSelectionId,
        receivingHospitalId: d.receivingHospitalId,
        status: 'OFFERED',
        version: 1,
        createdAt: tick(),
        endedAt: null,
      };
      grants.set(g.grantId, g);
      touchCase(r.c);
      caseEvent(r.c, 'emergency.sharing.offered', g.grantId);
      return created(g.grantId);
    },
    revokeEmergencyDispatchSharing: (ctx) => {
      if (!keysOk(ctx.b, ['version']) || !isVersion(ctx.b.version)) return invalid();
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      const g = grants.get(ctx.p.grantId);
      if (!g || g.missionId !== r.m.missionId || g.caseId !== r.c.caseId) return notFound();
      // "the exact sender-side sharing grant": its current version, while it has not ended.
      if (ctx.b.version !== g.version) return stale();
      if (g.status !== 'OFFERED' && g.status !== 'ACKNOWLEDGED') return conflict();
      sharingFlow.end(g, 'REVOKED');
      caseEvent(r.c, 'emergency.sharing.revoked', g.grantId);
      return created(g.grantId);
    },

    // ---- structured messages (dispatcher ⇄ current crew)
    listEmergencyDispatchMessages: (ctx) => {
      const limit = parseLimit(ctx.q);
      const context = ctx.q.get('context');
      if (limit === null || (context !== 'DISPATCH' && context !== 'CREW')) return invalid();
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      if (!sideAllowed(r.m, context, ctx.hospitalId)) return forbidden();
      const items = [...messages.values()]
        .filter((x) => x.missionId === r.m.missionId && x.caseId === r.c.caseId && x.origin !== 'RECEIVING' && x.audience !== 'RECEIVING')
        .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1))
        .slice(0, limit)
        .map((x) => ({ messageId: x.messageId, origin: x.origin, audience: x.audience, kind: x.kind, recordedAt: x.recordedAt, acknowledgedAt: x.acknowledgedAt }));
      return resource({ items });
    },
    sendEmergencyDispatchMessage: (ctx) => {
      const b = ctx.b;
      if (!keysOk(b, ['version', 'context', 'kind']) || !isVersion(b.version) || (b.context !== 'DISPATCH' && b.context !== 'CREW') || !['CONTACT_REQUESTED', 'STATUS_REQUESTED', 'COORDINATION_UPDATE'].includes(b.kind as string)) return invalid();
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      if (!sideAllowed(r.m, b.context, ctx.hospitalId)) return forbidden();
      if (b.version !== r.m.version) return stale();
      if (r.m.closedAt !== null) return conflict();
      const origin = b.context as 'DISPATCH' | 'CREW';
      const x: MessageRow = { messageId: id('93'), caseId: r.c.caseId, missionId: r.m.missionId, origin, audience: origin === 'DISPATCH' ? 'CREW' : 'DISPATCH', kind: b.kind as string, recordedAt: tick(), acknowledgedAt: null };
      messages.set(x.messageId, x);
      caseEvent(r.c, 'emergency.message.sent', x.messageId);
      return created(x.messageId);
    },
    acknowledgeEmergencyDispatchMessage: (ctx) => {
      if (!keysOk(ctx.b, [])) return invalid();
      const r = linkedIn(ctx);
      if ('reply' in r) return r.reply;
      const x = messages.get(ctx.p.messageId);
      if (!x || x.missionId !== r.m.missionId || x.caseId !== r.c.caseId || x.origin === 'RECEIVING' || x.audience === 'RECEIVING') return notFound();
      // "as its authorized dispatch or crew audience"
      if (!sideAllowed(r.m, x.audience, ctx.hospitalId)) return forbidden();
      if (x.acknowledgedAt !== null) return conflict();
      x.acknowledgedAt = tick();
      caseEvent(r.c, 'emergency.message.acknowledged', x.messageId);
      return created(x.messageId);
    },
  };

  /**
   * MOCK stand-ins for the RECEIVING side of sharing (Emergency Team,
   * P16.07-D), on the same grant state. D's handlers for the receiving
   * operations (offers, acknowledgement) should read and change exactly these
   * rows; they are labelled test hooks, not an implementation of any
   * receiving operation.
   */
  const sharingReceiving = {
    /** Grants offered to a receiving hospital that have not ended: the source of D's incoming cases. */
    offersFor: (receivingHospitalId: string): GrantRow[] => [...grants.values()].filter((g) => g.receivingHospitalId === receivingHospitalId && (g.status === 'OFFERED' || g.status === 'ACKNOWLEDGED')),
    /** The receiving hospital acknowledges the exact offer: OFFERED → ACKNOWLEDGED, grant version advances. */
    acknowledge(g: GrantRow): void {
      g.status = 'ACKNOWLEDGED';
      g.version += 1;
      g.acknowledgedAt = tick();
    },
  };
  /** Test access to the same rows (C's scenarios); `respondToEmergencyReceivingOffer` uses `sharingReceiving` itself. */
  const sharing = {
    offersFor: (receivingHospitalId: string): readonly GrantRow[] => sharingReceiving.offersFor(receivingHospitalId).map((g) => ({ ...g })),
    acknowledge(grantId: string): void {
      const g = grants.get(grantId);
      if (!g || g.status !== 'OFFERED') throw new Error('MOCK: no offered grant to acknowledge');
      sharingReceiving.acknowledge(g);
    },
  };

  // ---------------------------------------------------------------- P16.07-D: Emergency Team (receiving side)
  /**
   * Mock rules of this section (the contract publishes summaries, schemas and
   * three operation descriptions; every other rule is an assumption listed in
   * docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md § MOCK assumptions):
   *  - an incoming case is derived from ONE sender sharing grant (C) offered to a
   *    receiving hospital that has a configured unit; its department is the unit
   *    department at that moment; `status` mirrors the grant (OFFERED / ACKNOWLEDGED,
   *    and ACKNOWLEDGED after the transfer);
   *  - a receiving professional is a synthetic staff row of the hospital; cases are
   *    visible to staff of the case department and to a specialist assigned on it;
   *  - the queue lists only current offers (grant not ended). P16.08 (ETR:137 ETC-TEAM-15): when the
   *    grant is superseded or revoked the server releases the team and room allocation (the released
   *    rows are retained) and every read, command, release and replay naming that case answers 404;
   *  - P16.08 (ETR:92): the linked mission context and the tracking read are published only to the
   *    operator who acknowledged the offer or to an assigned member who confirmed the assignment;
   *  - P16.08 (EHT:47): the active handover evidence read closes with the transfer (404);
   *  - every incoming-case command carries and advances the INCOMING version;
   *    specialist assignment / cancellation / response carry the REQUEST version;
   *  - team assignment takes the roster members with an active availability that are
   *    not on another current case; every REQUIRED roster member must be eligible;
   *  - readiness is evaluated here: current team with every required member
   *    acknowledged, a current room reservation, PASS evidence for every mandatory
   *    preparation (ROOM evidence against the CURRENT reservation) and, when the unit
   *    requires it, an ACCEPTED specialist; any team, room or preparation change
   *    clears it;
   *  - acceptance needs an effective REVIEWED review of the current handover
   *    version, no pending clarification, the latest arrival observation OBSERVED,
   *    an emergency doctor as caller, and the mission HANDOVER_PENDING; P16.08 (EHT:59,
   *    EHT:92): the caller is a current member of the current assignment (403 otherwise)
   *    who confirmed it (409 otherwise), and the latest REVIEWED review is the caller's own (409);
   *  - the transfer receipt is readable by the accepting staff member only;
   *  - P16.08 INT-22 (EHT:45, EHT:53, ETC-HAND-02/03/04/16): the handover queue, the active evidence, the
   *    stored revisions and reviews, and the review command belong to an ASSIGNED, CONFIRMED member of the
   *    current team assignment (queue: other cases are not listed; reads: 403; review: 403 for a non-member,
   *    409 while the member has not confirmed, as for the acceptance). After the transfer the stored history
   *    is the accepting doctor's own archive only (EHT:49 "mjeku që pranoi mund të lexojë historikun e vet",
   *    ETC-HAND-16); every other professional, members included, is refused (403). Which of 403 / 404 the
   *    server uses for these reads is not published (both are documented responses): a MOCK assumption.
   */
  const RECEIVING_ROOM_TYPES = ['INPATIENT', 'EXAMINATION', 'EMERGENCY_TREATMENT', 'LABORATORY', 'RADIOLOGY', 'ADMINISTRATIVE', 'STORAGE', 'OTHER'];
  const DUTIES = ['COORDINATOR', 'PHYSICIAN', 'NURSE'];
  const RECEIVING_MESSAGE_KINDS = ['CONTACT_REQUESTED', 'STATUS_REQUESTED', 'COORDINATION_UPDATE'];
  const REASONS = ['INFORMATION_INCOMPLETE', 'EVIDENCE_INCONSISTENT', 'RECIPIENT_UNAVAILABLE'];
  /** Mock rule: an availability declaration is short-lived: at most 12 hours ahead. */
  const AVAILABILITY_MAX_MS = 12 * 3_600_000;
  const departments = new Map<string, string>([
    [EM.deptEd, EM.receiving],
    [EM.deptOther, EM.receiving],
    [EM.deptH2, EM.h2],
  ]);
  const units = new Map<string, ReceivingUnitRow>([
    [EM.receiving, { hospitalId: EM.receiving, departmentId: EM.deptEd, roomType: 'EMERGENCY_TREATMENT', specialistRequired: false }],
    [EM.h2, { hospitalId: EM.h2, departmentId: EM.deptH2, roomType: null, specialistRequired: false }],
  ]);
  const receivingStaff = new Map<string, ReceivingStaffRow>(
    (
      [
        [EM.rdoctor, EM.receiving, EM.deptEd, true, false, []],
        [EM.rdoctor2, EM.receiving, EM.deptEd, true, false, []],
        [EM.rnurse, EM.receiving, EM.deptEd, false, true, []],
        [EM.rnurse2, EM.receiving, EM.deptEd, false, true, []],
        [EM.rcoord, EM.receiving, EM.deptEd, false, false, []],
        [EM.rspecialist, EM.receiving, EM.deptOther, false, false, [EM.specCardio]],
        [EM.rother, EM.receiving, EM.deptOther, true, false, []],
        [EM.rstaffH2, EM.h2, EM.deptH2, true, false, []],
      ] as const
    ).map(([staffId, hospitalId, departmentId, emergencyDoctor, emergencyNurse, specs]) => [staffId, { hospitalId, staffId, departmentId, emergencyDoctor, emergencyNurse, specializations: [...specs] }]),
  );
  type RosterEntry = { duty: 'COORDINATOR' | 'PHYSICIAN' | 'NURSE'; required: boolean };
  const roster = (teamId: string, code: string, members: [string, RosterEntry][]): [string, ReceivingTeamRow] => [teamId, { hospitalId: EM.receiving, teamId, departmentId: EM.deptEd, code, members: new Map(members) }];
  const receivingTeams = new Map<string, ReceivingTeamRow>([
    roster(EM.teamA, 'TEAM-A', [
      [EM.rdoctor, { duty: 'PHYSICIAN', required: true }],
      [EM.rnurse, { duty: 'NURSE', required: true }],
      [EM.rcoord, { duty: 'COORDINATOR', required: false }],
      // P16.08 INT-22: an OPTIONAL second physician (joins only with a declared availability), so that two
      // doctors can be assigned, confirmed members of one case (EHT:53 "Autori del nga stafi i caktuar dhe i konfirmuar").
      [EM.rdoctor2, { duty: 'PHYSICIAN', required: false }],
    ]),
    roster(EM.teamB, 'TEAM-B', [
      [EM.rdoctor2, { duty: 'PHYSICIAN', required: true }],
      [EM.rnurse2, { duty: 'NURSE', required: true }],
    ]),
  ]);
  const rooms = new Map<string, ReceivingRoomRow>(
    (
      [
        [EM.room1, EM.deptEd, 'TR-1', 'EMERGENCY_TREATMENT', false],
        [EM.room2, EM.deptEd, 'TR-2', 'EMERGENCY_TREATMENT', false],
        [EM.roomOccupied, EM.deptEd, 'TR-3', 'EMERGENCY_TREATMENT', true],
        [EM.roomExam, EM.deptEd, 'EX-1', 'EXAMINATION', false],
        [EM.roomOther, EM.deptOther, 'OT-1', 'EMERGENCY_TREATMENT', false],
      ] as const
    ).map(([roomId, departmentId, code, roomType, occupied]) => [roomId, { hospitalId: EM.receiving, roomId, departmentId, code, roomType, occupied }]),
  );
  const preparationDefinitions = new Map<string, PreparationDefinitionRow>(
    (
      [
        [EM.prepRoom, 'ROOM-READY', 'ROOM', true],
        [EM.prepMonitor, 'MONITOR', 'EQUIPMENT', true],
        [EM.prepOptional, 'WARMER', 'EQUIPMENT', false],
      ] as const
    ).map(([definitionId, code, kind, mandatory]) => [definitionId, { hospitalId: EM.receiving, definitionId, departmentId: EM.deptEd, code, kind, mandatory }]),
  );
  const specializations = new Map<string, { hospitalId: string; specializationId: string; code: string }>([
    [EM.specCardio, { hospitalId: EM.receiving, specializationId: EM.specCardio, code: 'CARDIOLOGY' }],
    [EM.specTrauma, { hospitalId: EM.receiving, specializationId: EM.specTrauma, code: 'TRAUMA' }],
  ]);
  /** staffId → end of the short-lived availability declaration (UTC instant). */
  const availability = new Map<string, string>();
  const incoming = new Map<string, IncomingRow>();
  const incomingByGrant = new Map<string, string>();

  /** Derives incoming cases from the current offers (C's grants) of hospitals with a configured unit. */
  function syncIncoming() {
    for (const unit of units.values()) {
      for (const g of sharingReceiving.offersFor(unit.hospitalId)) {
        if (incomingByGrant.has(g.grantId)) continue;
        const i: IncomingRow = {
          hospitalId: g.receivingHospitalId,
          incomingId: id('d2'),
          grantId: g.grantId,
          departmentId: unit.departmentId,
          version: 0,
          createdAt: g.createdAt,
          acknowledgedAt: g.acknowledgedAt ?? null,
          acknowledgedByStaffId: null,
          declinedAt: null,
          ready: false,
          assignments: [],
          reservations: [],
          preparations: [],
          specialists: [],
          arrivals: [],
          reviews: [],
          alerts: new Map(),
          history: [{ eventId: id('d3'), eventType: 'emergency.incoming.offered', resourceId: g.grantId, occurredAt: g.createdAt }],
          transfer: null,
        };
        incoming.set(i.incomingId, i);
        incomingByGrant.set(g.grantId, i.incomingId);
      }
    }
  }
  const staffOf = (hospitalId: string) => (actor.staffId ? inHospital(receivingStaff.get(actor.staffId), hospitalId) : null);
  const grantOf = (i: IncomingRow) => grants.get(i.grantId)!;
  const missionOfIncoming = (i: IncomingRow) => missions.get(grantOf(i).missionId)!;
  const grantCurrent = (g: GrantRow) => g.status === 'OFFERED' || g.status === 'ACKNOWLEDGED';
  const incomingStatus = (i: IncomingRow) => (grantOf(i).status === 'OFFERED' ? 'OFFERED' : 'ACKNOWLEDGED');
  const currentAssignment = (i: IncomingRow) => i.assignments.find((a) => a.releasedAt === null) ?? null;
  const currentReservation = (i: IncomingRow) => i.reservations.find((r) => r.releasedAt === null) ?? null;
  const currentPreparation = (i: IncomingRow, definitionId: string) => i.preparations.find((p) => p.definitionId === definitionId && p.supersededAt === null) ?? null;
  const assignedSpecialist = (i: IncomingRow, staffId: string) => i.specialists.some((s) => s.assignedStaffId === staffId && s.status !== 'CANCELLED');
  const activeIncoming = () => [...incoming.values()].filter((i) => !i.declinedAt);
  const teamReserved = (teamId: string) => activeIncoming().some((i) => currentAssignment(i)?.teamId === teamId);
  const roomReserved = (roomId: string) => activeIncoming().some((i) => currentReservation(i)?.roomId === roomId);
  const onOtherCase = (staffId: string, self: IncomingRow) => activeIncoming().some((i) => i !== self && currentAssignment(i)?.members.some((x) => x.staffId === staffId && x.releasedAt === null));
  const isAvailable = (staffId: string) => {
    const until = availability.get(staffId);
    return !!until && Date.parse(until) > clock;
  };
  const eligibleRoom = (i: IncomingRow, r: ReceivingRoomRow) => {
    const unit = units.get(i.hospitalId);
    return r.departmentId === i.departmentId && (!unit || unit.roomType === null || unit.roomType === r.roomType);
  };
  const receivingEvent = (i: IncomingRow, eventType: string, resourceId: string) => i.history.push({ eventId: id('d3'), eventType, resourceId, occurredAt: tick() });
  /** An incoming-case command changes the case: its version advances and the minimized timeline records it. */
  const touchIncoming = (i: IncomingRow, eventType: string, resourceId: string) => {
    i.version += 1;
    receivingEvent(i, eventType, resourceId);
  };

  /** The case as the caller may see it (404 otherwise): hospital, not declined, the caller's department or an assigned specialist. */
  function incomingIn(ctx: Ctx): IncomingRow | null {
    syncIncoming();
    const i = isUuid(ctx.p.incomingId) ? inHospital(incoming.get(ctx.p.incomingId), ctx.hospitalId) : null;
    const s = staffOf(ctx.hospitalId);
    // P16.08 (ETR:137 ETC-TEAM-15): reads, release and replay are denied for a superseded grant, reads after revocation.
    if (!i || i.declinedAt || !s || grantEndedWithoutTransfer(i)) return null;
    return s.departmentId === i.departmentId || assignedSpecialist(i, s.staffId) ? i : null;
  }
  /** P16.08: the sender grant of this case was SUPERSEDED (diversion) or REVOKED. */
  function grantEndedWithoutTransfer(i: IncomingRow): boolean {
    const status = grantOf(i).status;
    return status === 'SUPERSEDED' || status === 'REVOKED';
  }
  /**
   * P16.08 (ETR:92): the linked mission context (and tracking) is published only to the operator who
   * acknowledged the offer or to an assigned member who confirmed the assignment.
   */
  function missionContextVisible(i: IncomingRow): boolean {
    const status = grantOf(i).status;
    if ((status !== 'ACKNOWLEDGED' && status !== 'TRANSFERRED') || !actor.staffId) return false;
    if (i.acknowledgedByStaffId === actor.staffId) return true;
    return !!currentAssignment(i)?.members.some((x) => x.staffId === actor.staffId && x.releasedAt === null && x.acknowledgedAt !== null);
  }
  /** The caller's current (not released) membership in the current team assignment, or null. */
  function ownMembership(i: IncomingRow): CaseMemberRow | null {
    if (!actor.staffId) return null;
    return currentAssignment(i)?.members.find((x) => x.staffId === actor.staffId && x.releasedAt === null) ?? null;
  }
  /** P16.08 INT-22 (EHT:45, EHT:53): an assigned member who confirmed the current assignment. */
  function confirmedMember(i: IncomingRow): boolean {
    const own = ownMembership(i);
    return !!own && own.acknowledgedAt !== null;
  }
  /**
   * P16.08 INT-22 (EHT:49, ETC-HAND-16): who reads the stored handover history (revisions, reviews).
   * Before the transfer: a confirmed member while the grant is current. After it: the accepting doctor only.
   */
  function handoverHistoryReader(i: IncomingRow): boolean {
    if (i.transfer) return i.transfer.acceptedByStaffId === actor.staffId;
    return grantCurrent(grantOf(i)) && confirmedMember(i);
  }
  /**
   * P16.08 (ETR:137 "E ruan rreshtat e alokimit të liruar"): when the sender grant is superseded or revoked
   * the server releases the team and room allocation of the case; the released rows are retained.
   */
  function releaseOnGrantEnd(g: GrantRow): void {
    const incomingId = incomingByGrant.get(g.grantId);
    const i = incomingId ? incoming.get(incomingId) : undefined;
    if (!i) return;
    const a = currentAssignment(i);
    const res = currentReservation(i);
    if (!a && !res) return;
    const at = tick();
    if (a) {
      a.releasedAt = at;
      for (const x of a.members) x.releasedAt ??= at;
    }
    if (res) res.releasedAt = at;
    i.ready = false;
    receivingEvent(i, 'emergency.resources.released', i.incomingId);
  }
  /** P16.08: team operations naming a case whose grant was superseded or revoked answer 404, replays included. */
  function endedIncomingPath(groups: Record<string, string>, hospitalId: string): boolean {
    const i = isUuid(groups.incomingId) ? inHospital(incoming.get(groups.incomingId), hospitalId) : null;
    return !!i && grantEndedWithoutTransfer(i);
  }
  /** Incoming-case command preamble: schema (400), visible (404), current offer (409), incoming version (409), acknowledged (409). */
  function caseCommand(
    ctx: Ctx,
    required: readonly string[],
    valid: (b: Record<string, unknown>) => boolean,
    options: { readonly optional?: readonly string[]; readonly acknowledged?: boolean; readonly current?: boolean } = {},
  ): { i: IncomingRow; g: GrantRow; m: MissionRow } | { reply: Reply } {
    if (!keysOk(ctx.b, ['version', ...required], options.optional ?? []) || !isVersion(ctx.b.version) || !valid(ctx.b)) return { reply: invalid() };
    const i = incomingIn(ctx);
    if (!i) return { reply: notFound() };
    const g = grantOf(i);
    if (options.current !== false && !grantCurrent(g)) return { reply: conflict() };
    if (ctx.b.version !== i.version) return { reply: stale() };
    if (options.acknowledged && g.status !== 'ACKNOWLEDGED') return { reply: conflict() };
    return { i, g, m: missionOfIncoming(i) };
  }
  const incomingRow = (i: IncomingRow) => ({ incomingId: i.incomingId, hospitalId: i.hospitalId, departmentId: i.departmentId, status: incomingStatus(i), version: i.version, createdAt: i.createdAt, acknowledgedAt: i.acknowledgedAt });
  const arrivalRow = (i: IncomingRow) => {
    const a = i.arrivals[i.arrivals.length - 1];
    return a ? { ...a } : null;
  };
  const incomingCase = (i: IncomingRow) => {
    const g = grantOf(i);
    const m = missions.get(g.missionId)!;
    // The linked mission context is published only to an acknowledged, current (or transferred) receiver, and
    // (P16.08, ETR:92) only to the acknowledging operator or an assigned, confirmed member.
    const authorized = missionContextVisible(i);
    return {
      ...incomingRow(i),
      mission: authorized
        ? { caseId: g.caseId, missionId: g.missionId, destinationId: g.destinationId, senderHospitalId: g.hospitalId, phase: m.status, version: m.version, sharingScope: 'EMERGENCY_COORDINATION_V1' }
        : null,
      teamAssignmentId: currentAssignment(i)?.assignmentId ?? null,
      roomReservationId: currentReservation(i)?.reservationId ?? null,
      ready: i.ready,
      latestArrival: arrivalRow(i),
    };
  };
  /** The submitted handover of the incoming destination (or none). */
  const handoverOf = (i: IncomingRow) => {
    const g = grantOf(i);
    const m = missions.get(g.missionId)!;
    const h = m.handover;
    return h && h.submittedAt && h.receivingRevision && h.destinationSelectionId === g.destinationId ? { m, h, g } : null;
  };
  const effectiveReview = (i: IncomingRow, handoverVersion: number) => [...i.reviews].reverse().find((r) => r.handoverVersion === handoverVersion) ?? null;
  const handoverIdentity = (i: IncomingRow, g: GrantRow, h: HandoverRow) => ({
    version: i.version,
    handoverVersion: h.receivingRevision!.handoverVersion,
    incomingId: i.incomingId,
    hospitalId: i.hospitalId,
    senderHospitalId: g.hospitalId,
    caseId: g.caseId,
    missionId: g.missionId,
    destinationId: g.destinationId,
    handoverId: h.handoverId,
    submittedAt: h.submittedAt!,
    clarificationRequired: h.clarificationRequired,
  });
  function readinessMet(i: IncomingRow): boolean {
    const a = currentAssignment(i);
    const r = currentReservation(i);
    if (!a || !r || a.members.some((x) => x.required && x.releasedAt === null && x.acknowledgedAt === null)) return false;
    for (const d of preparationDefinitions.values()) {
      if (d.departmentId !== i.departmentId || !d.mandatory) continue;
      const p = currentPreparation(i, d.definitionId);
      if (!p || p.result !== 'PASS' || (d.kind === 'ROOM' && p.reservationId !== r.reservationId)) return false;
    }
    return !units.get(i.hospitalId)?.specialistRequired || i.specialists.some((s) => s.status === 'ACCEPTED');
  }
  /** Current pre-arrival / nearby reports for the incoming destination: the latest one per kind. */
  const currentAlerts = (i: IncomingRow) => {
    const g = grantOf(i);
    return (['PRE_ARRIVAL', 'NEARBY'] as const)
      .map((kind) => [...prearrivals.values()].filter((r) => r.missionId === g.missionId && r.destinationSelectionId === g.destinationId && r.kind === kind).pop())
      .filter((r): r is PrearrivalReportRow => !!r);
  };
  const alertRow = (i: IncomingRow, r: PrearrivalReportRow) => {
    const s = i.alerts.get(r.reportId);
    return { reportId: r.reportId, kind: r.kind, recordedAt: r.recordedAt, receivedAt: s?.receivedAt ?? null, acknowledgedAt: s?.acknowledgedAt ?? null };
  };
  const specialistRow = (s: SpecialistRow) => ({ kind: 'SPECIALIST_REQUEST', resourceId: s.requestId, specializationId: s.specializationId, assignedStaffId: s.assignedStaffId, status: s.status, version: s.version });
  /** Specialist preamble: visible (404), the exact request (404), current offer (409), at its version (409). */
  function specialistCommand(ctx: Ctx, required: readonly string[], valid: (b: Record<string, unknown>) => boolean, current = true): { i: IncomingRow; r: SpecialistRow } | { reply: Reply } {
    if (!keysOk(ctx.b, ['version', ...required]) || !isVersion(ctx.b.version) || !valid(ctx.b)) return { reply: invalid() };
    const i = incomingIn(ctx);
    if (!i) return { reply: notFound() };
    const r = i.specialists.find((x) => x.requestId === ctx.p.requestId);
    if (!r) return { reply: notFound() };
    if (current && !grantCurrent(grantOf(i))) return { reply: conflict() };
    if (ctx.b.version !== r.version) return { reply: stale() };
    return { i, r };
  }

  const teamHandlers: Partial<Record<OperationId, Handler>> = {
    // ---- incoming queue and case
    listEmergencyReceivingCases: ({ req, op, hospitalId }) => {
      syncIncoming();
      const s = staffOf(hospitalId);
      const rows = s ? [...incoming.values()].filter((i) => i.hospitalId === hospitalId && i.departmentId === s.departmentId && !i.declinedAt && grantCurrent(grantOf(i))) : [];
      return page(rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.incomingId < b.incomingId ? -1 : 1)).map(incomingRow), req, op);
    },
    getEmergencyReceivingCase: (ctx) => {
      const i = incomingIn(ctx);
      return i ? resource(incomingCase(i)) : notFound();
    },
    respondToEmergencyReceivingOffer: (ctx) => {
      const r = caseCommand(ctx, ['decision'], (b) => b.decision === 'ACKNOWLEDGE' || b.decision === 'DECLINE');
      if ('reply' in r) return r.reply;
      if (ctx.b.decision === 'ACKNOWLEDGE') {
        if (r.g.status !== 'OFFERED') return conflict();
        sharingReceiving.acknowledge(r.g);
        r.i.acknowledgedAt = r.g.acknowledgedAt ?? null;
        r.i.acknowledgedByStaffId = actor.staffId ?? null;
        touchIncoming(r.i, 'emergency.incoming.acknowledged', r.i.incomingId);
        return created(r.i.incomingId);
      }
      // Mock rule: a receiver holding a team or a room releases it before declining.
      if (currentAssignment(r.i) || currentReservation(r.i)) return conflict();
      r.i.declinedAt = tick();
      touchIncoming(r.i, 'emergency.incoming.declined', r.i.incomingId);
      return created(r.i.incomingId);
    },
    listEmergencyReceivingHistory: (ctx) => {
      const i = incomingIn(ctx);
      return i ? page([...i.history], ctx.req, ctx.op) : notFound();
    },

    // ---- alerts, tracking, arrival
    listEmergencyReceivingAlerts: (ctx) => {
      const i = incomingIn(ctx);
      if (!i) return notFound();
      const g = grantOf(i);
      if (!grantCurrent(g)) return notFound();
      if (g.status !== 'ACKNOWLEDGED') return conflict();
      return resource({ items: currentAlerts(i).map((r) => alertRow(i, r)) });
    },
    processEmergencyReceivingAlert: (ctx) => {
      const r = caseCommand(ctx, ['action'], (b) => b.action === 'RECEIVE' || b.action === 'ACKNOWLEDGE', { acknowledged: true });
      if ('reply' in r) return r.reply;
      const report = currentAlerts(r.i).find((x) => x.reportId === ctx.p.reportId);
      if (!report) return notFound();
      const s = r.i.alerts.get(report.reportId) ?? { receivedAt: null, acknowledgedAt: null };
      if (ctx.b.action === 'RECEIVE') {
        if (s.receivedAt) return conflict();
        s.receivedAt = tick();
      } else {
        // A human acknowledgement follows the receipt; it is never implied by it.
        if (!s.receivedAt || s.acknowledgedAt) return conflict();
        s.acknowledgedAt = tick();
      }
      r.i.alerts.set(report.reportId, s);
      touchIncoming(r.i, ctx.b.action === 'RECEIVE' ? 'emergency.alert.received' : 'emergency.alert.acknowledged', report.reportId);
      return created(report.reportId);
    },
    getEmergencyReceivingTracking: (ctx) => {
      const i = incomingIn(ctx);
      if (!i) return notFound();
      const g = grantOf(i);
      const m = missionOfIncoming(i);
      const d = m.destination;
      if (!grantCurrent(g) || !d || d.destinationSelectionId !== g.destinationId) return notFound();
      if (g.status !== 'ACKNOWLEDGED') return conflict();
      // P16.08 (ETR:92): GPS and ETA only for the acknowledging operator or an assigned, confirmed member.
      if (!missionContextVisible(i)) return notFound();
      const p = effectivePosition(m);
      return resource({
        position: p ? { latitude: p.latitude, longitude: p.longitude, accuracyMeters: p.accuracyMeters, source: p.source, measuredAt: p.measuredAt, stale: p.stale } : null,
        eta: d.arrivalEstimate ? { estimatedArrival: d.arrivalEstimate, source: 'CREW_ESTIMATE', uncertaintySeconds: d.uncertaintySeconds } : null,
      });
    },
    observeEmergencyReceivingArrival: (ctx) => {
      const r = caseCommand(ctx, ['observation'], (b) => b.observation === 'OBSERVED' || b.observation === 'DISCREPANCY', { acknowledged: true });
      if ('reply' in r) return r.reply;
      // An attributable human observation. It changes no mission status, custody or responsibility.
      const a: ArrivalRow = { observationId: id('d4'), observation: ctx.b.observation as ArrivalRow['observation'], observedAt: tick(), staffId: actor.staffId!, declaredPhase: r.m.status, readyAtObservation: r.i.ready };
      r.i.arrivals.push(a);
      touchIncoming(r.i, a.observation === 'OBSERVED' ? 'emergency.arrival.observed' : 'emergency.arrival.discrepancy', a.observationId);
      return created(a.observationId);
    },

    // ---- team
    listEmergencyReceivingAssignments: (ctx) => {
      const i = incomingIn(ctx);
      return i ? page(i.assignments.map((a) => ({ assignmentId: a.assignmentId, teamId: a.teamId, assignedByStaffId: a.assignedByStaffId, createdAt: a.createdAt, releasedAt: a.releasedAt })), ctx.req, ctx.op) : notFound();
    },
    listEmergencyReceivingMembers: (ctx) => {
      const i = incomingIn(ctx);
      const a = i?.assignments.find((x) => x.assignmentId === ctx.p.assignmentId);
      return a ? page(a.members.map((x) => ({ ...x })), ctx.req, ctx.op) : notFound();
    },
    assignEmergencyReceivingTeam: (ctx) => {
      const r = caseCommand(ctx, ['teamId'], (b) => isUuid(b.teamId), { acknowledged: true });
      if ('reply' in r) return r.reply;
      const t = inHospital(receivingTeams.get(ctx.b.teamId as string), ctx.hospitalId);
      if (!t || t.departmentId !== r.i.departmentId) return notFound();
      const current = currentAssignment(r.i);
      if (current?.teamId === t.teamId || teamReserved(t.teamId)) return conflict();
      const roster = [...t.members.entries()];
      const eligible = roster.filter(([staffId]) => isAvailable(staffId) && !onOtherCase(staffId, r.i));
      if (eligible.length === 0 || roster.some(([staffId, m]) => m.required && !eligible.some(([s]) => s === staffId))) return conflict();
      const at = tick();
      if (current) {
        current.releasedAt = at;
        for (const x of current.members) x.releasedAt ??= at;
      }
      const a: AssignmentRow = {
        assignmentId: id('d5'),
        teamId: t.teamId,
        assignedByStaffId: actor.staffId!,
        createdAt: at,
        releasedAt: null,
        members: eligible.map(([staffId, m]) => ({ memberId: id('d6'), staffId, duty: m.duty, required: m.required, acknowledgedAt: null, releasedAt: null })),
      };
      r.i.assignments.push(a);
      r.i.ready = false;
      touchIncoming(r.i, current ? 'emergency.team.replaced' : 'emergency.team.assigned', a.assignmentId);
      return created(a.assignmentId);
    },
    acknowledgeEmergencyReceivingAssignment: (ctx) => {
      const r = caseCommand(ctx, [], () => true, { acknowledged: true });
      if ('reply' in r) return r.reply;
      const a = currentAssignment(r.i);
      if (!a) return conflict();
      // "the current individual assignment": only the member's own row.
      const own = a.members.find((x) => x.staffId === actor.staffId && x.releasedAt === null);
      if (!own) return forbidden();
      if (own.acknowledgedAt) return conflict();
      own.acknowledgedAt = tick();
      touchIncoming(r.i, 'emergency.team.acknowledged', own.memberId);
      return created(own.memberId);
    },
    listEmergencyReceivingPersonnel: ({ req, op, hospitalId }) => {
      const s = staffOf(hospitalId);
      const assigned = (staffId: string) => activeIncoming().some((i) => !!currentAssignment(i)?.members.some((m) => m.staffId === staffId && m.releasedAt === null));
      const rows = s
        ? [...receivingStaff.values()]
            .filter((x) => x.hospitalId === hospitalId && x.departmentId === s.departmentId && isAvailable(x.staffId))
            .sort((a, b) => (a.staffId < b.staffId ? -1 : 1))
            .map((x) => ({ staffId: x.staffId, availableUntil: availability.get(x.staffId)!, assigned: assigned(x.staffId), emergencyDoctor: x.emergencyDoctor, emergencyNurse: x.emergencyNurse }))
        : [];
      return page(rows, req, op);
    },
    declareEmergencyReceivingAvailability: ({ b, hospitalId }) => {
      if (!keysOk(b, ['availableUntil']) || !(b.availableUntil === null || isRequestInstant(b.availableUntil))) return invalid();
      const s = staffOf(hospitalId);
      // "for the current receiver": a receiving professional of this hospital.
      if (!s) return forbidden();
      if (b.availableUntil === null) {
        availability.delete(s.staffId);
        return created(s.staffId);
      }
      const until = Date.parse(b.availableUntil);
      if (until <= clock || until > clock + AVAILABILITY_MAX_MS) return conflict();
      availability.set(s.staffId, iso(b.availableUntil));
      return created(s.staffId);
    },

    // ---- resources, room, preparations, readiness, release
    listEmergencyReceivingResources: (ctx) => {
      const kind = ctx.q.get('kind');
      if (!['TEAM', 'ROOM', 'PREPARATION', 'SPECIALIZATION', 'SPECIALIST_REQUEST'].includes(kind ?? '')) return invalid();
      const i = incomingIn(ctx);
      if (!i) return notFound();
      let rows: unknown[] = [];
      if (kind === 'TEAM') rows = [...receivingTeams.values()].filter((t) => t.departmentId === i.departmentId).map((t) => ({ kind, resourceId: t.teamId, code: t.code, reserved: teamReserved(t.teamId) }));
      if (kind === 'ROOM') rows = [...rooms.values()].filter((x) => eligibleRoom(i, x)).map((x) => ({ kind, resourceId: x.roomId, code: x.code, reserved: roomReserved(x.roomId), occupied: x.occupied }));
      if (kind === 'PREPARATION')
        rows = [...preparationDefinitions.values()]
          .filter((d) => d.departmentId === i.departmentId)
          .map((d) => {
            const p = currentPreparation(i, d.definitionId);
            return { kind, resourceId: d.definitionId, code: d.code, preparationKind: d.kind, mandatory: d.mandatory, evidence: p ? { preparationId: p.preparationId, assignedStaffId: p.assignedStaffId, result: p.result, recordedAt: p.recordedAt } : null };
          });
      if (kind === 'SPECIALIZATION') rows = [...specializations.values()].filter((x) => x.hospitalId === i.hospitalId).map((x) => ({ kind, resourceId: x.specializationId, code: x.code }));
      if (kind === 'SPECIALIST_REQUEST') rows = i.specialists.map(specialistRow);
      return page(rows, ctx.req, ctx.op);
    },
    listEmergencyReceivingReservations: (ctx) => {
      const i = incomingIn(ctx);
      return i ? page(i.reservations.map((x) => ({ ...x })), ctx.req, ctx.op) : notFound();
    },
    reserveEmergencyReceivingRoom: (ctx) => {
      const r = caseCommand(ctx, ['roomId'], (b) => isUuid(b.roomId) && (b.replace === undefined || typeof b.replace === 'boolean'), { optional: ['replace'], acknowledged: true });
      if ('reply' in r) return r.reply;
      const replace = ctx.b.replace === true;
      // Published: "Replacement additionally requires emergency.team.assign."
      if (replace && !holds(ctx.hospitalId, 'emergency.team.assign')) return forbidden();
      const room = inHospital(rooms.get(ctx.b.roomId as string), ctx.hospitalId);
      if (!room || room.departmentId !== r.i.departmentId) return notFound();
      const current = currentReservation(r.i);
      // "an unoccupied eligible room or explicitly replace the current reservation": never an implicit substitution.
      if (!eligibleRoom(r.i, room) || room.occupied || roomReserved(room.roomId) || (current && !replace) || (!current && replace)) return conflict();
      const at = tick();
      if (current) current.releasedAt = at;
      // Published: "A room reservation never creates Care occupancy" (room.occupied is unchanged).
      const res: ReservationRow = { reservationId: id('d7'), roomId: room.roomId, reservedByStaffId: actor.staffId!, createdAt: at, releasedAt: null };
      r.i.reservations.push(res);
      r.i.ready = false;
      touchIncoming(r.i, current ? 'emergency.room.replaced' : 'emergency.room.reserved', res.reservationId);
      return created(res.reservationId);
    },
    assignEmergencyReceivingPreparation: (ctx) => {
      const r = caseCommand(ctx, ['definitionId', 'staffId'], (b) => isUuid(b.definitionId) && isUuid(b.staffId), { acknowledged: true });
      if ('reply' in r) return r.reply;
      const d = inHospital(preparationDefinitions.get(ctx.b.definitionId as string), ctx.hospitalId);
      if (!d || d.departmentId !== r.i.departmentId) return notFound();
      // "an eligible current team member"
      const a = currentAssignment(r.i);
      if (!a || !a.members.some((x) => x.staffId === ctx.b.staffId && x.releasedAt === null)) return conflict();
      const at = tick();
      const previous = currentPreparation(r.i, d.definitionId);
      if (previous) previous.supersededAt = at;
      const p: PreparationRow = { preparationId: id('d8'), definitionId: d.definitionId, assignedStaffId: ctx.b.staffId as string, result: null, recordedAt: null, reservationId: null, supersededAt: null };
      r.i.preparations.push(p);
      r.i.ready = false;
      touchIncoming(r.i, 'emergency.preparation.assigned', p.preparationId);
      return created(p.preparationId);
    },
    recordEmergencyReceivingPreparation: (ctx) => {
      const r = caseCommand(ctx, ['result'], (b) => ['PASS', 'FAILED', 'UNAVAILABLE'].includes(b.result as string), { acknowledged: true });
      if ('reply' in r) return r.reply;
      const p = r.i.preparations.find((x) => x.preparationId === ctx.p.preparationId);
      if (!p) return notFound();
      const d = preparationDefinitions.get(p.definitionId)!;
      // Published: the assigned caller also needs emergency.room.prepare or emergency.equipment.prepare for the stored kind.
      if (p.assignedStaffId !== actor.staffId || !holds(ctx.hospitalId, d.kind === 'ROOM' ? 'emergency.room.prepare' : 'emergency.equipment.prepare')) return forbidden();
      if (p.supersededAt || p.result !== null) return conflict();
      // "for the current preparation and reservation": ROOM evidence is bound to the current reservation.
      const res = currentReservation(r.i);
      if (d.kind === 'ROOM' && !res) return conflict();
      p.result = ctx.b.result as PreparationRow['result'];
      p.recordedAt = tick();
      p.reservationId = d.kind === 'ROOM' ? res!.reservationId : null;
      if (p.result !== 'PASS') r.i.ready = false;
      touchIncoming(r.i, 'emergency.preparation.recorded', p.preparationId);
      return created(p.preparationId);
    },
    confirmEmergencyReceivingReadiness: (ctx) => {
      const r = caseCommand(ctx, [], () => true, { acknowledged: true });
      if ('reply' in r) return r.reply;
      // Backend-evaluated against the CURRENT required staff and preparation evidence.
      if (r.i.ready || !readinessMet(r.i)) return conflict();
      r.i.ready = true;
      touchIncoming(r.i, 'emergency.readiness.confirmed', r.i.incomingId);
      return created(r.i.incomingId);
    },
    releaseEmergencyReceivingResources: (ctx) => {
      // Mock rule: held resources may also be released after the transfer; a superseded or revoked case is 404
      // (P16.08, ETR:137: the server already released its allocation).
      const r = caseCommand(ctx, ['resource'], (b) => ['ROOM', 'TEAM', 'BOTH'].includes(b.resource as string), { current: false });
      if ('reply' in r) return r.reply;
      const what = ctx.b.resource as 'ROOM' | 'TEAM' | 'BOTH';
      // Published: "Releasing a room additionally requires emergency.room.reserve."
      if (what !== 'TEAM' && !holds(ctx.hospitalId, 'emergency.room.reserve')) return forbidden();
      const a = currentAssignment(r.i);
      const res = currentReservation(r.i);
      if ((what === 'TEAM' && !a) || (what === 'ROOM' && !res) || (what === 'BOTH' && !a && !res)) return conflict();
      const at = tick();
      if (what !== 'ROOM' && a) {
        a.releasedAt = at;
        for (const x of a.members) x.releasedAt ??= at;
      }
      if (what !== 'TEAM' && res) res.releasedAt = at;
      r.i.ready = false;
      touchIncoming(r.i, 'emergency.resources.released', r.i.incomingId);
      return created(r.i.incomingId);
    },

    // ---- specialists
    requestEmergencyReceivingSpecialist: (ctx) => {
      const r = caseCommand(ctx, ['specializationId'], (b) => isUuid(b.specializationId), { acknowledged: true });
      if ('reply' in r) return r.reply;
      const s = specializations.get(ctx.b.specializationId as string);
      if (!s || s.hospitalId !== ctx.hospitalId) return notFound();
      if (r.i.specialists.some((x) => x.specializationId === s.specializationId && ['REQUESTED', 'ASSIGNED', 'ACCEPTED'].includes(x.status))) return conflict();
      const x: SpecialistRow = { requestId: id('d9'), specializationId: s.specializationId, assignedStaffId: null, status: 'REQUESTED', version: 1 };
      r.i.specialists.push(x);
      touchIncoming(r.i, 'emergency.specialist.requested', x.requestId);
      return created(x.requestId);
    },
    assignEmergencyReceivingSpecialist: (ctx) => {
      const r = specialistCommand(ctx, ['staffId'], (b) => isUuid(b.staffId));
      if ('reply' in r) return r.reply;
      const staff = inHospital(receivingStaff.get(ctx.b.staffId as string), ctx.hospitalId);
      if ((r.r.status !== 'REQUESTED' && r.r.status !== 'ASSIGNED') || !staff || !staff.specializations.includes(r.r.specializationId) || r.r.assignedStaffId === staff.staffId) return conflict();
      r.r.assignedStaffId = staff.staffId;
      r.r.status = 'ASSIGNED';
      r.r.version += 1;
      receivingEvent(r.i, 'emergency.specialist.assigned', r.r.requestId);
      return created(r.r.requestId);
    },
    cancelEmergencyReceivingSpecialist: (ctx) => {
      // Mock rule: like a release, a pending or active request may also be cancelled after the transfer
      // (a superseded or revoked case is 404, P16.08 ETR:137).
      const r = specialistCommand(ctx, [], () => true, false);
      if ('reply' in r) return r.reply;
      if (!['REQUESTED', 'ASSIGNED', 'ACCEPTED'].includes(r.r.status)) return conflict();
      r.r.status = 'CANCELLED';
      r.r.version += 1;
      r.i.ready = false;
      receivingEvent(r.i, 'emergency.specialist.cancelled', r.r.requestId);
      return created(r.r.requestId);
    },
    respondToEmergencyReceivingSpecialist: (ctx) => {
      const r = specialistCommand(ctx, ['status'], (b) => b.status === 'ACCEPTED' || b.status === 'RESOLVED');
      if ('reply' in r) return r.reply;
      // "the current PERSONAL specialist assignment"
      if (r.r.assignedStaffId !== actor.staffId) return forbidden();
      if (!((r.r.status === 'ASSIGNED' && ctx.b.status === 'ACCEPTED') || (r.r.status === 'ACCEPTED' && ctx.b.status === 'RESOLVED'))) return conflict();
      r.r.status = ctx.b.status as SpecialistRow['status'];
      r.r.version += 1;
      receivingEvent(r.i, ctx.b.status === 'ACCEPTED' ? 'emergency.specialist.accepted' : 'emergency.specialist.resolved', r.r.requestId);
      return created(r.r.requestId);
    },

    // ---- handover review and acceptance
    listEmergencyReceivingHandovers: ({ req, op, hospitalId }) => {
      syncIncoming();
      // P16.08 INT-22 (EHT:45 "anëtar të caktuar, të konfirmuar"): only cases where the caller CONFIRMED the assignment.
      const rows = [...incoming.values()]
        .filter((i) => i.hospitalId === hospitalId && !i.declinedAt && grantCurrent(grantOf(i)) && confirmedMember(i))
        .map((i) => ({ i, ho: handoverOf(i) }))
        .filter((x) => x.ho && !x.ho.h.transferredAt)
        .map((x) => handoverIdentity(x.i, x.ho!.g, x.ho!.h));
      return page(rows, req, op);
    },
    getEmergencyReceivingHandoverEvidence: (ctx) => {
      const i = incomingIn(ctx);
      const ho = i ? handoverOf(i) : null;
      // P16.08 (EHT:47 "Marrja e evidencës aktive mbyllet me transferimin"): no active evidence after the transfer;
      // the accepting doctor keeps the stored history (reviews, revisions) and the transfer receipt.
      if (!i || !ho || !grantCurrent(ho.g) || ho.h.transferredAt) return notFound();
      // P16.08 INT-22 (ETC-HAND-02/03 "staf i caktuar dhe i konfirmuar"): department staff alone do not read it.
      if (!confirmedMember(i)) return forbidden();
      return resource({
        ...handoverIdentity(i, ho.g, ho.h),
        effectiveReview: effectiveReview(i, ho.h.receivingRevision!.handoverVersion),
        // Minimal: kinds and times of the effective sender evidence, never its content.
        careEvidence: ho.m.evidence
          .filter((e) => e.effective && !e.retracted)
          .slice(0, 40)
          .map((e) => ({ kind: e.kind, occurredAt: e.occurredAt })),
        ready: i.ready,
        latestArrival: arrivalRow(i),
      });
    },
    listEmergencyReceivingHandoverReviews: (ctx) => {
      const i = incomingIn(ctx);
      if (!i) return notFound();
      // P16.08 INT-22 (ETC-HAND-05/16): confirmed members; after the transfer the accepting doctor's own archive.
      if (!handoverHistoryReader(i)) return forbidden();
      return page(i.reviews.map((x) => ({ ...x })), ctx.req, ctx.op);
    },
    listEmergencyReceivingHandoverRevisions: (ctx) => {
      const i = incomingIn(ctx);
      const ho = i ? handoverOf(i) : null;
      if (!i || !ho) return notFound();
      // P16.08 INT-22 (ETC-HAND-05/16): confirmed members; after the transfer the accepting doctor's own archive.
      if (!handoverHistoryReader(i)) return forbidden();
      return page(ho.h.revisions.map((x) => ({ handoverVersion: x.handoverVersion, answer: x.answer, recordedAt: x.recordedAt, revisionId: x.revisionId, senderStaffId: x.senderStaffId })), ctx.req, ctx.op);
    },
    reviewEmergencyReceivingHandover: (ctx) => {
      const b = ctx.b;
      const valid = (x: Record<string, unknown>) =>
        isVersion(x.handoverVersion) &&
        (x.handoverVersion as number) >= 1 &&
        (x.action === 'REVIEWED' ? x.reason === undefined || x.reason === null : (x.action === 'CLARIFICATION_REQUIRED' || x.action === 'DEFERRED') && REASONS.includes(x.reason as string));
      const r = caseCommand(ctx, ['handoverVersion', 'action'], valid, { optional: ['reason'], acknowledged: true });
      if ('reply' in r) return r.reply;
      // P16.08 INT-22 (EHT:53 "Autori del nga stafi i caktuar dhe i konfirmuar", ETC-HAND-04 "Anëtar i konfirmuar"):
      // a non-member is refused (403), an assigned member who has not confirmed the assignment too (409).
      const own = ownMembership(r.i);
      if (!own) return forbidden();
      if (own.acknowledgedAt === null) return conflict();
      const ho = handoverOf(r.i);
      if (!ho || ho.h.transferredAt) return conflict();
      // "for the effective handover version" only.
      if (b.handoverVersion !== ho.h.receivingRevision!.handoverVersion) return stale();
      if (ho.h.clarificationRequired) return conflict();
      const review: ReviewRow = {
        reviewId: id('da'),
        handoverVersion: ho.h.receivingRevision!.handoverVersion,
        incomingVersion: r.i.version,
        reviewerStaffId: actor.staffId!,
        action: b.action as ReviewRow['action'],
        reason: (b.reason as string | undefined) ?? null,
        recordedAt: tick(),
      };
      r.i.reviews.push(review);
      touchIncoming(r.i, review.action === 'REVIEWED' ? 'emergency.handover.reviewed' : review.action === 'DEFERRED' ? 'emergency.handover.deferred' : 'emergency.handover.clarification_requested', review.reviewId);
      // The clarification request reaches the sender's clarify flow (P16.07-B) with the incoming version it was asked at.
      if (review.action === 'CLARIFICATION_REQUIRED') receivingFlow.requestClarification(ho.m, r.i.version);
      return created(review.reviewId);
    },
    acceptEmergencyReceivingHandover: (ctx) => {
      const r = caseCommand(ctx, ['handoverVersion'], (x) => isVersion(x.handoverVersion) && (x.handoverVersion as number) >= 1, { acknowledged: true });
      if ('reply' in r) return r.reply;
      // Mock rule: the accepting caller is an emergency doctor of the receiving hospital.
      if (!staffOf(ctx.hospitalId)?.emergencyDoctor) return forbidden();
      // P16.08 (EHT:59, EHT:92 ETC-HAND-09 "anëtar i konfirmuar"): a current member of the current team assignment
      // (403 otherwise) who has confirmed that assignment (409 while unconfirmed).
      const own = currentAssignment(r.i)?.members.find((x) => x.staffId === actor.staffId && x.releasedAt === null) ?? null;
      if (!own) return forbidden();
      if (own.acknowledgedAt === null) return conflict();
      const ho = handoverOf(r.i);
      if (!ho || ho.h.transferredAt) return conflict();
      // The EXACT current version; a superseded or corrected one is never accepted.
      if (ctx.b.handoverVersion !== ho.h.receivingRevision!.handoverVersion) return stale();
      const review = effectiveReview(r.i, ho.h.receivingRevision!.handoverVersion);
      // P16.08 (EHT:59 "rishikimin më të fundit REVIEWED nga i njëjti mjek"): the latest review is REVIEWED by the caller.
      if (review?.action === 'REVIEWED' && review.reviewerStaffId !== actor.staffId) return conflict();
      if (ho.h.clarificationRequired || review?.action !== 'REVIEWED' || r.i.arrivals[r.i.arrivals.length - 1]?.observation !== 'OBSERVED' || ho.m.status !== 'HANDOVER_PENDING') return conflict();
      // Atomic: responsibility, custody, the grant and the receiving encounter in ONE step.
      const transferredAt = receivingFlow.accept(ho.m);
      r.i.transfer = { transferId: id('db'), patientId: id('dc'), encounterId: id('dd'), transferredAt, acceptedByStaffId: actor.staffId! };
      touchIncoming(r.i, 'emergency.responsibility.transferred', r.i.transfer.transferId);
      return created(r.i.transfer.transferId);
    },
    getEmergencyReceivingTransfer: (ctx) => {
      const i = incomingIn(ctx);
      if (!i || !i.transfer) return notFound();
      if (i.transfer.acceptedByStaffId !== actor.staffId) return forbidden();
      const x = i.transfer;
      return resource({ transferId: x.transferId, patientId: x.patientId, encounterId: x.encounterId, transferredAt: x.transferredAt });
    },

    // ---- structured messages (receiving ⇄ current crew)
    listEmergencyReceivingMessages: (ctx) => {
      const limit = parseLimit(ctx.q);
      const caseId = ctx.q.get('caseId');
      const missionId = ctx.q.get('missionId');
      if (limit === null || !isUuid(caseId) || !isUuid(missionId)) return invalid();
      const i = incomingIn(ctx);
      if (!i) return notFound();
      const g = grantOf(i);
      if ((g.status !== 'ACKNOWLEDGED' && g.status !== 'TRANSFERRED') || g.caseId !== caseId || g.missionId !== missionId) return notFound();
      const items = [...messages.values()]
        .filter((x) => x.incomingId === i.incomingId)
        .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1))
        .slice(0, limit)
        .map((x) => ({ messageId: x.messageId, kind: x.kind, origin: x.origin, audience: x.audience, recordedAt: x.recordedAt, acknowledgedAt: x.acknowledgedAt }));
      return resource({ items });
    },
    sendEmergencyReceivingMessage: (ctx) => {
      const b = ctx.b;
      if (!keysOk(b, ['caseId', 'missionId', 'missionVersion', 'kind']) || !isUuid(b.caseId) || !isUuid(b.missionId) || !isVersion(b.missionVersion) || !RECEIVING_MESSAGE_KINDS.includes(b.kind as string)) return invalid();
      const i = incomingIn(ctx);
      if (!i) return notFound();
      const g = grantOf(i);
      if (g.caseId !== b.caseId || g.missionId !== b.missionId) return notFound();
      if (g.status !== 'ACKNOWLEDGED') return conflict();
      const m = missionOfIncoming(i);
      if (b.missionVersion !== m.version) return stale();
      if (m.closedAt !== null) return conflict();
      const x: MessageRow = { messageId: id('de'), caseId: g.caseId, missionId: g.missionId, origin: 'RECEIVING', audience: 'CREW', kind: b.kind as string, recordedAt: tick(), acknowledgedAt: null, incomingId: i.incomingId };
      messages.set(x.messageId, x);
      receivingEvent(i, 'emergency.message.sent', x.messageId);
      return created(x.messageId);
    },
    acknowledgeEmergencyReceivingMessage: (ctx) => {
      if (!keysOk(ctx.b, [])) return invalid();
      const i = incomingIn(ctx);
      const x = messages.get(ctx.p.messageId);
      if (!i || !x || x.incomingId !== i.incomingId) return notFound();
      // "addressed to the receiving assignment"
      if (x.audience !== 'RECEIVING') return forbidden();
      if (x.acknowledgedAt !== null) return conflict();
      x.acknowledgedAt = tick();
      receivingEvent(i, 'emergency.message.acknowledged', x.messageId);
      return created(x.messageId);
    },

    // ---- unit administration
    configureEmergencyReceivingUnit: ({ b, hospitalId }) => {
      if (!keysOk(b, ['departmentId', 'roomType', 'specialistRequired']) || !isUuid(b.departmentId) || !(b.roomType === null || RECEIVING_ROOM_TYPES.includes(b.roomType as string)) || typeof b.specialistRequired !== 'boolean') return invalid();
      if (departments.get(b.departmentId) !== hospitalId) return notFound();
      units.set(hospitalId, { hospitalId, departmentId: b.departmentId, roomType: b.roomType as string | null, specialistRequired: b.specialistRequired });
      return created(b.departmentId);
    },
    configureEmergencyReceivingTeam: ({ b, hospitalId }) => {
      if (!keysOk(b, ['code']) || !isCode(b.code)) return invalid();
      const unit = units.get(hospitalId);
      if (!unit || [...receivingTeams.values()].some((t) => t.departmentId === unit.departmentId && t.code === b.code)) return conflict();
      const t: ReceivingTeamRow = { hospitalId, teamId: id('df'), departmentId: unit.departmentId, code: b.code, members: new Map() };
      receivingTeams.set(t.teamId, t);
      return created(t.teamId);
    },
    configureEmergencyReceivingTeamMember: ({ b, p, hospitalId }) => {
      const add = b.action === 'ADD' && keysOk(b, ['action', 'staffId', 'duty', 'required']) && isUuid(b.staffId) && DUTIES.includes(b.duty as string) && typeof b.required === 'boolean';
      const remove = b.action === 'REMOVE' && keysOk(b, ['action', 'staffId']) && isUuid(b.staffId);
      if (!add && !remove) return invalid();
      const t = inHospital(receivingTeams.get(p.teamId), hospitalId);
      if (!t) return notFound();
      const staffId = b.staffId as string;
      if (add) {
        // "an eligible roster member": a receiving professional of the team's department.
        const s = inHospital(receivingStaff.get(staffId), hospitalId);
        if (!s || s.departmentId !== t.departmentId || t.members.has(staffId)) return conflict();
        t.members.set(staffId, { duty: b.duty as RosterEntry['duty'], required: b.required as boolean });
      } else {
        if (!t.members.has(staffId)) return conflict();
        t.members.delete(staffId);
      }
      return created(t.teamId);
    },
    configureEmergencyReceivingPreparation: ({ b, hospitalId }) => {
      if (!keysOk(b, ['code', 'kind', 'mandatory']) || !isCode(b.code) || (b.kind !== 'ROOM' && b.kind !== 'EQUIPMENT') || typeof b.mandatory !== 'boolean') return invalid();
      const unit = units.get(hospitalId);
      if (!unit || [...preparationDefinitions.values()].some((d) => d.departmentId === unit.departmentId && d.code === b.code)) return conflict();
      const d: PreparationDefinitionRow = { hospitalId, definitionId: id('d1'), departmentId: unit.departmentId, code: b.code, kind: b.kind, mandatory: b.mandatory };
      preparationDefinitions.set(d.definitionId, d);
      return created(d.definitionId);
    },
  };

  /**
   * Labelled MOCK hook: a crew message ADDRESSED TO the receiving side. No
   * published operation creates one (the dispatch send publishes only the
   * DISPATCH / CREW contexts), so the receiving acknowledgement can only be
   * exercised through this stand-in (open question).
   */
  const receivingInbox = {
    fromCrew(incomingId: string, kind: 'CONTACT_REQUESTED' | 'STATUS_REQUESTED' | 'COORDINATION_UPDATE'): string {
      const i = incoming.get(incomingId);
      if (!i) throw new Error('MOCK: unknown incoming case');
      const g = grantOf(i);
      const x: MessageRow = { messageId: id('de'), caseId: g.caseId, missionId: g.missionId, origin: 'CREW', audience: 'RECEIVING', kind, recordedAt: tick(), acknowledgedAt: null, incomingId };
      messages.set(x.messageId, x);
      return x.messageId;
    },
  };

  const handlers: Partial<Record<OperationId, Handler>> = {
    getHospitalContextMetadata: ({ hospitalId }) => ({ status: 200, body: { hospital: { hospitalId, name: 'Synthetic Emergency Hospital', timeZone: zones[hospitalId] } } }),
    ...ambulanceFleetHandlers,
    ...missionHandlers,
    ...dispatchHandlers,
    ...teamHandlers,
  };

  // ---------------------------------------------------------------- routing through the generated contract
  const ROUTES = (Object.keys(OPERATIONS) as OperationId[])
    .filter((op) => /^\/api\/v1\/hospitals\/(ambulances|emergency-dispatch|emergency-team)(\/|$)/.test(OPERATIONS[op].path) || op === 'getHospitalContextMetadata')
    .map((op) => ({ op, method: OPERATIONS[op].method, re: new RegExp(`^${OPERATIONS[op].path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`) }));

  function authorize(op: OperationId, hospitalId: string | undefined): Reply | null {
    const m = OPERATIONS[op];
    if (m.hospitalContext && (!hospitalId || !(hospitalId in actor.codes))) return error(403, 'HOSPITAL_ACCESS_DENIED');
    const auth = m.authorization;
    if (auth && auth.boundary === 'permission-protected') {
      const perms = parseEffectivePermissions(hospitalId ?? '', { permissions: actor.codes[hospitalId ?? ''] ?? [] });
      if (!satisfiesRequirements(perms, auth.requirements as never)) return error(403, 'PERMISSION_DENIED');
    }
    return null;
  }

  function handle(op: OperationId, req: SyntheticRequest, groups: Record<string, string>, hospitalId: string): Reply {
    for (const value of Object.values(groups)) if (!isUuid(decodeURIComponent(value))) return error(400, 'REQUEST_PATH_INVALID');
    const handler = handlers[op];
    if (!handler) {
      if (!unimplemented.includes(op)) unimplemented.push(op);
      return error(500, 'INTERNAL_ERROR');
    }
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {};
    if (OPERATIONS[op].hasRequestBody && (req.body === undefined || typeof req.body !== 'object' || Array.isArray(req.body) || req.body === null)) return error(400, 'REQUEST_BODY_INVALID');
    return handler({ op, req, p: groups, b, q: req.query, hospitalId });
  }

  function route(req: SyntheticRequest): Reply {
    const match = ROUTES.map((r) => ({ r, m: r.method === req.method ? r.re.exec(req.path) : null })).find((x) => x.m);
    if (!match) return notFound();
    const op = match.r.op;
    const hospitalId = req.headers['X-Hospital-Id'];
    const denied = authorize(op, hospitalId);
    if (denied) return denied;
    const groups = (match.m!.groups ?? {}) as Record<string, string>;
    // P16.08 (ETR:137): a replay naming a case whose grant was superseded or revoked is denied like the call itself.
    if (op in teamHandlers && hospitalId && endedIncomingPath(groups, hospitalId)) return notFound();
    if (OPERATIONS[op].idempotencyKey) {
      const key = req.headers['Idempotency-Key'];
      if (!key) return error(400, 'IDEMPOTENCY_KEY_REQUIRED');
      const k = `${hospitalId}|${op}|${actor.name}|${key}`;
      const body = JSON.stringify(req.body ?? null);
      const seen = idem.get(k);
      if (seen) return seen.body === body ? seen.reply : error(409, 'IDEMPOTENCY_CONFLICT');
      const reply = handle(op, req, groups, hospitalId);
      if (reply !== 'network' && reply.status < 500) idem.set(k, { body, reply });
      return reply;
    }
    return handle(op, req, groups, hospitalId);
  }

  async function fetchImpl(url: string, init: RequestInit): Promise<Response> {
    const u = new URL(url);
    const req: SyntheticRequest = {
      method: init.method ?? 'GET',
      path: u.pathname,
      query: u.searchParams,
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    let reply: Reply | undefined;
    const i = faults.findIndex((f) => f.match(req));
    if (i >= 0) {
      reply = faults[i].fault(req);
      if (faults[i].once) faults.splice(i, 1);
    }
    reply ??= route(req);
    if (reply === 'network') throw new TypeError('Synthetic network failure');
    const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
    return { status: reply.status, headers: { get: () => null }, text: async () => text } as unknown as Response;
  }

  return {
    calls,
    route,
    unimplemented,
    /** MOCK receiving-side stand-ins (Emergency Team, P16.07-D) on the shared mission state. */
    receiving,
    /** MOCK receiving-side stand-ins for sharing offers (Emergency Team, P16.07-D) on the shared grant state. */
    sharing,
    /** MOCK: a crew message addressed to the receiving side (no published operation creates one; open question). */
    receivingInbox,
    /** Moves the mock clock forward (freshness of positions and estimates is evaluated against it). */
    advance(ms: number) {
      clock += ms;
    },
    /** The mock clock (ms). */
    now: () => clock,
    setActor(next: EmActor) {
      actor = next;
    },
    /** One fault for the next matching request. */
    fault(match: (r: SyntheticRequest) => boolean, fault: (r: SyntheticRequest) => Reply | undefined, once = true) {
      faults.push({ match, fault, once });
    },
    /** Apply the request on the server, then lose the response (unknown outcome). */
    loseResponse(match: (r: SyntheticRequest) => boolean) {
      faults.push({ match, fault: (r) => (route(r), 'network'), once: true });
    },
    client(): ApiClient {
      return createApiClient({ baseUrl: EM_API_BASE, getAccessToken: async () => 'synthetic-token', fetch: fetchImpl as unknown as typeof globalThis.fetch, createRequestId: () => id('0000c') });
    },
    state: {
      fleetTypes,
      requirements,
      vehicles,
      personnel,
      crews,
      memberships,
      shifts,
      inspections,
      zones,
      missions,
      supportRequests,
      patients,
      receivingHospitals,
      cases,
      links,
      grants,
      messages,
      classifiers,
      prearrivals,
      units,
      departments,
      receivingStaff,
      receivingTeams,
      rooms,
      preparationDefinitions,
      specializations,
      availability,
      incoming,
    },
    NOW,
  };
}

export type EmergencyBackend = ReturnType<typeof createEmergencyBackend>;
