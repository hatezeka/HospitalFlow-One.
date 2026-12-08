/**
 * Labelled MOCK: the Internal Transport module (P16.08-A) of the shared
 * services backend — the 29 operations under
 * `/api/v1/hospitals/internal-transport` of the pinned P15 contract.
 *
 * Lifecycle preconditions come from the narrative documents of the
 * verified P15 extraction (cited per rule as [IPT] =
 * internal-patient-transport.md, [API] = internal-patient-transport-api.md,
 * [EQ] = equipment-and-maintenance.md). Every rule the narrative does not
 * state is marked `MOCK assumption` here and listed in
 * docs/p16-08/INTERNAL_TRANSPORT_LIFECYCLE.md § MOCK assumptions.
 *
 * Shared state: Care placements, care teams, topology and the CANONICAL
 * equipment assets and reservations live in the core (`core.shared`); this
 * module only reads and writes them the way the narrative lets Transport do
 * ([EQ] § Identiteti dhe integrimi i transportit: the transport reservation
 * IS the canonical reservation row). Later areas reuse the same rows.
 *
 * Synthetic identifiers only: transport rows and the seeded Org / Care
 * fixtures use `5e710000-`, canonical equipment assets and reservations use
 * the Equipment prefix `5e720000-`. No real person, patient or place.
 */
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { fixedId, type Ctx, type Handler, type Reply, type ServicesCore, type StaffRow } from './core';

const T = (n: string) => fixedId('transport', n);
const E = (n: string) => fixedId('equipment', n);

export const IT_PREFIX = '/api/v1/hospitals/internal-transport';

/** The synthetic world of the Internal Transport scenarios (identifiers only). */
export const IT = {
  h1: T('a1'),
  h2: T('a2'),
  m1: T('b1'),
  deptA: T('d01'),
  deptB: T('d02'),
  deptC: T('d03'),
  deptH2: T('d91'),
  // rooms and beds
  roomA1: T('c0a1'),
  roomA2: T('c0a2'),
  roomA3: T('c0a3'),
  roomB1: T('c0b1'),
  roomExam: T('c0b2'),
  roomEmergency: T('c0b3'),
  roomHygiene: T('c0b4'),
  roomInactive: T('c0b5'),
  roomH2: T('c091'),
  bedA1: T('bda1'),
  bedA2: T('bda2'),
  bedA3: T('bda3'),
  bedB1: T('bdb1'),
  bedB2: T('bdb2'),
  bedB3: T('bdb3'),
  bedE1: T('bde1'),
  bedH1: T('bdf1'),
  // Care: patients, encounters, placements (identifiers only)
  patient1: T('a001'),
  patient2: T('a002'),
  patient3: T('a003'),
  patient4: T('a004'),
  patientH2: T('a091'),
  enc1: T('e001'),
  enc2: T('e002'),
  enc3: T('e003'),
  enc4: T('e004'),
  encH2: T('e091'),
  loc1: T('f001'),
  loc2: T('f002'),
  loc3: T('f003'),
  loc4: T('f004'),
  locH2: T('f091'),
  // staff
  clinicianA: T('ee0a1'),
  clinicianB: T('ee0b1'),
  clinicianC: T('ee0c1'),
  coordA: T('ee0a5'),
  coordB: T('ee0b5'),
  workerA1: T('ee0a8'),
  workerA2: T('ee0a9'),
  workerB1: T('ee0b8'),
  staffH2: T('ee091'),
  // modes
  modeWalk: T('dd001'),
  modeWheel: T('dd002'),
  modeStretcher: T('dd003'),
  modeBed: T('dd004'),
  modeH2: T('dd091'),
  // canonical equipment (Equipment prefix)
  wheel1: E('aa001'),
  wheel2: E('aa002'),
  wheelRestricted: E('aa003'),
  stretcher1: E('aa004'),
  transportBed1: E('aa005'),
  wheelH2: E('aa091'),
} as const;

/**
 * Codes of each synthetic perspective, exactly the narrative role matrix
 * ([IPT] § IAM dhe projeksionet), never a role name on the client.
 */
export const IT_CODES = {
  admin: ['transport.mode.manage', 'transport.equipment.manage', 'transport.equipment.read', 'transport.readiness.manage'],
  coordinator: [
    'transport.request.read',
    'transport.history.read',
    'transport.task.assign',
    'transport.request.reschedule',
    'transport.request.cancel',
    'transport.task.complete',
    'transport.equipment.reserve',
    'transport.equipment.read',
    'transport.readiness.evaluate',
    'transport.escalation.manage',
  ],
  worker: ['transport.request.read', 'transport.history.read', 'transport.task.accept', 'transport.task.execute', 'transport.destination.arrive', 'transport.handover.submit', 'transport.escalation.report'],
  clinician: ['transport.request.create', 'transport.patient.pickup', 'transport.handover.confirm', 'transport.care.transfer', 'transport.return.create', 'transport.request.read', 'transport.history.read'],
} as const;

const at = (codes: readonly string[]) => ({ [IT.h1]: codes });
/** Synthetic actors (codes + staff identity). */
export const IT_ACTORS = {
  clinicianA: { name: 'it-clinician-a', codes: at(IT_CODES.clinician), staffId: IT.clinicianA },
  clinicianB: { name: 'it-clinician-b', codes: at(IT_CODES.clinician), staffId: IT.clinicianB },
  clinicianC: { name: 'it-clinician-c', codes: at(IT_CODES.clinician), staffId: IT.clinicianC },
  coordA: { name: 'it-coordinator-a', codes: at(IT_CODES.coordinator), staffId: IT.coordA },
  coordB: { name: 'it-coordinator-b', codes: at(IT_CODES.coordinator), staffId: IT.coordB },
  workerA1: { name: 'it-worker-a1', codes: at(IT_CODES.worker), staffId: IT.workerA1 },
  workerA2: { name: 'it-worker-a2', codes: at(IT_CODES.worker), staffId: IT.workerA2 },
  workerB1: { name: 'it-worker-b1', codes: at(IT_CODES.worker), staffId: IT.workerB1 },
  admin: { name: 'it-admin', codes: at(IT_CODES.admin) },
  h2Clinician: { name: 'it-h2-clinician', codes: { [IT.h2]: IT_CODES.clinician }, staffId: IT.staffH2 },
} as const;

// ---------------------------------------------------------------- transport state

type Phase = 'REQUESTED' | 'PICKUP_CONFIRMED' | 'IN_TRANSIT' | 'ARRIVED' | 'HANDOVER_PENDING' | 'HANDED_OVER' | 'COMPLETED' | 'CANCELLED';
type TaskStatus = 'PENDING' | 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
type AssignmentStatus = 'OFFERED' | 'ACCEPTED' | 'REJECTED' | 'REVOKED' | 'FINISHED';
type ModeRow = { hospitalId: string; modeId: string; code: string; equipmentKind: string | null; active: boolean; version: number };
type PlanRow = {
  planId: string;
  revision: number;
  pickupDepartmentId: string;
  pickupRoomId: string;
  destinationDepartmentId: string;
  destinationRoomId: string;
  destinationBedId: string | null;
  requestedAt: string | null;
  createdAt: string;
};
type AssignmentRow = { assignmentId: string; staffId: string; status: AssignmentStatus; createdAt: string; endedAt: string | null };
type EventRow = { eventId: string; resourceId: string; eventType: string; occurredAt: string };
type CheckRow = { checkId: string; planRevision: number; checkedAt: string; policyVersion: number | null; satisfied: boolean };
type DestinationReservationRow = { reservationId: string; requestId: string; planId: string; planRevision: number; roomId: string; bedId: string; reservedAt: string; endedAt: string | null; endReason: 'REPLACED' | 'CANCELLED' | 'CONSUMED' | null };
type EscalationRow = { escalationId: string; reason: string; open: boolean };
export type JourneyRow = { journeyId: string; hospitalId: string; patientId: string; encounterId: string; allocatedLocationId: string; takenAt: string | null; releasedAt: string | null };
export type TransportRow = {
  hospitalId: string;
  requestId: string;
  patientId: string;
  encounterId: string;
  journeyId: string;
  modeId: string;
  kind: 'TEMPORARY' | 'PERMANENT';
  purpose: 'EXAMINATION' | 'INTERNAL_SERVICE' | 'CARE_RELOCATION' | 'RETURN';
  returnOf: string | null;
  phase: Phase;
  taskStatus: TaskStatus;
  version: number;
  createdAt: string;
  plans: PlanRow[];
  assignments: AssignmentRow[];
  current: AssignmentRow | null;
  originalLocationId: string;
  appliedLocationId: string | null;
  handoverSubmissionId: string | null;
  receivingStaffId: string | null;
  handoverConfirmed: boolean;
  escalations: EscalationRow[];
  events: EventRow[];
  checks: CheckRow[];
};

const TERMINAL: readonly Phase[] = ['COMPLETED', 'CANCELLED'];
const TRANSPORT_KINDS = ['WHEELCHAIR', 'STRETCHER', 'TRANSPORT_BED'];
const byNewest = <R,>(time: (r: R) => string, key: (r: R) => string) => (a: R, b: R) => (time(a) === time(b) ? (key(a) < key(b) ? 1 : -1) : time(a) < time(b) ? 1 : -1);

export function installTransport(core: ServicesCore) {
  const { shared } = core;
  const { id, tick, now, resource, created, error, notFound, conflict, stale, page, holds, actorStaff, actor } = core.kit;

  // ---------------------------------------------------------------- seed (Org, Care, staff, modes, canonical equipment)
  shared.zones[IT.h1] ??= 'Europe/Berlin';
  shared.zones[IT.h2] ??= 'Asia/Tokyo';
  const staff = (hospitalId: string, staffId: string, staffCode: string, departmentId: string, transportWorker = false): [string, StaffRow] => [
    staffId,
    { hospitalId, staffId, staffCode, departmentId, active: true, transportWorker },
  ];
  for (const [k, v] of [
    staff(IT.h1, IT.clinicianA, 'CLN-A1', IT.deptA),
    staff(IT.h1, IT.clinicianB, 'CLN-B1', IT.deptB),
    staff(IT.h1, IT.clinicianC, 'CLN-C1', IT.deptC),
    staff(IT.h1, IT.coordA, 'CRD-A1', IT.deptA),
    staff(IT.h1, IT.coordB, 'CRD-B1', IT.deptB),
    staff(IT.h1, IT.workerA1, 'TRN-A1', IT.deptA, true),
    staff(IT.h1, IT.workerA2, 'TRN-A2', IT.deptA, true),
    staff(IT.h1, IT.workerB1, 'TRN-B1', IT.deptB, true),
    staff(IT.h2, IT.staffH2, 'CLN-H2', IT.deptH2),
  ])
    shared.staff.set(k, v);
  const rooms: [string, string, string, boolean][] = [
    [IT.h1, IT.roomA1, IT.deptA, true],
    [IT.h1, IT.roomA2, IT.deptA, true],
    [IT.h1, IT.roomA3, IT.deptA, true],
    [IT.h1, IT.roomB1, IT.deptB, true],
    [IT.h1, IT.roomExam, IT.deptB, true],
    [IT.h1, IT.roomEmergency, IT.deptB, true],
    [IT.h1, IT.roomHygiene, IT.deptB, true],
    [IT.h1, IT.roomInactive, IT.deptB, false],
    [IT.h2, IT.roomH2, IT.deptH2, true],
  ];
  for (const [hospitalId, roomId, departmentId, active] of rooms) shared.rooms.set(roomId, { hospitalId, roomId, departmentId, active });
  const beds: [string, string][] = [
    [IT.bedA1, IT.roomA1],
    [IT.bedA2, IT.roomA2],
    [IT.bedA3, IT.roomA3],
    [IT.bedB1, IT.roomB1],
    [IT.bedB2, IT.roomB1],
    [IT.bedB3, IT.roomB1],
    [IT.bedE1, IT.roomEmergency],
    [IT.bedH1, IT.roomHygiene],
  ];
  for (const [bedId, roomId] of beds) shared.beds.set(bedId, { hospitalId: IT.h1, bedId, roomId, active: true });
  const careRecord = (hospitalId: string, patientId: string, encounterId: string, locationId: string, departmentId: string, roomId: string, bedId: string | null, n: number) => {
    shared.encounters.set(encounterId, { hospitalId, encounterId, patientId, active: true, patientReference: `SYN-${String(n).padStart(4, '0')}` });
    shared.placements.set(locationId, { hospitalId, locationId, patientId, encounterId, departmentId, roomId, bedId, active: true });
  };
  careRecord(IT.h1, IT.patient1, IT.enc1, IT.loc1, IT.deptA, IT.roomA1, IT.bedA1, 1);
  careRecord(IT.h1, IT.patient2, IT.enc2, IT.loc2, IT.deptA, IT.roomA2, IT.bedA2, 2);
  careRecord(IT.h1, IT.patient3, IT.enc3, IT.loc3, IT.deptA, IT.roomA3, IT.bedA3, 3);
  // patient 4 occupies bed B3 (destination occupancy is a Care fact).
  careRecord(IT.h1, IT.patient4, IT.enc4, IT.loc4, IT.deptB, IT.roomB1, IT.bedB3, 4);
  careRecord(IT.h2, IT.patientH2, IT.encH2, IT.locH2, IT.deptH2, IT.roomH2, null, 91);
  // Care teams: the source clinician and the destination clinician (who may apply the Care transfer).
  for (const enc of [IT.enc1, IT.enc2, IT.enc3]) shared.careTeams.set(enc, new Set([IT.clinicianA, IT.clinicianB]));
  shared.careTeams.set(IT.encH2, new Set([IT.staffH2]));
  shared.emergencyHolds.add(IT.roomEmergency);
  const asset = (hospitalId: string, assetId: string, reference: string, kind: string, operationallyAvailable = true) =>
    shared.assets.set(assetId, { hospitalId, assetId, reference, kind, operationallyAvailable, version: 1 });
  asset(IT.h1, IT.wheel1, 'WC-001', 'WHEELCHAIR');
  asset(IT.h1, IT.wheel2, 'WC-002', 'WHEELCHAIR');
  asset(IT.h1, IT.wheelRestricted, 'WC-009', 'WHEELCHAIR', false);
  asset(IT.h1, IT.stretcher1, 'ST-001', 'STRETCHER');
  asset(IT.h1, IT.transportBed1, 'TB-001', 'TRANSPORT_BED');
  asset(IT.h2, IT.wheelH2, 'WC-H2-1', 'WHEELCHAIR');

  const modes = new Map<string, ModeRow>(
    (
      [
        [IT.h1, IT.modeWalk, 'WALKING_ASSISTANCE', null, true],
        [IT.h1, IT.modeWheel, 'WHEELCHAIR', 'WHEELCHAIR', true],
        // MOCK fixture: the hospital deactivated the stretcher mode (the catalog shows `active` as returned).
        [IT.h1, IT.modeStretcher, 'STRETCHER', 'STRETCHER', false],
        [IT.h1, IT.modeBed, 'BED_TRANSPORT', 'TRANSPORT_BED', true],
        [IT.h2, IT.modeH2, 'WHEELCHAIR', 'WHEELCHAIR', true],
      ] as const
    ).map(([hospitalId, modeId, code, equipmentKind, active]) => [modeId, { hospitalId, modeId, code, equipmentKind, active, version: 1 }]),
  );
  /** Hygiene policy per destination room (version) and the rooms whose current cleaning evidence is approved ([IPT] § Evidenca e destinacionit). */
  const hygienePolicies = new Map<string, number>([[IT.roomHygiene, 3]]);
  const hygieneApproved = new Set<string>();
  const requests = new Map<string, TransportRow>();
  const journeys = new Map<string, JourneyRow>();
  const destinationReservations = new Map<string, DestinationReservationRow>();

  // ---------------------------------------------------------------- derived facts (never stored twice)
  const effective = (r: TransportRow) => r.plans[r.plans.length - 1];
  const journeyOf = (r: TransportRow) => journeys.get(r.journeyId)!;
  const custodyActive = (j: JourneyRow) => j.takenAt !== null && j.releasedAt === null;
  const returnsOf = (r: TransportRow) => [...requests.values()].filter((x) => x.returnOf === r.requestId);
  /** MOCK assumption: the outbound awaits its return while it is COMPLETED and the journey's custody is still open. */
  const awaitingReturn = (r: TransportRow) => r.kind === 'TEMPORARY' && r.purpose !== 'RETURN' && r.phase === 'COMPLETED' && custodyActive(journeyOf(r));
  const openEscalations = (r: TransportRow) => r.escalations.filter((e) => e.open).length;
  const mode = (r: TransportRow) => modes.get(r.modeId)!;
  const activeEquipment = (r: TransportRow) => [...shared.assetReservations.values()].find((x) => x.requestId === r.requestId && x.purpose === 'TRANSPORT' && x.releasedAt === null) ?? null;
  const assetHeld = (assetId: string) => [...shared.assetReservations.values()].some((x) => x.assetId === assetId && x.releasedAt === null);
  const bedOccupant = (bedId: string) => [...shared.placements.values()].find((x) => x.bedId === bedId && x.active) ?? null;
  const activeDestinationOnBed = (bedId: string) => [...destinationReservations.values()].find((x) => x.bedId === bedId && x.endedAt === null) ?? null;
  const destinationFor = (r: TransportRow) => {
    const plan = effective(r);
    return (
      [...destinationReservations.values()]
        .filter((x) => x.requestId === r.requestId && x.planRevision === plan.revision)
        .sort(byNewest((x) => x.reservedAt, (x) => x.reservationId))[0] ?? null
    );
  };
  const activeDestination = (r: TransportRow) => [...destinationReservations.values()].find((x) => x.requestId === r.requestId && x.endedAt === null) ?? null;
  const currentPlacement = (encounterId: string) => [...shared.placements.values()].find((x) => x.encounterId === encounterId && x.active) ?? null;
  const roomUsable = (roomId: string, hospitalId: string) => {
    const room = shared.rooms.get(roomId);
    return !!room && room.hospitalId === hospitalId && room.active;
  };
  /** Hygiene evidence for the effective plan: satisfied, or no policy configured for the destination room ([IPT] § Evidenca e destinacionit). */
  const hygieneOk = (r: TransportRow) => {
    const plan = effective(r);
    if (!hygienePolicies.has(plan.destinationRoomId)) return true;
    const last = r.checks.filter((c) => c.planRevision === plan.revision).sort(byNewest((c) => c.checkedAt, (c) => c.checkId))[0];
    return !!last && last.satisfied && last.policyVersion === hygienePolicies.get(plan.destinationRoomId);
  };
  const event = (r: TransportRow, eventType: string, resourceId: string) => r.events.push({ eventId: id('transport', '0e'), resourceId, eventType, occurredAt: tick() });
  /** Every accepted command bumps the request version by one ([IPT] § Çelësat: "Versioni rritet me një"). */
  const bump = (r: TransportRow) => {
    r.version += 1;
  };

  // ---------------------------------------------------------------- context (who may see / act on a request)
  const staffOf = (ctx: Ctx) => actorStaff(ctx.hospitalId);
  /** Read context: source or destination department staff, a worker of the request or its nominated receiver (MOCK assumption for the exact set). */
  function visible(ctx: Ctx, r: TransportRow): boolean {
    const s = staffOf(ctx);
    if (!s || r.hospitalId !== ctx.hospitalId) return false;
    const plan = effective(r);
    return s.departmentId === plan.pickupDepartmentId || s.departmentId === plan.destinationDepartmentId || r.assignments.some((a) => a.staffId === s.staffId) || r.receivingStaffId === s.staffId;
  }
  /** The request of the path, or the published 404 for a request outside the caller's context ([API] § Privatësia, faqosja dhe gabimet). */
  function requestIn(ctx: Ctx): TransportRow | null {
    const r = requests.get(ctx.p.requestId);
    return r && visible(ctx, r) ? r : null;
  }
  const isCoordinator = (ctx: Ctx, r: TransportRow) => staffOf(ctx)?.departmentId === effective(r).pickupDepartmentId;
  const isAcceptedWorker = (ctx: Ctx, r: TransportRow) => !!r.current && r.current.status === 'ACCEPTED' && r.current.staffId === actor().staffId;
  const isCareClinicianAt = (ctx: Ctx, r: TransportRow, departmentId: string) => {
    const s = staffOf(ctx);
    return !!s && s.departmentId === departmentId && (shared.careTeams.get(r.encounterId)?.has(s.staffId) ?? false);
  };
  const forbidden = () => error(403, 'PERMISSION_DENIED');

  type Guard = { r: TransportRow } | { reply: Reply };
  /**
   * The command frame: visible request (404), expected version (409
   * EXPECTED_VERSION_CONFLICT before any business rule), then the context
   * rule of the actor (403) and the phase precondition (409).
   */
  function command(ctx: Ctx, who: (r: TransportRow) => boolean, phases: readonly Phase[] | null): Guard {
    const r = requestIn(ctx);
    if (!r) return { reply: notFound() };
    if (ctx.b.version !== r.version) return { reply: stale() };
    if (!who(r)) return { reply: forbidden() };
    if (phases && !phases.includes(r.phase)) return { reply: conflict() };
    return { r };
  }

  // ---------------------------------------------------------------- projections (published shapes)
  function row(r: TransportRow, ctx: Ctx) {
    const plan = effective(r);
    const j = journeyOf(r);
    const enc = shared.encounters.get(r.encounterId)!;
    const m = mode(r);
    return {
      requestId: r.requestId,
      createdAt: r.createdAt,
      version: r.version,
      planId: plan.planId,
      planRevision: plan.revision,
      phase: r.phase,
      kind: r.kind,
      purpose: r.purpose,
      requestedAt: plan.requestedAt,
      priority: 'NORMAL',
      taskStatus: r.taskStatus,
      workerStaffId: r.current?.staffId ?? null,
      assignmentId: r.current?.assignmentId ?? null,
      assignmentStatus: r.current?.status ?? null,
      modeId: m.modeId,
      mode: m.code,
      equipmentKind: m.equipmentKind,
      pickupRoomId: plan.pickupRoomId,
      destinationRoomId: plan.destinationRoomId,
      destinationBedId: plan.destinationBedId,
      returnOf: r.returnOf,
      awaitingReturn: awaitingReturn(r),
      custodyActive: custodyActive(j),
      originalLocationId: r.originalLocationId,
      appliedLocationId: r.appliedLocationId,
      handoverSubmissionId: r.handoverSubmissionId,
      receivingStaffId: r.receivingStaffId,
      // The patient record code only for the caller's own ACCEPTED assignment ([IPT] § IAM dhe projeksionet; [API] § Privatësia).
      patientReference: isAcceptedWorker(ctx, r) ? enc.patientReference : null,
      openEscalations: openEscalations(r),
    };
  }
  const normalizeInstant = (v: unknown): string | null => (typeof v === 'string' ? new Date(v).toISOString() : null);

  // ---------------------------------------------------------------- plan validation shared by create and reschedule
  /**
   * Destination rules: an active room of the same hospital, not the pickup
   * room; a bed of that room when given ([IPT] plans CHECK, TR-03). A
   * PERMANENT relocation needs a destination bed when the original placement
   * has one ([IPT] § Lëvizja e përkohshme). MOCK assumption: a TEMPORARY plan
   * carries no destination bed (the temporary leg keeps the original bed).
   */
  function destinationValid(hospitalId: string, kind: TransportRow['kind'], originalBed: string | null, pickupRoomId: string, roomId: string, bedId: string | null): boolean {
    if (!roomUsable(roomId, hospitalId) || roomId === pickupRoomId) return false;
    if (bedId !== null) {
      const bed = shared.beds.get(bedId);
      if (!bed || bed.roomId !== roomId || !bed.active) return false;
    }
    if (kind === 'PERMANENT' && originalBed !== null && bedId === null) return false;
    if (kind === 'TEMPORARY' && bedId !== null) return false;
    return true;
  }
  /** A bed may be exclusively reserved: free in Care, not reserved by another plan, no Emergency hold on its room ([API] § P14.01.01). */
  const bedReservable = (bedId: string, roomId: string, requestId: string) => {
    const other = activeDestinationOnBed(bedId);
    return !bedOccupant(bedId) && (!other || other.requestId === requestId) && !shared.emergencyHolds.has(roomId);
  };
  function reserveDestinationRow(r: TransportRow): DestinationReservationRow {
    const plan = effective(r);
    const res: DestinationReservationRow = { reservationId: id('transport', '0d'), requestId: r.requestId, planId: plan.planId, planRevision: plan.revision, roomId: plan.destinationRoomId, bedId: plan.destinationBedId!, reservedAt: tick(), endedAt: null, endReason: null };
    destinationReservations.set(res.reservationId, res);
    event(r, 'transport.destination.reserved', res.reservationId);
    return res;
  }
  function endDestination(r: TransportRow, reason: 'REPLACED' | 'CANCELLED' | 'CONSUMED') {
    const res = activeDestination(r);
    if (!res) return;
    res.endedAt = tick();
    res.endReason = reason;
    event(r, `transport.destination.reservation.${reason.toLowerCase()}`, res.reservationId);
  }
  function releaseEquipment(r: TransportRow, reason: 'RELEASED' | 'CANCELLED' | 'COMPLETED') {
    const res = activeEquipment(r);
    if (!res) return null;
    res.releasedAt = tick();
    res.endReason = reason;
    res.reservedByStaffId ||= actor().staffId ?? '';
    shared.assets.get(res.assetId)!.version += 1;
    event(r, 'transport.equipment.released', res.reservationId);
    return res;
  }
  /** Equipment rule of the mode: the mode's kind needs an active canonical reservation of a serviceable asset ([IPT] § Vendime inxhinierike; [EQ]). */
  const equipmentOk = (r: TransportRow) => {
    if (mode(r).equipmentKind === null) return true;
    const res = activeEquipment(r);
    return !!res && shared.assets.get(res.assetId)!.operationallyAvailable;
  };
  const destinationRoomOk = (r: TransportRow) => roomUsable(effective(r).destinationRoomId, r.hospitalId) && !shared.emergencyHolds.has(effective(r).destinationRoomId);
  /** A PERMANENT plan with a bed needs the destination reservation of the effective plan ([API] § P14.01.01). */
  const permanentBed = (r: TransportRow) => r.kind === 'PERMANENT' && effective(r).destinationBedId !== null;
  const destinationHeld = (r: TransportRow) => {
    const res = destinationFor(r);
    return !!res && res.endedAt === null;
  };

  function newRequest(ctx: Ctx, fields: Pick<TransportRow, 'patientId' | 'encounterId' | 'journeyId' | 'modeId' | 'kind' | 'purpose' | 'returnOf' | 'originalLocationId'>, plan: Omit<PlanRow, 'planId' | 'revision' | 'createdAt'>): TransportRow {
    const r: TransportRow = {
      hospitalId: ctx.hospitalId,
      requestId: id('transport', '0a'),
      ...fields,
      phase: 'REQUESTED',
      taskStatus: 'PENDING',
      version: 0,
      createdAt: tick(),
      plans: [{ ...plan, planId: id('transport', '0b'), revision: 1, createdAt: tick() }],
      assignments: [],
      current: null,
      appliedLocationId: null,
      handoverSubmissionId: null,
      receivingStaffId: null,
      handoverConfirmed: false,
      escalations: [],
      events: [],
      checks: [],
    };
    requests.set(r.requestId, r);
    event(r, fields.returnOf ? 'transport.return.created' : 'transport.request.created', r.requestId);
    return r;
  }

  const workerFree = (staffId: string, except: string) =>
    ![...requests.values()].some((x) => x.requestId !== except && !TERMINAL.includes(x.phase) && x.current && (x.current.status === 'OFFERED' || x.current.status === 'ACCEPTED') && x.current.staffId === staffId);

  // ---------------------------------------------------------------- handlers
  const h: Partial<Record<OperationId, Handler>> = {
    // ---------------- catalog reads
    listInternalTransportModes: (ctx) =>
      resource({
        items: [...modes.values()]
          .filter((m) => m.hospitalId === ctx.hospitalId)
          .sort((a, b) => (a.code < b.code ? -1 : 1))
          .map((m) => ({ modeId: m.modeId, code: m.code, equipmentKind: m.equipmentKind, active: m.active, version: m.version })),
      }),
    listInternalTransportEquipment: (ctx) =>
      page(
        [...shared.assets.values()]
          .filter((a) => a.hospitalId === ctx.hospitalId && TRANSPORT_KINDS.includes(a.kind))
          .sort((a, b) => (a.reference < b.reference ? -1 : 1))
          .map((a) => ({ equipmentId: a.assetId, reference: a.reference, kind: a.kind, operationallyAvailable: a.operationallyAvailable, reserved: assetHeld(a.assetId), version: a.version })),
        ctx.req,
        ctx.op,
      ),

    // ---------------- requests
    listInternalTransportRequests: (ctx) => {
      const view = ctx.q.get('view') ?? 'ALL';
      const s = staffOf(ctx);
      const rows = [...requests.values()]
        .filter((r) => visible(ctx, r))
        // ASSIGNED: the caller's effective (offered or accepted) assignment on an open transport ([API] § Privatësia).
        .filter((r) => view === 'ALL' || (!!s && !!r.current && r.current.staffId === s.staffId && (r.current.status === 'OFFERED' || r.current.status === 'ACCEPTED') && !TERMINAL.includes(r.phase)))
        .sort(byNewest((r) => r.createdAt, (r) => r.requestId))
        .map((r) => row(r, ctx));
      return page(rows, ctx.req, ctx.op);
    },
    getInternalTransportRequest: (ctx) => {
      const r = requestIn(ctx);
      return r ? resource(row(r, ctx)) : notFound();
    },
    createInternalTransportRequest: (ctx) => {
      const b = ctx.b as { patientId: string; encounterId: string; expectedLocationId: string; destinationRoomId: string; destinationBedId?: string | null; modeId: string; kind: TransportRow['kind']; purpose: TransportRow['purpose']; requestedAt?: string | null };
      const enc = shared.encounters.get(b.encounterId);
      if (!enc || enc.hospitalId !== ctx.hospitalId || enc.patientId !== b.patientId) return notFound();
      const placement = currentPlacement(b.encounterId);
      if (!placement || !enc.active) return conflict();
      // The originator is a Care professional of the encounter in the placement's department ([IPT] create_request; [API] § Autoriteti).
      const s = staffOf(ctx);
      if (!s || s.departmentId !== placement.departmentId || !shared.careTeams.get(b.encounterId)?.has(s.staffId)) return forbidden();
      // The expected placement must be the current one ([API] "Krijimi fillestar kontrollon expectedLocationId"). MOCK assumption: 409 EXPECTED_VERSION_CONFLICT.
      if (placement.locationId !== b.expectedLocationId) return stale();
      const m = modes.get(b.modeId);
      if (!m || m.hospitalId !== ctx.hospitalId) return notFound();
      if (!m.active) return conflict();
      // PERMANENT ⇔ CARE_RELOCATION ([IPT] requests CHECK).
      if ((b.kind === 'PERMANENT') !== (b.purpose === 'CARE_RELOCATION')) return conflict();
      const bedId = b.destinationBedId ?? null;
      if (!destinationValid(ctx.hospitalId, b.kind, placement.bedId, placement.roomId, b.destinationRoomId, bedId)) return conflict();
      const journeyId = id('transport', 'fa');
      journeys.set(journeyId, { journeyId, hospitalId: ctx.hospitalId, patientId: b.patientId, encounterId: b.encounterId, allocatedLocationId: placement.locationId, takenAt: null, releasedAt: null });
      const r = newRequest(
        ctx,
        { patientId: b.patientId, encounterId: b.encounterId, journeyId, modeId: m.modeId, kind: b.kind, purpose: b.purpose, returnOf: null, originalLocationId: placement.locationId },
        {
          pickupDepartmentId: placement.departmentId,
          pickupRoomId: placement.roomId,
          destinationDepartmentId: shared.rooms.get(b.destinationRoomId)!.departmentId,
          destinationRoomId: b.destinationRoomId,
          destinationBedId: bedId,
          requestedAt: normalizeInstant(b.requestedAt),
        },
      );
      return created(r.requestId, 201);
    },
    rescheduleInternalTransport: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const plan = effective(r);
      const bedId = (ctx.b.destinationBedId as string | null | undefined) ?? null;
      const roomId = ctx.b.destinationRoomId as string;
      const original = shared.placements.get(r.originalLocationId)!;
      if (!destinationValid(r.hospitalId, r.kind, original.bedId, plan.pickupRoomId, roomId, bedId)) return conflict();
      // Replacing an active destination reservation is atomic: the new bed must be reservable, or nothing changes ([API] § P14.01.01 "reschedule zëvendëson").
      const held = activeDestination(r);
      if (held && (bedId === null || !bedReservable(bedId, roomId, r.requestId))) return conflict();
      r.plans.push({ ...plan, planId: id('transport', '0b'), revision: plan.revision + 1, destinationDepartmentId: shared.rooms.get(roomId)!.departmentId, destinationRoomId: roomId, destinationBedId: bedId, requestedAt: normalizeInstant(ctx.b.requestedAt), createdAt: tick() });
      if (held) {
        endDestination(r, 'REPLACED');
        reserveDestinationRow(r);
      }
      bump(r);
      event(r, 'transport.request.rescheduled', effective(r).planId);
      return created(effective(r).planId);
    },

    // ---------------- assignment
    listInternalTransportWorkers: (ctx) => {
      const r = requestIn(ctx);
      if (!r) return notFound();
      if (!isCoordinator(ctx, r)) return forbidden();
      const dept = effective(r).pickupDepartmentId;
      const rows = [...shared.staff.values()]
        .filter((s) => s.hospitalId === ctx.hospitalId && s.departmentId === dept && s.transportWorker && s.active)
        .sort((a, b) => (a.staffCode < b.staffCode ? -1 : 1))
        .map((s) => ({ staffId: s.staffId, staffCode: s.staffCode, assigned: !workerFree(s.staffId, '') }));
      return page(rows, ctx.req, ctx.op);
    },
    listInternalTransportAssignments: (ctx) => {
      const r = requestIn(ctx);
      if (!r) return notFound();
      return page(
        [...r.assignments].sort(byNewest((a) => a.createdAt, (a) => a.assignmentId)).map((a) => ({ assignmentId: a.assignmentId, staffId: a.staffId, status: a.status, createdAt: a.createdAt, endedAt: a.endedAt })),
        ctx.req,
        ctx.op,
      );
    },
    assignInternalTransportWorker: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const workerId = ctx.b.workerStaffId as string;
      const w = shared.staff.get(workerId);
      // An active transport worker of the pickup department, without another open assignment ([IPT] assign_task; transport_one_open_worker).
      if (!w || w.hospitalId !== r.hospitalId || !w.active || !w.transportWorker || w.departmentId !== effective(r).pickupDepartmentId || !workerFree(workerId, r.requestId)) return conflict();
      const live = r.current && (r.current.status === 'OFFERED' || r.current.status === 'ACCEPTED') ? r.current : null;
      // MOCK assumption: `replace` must state exactly whether an effective assignment is being replaced, and never the same worker.
      if (!!live !== ctx.b.replace || (live && live.staffId === workerId)) return conflict();
      if (live) {
        live.status = 'REVOKED';
        live.endedAt = tick();
      }
      const a: AssignmentRow = { assignmentId: id('transport', '0c'), staffId: workerId, status: 'OFFERED', createdAt: tick(), endedAt: null };
      r.assignments.push(a);
      r.current = a;
      r.taskStatus = 'ASSIGNED';
      bump(r);
      event(r, 'transport.task.assigned', a.assignmentId);
      return created(a.assignmentId);
    },
    respondToInternalTransportAssignment: (ctx) => {
      const g = command(ctx, (r) => !!r.current && r.current.staffId === actor().staffId, ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const a = r.current!;
      // Only the CURRENT offer can be answered; a replaced offer is refused ([API] TR-API-07).
      if (a.assignmentId !== ctx.p.assignmentId || a.status !== 'OFFERED') return conflict();
      if (ctx.b.decision === 'ACCEPT') {
        a.status = 'ACCEPTED';
        r.taskStatus = 'ACCEPTED';
        event(r, 'transport.task.accepted', a.assignmentId);
      } else {
        a.status = 'REJECTED';
        a.endedAt = tick();
        r.current = null;
        r.taskStatus = 'PENDING';
        event(r, 'transport.task.declined', a.assignmentId);
      }
      bump(r);
      return created(a.assignmentId);
    },

    // ---------------- canonical equipment
    reserveInternalTransportEquipment: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const a = shared.assets.get(ctx.b.equipmentId as string);
      if (!a || a.hospitalId !== r.hospitalId) return notFound();
      // Kind of the mode, serviceable, no other holder, one active reservation per request ([IPT] reserve_equipment; [API] § Disponueshmëria; [EQ]).
      if (mode(r).equipmentKind === null || a.kind !== mode(r).equipmentKind || !a.operationallyAvailable || assetHeld(a.assetId) || activeEquipment(r)) return conflict();
      const res = { reservationId: id('equipment', '0f'), hospitalId: r.hospitalId, assetId: a.assetId, purpose: 'TRANSPORT' as const, requestId: r.requestId, reservedByStaffId: actor().staffId ?? '', reservedAt: tick(), releasedAt: null, endReason: null };
      shared.assetReservations.set(res.reservationId, res);
      a.version += 1;
      bump(r);
      event(r, 'transport.equipment.reserved', res.reservationId);
      return created(res.reservationId);
    },
    releaseInternalTransportEquipment: (ctx) => {
      // Release is allowed before pickup only ([IPT] § Vendime: "Lirimi i pajisjes … lejohen para marrjes").
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const res = releaseEquipment(g.r, 'RELEASED');
      if (!res) return conflict();
      bump(g.r);
      return created(res.reservationId);
    },

    // ---------------- destination
    getInternalTransportDestination: (ctx) => {
      const r = requestIn(ctx);
      if (!r) return notFound();
      const plan = effective(r);
      const room = shared.rooms.get(plan.destinationRoomId)!;
      const bed = plan.destinationBedId ? shared.beds.get(plan.destinationBedId)! : null;
      const last = [...r.checks].sort(byNewest((c) => c.checkedAt, (c) => c.checkId))[0] ?? null;
      return resource({
        planId: plan.planId,
        planRevision: plan.revision,
        roomId: plan.destinationRoomId,
        bedId: plan.destinationBedId,
        topologyCurrent: room.active && (!bed || bed.active),
        bedOccupied: bed ? !!bedOccupant(bed.bedId) : false,
        emergencyReserved: shared.emergencyHolds.has(room.roomId),
        hygienePolicyVersion: hygienePolicies.get(room.roomId) ?? null,
        lastEvaluation: last ? { checkId: last.checkId, checkedAt: last.checkedAt, policyVersion: last.policyVersion, satisfied: last.satisfied } : null,
      });
    },
    evaluateInternalTransportDestination: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const room = effective(r).destinationRoomId;
      const policyVersion = hygienePolicies.get(room) ?? null;
      // MOCK assumption: without a configured policy the row records the absence of the prerequisite as satisfied (policyVersion null).
      const check: CheckRow = { checkId: id('transport', 'ca'), planRevision: effective(r).revision, checkedAt: tick(), policyVersion, satisfied: policyVersion === null || hygieneApproved.has(room) };
      r.checks.push(check);
      bump(r);
      event(r, 'transport.prerequisite.evaluated', check.checkId);
      return created(check.checkId);
    },
    getInternalTransportDestinationReservation: (ctx) => {
      const r = requestIn(ctx);
      if (!r) return notFound();
      const res = destinationFor(r);
      return resource({
        reservation: res
          ? { reservationId: res.reservationId, planId: res.planId, planRevision: res.planRevision, roomId: res.roomId, bedId: res.bedId, reservedAt: res.reservedAt, endedAt: res.endedAt, endReason: res.endReason, legacy: false }
          : null,
      });
    },
    reserveInternalTransportDestination: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const plan = effective(r);
      if (ctx.b.planId !== plan.planId) return conflict();
      // Only a PERMANENT plan with a bed, once, and only an exclusive, free, non-Emergency bed with valid Hygiene evidence ([API] § P14.01.01).
      if (!permanentBed(r) || destinationHeld(r) || !bedReservable(plan.destinationBedId!, plan.destinationRoomId, r.requestId) || !roomUsable(plan.destinationRoomId, r.hospitalId) || !hygieneOk(r)) return conflict();
      const res = reserveDestinationRow(r);
      bump(r);
      return created(res.reservationId);
    },

    // ---------------- physical movement
    confirmInternalTransportPickup: (ctx) => {
      const g = command(
        ctx,
        (r) => {
          // The return leg is picked up by the receiver who confirmed the outbound ([API] § Autoriteti); otherwise a Care clinician at the source.
          if (r.purpose === 'RETURN') return requests.get(r.returnOf!)!.receivingStaffId === actor().staffId;
          return isCareClinicianAt(ctx, r, effective(r).pickupDepartmentId);
        },
        ['REQUESTED'],
      );
      if ('reply' in g) return g.reply;
      const r = g.r;
      const plan = effective(r);
      const j = journeyOf(r);
      const placement = currentPlacement(r.encounterId);
      const due = plan.requestedAt === null || Date.parse(plan.requestedAt) <= now();
      // Accepted assignment, effective plan, schedule reached, unchanged Care placement, one physical journey per patient ([IPT] confirm_pickup; transport_one_physical_journey).
      if (ctx.b.planId !== plan.planId || r.current?.status !== 'ACCEPTED' || !due || !placement || placement.locationId !== j.allocatedLocationId) return conflict();
      if ([...journeys.values()].some((x) => x.patientId === r.patientId && x.journeyId !== j.journeyId && custodyActive(x))) return conflict();
      if (!equipmentOk(r) || !destinationRoomOk(r) || !hygieneOk(r)) return conflict();
      // A PERMANENT plan with a bed holds, or acquires in this same transaction, the destination reservation ([API] TR-07).
      if (permanentBed(r) && !destinationHeld(r)) {
        if (!bedReservable(plan.destinationBedId!, plan.destinationRoomId, r.requestId)) return conflict();
        reserveDestinationRow(r);
      }
      r.phase = 'PICKUP_CONFIRMED';
      j.takenAt ??= tick();
      // [EQ] § Matrica e gjendjeve: for Transport, IN_USE of the canonical reservation begins with the confirmed pickup (read by P16.08-B).
      const inUse = activeEquipment(r);
      if (inUse) inUse.startedAt ??= j.takenAt;
      bump(r);
      const step = id('transport', 'ab');
      event(r, 'transport.pickup.confirmed', step);
      return created(step);
    },
    startInternalTransportMovement: (ctx) => {
      const g = command(ctx, (r) => isAcceptedWorker(ctx, r), ['PICKUP_CONFIRMED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      // Equipment, destination and the bed reservation are re-checked at start ([IPT] start_transport; [API] TR-08).
      if (!equipmentOk(r) || !destinationRoomOk(r) || (permanentBed(r) && !destinationHeld(r))) return conflict();
      r.phase = 'IN_TRANSIT';
      r.taskStatus = 'IN_PROGRESS';
      bump(r);
      const step = id('transport', 'ab');
      event(r, 'transport.movement.started', step);
      return created(step);
    },
    confirmInternalTransportArrival: (ctx) => {
      const g = command(ctx, (r) => isAcceptedWorker(ctx, r), ['IN_TRANSIT']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const plan = effective(r);
      // The arrival names the effective plan and its destination room; a wrong room is refused ([IPT] confirm_arrival; TR-09).
      if (ctx.b.planId !== plan.planId || ctx.b.roomId !== plan.destinationRoomId) return conflict();
      r.phase = 'ARRIVED';
      bump(r);
      const step = id('transport', 'ab');
      event(r, 'transport.destination.arrived', step);
      return created(step);
    },
    submitInternalTransportHandover: (ctx) => {
      const g = command(ctx, (r) => isAcceptedWorker(ctx, r), ['ARRIVED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const receiver = shared.staff.get(ctx.b.receivingStaffId as string);
      // An active professional of the destination department, other than the worker ([IPT] submit_handover; steps CHECK). MOCK assumption: not a transport worker.
      if (!receiver || receiver.hospitalId !== r.hospitalId || !receiver.active || receiver.transportWorker || receiver.departmentId !== effective(r).destinationDepartmentId || receiver.staffId === actor().staffId) return conflict();
      r.phase = 'HANDOVER_PENDING';
      r.handoverSubmissionId = id('transport', 'ac');
      r.receivingStaffId = receiver.staffId;
      bump(r);
      event(r, 'transport.handover.submitted', r.handoverSubmissionId);
      return created(r.handoverSubmissionId);
    },
    confirmInternalTransportHandover: (ctx) => {
      const g = command(ctx, (r) => r.receivingStaffId === actor().staffId, ['HANDOVER_PENDING']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      // The exact open submission ([IPT] confirm_handover).
      if (ctx.b.submissionId !== r.handoverSubmissionId) return conflict();
      r.phase = 'HANDED_OVER';
      r.handoverConfirmed = true;
      bump(r);
      const step = id('transport', 'ab');
      // Handover is operational acceptance only: the Care placement is untouched here ([IPT] § Lëvizja e përkohshme).
      event(r, 'transport.handover.confirmed', step);
      return created(step);
    },
    applyInternalTransportCareLocationTransfer: (ctx) => {
      const g = command(ctx, (r) => isCareClinicianAt(ctx, r, effective(r).destinationDepartmentId), ['HANDED_OVER']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const plan = effective(r);
      if (r.kind !== 'PERMANENT' || r.appliedLocationId !== null) return conflict();
      const placement = currentPlacement(r.encounterId);
      // The expected placement must still be the current one. MOCK assumption: 409 EXPECTED_VERSION_CONFLICT.
      if (!placement || placement.locationId !== ctx.b.expectedLocationId) return stale();
      // Destination checks: Emergency hold, Care occupancy of the bed, and the reservation of the effective plan ([API] TR-API-14; § P14.01.01 F).
      if (shared.emergencyHolds.has(plan.destinationRoomId) || !roomUsable(plan.destinationRoomId, r.hospitalId)) return conflict();
      if (plan.destinationBedId !== null && (bedOccupant(plan.destinationBedId) || !destinationHeld(r))) return conflict();
      // ONE atomic Care change: the previous placement ends, the new one starts, the reservation is CONSUMED.
      placement.active = false;
      const locationId = id('transport', 'ad');
      shared.placements.set(locationId, { hospitalId: r.hospitalId, locationId, patientId: r.patientId, encounterId: r.encounterId, departmentId: plan.destinationDepartmentId, roomId: plan.destinationRoomId, bedId: plan.destinationBedId, active: true });
      if (plan.destinationBedId !== null) endDestination(r, 'CONSUMED');
      r.appliedLocationId = locationId;
      bump(r);
      event(r, 'transport.location.transferred', locationId);
      return created(locationId);
    },
    completeInternalTransportRequest: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['HANDED_OVER']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      // Native obligations: the applied Care transfer of a PERMANENT transport, and no open escalation ([IPT] finish_transport; [API] TR-API-15).
      if ((r.kind === 'PERMANENT' && r.appliedLocationId === null) || openEscalations(r) > 0) return conflict();
      r.phase = 'COMPLETED';
      r.taskStatus = 'COMPLETED';
      if (r.current) {
        r.current.status = 'FINISHED';
        r.current.endedAt = tick();
      }
      releaseEquipment(r, 'COMPLETED');
      // The journey (physical custody) ends with a return or a permanent transfer; a temporary outbound keeps it for the return ([IPT] § Lëvizja e përkohshme).
      const j = journeyOf(r);
      if (r.kind === 'PERMANENT' || r.purpose === 'RETURN') j.releasedAt = tick();
      bump(r);
      event(r, 'transport.request.completed', r.requestId);
      return created(r.requestId);
    },
    cancelInternalTransportRequest: (ctx) => {
      // Ordinary cancellation only before pickup and without an unresolved escalation ([IPT] finish_transport me anulim; [API] § Autoriteti).
      const g = command(ctx, (r) => isCoordinator(ctx, r), ['REQUESTED']);
      if ('reply' in g) return g.reply;
      const r = g.r;
      if (openEscalations(r) > 0) return conflict();
      r.phase = 'CANCELLED';
      r.taskStatus = 'CANCELLED';
      if (r.current && (r.current.status === 'OFFERED' || r.current.status === 'ACCEPTED')) {
        r.current.status = 'REVOKED';
        r.current.endedAt = tick();
      }
      releaseEquipment(r, 'CANCELLED');
      endDestination(r, 'CANCELLED');
      bump(r);
      event(r, 'transport.request.cancelled', r.requestId);
      return created(r.requestId);
    },
    createInternalTransportReturn: (ctx) => {
      const g = command(ctx, (r) => r.receivingStaffId === actor().staffId && r.handoverConfirmed, ['COMPLETED']);
      if ('reply' in g) return g.reply;
      const out = g.r;
      // Only the completed temporary outbound with open custody and no effective return ([IPT] create_return; transport_one_effective_return).
      if (!awaitingReturn(out) || returnsOf(out).some((x) => x.phase !== 'CANCELLED')) return conflict();
      const m = modes.get(ctx.b.modeId as string);
      if (!m || m.hospitalId !== out.hospitalId) return notFound();
      if (!m.active) return conflict();
      const original = shared.placements.get(journeyOf(out).allocatedLocationId)!;
      const from = effective(out);
      // The return destination is fixed to the original room and bed ([IPT] § Vendime: "Destinacioni i kthimit fiksohet nga vendosja origjinale").
      const ret = newRequest(
        ctx,
        { patientId: out.patientId, encounterId: out.encounterId, journeyId: out.journeyId, modeId: m.modeId, kind: 'TEMPORARY', purpose: 'RETURN', returnOf: out.requestId, originalLocationId: out.originalLocationId },
        {
          pickupDepartmentId: from.destinationDepartmentId,
          pickupRoomId: from.destinationRoomId,
          destinationDepartmentId: original.departmentId,
          destinationRoomId: original.roomId,
          destinationBedId: original.bedId,
          requestedAt: normalizeInstant(ctx.b.requestedAt),
        },
      );
      bump(out);
      event(out, 'transport.return.created', ret.requestId);
      return created(ret.requestId, 201);
    },

    // ---------------- escalation
    escalateInternalTransportRequest: (ctx) => {
      const g = command(
        ctx,
        // The coordinator manages; the accepted worker reports within its own responsibility ([IPT] escalate; [API] TR-API-15).
        (r) => (holds(ctx.hospitalId, 'transport.escalation.manage') && isCoordinator(ctx, r)) || (holds(ctx.hospitalId, 'transport.escalation.report') && isAcceptedWorker(ctx, r)),
        ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER'],
      );
      if ('reply' in g) return g.reply;
      const r = g.r;
      const e: EscalationRow = { escalationId: id('transport', 'ae'), reason: ctx.b.reason as string, open: true };
      r.escalations.push(e);
      bump(r);
      event(r, 'transport.condition.escalated', e.escalationId);
      return created(e.escalationId);
    },
    resolveInternalTransportEscalation: (ctx) => {
      const g = command(ctx, (r) => isCoordinator(ctx, r), null);
      if ('reply' in g) return g.reply;
      const r = g.r;
      const e = r.escalations.find((x) => x.escalationId === ctx.p.escalationId);
      if (!e) return notFound();
      if (!e.open) return conflict();
      e.open = false;
      bump(r);
      event(r, 'transport.condition.resolved', e.escalationId);
      return created(e.escalationId);
    },

    // ---------------- history
    listInternalTransportEvents: (ctx) => {
      const r = requestIn(ctx);
      if (!r) return notFound();
      return page([...r.events].sort(byNewest((e) => e.occurredAt, (e) => e.eventId)), ctx.req, ctx.op);
    },
    listInternalTransportPlans: (ctx) => {
      const r = requestIn(ctx);
      if (!r) return notFound();
      const eff = effective(r).planId;
      return page(
        [...r.plans]
          .sort(byNewest((p) => p.createdAt, (p) => p.planId))
          .map((p) => ({ planId: p.planId, revision: p.revision, effective: p.planId === eff, pickupRoomId: p.pickupRoomId, destinationRoomId: p.destinationRoomId, destinationBedId: p.destinationBedId, requestedAt: p.requestedAt, createdAt: p.createdAt })),
        ctx.req,
        ctx.op,
      );
    },
  };

  core.register(IT_PREFIX, h);

  return {
    requests,
    journeys,
    modes,
    destinationReservations,
    hygienePolicies,
    /** MOCK: the Hygiene verification of a room is approved / withdrawn (P02.10.01 evidence is outside this area). */
    setHygieneApproved(roomId: string, approved: boolean) {
      if (approved) hygieneApproved.add(roomId);
      else hygieneApproved.delete(roomId);
    },
  };
}

export type TransportModule = ReturnType<typeof installTransport>;
