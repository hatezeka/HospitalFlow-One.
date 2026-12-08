/**
 * Labelled MOCK: the Radiology module (P16.08-D) of the shared services
 * backend — the 38 operations under `/api/v1/hospitals/radiology` of the
 * pinned P15 contract.
 *
 * Lifecycle preconditions come from the narrative documents of the verified
 * P15 extraction, cited per rule as [RC] = radiology-coordination.md and
 * [RAPI] = radiology-management-api.md. Every rule the narrative does not
 * state is marked `MOCK assumption` here and listed (numbered) in
 * docs/p16-08/RADIOLOGY_LIFECYCLE.md § 6.
 *
 * Every command carries the ORDER version (catalog commands: the version of
 * the examination type) and an Idempotency-Key, except the creation of an
 * order ([RAPI] § Kontrata e implementimit: "versionin e porosisë ose të
 * përkufizimit të katalogut"); the core enforces the key, the published
 * bodies and the published response shapes.
 *
 * Equipment is the CANONICAL registry and the ONE temporal gate ([RC] § Porta
 * e përbashkët kohore): a schedule takes an interval RADIOLOGY row of
 * `core.shared.assetReservations` (`startsAt`/`endsAt` `[)`, confirmed) on a
 * canonical asset of `equipment.ts`, so an Equipment maintenance plan that
 * overlaps it is refused by Equipment, and a schedule that overlaps a
 * maintenance plan or an immediate hold is refused here. A restriction
 * recorded by Equipment is what Radiology sees (REVIEW_REQUIRED before the
 * start, INTERRUPTION_REQUIRED during use).
 *
 * Internal Transport stays authoritative for the journey ([RAPI] § Përgjegjësia):
 * a link only READS the transport request (patient, encounter, effective plan
 * revision, rooms, phase); nothing here moves a transport.
 *
 * The equipment-side fixtures (the RADIOLOGY_EQUIPMENT category and the
 * modalities) are seeded LAZILY by `commissionModalities()` — called by the
 * Radiology scenarios only — because the Equipment scenarios assert that
 * category absent (MOCK assumption 1). Org / Care / catalog fixtures are
 * seeded at install with fixed identifiers and instants only.
 *
 * It is NOT PostgreSQL: no real concurrency, authorization, RLS or clinical
 * validation is proven. Synthetic identifiers (`5e740000-`) and synthetic
 * catalog entries only: no real person, patient, modality vendor, device or
 * place. There is no RIS / PACS / DICOM: a study is metadata only, there is no
 * image, viewer or link; a report narrative is stored and returned exactly as
 * written by the synthetic author; nothing here interprets it.
 */
import { offsetMinutesAt } from '@/features/ops/hospital-time';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { fixedId, type AssetReservationRow, type Ctx, type Handler, type Reply, type ServicesCore, type StaffRow } from './core';
import { EQ, type installEquipment } from './equipment';
import { IT, IT_CODES, type installTransport } from './transport';

const R = (n: string) => fixedId('radiology', n);

export const RAD_PREFIX = '/api/v1/hospitals/radiology';

/** The synthetic world of the Radiology scenarios (identifiers only). Hospitals are shared with Transport, Equipment and Laboratory. */
export const RAD = {
  h1: IT.h1,
  h2: IT.h2,
  radDept: R('d01'),
  radDept2: R('d02'),
  wardA: R('d11'),
  radDeptH2: R('d91'),
  wardH2: R('d92'),
  // rooms of type RADIOLOGY (Org)
  room1: R('c0c01'),
  room2: R('c0c02'),
  roomDept2: R('c0c21'),
  roomH2: R('c0c91'),
  // staff
  doctorA: R('a0d01'),
  doctorOff: R('a0d02'),
  nurseA: R('a0e01'),
  operatorA: R('b0c01'),
  operatorB: R('b0c02'),
  radiologistA: R('b0c11'),
  radiologistB: R('b0c12'),
  radStaff2: R('b0c21'),
  admin: R('b0ad1'),
  admin2: R('b0ad2'),
  porterCoord: R('b0f02'),
  porter: R('b0f01'),
  doctorH2: R('a0d91'),
  radStaffH2: R('b0c91'),
  // Care (synthetic patients and encounters)
  patient1: R('fa001'),
  encounter1: R('fe001'),
  patient2: R('fa002'),
  encounter2: R('fe002'),
  patientH2: R('fa091'),
  encounterH2: R('fe091'),
  // professional specializations (Care; identifiers only)
  specialization: R('5a001'),
  specializationH2: R('5a091'),
  // catalog
  typeA: R('c0a01'),
  typeB: R('c0a02'),
  typeRetired: R('c0a03'),
  typeDept2: R('c0a21'),
  typeH2: R('c0a91'),
  revA: R('c1a01'),
  revB: R('c1a02'),
  revRetired: R('c1a03'),
  revDept2: R('c1a21'),
  revH2: R('c1a91'),
  reqFasting: R('c3a01'),
  reqConsent: R('c3a02'),
  reqNote: R('c3a03'),
  // canonical modalities (Equipment registry; seeded lazily)
  catRadiology: R('ca081'),
  modality1: R('ab001'),
  modality2: R('ab002'),
  modality3: R('ab003'),
  modalityDept2: R('ab021'),
} as const;

/** The narrative role matrix ([RC] § Autorizimi, RLS dhe kufiri PostgreSQL). */
const CARE = [
  'radiology.catalog.read',
  'radiology.request.read',
  'radiology.preparation.record',
  'radiology.transport.coordinate',
  'radiology.report.read.released',
  'radiology.report.acknowledge',
  'radiology.history.read',
] as const;
export const RAD_CODES = {
  doctor: [...CARE, 'radiology.request.create', 'radiology.request.cancel'],
  nurse: CARE,
  radiology: [
    'radiology.catalog.read',
    'radiology.request.read',
    'radiology.request.review',
    'radiology.request.complete',
    'radiology.schedule.create',
    'radiology.schedule.reschedule',
    'radiology.equipment.reserve',
    'radiology.preparation.record',
    'radiology.arrival.confirm',
    'radiology.examination.assign',
    'radiology.examination.accept',
    'radiology.examination.execute',
    'radiology.examination.complete',
    'radiology.examination.authorize',
    'radiology.study.register',
    'radiology.report.assign',
    'radiology.report.record',
    'radiology.report.verify',
    'radiology.report.release',
    'radiology.report.correct',
    'radiology.history.read',
  ],
  admin: ['radiology.catalog.read', 'radiology.catalog.manage'],
} as const;

const at = (codes: readonly string[]) => ({ [RAD.h1]: codes });
/** Synthetic actors (codes + staff identity). */
export const RAD_ACTORS = {
  doctorA: { name: 'rad-doctor-a', codes: at(RAD_CODES.doctor), staffId: RAD.doctorA },
  /** A doctor of the same ward outside the Care team of the synthetic encounters. */
  doctorOff: { name: 'rad-doctor-off', codes: at(RAD_CODES.doctor), staffId: RAD.doctorOff },
  nurseA: { name: 'rad-nurse-a', codes: at(RAD_CODES.nurse), staffId: RAD.nurseA },
  /** Radiology staff (operators) without the revision's specialization. */
  operatorA: { name: 'rad-operator-a', codes: at(RAD_CODES.radiology), staffId: RAD.operatorA },
  operatorB: { name: 'rad-operator-b', codes: at(RAD_CODES.radiology), staffId: RAD.operatorB },
  /** Radiology staff with the revision's specialization (report author, verifier, releaser, clearance). */
  radiologistA: { name: 'rad-radiologist-a', codes: at(RAD_CODES.radiology), staffId: RAD.radiologistA },
  radiologistB: { name: 'rad-radiologist-b', codes: at(RAD_CODES.radiology), staffId: RAD.radiologistB },
  /** Radiology staff of ANOTHER radiology department of h1. */
  radStaff2: { name: 'rad-staff-dept2', codes: at(RAD_CODES.radiology), staffId: RAD.radStaff2 },
  /** Catalog administrator of the radiology department; `admin2` of the other radiology department. */
  admin: { name: 'rad-admin', codes: at(RAD_CODES.admin), staffId: RAD.admin },
  admin2: { name: 'rad-admin-dept2', codes: at(RAD_CODES.admin), staffId: RAD.admin2 },
  /** Operator A without `radiology.equipment.reserve`. */
  operatorNoReserve: { name: 'rad-operator-no-reserve', codes: at(RAD_CODES.radiology.filter((c) => c !== 'radiology.equipment.reserve')), staffId: RAD.operatorA },
  doctorH2: { name: 'rad-doctor-h2', codes: { [RAD.h2]: RAD_CODES.doctor }, staffId: RAD.doctorH2 },
  radStaffH2: { name: 'rad-staff-h2', codes: { [RAD.h2]: RAD_CODES.radiology }, staffId: RAD.radStaffH2 },
  /** A member of h1 without any radiology code. */
  none: { name: 'rad-none', codes: at([]), staffId: RAD.doctorA },
  // ---- cross-domain perspectives (one staff identity, the codes of both narratives)
  /** The Internal Transport clinician A (Care team of IT encounter 1) who also orders radiology for that encounter. */
  itClinician: { name: 'rad-it-clinician-a', codes: at([...IT_CODES.clinician, ...RAD_CODES.doctor]), staffId: IT.clinicianA },
  /** Operator A as the receiving professional of the transport (handover confirmation, return creation and pickup). */
  operatorTransport: { name: 'rad-operator-transport', codes: at([...RAD_CODES.radiology, ...IT_CODES.clinician]), staffId: RAD.operatorA },
  /** Transport coordinator and worker of the radiology department (the return leg is coordinated from there). */
  porterCoord: { name: 'rad-porter-coordinator', codes: at(IT_CODES.coordinator), staffId: RAD.porterCoord },
  porter: { name: 'rad-porter', codes: at(IT_CODES.worker), staffId: RAD.porter },
} as const;

// ---------------------------------------------------------------- radiology state

type TaskStatus = 'PENDING' | 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'COMPLETED' | 'CANCELLED';
type Requirement = { requirementId: string; code: string; label: string; required: boolean; validityMinutes: number | null };
type RevisionRow = {
  hospitalId: string;
  revisionId: string;
  typeId: string;
  departmentId: string;
  code: string;
  revision: number;
  label: string;
  modality: string;
  durationSeconds: number;
  requiresStudy: boolean;
  equipmentCategory: string;
  equipmentCapability: string;
  specializationId: string;
  publishedAt: string;
  requirements: Requirement[];
};
type TypeRow = { hospitalId: string; departmentId: string; typeId: string; code: string; active: boolean; version: number; revisions: string[] };
type HistoryRow = { eventId: string; eventType: string; resourceId: string; recordedAt: string };
type OrderRow = {
  hospitalId: string;
  orderId: string;
  patientId: string;
  encounterId: string;
  sourceDepartmentId: string;
  departmentId: string;
  requesterStaffId: string;
  version: number;
  orderedAt: string;
  status: 'OPEN' | 'COMPLETED' | 'CANCELLED';
  priority: string;
  itemIds: string[];
  history: HistoryRow[];
};
type Assignment = { assignmentId: string; staffId: string; status: 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'REPLACED' };
type ItemRow = {
  itemId: string;
  orderId: string;
  type: TypeRow;
  rev: RevisionRow;
  reviewedAt: string | null;
  disposition: 'REJECTED' | 'CANCELLED' | null;
  taskStatus: TaskStatus;
  assignments: Assignment[];
  reporterStaffId: string | null;
  schedules: string[];
  executionId: string | null;
  versions: string[];
  releases: string[];
  effectiveReleaseId: string | null;
};
type Evidence = { evidenceId: string; requirementId: string; ready: boolean; recordedByStaffId: string; recordedAt: string; expiresAt: string | null };
type LinkRow = { linkId: string; transportRequestId: string; leg: 'OUTBOUND' | 'RETURN'; linkedRevision: number };
type ScheduleRow = {
  scheduleId: string;
  itemId: string;
  revision: number;
  assetId: string;
  roomId: string;
  operatorStaffId: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  endReason: 'RESCHEDULED' | 'CANCELLED' | 'MISSED' | 'COMPLETED' | null;
  reservationId: string;
  generation: number;
  evidence: Evidence[];
  clearance: { clearanceId: string; approved: boolean; recordedByStaffId: string; recordedAt: string } | null;
  arrival: { arrivalId: string; receivedByStaffId: string; arrivedAt: string } | null;
  links: LinkRow[];
};
type ExecutionRow = { executionId: string; itemId: string; scheduleId: string; state: 'RUNNING' | 'COMPLETED' | 'INTERRUPTED'; startedAt: string; endedAt: string | null; generationAtStart: number; studies: string[] };
type StudyRow = { studyId: string; hospitalId: string; executionId: string; sourceSystem: string; accession: string; externalId: string | null; studyUid: string | null; registeredAt: string };
type VersionRow = {
  versionId: string;
  itemId: string;
  number: number;
  authorStaffId: string;
  recordedAt: string;
  submitted: boolean;
  approved: boolean | null;
  rejectionReason: string | null;
  releaseId: string | null;
  replacesNumber: number | null;
  correctionReason: string | null;
  narrative: string;
  studyId: string | null;
};
type ReleaseRow = { releaseId: string; itemId: string; versionId: string; number: number; effective: boolean; important: boolean; releasedAt: string; narrative: string; studyId: string | null; acks: Map<string, { acknowledgementId: string; at: string }> };

const SEEDED_AT = '2027-05-01T08:00:00.000Z';
const OPEN_PHASES = ['PLANNED', 'CONFIRMED'];
const TRANSPORT_ARRIVED = ['ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER', 'COMPLETED'];
const TRANSPORT_HANDED = ['HANDED_OVER', 'COMPLETED'];

export function installRadiology(core: ServicesCore, equipment: ReturnType<typeof installEquipment>, transport: ReturnType<typeof installTransport>) {
  const { shared } = core;
  const { id, tick, now, resource, error, invalid, notFound, conflict, stale, page, actorStaff } = core.kit;
  const forbidden = () => error(403, 'PERMISSION_DENIED');

  // ---------------------------------------------------------------- seed (fixed identifiers and instants only)
  shared.zones[RAD.h1] ??= 'Europe/Berlin';
  shared.zones[RAD.h2] ??= 'Asia/Tokyo';
  /** Radiology (examination) departments and the Care departments that order from them. */
  const radDepartments = new Map<string, string>([
    [RAD.radDept, RAD.h1],
    [RAD.radDept2, RAD.h1],
    [RAD.radDeptH2, RAD.h2],
  ]);
  /** MOCK assumption 2: the rooms of type RADIOLOGY are the rooms this module registers (Org has no room type in the shared MOCK). */
  const radiologyRooms = new Set<string>([RAD.room1, RAD.room2, RAD.roomDept2, RAD.roomH2]);
  for (const [hospitalId, roomId, departmentId] of [
    [RAD.h1, RAD.room1, RAD.radDept],
    [RAD.h1, RAD.room2, RAD.radDept],
    [RAD.h1, RAD.roomDept2, RAD.radDept2],
    [RAD.h2, RAD.roomH2, RAD.radDeptH2],
  ] as const)
    shared.rooms.set(roomId, { hospitalId, roomId, departmentId, active: true });
  const staffRow = (hospitalId: string, staffId: string, staffCode: string, departmentId: string, flags: Partial<StaffRow> = {}): StaffRow => ({ hospitalId, staffId, staffCode, departmentId, active: true, transportWorker: false, ...flags });
  /** Radiology staff of their department (identifier flag only; never a role grant on the client). */
  const radStaff = new Set<string>([RAD.operatorA, RAD.operatorB, RAD.radiologistA, RAD.radiologistB, RAD.radStaff2, RAD.radStaffH2]);
  /** Catalog administrators of their department. */
  const catalogAdmins = new Set<string>([RAD.admin, RAD.admin2]);
  /** Active professional specializations (Care). */
  const specializations = new Map<string, string>([
    [RAD.specialization, RAD.h1],
    [RAD.specializationH2, RAD.h2],
  ]);
  const staffSpecializations = new Map<string, Set<string>>([
    [RAD.radiologistA, new Set([RAD.specialization])],
    [RAD.radiologistB, new Set([RAD.specialization])],
    [RAD.radStaffH2, new Set([RAD.specializationH2])],
  ]);
  for (const s of [
    staffRow(RAD.h1, RAD.doctorA, 'RDR-A1', RAD.wardA),
    staffRow(RAD.h1, RAD.doctorOff, 'RDR-A2', RAD.wardA),
    staffRow(RAD.h1, RAD.nurseA, 'RNR-A1', RAD.wardA),
    staffRow(RAD.h1, RAD.operatorA, 'ROP-A1', RAD.radDept),
    staffRow(RAD.h1, RAD.operatorB, 'ROP-A2', RAD.radDept),
    staffRow(RAD.h1, RAD.radiologistA, 'RRA-A1', RAD.radDept),
    staffRow(RAD.h1, RAD.radiologistB, 'RRA-A2', RAD.radDept),
    staffRow(RAD.h1, RAD.radStaff2, 'ROP-B1', RAD.radDept2),
    staffRow(RAD.h1, RAD.admin, 'RAD-AD1', RAD.radDept),
    staffRow(RAD.h1, RAD.admin2, 'RAD-AD2', RAD.radDept2),
    staffRow(RAD.h1, RAD.porterCoord, 'RPC-A1', RAD.radDept),
    staffRow(RAD.h1, RAD.porter, 'RPT-A1', RAD.radDept, { transportWorker: true }),
    staffRow(RAD.h2, RAD.doctorH2, 'RDR-H2', RAD.wardH2),
    staffRow(RAD.h2, RAD.radStaffH2, 'ROP-H2', RAD.radDeptH2),
  ])
    shared.staff.set(s.staffId, s);
  for (const [encounterId, patientId, hospitalId, reference, team] of [
    [RAD.encounter1, RAD.patient1, RAD.h1, 'SYN-RAD-001', [RAD.doctorA, RAD.nurseA]],
    [RAD.encounter2, RAD.patient2, RAD.h1, 'SYN-RAD-002', [RAD.doctorA]],
    [RAD.encounterH2, RAD.patientH2, RAD.h2, 'SYN-RAD-H2', [RAD.doctorH2]],
  ] as const) {
    shared.encounters.set(encounterId, { hospitalId, encounterId, patientId, active: true, patientReference: reference });
    shared.careTeams.set(encounterId, new Set(team));
  }

  const types = new Map<string, TypeRow>();
  const revisions = new Map<string, RevisionRow>();
  const seedType = (t: { hospitalId: string; departmentId: string; typeId: string; code: string; active: boolean; rev: Omit<RevisionRow, 'hospitalId' | 'typeId' | 'departmentId' | 'code' | 'revision' | 'publishedAt'> }) => {
    const rev: RevisionRow = { ...t.rev, hospitalId: t.hospitalId, typeId: t.typeId, departmentId: t.departmentId, code: t.code, revision: 1, publishedAt: SEEDED_AT };
    revisions.set(rev.revisionId, rev);
    // MOCK assumption 3: a seeded type was configured (version 0) and published once (version 1).
    types.set(t.typeId, { hospitalId: t.hospitalId, departmentId: t.departmentId, typeId: t.typeId, code: t.code, active: t.active, version: 1, revisions: [rev.revisionId] });
  };
  const imaging = { equipmentCategory: 'RADIOLOGY_EQUIPMENT', equipmentCapability: 'IMAGING_SUPPORT' };
  seedType({
    hospitalId: RAD.h1,
    departmentId: RAD.radDept,
    typeId: RAD.typeA,
    code: 'SYN_XRAY_A',
    active: true,
    rev: {
      revisionId: RAD.revA,
      label: 'Synthetic projection examination A',
      modality: 'XRAY',
      durationSeconds: 900,
      requiresStudy: true,
      specializationId: RAD.specialization,
      ...imaging,
      requirements: [
        { requirementId: RAD.reqFasting, code: 'SYN_FASTING', label: 'Synthetic preparation step 1', required: true, validityMinutes: 240 },
        { requirementId: RAD.reqConsent, code: 'SYN_FORM', label: 'Synthetic preparation step 2', required: true, validityMinutes: null },
        { requirementId: RAD.reqNote, code: 'SYN_NOTE', label: 'Synthetic optional note', required: false, validityMinutes: null },
      ],
    },
  });
  seedType({
    hospitalId: RAD.h1,
    departmentId: RAD.radDept,
    typeId: RAD.typeB,
    code: 'SYN_SOUND_B',
    active: true,
    rev: { revisionId: RAD.revB, label: 'Synthetic sound examination B', modality: 'ULTRASOUND', durationSeconds: 1200, requiresStudy: false, specializationId: RAD.specialization, ...imaging, requirements: [] },
  });
  // MOCK fixture: an inactive catalog entry (not listed, refused on order).
  seedType({
    hospitalId: RAD.h1,
    departmentId: RAD.radDept,
    typeId: RAD.typeRetired,
    code: 'SYN_RETIRED_C',
    active: false,
    rev: { revisionId: RAD.revRetired, label: 'Synthetic retired examination C', modality: 'OTHER', durationSeconds: 600, requiresStudy: false, specializationId: RAD.specialization, ...imaging, requirements: [] },
  });
  seedType({
    hospitalId: RAD.h1,
    departmentId: RAD.radDept2,
    typeId: RAD.typeDept2,
    code: 'SYN_XRAY_D2',
    active: true,
    rev: { revisionId: RAD.revDept2, label: 'Synthetic examination of department 2', modality: 'XRAY', durationSeconds: 900, requiresStudy: false, specializationId: RAD.specialization, ...imaging, requirements: [] },
  });
  seedType({
    hospitalId: RAD.h2,
    departmentId: RAD.radDeptH2,
    typeId: RAD.typeH2,
    code: 'SYN_XRAY_H2',
    active: true,
    rev: { revisionId: RAD.revH2, label: 'Synthetic examination H2', modality: 'XRAY', durationSeconds: 900, requiresStudy: false, specializationId: RAD.specializationH2, ...imaging, requirements: [] },
  });
  const latestRevision = (t: TypeRow) => (t.revisions.length ? revisions.get(t.revisions[t.revisions.length - 1])! : null);

  const orders = new Map<string, OrderRow>();
  const items = new Map<string, ItemRow>();
  const schedules = new Map<string, ScheduleRow>();
  const executions = new Map<string, ExecutionRow>();
  const studies = new Map<string, StudyRow>();
  const versions = new Map<string, VersionRow>();
  const releases = new Map<string, ReleaseRow>();

  // ---------------------------------------------------------------- context
  const staffOf = (ctx: Ctx) => actorStaff(ctx.hospitalId);
  /** Care context: the acting staff is in the current Care team of the order's encounter ([RC] § Autorizimi: Konteksti). */
  const isCare = (s: StaffRow | null, o: OrderRow): s is StaffRow => !!s && (shared.careTeams.get(o.encounterId)?.has(s.staffId) ?? false);
  /** Radiology context: radiology staff of the order's examination department. */
  const isRad = (s: StaffRow | null, o: OrderRow): s is StaffRow => !!s && radStaff.has(s.staffId) && s.departmentId === o.departmentId;
  /** The ordering doctor's context: Care team AND the source department ([RC] "DOCTOR në departamentin burimor dhe ekipin aktiv Care"). */
  const isOrderingCare = (s: StaffRow | null, o: OrderRow): s is StaffRow => isCare(s, o) && s.departmentId === o.sourceDepartmentId;
  const specialized = (s: StaffRow | null, rev: RevisionRow) => !!s && (staffSpecializations.get(s.staffId)?.has(rev.specializationId) ?? false);
  /** [RAPI]: the order list is limited to active Care or the radiology department; otherwise the published 404 (MOCK assumption 4). */
  const sees = (ctx: Ctx, o: OrderRow) => isCare(staffOf(ctx), o) || isRad(staffOf(ctx), o);
  const orderIn = (ctx: Ctx, orderId: string | undefined) => {
    const o = orderId ? orders.get(orderId) : undefined;
    return o && o.hospitalId === ctx.hospitalId ? o : null;
  };
  const itemIn = (ctx: Ctx, itemId: string) => {
    const i = items.get(itemId);
    return i && orderIn(ctx, i.orderId) ? i : null;
  };
  const scheduleIn = (ctx: Ctx, scheduleId: string) => {
    const s = schedules.get(scheduleId);
    return s && itemIn(ctx, s.itemId) ? s : null;
  };
  const executionIn = (ctx: Ctx, executionId: string) => {
    const e = executions.get(executionId);
    return e && itemIn(ctx, e.itemId) ? e : null;
  };
  const versionIn = (ctx: Ctx, versionId: string) => {
    const v = versions.get(versionId);
    return v && itemIn(ctx, v.itemId) ? v : null;
  };
  const releaseIn = (ctx: Ctx, releaseId: string) => {
    const r = releases.get(releaseId);
    return r && itemIn(ctx, r.itemId) ? r : null;
  };
  const orderOf = (i: ItemRow) => orders.get(i.orderId)!;

  /** Commands: 404 (not in this hospital), then the ORDER version, then the acting context (403), then the state (409). */
  type Guard = { reply: Reply } | { o: OrderRow; s: StaffRow };
  function command(ctx: Ctx, o: OrderRow | null, context: (s: StaffRow | null, o: OrderRow) => boolean): Guard {
    if (!o) return { reply: notFound() };
    if (ctx.b.version !== o.version) return { reply: stale() };
    const s = staffOf(ctx);
    if (!s || !context(s, o)) return { reply: forbidden() };
    if (o.status !== 'OPEN') return { reply: conflict() };
    return { o, s };
  }
  const result = (field: string, value: string): Reply => resource({ [field]: value });
  /** MOCK assumption 5: every applied command raises the order version by one and appends one history event. */
  const applied = (o: OrderRow, eventType: string, resourceId: string, field: string, value: string): Reply => {
    o.version += 1;
    o.history.push({ eventId: id('radiology', '0e'), eventType, resourceId, recordedAt: tick() });
    return result(field, value);
  };

  // ---------------------------------------------------------------- derived facts
  const reservationOf = (s: ScheduleRow) => shared.assetReservations.get(s.reservationId)!;
  /** The canonical phase of a reservation ([RC] § Porta e përbashkët kohore; the same reading as Equipment). */
  function phaseOf(r: AssetReservationRow): string {
    if (r.releasedAt !== null) return r.endReason ?? 'RELEASED';
    const t = now();
    if (!r.startsAt) return r.startedAt ? 'ACTIVE' : 'IMMEDIATE_HELD';
    if (r.startedAt) return t >= Date.parse(r.endsAt!) ? 'OVERRUN' : 'ACTIVE';
    if (t >= Date.parse(r.endsAt!)) return 'MISSED_PENDING';
    return r.confirmedAt ? 'CONFIRMED' : 'PLANNED';
  }
  /** The asset is still the one the schedule was taken on: eligible and the same safety generation. */
  const assetSound = (assetId: string, generation: number) => equipment.eligible(assetId) && equipment.facts(assetId).generation === generation;
  /** [RC]: a technical restriction before the start projects REVIEW_REQUIRED (the stored phase is unchanged). */
  const itemPhase = (s: ScheduleRow) => {
    const p = phaseOf(reservationOf(s));
    return OPEN_PHASES.includes(p) && !assetSound(s.assetId, s.generation) ? 'REVIEW_REQUIRED' : p;
  };
  /** [RC]: a restriction during use projects INTERRUPTION_REQUIRED (the reservation stays). */
  const executionStatus = (e: ExecutionRow) => (e.state === 'RUNNING' && !assetSound(schedules.get(e.scheduleId)!.assetId, e.generationAtStart) ? 'INTERRUPTION_REQUIRED' : e.state);
  const latestSchedule = (i: ItemRow) => (i.schedules.length ? schedules.get(i.schedules[i.schedules.length - 1])! : null);
  const openSchedule = (i: ItemRow) => {
    const s = latestSchedule(i);
    return s && s.endReason === null ? s : null;
  };
  const executionOf = (i: ItemRow) => (i.executionId ? executions.get(i.executionId)! : null);
  const resolved = (i: ItemRow) => i.disposition !== null || i.effectiveReleaseId !== null;
  const currentAssignment = (i: ItemRow) => i.assignments.find((a) => a.status === 'OFFERED' || a.status === 'ACCEPTED') ?? null;
  const acceptedOperator = (i: ItemRow) => i.assignments.find((a) => a.status === 'ACCEPTED')?.staffId ?? null;
  /** A version neither released nor rejected (one at a time; a pending correction blocks closure). */
  const openVersion = (i: ItemRow) => i.versions.map((v) => versions.get(v)!).find((v) => v.releaseId === null && v.approved !== false) ?? null;
  const transportOf = (requestId: string) => transport.requests.get(requestId) ?? null;
  const effectivePlan = (requestId: string) => {
    const r = transportOf(requestId)!;
    return r.plans[r.plans.length - 1];
  };
  /** A link is usable only while its plan revision is the transport's effective one ([RC]: "Ndryshimi i revizionit … bllokon"). */
  const linkCurrent = (l: LinkRow) => effectivePlan(l.transportRequestId).revision === l.linkedRevision;
  const outboundOf = (s: ScheduleRow) => s.links.find((l) => l.leg === 'OUTBOUND') ?? null;
  const zoneOf = (hospitalId: string) => shared.zones[hospitalId] ?? 'Europe/Berlin';
  /**
   * `startsAt` with `Z` or an offset that matches the hospital zone at that
   * instant ([RAPI] P02.07 time_input). MOCK assumption 6: a mismatched
   * offset is a 400 REQUEST_VALIDATION_FAILED.
   */
  function instantOf(value: string, zone: string): number | null {
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) return null;
    if (value.endsWith('Z')) return ms;
    const m = /([+-])(\d\d):(\d\d)$/.exec(value);
    if (!m) return null;
    const offset = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
    return offset === offsetMinutesAt(ms, zone) ? ms : null;
  }
  const overlaps = (aFrom: number, aTo: number, bFrom: string, bTo: string) => aFrom < Date.parse(bTo) && Date.parse(bFrom) < aTo;
  /**
   * The canonical temporal gate for one asset and interval ([RC] § Matrica e
   * përputhshmërisë): an immediate hold or a started use refuses every new
   * plan; another plan refuses only an overlap (`[)`, adjacent bounds allowed).
   */
  function assetFree(assetId: string, from: number, to: number, except: string | null): boolean {
    return [...shared.assetReservations.values()]
      .filter((r) => r.assetId === assetId && r.releasedAt === null && r.reservationId !== except)
      .every((r) => !!r.startsAt && !r.startedAt && !overlaps(from, to, r.startsAt, r.endsAt!));
  }
  /** Eligibility of an asset for a revision in a room ([RC] § Orari: active, operable, category and capability, located in the room, released on the current generation). */
  function assetEligibleFor(hospitalId: string, assetId: string, rev: RevisionRow, roomId: string): boolean {
    const a = shared.assets.get(assetId);
    if (!a || a.hospitalId !== hospitalId || a.equipment === undefined) return false;
    return a.kind === rev.equipmentCategory && equipment.capabilities(assetId).includes(rev.equipmentCapability) && equipment.roomOf(assetId) === roomId && equipment.eligible(assetId);
  }
  /** [RC] § Orari: the room and the operator have their own no-overlap exclusions (open schedules only). */
  const busy = (field: 'roomId' | 'operatorStaffId', value: string, from: number, to: number, except: string | null) =>
    [...schedules.values()].some((s) => s.scheduleId !== except && s.endReason === null && s[field] === value && overlaps(from, to, s.startsAt, s.endsAt));

  // ---------------------------------------------------------------- projections (exactly the published shapes)
  const orderRow = (o: OrderRow) => {
    const list = o.itemIds.map((x) => items.get(x)!);
    return {
      orderId: o.orderId,
      patientId: o.patientId,
      encounterId: o.encounterId,
      sourceDepartmentId: o.sourceDepartmentId,
      departmentId: o.departmentId,
      requesterStaffId: o.requesterStaffId,
      version: o.version,
      orderedAt: o.orderedAt,
      status: o.status,
      priority: o.priority,
      totalItems: list.length,
      resolvedItems: list.filter(resolved).length,
    };
  };
  const itemRow = (i: ItemRow) => {
    const s = latestSchedule(i);
    const e = executionOf(i);
    return {
      itemId: i.itemId,
      code: i.type.code,
      examRevisionId: i.rev.revisionId,
      reviewedAt: i.reviewedAt,
      disposition: i.disposition,
      taskStatus: i.taskStatus,
      executionId: i.executionId,
      executionStatus: e ? executionStatus(e) : null,
      latestScheduleId: s?.scheduleId ?? null,
      reservationPhase: s ? itemPhase(s) : null,
      arrivalId: s?.arrival?.arrivalId ?? null,
      effectiveReleaseId: i.effectiveReleaseId,
    };
  };
  const catalogRow = (t: TypeRow) => {
    const r = latestRevision(t)!;
    return { typeId: t.typeId, code: t.code, version: t.version, revisionId: r.revisionId, revision: r.revision, label: r.label, modality: r.modality, durationSeconds: r.durationSeconds, requiresStudy: r.requiresStudy };
  };
  const revisionRow = (r: RevisionRow) => ({
    revisionId: r.revisionId,
    typeId: r.typeId,
    departmentId: r.departmentId,
    code: r.code,
    revision: r.revision,
    label: r.label,
    modality: r.modality,
    durationSeconds: r.durationSeconds,
    requiresStudy: r.requiresStudy,
    equipmentCategory: r.equipmentCategory,
    equipmentCapability: r.equipmentCapability,
    specializationId: r.specializationId,
    publishedAt: r.publishedAt,
    requirements: r.requirements.map((q) => ({ ...q })),
  });
  const scheduleRow = (s: ScheduleRow) => {
    const res = reservationOf(s);
    const i = items.get(s.itemId)!;
    const e = i.executionId && executions.get(i.executionId)!.scheduleId === s.scheduleId ? executions.get(i.executionId)! : null;
    return {
      scheduleId: s.scheduleId,
      revision: s.revision,
      assetId: s.assetId,
      roomId: s.roomId,
      operatorStaffId: s.operatorStaffId,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      timeZone: s.timeZone,
      endReason: s.endReason,
      reservationId: s.reservationId,
      reservationPhase: phaseOf(res),
      confirmedAt: res.confirmedAt ?? null,
      startedAt: res.startedAt ?? null,
      releasedAt: res.releasedAt,
      executionId: e?.executionId ?? null,
      executionState: e?.state ?? null,
      executionEndedAt: e?.endedAt ?? null,
    };
  };
  /** The latest evidence per requirement ([RC] § Përgatitja: "Evidenca më e fundit … për çdo kërkesë"). */
  const latestEvidence = (s: ScheduleRow, requirementId: string) => [...s.evidence].reverse().find((x) => x.requirementId === requirementId) ?? null;
  const preparationView = (s: ScheduleRow) => {
    const i = items.get(s.itemId)!;
    return {
      scheduleId: s.scheduleId,
      arrival: s.arrival ? { ...s.arrival } : null,
      clearance: s.clearance ? { ...s.clearance } : null,
      requirements: i.rev.requirements.map((q) => {
        const ev = latestEvidence(s, q.requirementId);
        return {
          requirementId: q.requirementId,
          code: q.code,
          label: q.label,
          required: q.required,
          validityMinutes: q.validityMinutes,
          evidence: ev ? { evidenceId: ev.evidenceId, ready: ev.ready, recordedByStaffId: ev.recordedByStaffId, recordedAt: ev.recordedAt, expiresAt: ev.expiresAt } : null,
        };
      }),
    };
  };
  const versionRow = (v: VersionRow) => ({
    versionId: v.versionId,
    number: v.number,
    authorStaffId: v.authorStaffId,
    recordedAt: v.recordedAt,
    submitted: v.submitted,
    approved: v.approved,
    rejectionReason: v.rejectionReason,
    releaseId: v.releaseId,
    replacesNumber: v.replacesNumber,
    correctionReason: v.correctionReason,
    narrative: v.narrative,
    studyId: v.studyId,
  });
  /** `acknowledgedAt` is the READING actor's acknowledgement of this exact release (MOCK assumption 7: per reader). */
  const releaseRow = (ctx: Ctx, r: ReleaseRow) => {
    const s = staffOf(ctx);
    return {
      releaseId: r.releaseId,
      itemId: r.itemId,
      versionId: r.versionId,
      number: r.number,
      effective: r.effective,
      important: r.important,
      releasedAt: r.releasedAt,
      narrative: r.narrative,
      studyId: r.studyId,
      acknowledgedAt: (s && r.acks.get(s.staffId)?.at) ?? null,
    };
  };
  const newest = <T,>(rows: readonly T[]) => [...rows].reverse();

  // ---------------------------------------------------------------- shared command frames
  type ItemGuard = { reply: Reply } | { o: OrderRow; s: StaffRow; i: ItemRow };
  function itemCommand(ctx: Ctx, context: (s: StaffRow | null, o: OrderRow, i: ItemRow) => boolean): ItemGuard {
    const i = itemIn(ctx, ctx.p.itemId);
    const g = command(ctx, i ? orderOf(i) : null, (s, o) => context(s, o, i!));
    return 'reply' in g ? g : { ...g, i: i! };
  }
  type ScheduleGuard = { reply: Reply } | { o: OrderRow; s: StaffRow; i: ItemRow; sc: ScheduleRow };
  function scheduleCommand(ctx: Ctx, context: (s: StaffRow | null, o: OrderRow, i: ItemRow, sc: ScheduleRow) => boolean): ScheduleGuard {
    const sc = scheduleIn(ctx, ctx.p.scheduleId);
    const i = sc ? items.get(sc.itemId)! : null;
    const g = command(ctx, i ? orderOf(i) : null, (s, o) => context(s, o, i!, sc!));
    return 'reply' in g ? g : { ...g, i: i!, sc: sc! };
  }
  type VersionGuard = { reply: Reply } | { o: OrderRow; s: StaffRow; i: ItemRow; v: VersionRow };
  function versionCommand(ctx: Ctx, context: (s: StaffRow, o: OrderRow, i: ItemRow, v: VersionRow) => boolean): VersionGuard {
    const v = versionIn(ctx, ctx.p.versionId);
    const i = v ? items.get(v.itemId)! : null;
    const g = command(ctx, i ? orderOf(i) : null, (s, o) => isRad(s, o) && context(s!, o, i!, v!));
    return 'reply' in g ? g : { ...g, i: i!, v: v! };
  }

  /**
   * Shared by schedule and reschedule ([RC] § Orari dhe riplanifikimi;
   * [RAPI] § Katalogu, porositë dhe planifikimi): the item reviewed and
   * accepted, its operator offer accepted, no execution; the room an active
   * RADIOLOGY room of the hospital; the asset eligible for the revision and
   * located in the room; the interval free on the asset (the canonical
   * gate), in the room and for the operator. MOCK assumption 8: an interval
   * that starts in the past is a 409.
   */
  function reserve(ctx: Ctx, g: { o: OrderRow; s: StaffRow; i: ItemRow }, previous: ScheduleRow | null): Reply {
    const { o, s, i } = g;
    const b = ctx.b as { assetId: string; roomId: string; startsAt: string };
    const zone = zoneOf(ctx.hospitalId);
    const from = instantOf(b.startsAt, zone);
    if (from === null) return invalid();
    if (i.reviewedAt === null || i.disposition !== null || i.executionId !== null || i.taskStatus !== 'ACCEPTED') return conflict();
    const operator = acceptedOperator(i);
    const room = shared.rooms.get(b.roomId);
    if (!operator || !room || room.hospitalId !== ctx.hospitalId || !room.active || !radiologyRooms.has(b.roomId)) return conflict();
    const to = from + i.rev.durationSeconds * 1000;
    const except = previous?.reservationId ?? null;
    if (from < now() || !assetEligibleFor(ctx.hospitalId, b.assetId, i.rev, b.roomId) || !assetFree(b.assetId, from, to, except)) return conflict();
    if (busy('roomId', b.roomId, from, to, previous?.scheduleId ?? null) || busy('operatorStaffId', operator, from, to, previous?.scheduleId ?? null)) return conflict();
    if (previous) {
      previous.endReason = 'RESCHEDULED';
      const old = reservationOf(previous);
      old.releasedAt = tick();
      old.endReason = 'RELEASED';
    }
    const res: AssetReservationRow = {
      reservationId: id('radiology', '0f'),
      hospitalId: ctx.hospitalId,
      assetId: b.assetId,
      purpose: 'RADIOLOGY',
      requestId: o.orderId,
      reservedByStaffId: s.staffId,
      reservedAt: tick(),
      releasedAt: null,
      endReason: null,
      startsAt: new Date(from).toISOString(),
      endsAt: new Date(to).toISOString(),
      // The summary of scheduleExamRadiology: "Schedule … and confirm its canonical reservation".
      confirmedAt: tick(),
      startedAt: null,
    };
    shared.assetReservations.set(res.reservationId, res);
    const sc: ScheduleRow = {
      scheduleId: id('radiology', '0c'),
      itemId: i.itemId,
      revision: i.schedules.length + 1,
      assetId: b.assetId,
      roomId: b.roomId,
      operatorStaffId: operator,
      startsAt: res.startsAt!,
      endsAt: res.endsAt!,
      timeZone: zone,
      endReason: null,
      reservationId: res.reservationId,
      generation: equipment.facts(b.assetId).generation,
      evidence: [],
      clearance: null,
      arrival: null,
      links: [],
    };
    schedules.set(sc.scheduleId, sc);
    i.schedules.push(sc.scheduleId);
    return applied(o, previous ? 'radiology.schedule.rescheduled' : 'radiology.schedule.created', sc.scheduleId, 'scheduleId', sc.scheduleId);
  }

  /** [RC] § Referenca: the study rule of a report version (required when the revision says so; always of this item's completed execution). */
  function studyOk(i: ItemRow, studyId: string | undefined): boolean {
    const e = executionOf(i)!;
    if (studyId === undefined) return !i.rev.requiresStudy;
    return e.studies.includes(studyId);
  }

  // ---------------------------------------------------------------- handlers
  const handlers: Partial<Record<OperationId, Handler>> = {
    // ---------------- catalog
    /** [RAPI]: the active catalog projects the latest published revision. MOCK assumption 9: ordered by code; a type without a revision is not listed. */
    readRadiologyCatalog: (ctx) => {
      if (radDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      const rows = [...types.values()].filter((t) => t.departmentId === ctx.p.departmentId && t.active && t.revisions.length > 0).sort((a, b) => a.code.localeCompare(b.code));
      return page(rows.map(catalogRow), ctx.req, ctx.op);
    },
    readRadiologyRevision: (ctx) => {
      const r = revisions.get(ctx.p.revisionId);
      return r && r.hospitalId === ctx.hospitalId ? resource(revisionRow(r)) : notFound();
    },
    /**
     * [RC] § Katalogu: one type per (department, code); deactivation stops new
     * orders, historic items keep their revision. MOCK assumption 10: the
     * administrator's own department; `version` 0 names an absent type and a
     * new type starts at version 0; an existing type needs its version.
     */
    configureExaminationRadiology: (ctx) => {
      const dept = ctx.p.departmentId;
      if (radDepartments.get(dept) !== ctx.hospitalId) return notFound();
      const code = ctx.b.code as string;
      const existing = [...types.values()].find((t) => t.departmentId === dept && t.code === code);
      if ((existing ? existing.version : 0) !== ctx.b.version) return stale();
      const s = staffOf(ctx);
      if (!s || !catalogAdmins.has(s.staffId) || s.departmentId !== dept) return forbidden();
      if (existing) {
        if (existing.active === ctx.b.active) return conflict();
        existing.active = ctx.b.active === true;
        existing.version += 1;
        return result('typeId', existing.typeId);
      }
      const t: TypeRow = { hospitalId: ctx.hospitalId, departmentId: dept, typeId: id('radiology', '0a'), code, active: ctx.b.active === true, version: 0, revisions: [] };
      types.set(t.typeId, t);
      return result('typeId', t.typeId);
    },
    /**
     * [RC] § Katalogu: an immutable revision fixes the label, modality,
     * duration, the canonical category–capability pair (configured in the
     * equipment catalog), the specialization and the study requirement, with
     * up to 32 preparation requirements. MOCK assumption 11: a repeated
     * requirement code, an unknown specialization or an unconfigured pair is a
     * 409; the type version is raised by one.
     */
    publishExaminationRadiology: (ctx) => {
      const t = types.get(ctx.p.typeId);
      if (!t || t.hospitalId !== ctx.hospitalId) return notFound();
      if (t.version !== ctx.b.version) return stale();
      const s = staffOf(ctx);
      if (!s || !catalogAdmins.has(s.staffId) || s.departmentId !== t.departmentId) return forbidden();
      const b = ctx.b as { label: string; modality: string; durationSeconds: number; equipmentCategory: string; equipmentCapability: string; specializationId: string; requiresStudy: boolean; requirements: { code: string; label: string; required: boolean; validityMinutes?: number }[] };
      if (!equipment.hasCategory(ctx.hospitalId, b.equipmentCategory) || !equipment.categoryCapabilities(b.equipmentCategory).includes(b.equipmentCapability)) return conflict();
      if (specializations.get(b.specializationId) !== ctx.hospitalId) return conflict();
      if (new Set(b.requirements.map((q) => q.code)).size !== b.requirements.length || b.label.trim() !== b.label) return conflict();
      const r: RevisionRow = {
        hospitalId: ctx.hospitalId,
        revisionId: id('radiology', '0b'),
        typeId: t.typeId,
        departmentId: t.departmentId,
        code: t.code,
        revision: t.revisions.length + 1,
        label: b.label,
        modality: b.modality,
        durationSeconds: b.durationSeconds,
        requiresStudy: b.requiresStudy,
        equipmentCategory: b.equipmentCategory,
        equipmentCapability: b.equipmentCapability,
        specializationId: b.specializationId,
        publishedAt: tick(),
        requirements: b.requirements.map((q) => ({ requirementId: id('radiology', '1a'), code: q.code, label: q.label, required: q.required, validityMinutes: q.validityMinutes ?? null })),
      };
      revisions.set(r.revisionId, r);
      t.revisions.push(r.revisionId);
      t.version += 1;
      return result('revisionId', r.revisionId);
    },

    // ---------------- orders and items
    /** MOCK assumption 12: newest first; only orders of the caller's Care or Radiology context. */
    readRadiologyOrders: (ctx) => {
      const dept = ctx.q.get('departmentId');
      const enc = ctx.q.get('encounterId');
      const rows = [...orders.values()]
        .filter((o) => o.hospitalId === ctx.hospitalId && sees(ctx, o) && (dept === null || o.departmentId === dept) && (enc === null || o.encounterId === enc))
        .sort((a, b) => (a.orderedAt === b.orderedAt ? b.orderId.localeCompare(a.orderId) : b.orderedAt.localeCompare(a.orderedAt)));
      return page(rows.map(orderRow), ctx.req, ctx.op);
    },
    readRadiologyOrder: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      return o && sees(ctx, o) ? resource(orderRow(o)) : notFound();
    },
    readRadiologyItems: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      return o && sees(ctx, o) ? resource({ items: o.itemIds.map((x) => itemRow(items.get(x)!)) }) : notFound();
    },
    /** MOCK assumption 12: newest first. Metadata only ([RC]: "Metadata e auditit nuk përmban raportin"). */
    readRadiologyHistory: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      return o && sees(ctx, o) ? page(newest(o.history), ctx.req, ctx.op) : notFound();
    },
    /**
     * [RC] § Katalogu dhe kërkesa; [RAPI]: a doctor of the encounter's Care
     * team in the source department orders 1–32 distinct active types of one
     * radiology department with an operative priority. MOCK assumption 13: an
     * unknown encounter is a 404; a foreign patient, another source
     * department, an unknown radiology department, an empty, repeated,
     * inactive or foreign type is a 409.
     */
    createOrderRadiology: (ctx) => {
      const b = ctx.b as { patientId: string; encounterId: string; sourceDepartmentId: string; departmentId: string; typeIds: string[]; priority: string };
      const e = shared.encounters.get(b.encounterId);
      if (!e || e.hospitalId !== ctx.hospitalId) return notFound();
      const s = staffOf(ctx);
      if (!s || !(shared.careTeams.get(e.encounterId)?.has(s.staffId) ?? false) || s.departmentId !== b.sourceDepartmentId) return forbidden();
      if (!e.active || e.patientId !== b.patientId || radDepartments.get(b.departmentId) !== ctx.hospitalId) return conflict();
      if (b.typeIds.length === 0 || new Set(b.typeIds).size !== b.typeIds.length) return conflict();
      const list = b.typeIds.map((x) => types.get(x));
      if (list.some((t) => !t || !t.active || t.departmentId !== b.departmentId || t.revisions.length === 0)) return conflict();
      const at_ = tick();
      const o: OrderRow = {
        hospitalId: ctx.hospitalId,
        orderId: id('radiology', '0d'),
        patientId: b.patientId,
        encounterId: b.encounterId,
        sourceDepartmentId: b.sourceDepartmentId,
        departmentId: b.departmentId,
        requesterStaffId: s.staffId,
        version: 1,
        orderedAt: at_,
        status: 'OPEN',
        priority: b.priority,
        itemIds: [],
        history: [],
      };
      orders.set(o.orderId, o);
      for (const t of list) addItem(o, t!);
      o.history.push({ eventId: id('radiology', '0e'), eventType: 'radiology.request.created', resourceId: o.orderId, recordedAt: at_ });
      return result('orderId', o.orderId);
    },
    /** [RC]: the examination department reviews each item; a rejection documents its reason (task CANCELLED, disposition REJECTED). */
    reviewItemRadiology: (ctx) => {
      const g = itemCommand(ctx, isRad);
      if ('reply' in g) return g.reply;
      if (g.i.reviewedAt !== null || g.i.disposition !== null) return conflict();
      g.i.reviewedAt = tick();
      if (ctx.b.accept === true) return applied(g.o, 'radiology.request.item_accepted', g.i.itemId, 'itemId', g.i.itemId);
      g.i.disposition = 'REJECTED';
      g.i.taskStatus = 'CANCELLED';
      return applied(g.o, 'radiology.request.item_rejected', g.i.itemId, 'itemId', g.i.itemId);
    },
    /**
     * [RC]/[RAPI]: the ordering doctor cancels an unstarted item once its
     * schedule is resolved (no open schedule). MOCK assumption 14: a released
     * or disposed item is a 409; an offered or accepted operator assignment is
     * replaced.
     */
    cancelItemRadiology: (ctx) => {
      const g = itemCommand(ctx, isOrderingCare);
      if ('reply' in g) return g.reply;
      if (resolved(g.i) || g.i.executionId !== null || openSchedule(g.i) !== null) return conflict();
      g.i.disposition = 'CANCELLED';
      g.i.taskStatus = 'CANCELLED';
      const a = currentAssignment(g.i);
      if (a) a.status = 'REPLACED';
      return applied(g.o, 'radiology.request.item_cancelled', g.i.itemId, 'itemId', g.i.itemId);
    },
    /**
     * [RC] close_request: every item released or disposed and every
     * reservation resolved; a pending correction blocks; the clinical
     * acknowledgement is NOT a precondition. All disposed → CANCELLED (MOCK
     * assumption 15), otherwise COMPLETED.
     */
    closeOrderRadiology: (ctx) => {
      const g = command(ctx, orderIn(ctx, ctx.p.orderId), isRad);
      if ('reply' in g) return g.reply;
      const list = g.o.itemIds.map((x) => items.get(x)!);
      const holdsOpen = list.some((i) => i.schedules.some((x) => reservationOf(schedules.get(x)!).releasedAt === null));
      if (!list.every(resolved) || holdsOpen || list.some((i) => openVersion(i) !== null)) return conflict();
      g.o.status = list.every((i) => i.disposition !== null) ? 'CANCELLED' : 'COMPLETED';
      return applied(g.o, 'radiology.request.completed', g.o.orderId, 'orderId', g.o.orderId);
    },

    // ---------------- responsibility
    /**
     * [RC]: the operator is offered through the workflow offer / acceptance.
     * MOCK assumption 16: a reviewed, accepted, undisposed item without
     * execution and without an open schedule; the target is active radiology
     * staff of the department; an active offer is replaced only with
     * `replaceActive`.
     */
    assignOperatorRadiology: (ctx) => {
      const g = itemCommand(ctx, isRad);
      if ('reply' in g) return g.reply;
      const target = shared.staff.get(ctx.b.staffId as string);
      if (g.i.reviewedAt === null || g.i.disposition !== null || g.i.executionId !== null || openSchedule(g.i) !== null) return conflict();
      if (!target || !target.active || !radStaff.has(target.staffId) || target.departmentId !== g.o.departmentId) return conflict();
      const current = currentAssignment(g.i);
      if (current && !ctx.b.replaceActive) return conflict();
      if (!current && ctx.b.replaceActive === true) return conflict();
      if (current) current.status = 'REPLACED';
      const a: Assignment = { assignmentId: id('radiology', '0b0'), staffId: target.staffId, status: 'OFFERED' };
      g.i.assignments.push(a);
      g.i.taskStatus = 'ASSIGNED';
      return applied(g.o, 'radiology.examination.assigned', a.assignmentId, 'assignmentId', a.assignmentId);
    },
    /** The offered operator accepts (task ACCEPTED) or declines (task PENDING; MOCK assumption 17). Only the CURRENT offer. */
    respondAssignmentRadiology: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const a = i?.assignments.find((x) => x.assignmentId === ctx.p.assignmentId);
      const g = command(ctx, i && a ? orderOf(i) : null, (s) => !!s && s.staffId === a!.staffId);
      if ('reply' in g) return g.reply;
      if (a!.status !== 'OFFERED' || resolved(i!)) return conflict();
      a!.status = ctx.b.accept ? 'ACCEPTED' : 'DECLINED';
      i!.taskStatus = ctx.b.accept ? 'ACCEPTED' : 'PENDING';
      return applied(g.o, ctx.b.accept ? 'radiology.examination.accepted' : 'radiology.examination.declined', a!.assignmentId, 'assignmentId', a!.assignmentId);
    },
    /**
     * [RC]: the report author is assigned separately and needs the revision's
     * specialization (operator and author may differ). MOCK assumption 18: a
     * radiology professional of the department; replaced only while no open
     * report version exists.
     */
    assignReporterRadiology: (ctx) => {
      const g = itemCommand(ctx, isRad);
      if ('reply' in g) return g.reply;
      const target = shared.staff.get(ctx.b.staffId as string) ?? null;
      if (g.i.disposition !== null || (target !== null && g.i.reporterStaffId === target.staffId)) return conflict();
      if (!target || !target.active || !radStaff.has(target.staffId) || target.departmentId !== g.o.departmentId || !specialized(target, g.i.rev) || openVersion(g.i) !== null) return conflict();
      g.i.reporterStaffId = target.staffId;
      return applied(g.o, 'radiology.report.assigned', g.i.itemId, 'itemId', g.i.itemId);
    },

    // ---------------- schedules
    /**
     * [RAPI]: a projection of the eligible equipment for the interval; the
     * reservation stays the decisive check. MOCK assumption 19: eligible
     * assets of the revision's category and capability located in the room,
     * free for `[startsAt, startsAt + duration)`, ordered by asset code.
     */
    readRadiologyCandidates: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      if (!i || !isRad(staffOf(ctx), orderOf(i))) return notFound();
      const from = instantOf(ctx.q.get('startsAt')!, zoneOf(ctx.hospitalId));
      if (from === null) return invalid();
      const roomId = ctx.q.get('roomId')!;
      const to = from + i.rev.durationSeconds * 1000;
      const rows = [...shared.assets.values()]
        .filter((a) => a.equipment !== undefined && assetEligibleFor(ctx.hospitalId, a.assetId, i.rev, roomId) && assetFree(a.assetId, from, to, null))
        .map((a) => {
          const f = equipment.facts(a.assetId);
          return { assetId: a.assetId, assetCode: f.assetCode, displayName: f.displayName, category: i.rev.equipmentCategory, capability: i.rev.equipmentCapability };
        })
        .sort((a, b) => a.assetCode.localeCompare(b.assetCode));
      return page(rows, ctx.req, ctx.op);
    },
    /** MOCK assumption 12: newest revision first. Care or radiology context. */
    readRadiologySchedules: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      return i && sees(ctx, orderOf(i)) ? page(newest(i.schedules).map((x) => scheduleRow(schedules.get(x)!)), ctx.req, ctx.op) : notFound();
    },
    scheduleExamRadiology: (ctx) => {
      const g = itemCommand(ctx, isRad);
      if ('reply' in g) return g.reply;
      if (openSchedule(g.i) !== null) return conflict();
      return reserve(ctx, g, null);
    },
    /**
     * [RC]: rescheduling names the previous schedule; closing it, releasing
     * its reservation and the new reservation happen together; a journey
     * still unresolved blocks it. MOCK assumption 20: the previous schedule
     * must be the item's open, unstarted schedule; its reservation ends
     * RELEASED.
     */
    rescheduleExamRadiology: (ctx) => {
      const g = itemCommand(ctx, isRad);
      if ('reply' in g) return g.reply;
      const prev = openSchedule(g.i);
      if (!prev || prev.scheduleId !== ctx.b.previousScheduleId) return conflict();
      const trip = prev.links.some((l) => !['COMPLETED', 'CANCELLED'].includes(transportOf(l.transportRequestId)!.phase));
      if (trip) return conflict();
      return reserve(ctx, g, prev);
    },
    /**
     * [RC] § Porta: an unstarted schedule is cancelled (PLANNED / CONFIRMED,
     * also when projected REVIEW_REQUIRED) or, after its end without a start,
     * recorded MISSED; the transport keeps its own decision.
     */
    cancelScheduleRadiology: (ctx) => {
      const g = scheduleCommand(ctx, (s, o) => isRad(s, o));
      if ('reply' in g) return g.reply;
      const res = reservationOf(g.sc);
      const p = phaseOf(res);
      const missed = ctx.b.missed === true;
      if (g.sc.endReason !== null || g.i.executionId !== null || (missed ? p !== 'MISSED_PENDING' : !OPEN_PHASES.includes(p))) return conflict();
      g.sc.endReason = missed ? 'MISSED' : 'CANCELLED';
      res.releasedAt = tick();
      res.endReason = g.sc.endReason;
      return applied(g.o, missed ? 'radiology.schedule.missed' : 'radiology.schedule.cancelled', g.sc.scheduleId, 'scheduleId', g.sc.scheduleId);
    },

    // ---------------- preparation, clearance, arrival, transport
    readRadiologyPreparation: (ctx) => {
      const sc = scheduleIn(ctx, ctx.p.scheduleId);
      return sc && sees(ctx, orderOf(items.get(sc.itemId)!)) ? resource(preparationView(sc)) : notFound();
    },
    /**
     * [RC] § Përgatitja: human evidence for the exact requirement of the
     * revision; Care in the source department or radiology staff of the
     * examination department. MOCK assumption 21: an open schedule without
     * execution; `expiresAt` = recording + `validityMinutes`.
     */
    recordPreparationRadiology: (ctx) => {
      const g = scheduleCommand(ctx, (s, o) => isOrderingCare(s, o) || isRad(s, o));
      if ('reply' in g) return g.reply;
      const q = g.i.rev.requirements.find((x) => x.requirementId === ctx.b.requirementId);
      if (!q || g.sc.endReason !== null || g.i.executionId !== null) return conflict();
      const recordedAt = tick();
      const ev: Evidence = {
        evidenceId: id('radiology', '1e'),
        requirementId: q.requirementId,
        ready: ctx.b.ready === true,
        recordedByStaffId: g.s.staffId,
        recordedAt,
        expiresAt: q.validityMinutes === null ? null : new Date(Date.parse(recordedAt) + q.validityMinutes * 60000).toISOString(),
      };
      g.sc.evidence.push(ev);
      return applied(g.o, 'radiology.preparation.recorded', ev.evidenceId, 'evidenceId', ev.evidenceId);
    },
    /** [RC]: a separate human decision by an active professional with the revision's specialization (the latest decision counts; MOCK assumption 22). */
    recordClearanceRadiology: (ctx) => {
      const g = scheduleCommand(ctx, (s, o, i) => isRad(s, o) && specialized(s, i.rev));
      if ('reply' in g) return g.reply;
      if (g.sc.endReason !== null || g.i.executionId !== null) return conflict();
      g.sc.clearance = { clearanceId: id('radiology', '1c'), approved: ctx.b.approved === true, recordedByStaffId: g.s.staffId, recordedAt: tick() };
      return applied(g.o, 'radiology.examination.cleared', g.sc.clearance.clearanceId, 'clearanceId', g.sc.clearance.clearanceId);
    },
    /**
     * [RC]: radiology staff confirm the patient and the room; with an OUTBOUND
     * link the transport must have arrived on the exact linked plan;
     * preparation may still be incomplete. MOCK assumption 23: one arrival per
     * schedule; without a link the arrival is the staff's confirmation (the
     * synthetic encounters have no Care placement).
     */
    confirmArrivalRadiology: (ctx) => {
      const g = scheduleCommand(ctx, (s, o) => isRad(s, o));
      if ('reply' in g) return g.reply;
      if (g.sc.endReason !== null || g.sc.arrival !== null || g.i.executionId !== null) return conflict();
      if (ctx.b.patientId !== g.o.patientId || ctx.b.encounterId !== g.o.encounterId || ctx.b.roomId !== g.sc.roomId) return conflict();
      const out = outboundOf(g.sc);
      if (out && (!linkCurrent(out) || !TRANSPORT_ARRIVED.includes(transportOf(out.transportRequestId)!.phase))) return conflict();
      g.sc.arrival = { arrivalId: id('radiology', '1d'), receivedByStaffId: g.s.staffId, arrivedAt: tick() };
      return applied(g.o, 'radiology.arrival.confirmed', g.sc.arrival.arrivalId, 'arrivalId', g.sc.arrival.arrivalId);
    },
    readRadiologyTransportLinks: (ctx) => {
      const sc = scheduleIn(ctx, ctx.p.scheduleId);
      if (!sc || !sees(ctx, orderOf(items.get(sc.itemId)!))) return notFound();
      return resource({
        links: sc.links.map((l) => ({ transportRequestId: l.transportRequestId, leg: l.leg, linkedRevision: l.linkedRevision, effectiveRevision: effectivePlan(l.transportRequestId).revision, phase: transportOf(l.transportRequestId)!.phase })),
      });
    },
    /**
     * [RC] § Përgatitja, transporti; [RAPI] link_transport: an existing
     * transport request of the same patient and encounter, the declared leg,
     * the effective plan and the same room; the return links only to the
     * linked outbound; one link per leg. Care with access to the Transport
     * plan. MOCK assumptions 24: transport access = the actor's department is
     * the pickup or destination department of the effective plan; an
     * OUTBOUND link needs an open unstarted schedule, a RETURN link an open
     * schedule or a completed execution; a cancelled transport is a 409.
     */
    linkTransportRadiology: (ctx) => {
      const g = scheduleCommand(ctx, (s, o) => isCare(s, o));
      if ('reply' in g) return g.reply;
      const tr = transportOf(ctx.b.transportRequestId as string);
      if (!tr || tr.hospitalId !== ctx.hospitalId) return conflict();
      const plan = effectivePlan(tr.requestId);
      if (g.s.departmentId !== plan.pickupDepartmentId && g.s.departmentId !== plan.destinationDepartmentId) return forbidden();
      const leg = ctx.b.leg as 'OUTBOUND' | 'RETURN';
      const e = executionOf(g.i);
      if (tr.patientId !== g.o.patientId || tr.encounterId !== g.o.encounterId || tr.phase === 'CANCELLED') return conflict();
      if (g.sc.links.some((l) => l.leg === leg) || [...schedules.values()].some((x) => x.links.some((l) => l.transportRequestId === tr.requestId))) return conflict();
      if (leg === 'OUTBOUND') {
        if (g.sc.endReason !== null || e !== null || tr.purpose === 'RETURN' || plan.destinationRoomId !== g.sc.roomId) return conflict();
      } else {
        const out = outboundOf(g.sc);
        const stillOpen = g.sc.endReason === null || (e?.scheduleId === g.sc.scheduleId && e.state === 'COMPLETED');
        if (!stillOpen || !out || tr.purpose !== 'RETURN' || tr.returnOf !== out.transportRequestId || plan.pickupRoomId !== g.sc.roomId) return conflict();
      }
      const l: LinkRow = { linkId: id('radiology', '1b'), transportRequestId: tr.requestId, leg, linkedRevision: plan.revision };
      g.sc.links.push(l);
      return applied(g.o, 'radiology.transport.linked', l.linkId, 'transportLinkId', l.linkId);
    },

    // ---------------- execution
    /**
     * [RC] start: the arrival, the handover when transported (on the current
     * linked plan), every required preparation evidence ready and valid, an
     * approved clearance, the accepted operator, the asset still eligible on
     * the schedule's generation, and the instant inside the confirmed
     * interval. The item task becomes IN_PROGRESS; the reservation is in use.
     */
    startExamRadiology: (ctx) => {
      const g = scheduleCommand(ctx, (s, o, i, sc) => !!s && sc.operatorStaffId === s.staffId && acceptedOperator(i) === s.staffId);
      if ('reply' in g) return g.reply;
      const res = reservationOf(g.sc);
      const t = now();
      if (g.sc.endReason !== null || g.i.executionId !== null || g.sc.arrival === null || phaseOf(res) !== 'CONFIRMED' || t < Date.parse(g.sc.startsAt) || t >= Date.parse(g.sc.endsAt)) return conflict();
      if (!assetSound(g.sc.assetId, g.sc.generation)) return conflict();
      const out = outboundOf(g.sc);
      if (out && (!linkCurrent(out) || !TRANSPORT_HANDED.includes(transportOf(out.transportRequestId)!.phase))) return conflict();
      const prepared = g.i.rev.requirements
        .filter((q) => q.required)
        .every((q) => {
          const ev = latestEvidence(g.sc, q.requirementId);
          return !!ev && ev.ready && (ev.expiresAt === null || Date.parse(ev.expiresAt) > t);
        });
      if (!prepared || g.sc.clearance?.approved !== true) return conflict();
      // [RC] § Matrica: a started use of the asset (another holder) refuses the activation.
      if ([...shared.assetReservations.values()].some((r) => r.assetId === g.sc.assetId && r.releasedAt === null && r.reservationId !== res.reservationId && (!r.startsAt || r.startedAt))) return conflict();
      const startedAt = tick();
      res.startedAt = startedAt;
      const e: ExecutionRow = { executionId: id('radiology', '1f'), itemId: g.i.itemId, scheduleId: g.sc.scheduleId, state: 'RUNNING', startedAt, endedAt: null, generationAtStart: equipment.facts(g.sc.assetId).generation, studies: [] };
      executions.set(e.executionId, e);
      g.i.executionId = e.executionId;
      g.i.taskStatus = 'IN_PROGRESS';
      return applied(g.o, 'radiology.examination.started', e.executionId, 'executionId', e.executionId);
    },
    /**
     * [RC]: explicit completion closes the execution and releases the
     * reservation (the task stays open for the report); `interrupted` records
     * INTERRUPTED only from INTERRUPTION_REQUIRED and KEEPS the reservation.
     * MOCK assumption 25: completion from INTERRUPTION_REQUIRED is a 409.
     */
    endExamRadiology: (ctx) => {
      const e = executionIn(ctx, ctx.p.executionId);
      const sc = e ? schedules.get(e.scheduleId)! : null;
      const g = command(ctx, e ? orderOf(items.get(e.itemId)!) : null, (s) => !!s && sc!.operatorStaffId === s.staffId);
      if ('reply' in g) return g.reply;
      const status = executionStatus(e!);
      if (ctx.b.interrupted === true) {
        if (status !== 'INTERRUPTION_REQUIRED') return conflict();
        e!.state = 'INTERRUPTED';
        e!.endedAt = tick();
        return applied(g.o, 'radiology.examination.interrupted', e!.executionId, 'executionId', e!.executionId);
      }
      if (status !== 'RUNNING') return conflict();
      e!.state = 'COMPLETED';
      e!.endedAt = tick();
      sc!.endReason = 'COMPLETED';
      const res = reservationOf(sc!);
      res.releasedAt = e!.endedAt;
      res.endReason = 'COMPLETED';
      return applied(g.o, 'radiology.examination.completed', e!.executionId, 'executionId', e!.executionId);
    },

    // ---------------- study references (metadata only)
    readRadiologyStudies: (ctx) => {
      const e = executionIn(ctx, ctx.p.executionId);
      if (!e || !isRad(staffOf(ctx), orderOf(items.get(e.itemId)!))) return notFound();
      return page(
        e.studies.map((x) => {
          const st = studies.get(x)!;
          return { studyId: st.studyId, sourceSystem: st.sourceSystem, accession: st.accession, registeredAt: st.registeredAt };
        }),
        ctx.req,
        ctx.op,
      );
    },
    /**
     * [RC] § Referenca: protected metadata of the COMPLETED execution, the
     * order's patient and encounter; LOCAL ⇔ no external identifier, LOCAL
     * has no UID; (source, accession), (source, external id) and the UID are
     * unique in the hospital. No image, no URL. MOCK assumption 26: every
     * violation is a 409.
     */
    registerStudyRadiology: (ctx) => {
      const e = executionIn(ctx, ctx.p.executionId);
      const g = command(ctx, e ? orderOf(items.get(e.itemId)!) : null, isRad);
      if ('reply' in g) return g.reply;
      const b = ctx.b as { patientId: string; encounterId: string; sourceSystem: string; accession: string; externalId?: string; studyUid?: string };
      if (e!.state !== 'COMPLETED' || b.patientId !== g.o.patientId || b.encounterId !== g.o.encounterId) return conflict();
      const local = b.sourceSystem === 'LOCAL';
      if (local !== (b.externalId === undefined) || (local && b.studyUid !== undefined)) return conflict();
      const all = [...studies.values()].filter((x) => x.hospitalId === ctx.hospitalId);
      if (all.some((x) => (x.sourceSystem === b.sourceSystem && (x.accession === b.accession || (b.externalId !== undefined && x.externalId === b.externalId))) || (b.studyUid !== undefined && x.studyUid === b.studyUid))) return conflict();
      const st: StudyRow = { studyId: id('radiology', '2a'), hospitalId: ctx.hospitalId, executionId: e!.executionId, sourceSystem: b.sourceSystem, accession: b.accession, externalId: b.externalId ?? null, studyUid: b.studyUid ?? null, registeredAt: tick() };
      studies.set(st.studyId, st);
      e!.studies.push(st.studyId);
      return applied(g.o, 'radiology.study.registered', st.studyId, 'studyId', st.studyId);
    },

    // ---------------- reports
    /**
     * [RAPI]: the assigned author reads own drafts; a qualified verifier reads
     * submitted versions. MOCK assumption 27: other radiology staff of the
     * department see an empty list; outside the department it is a 404.
     */
    readRadiologyVersions: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const s = staffOf(ctx);
      if (!i || !isRad(s, orderOf(i))) return notFound();
      const rows = i.versions.map((x) => versions.get(x)!).filter((v) => v.authorStaffId === s!.staffId || (v.submitted && specialized(s, i.rev)));
      return page(rows.map(versionRow), ctx.req, ctx.op);
    },
    /**
     * [RC] report: the assigned author records an immutable version on the
     * COMPLETED execution (an interrupted one blocks), with the exact study
     * when the revision requires it. MOCK assumption 28: one open version at a
     * time; after a release only `correctReport` creates a version.
     */
    recordReportRadiology: (ctx) => {
      const g = itemCommand(ctx, (s, o, i) => isRad(s, o) && i.reporterStaffId === s!.staffId);
      if ('reply' in g) return g.reply;
      const e = executionOf(g.i);
      if (!e || e.state !== 'COMPLETED' || g.i.disposition !== null || g.i.effectiveReleaseId !== null || openVersion(g.i) !== null) return conflict();
      if (!studyOk(g.i, ctx.b.studyId as string | undefined)) return conflict();
      const v = newVersion(g.i, g.s.staffId, ctx.b.narrative as string, (ctx.b.studyId as string | undefined) ?? null, null, null);
      return applied(g.o, 'radiology.report.recorded', v.versionId, 'versionId', v.versionId);
    },
    /** [RC]: the exact latest version, by its author. */
    submitReportRadiology: (ctx) => {
      const g = versionCommand(ctx, (s, _o, i, v) => v.authorStaffId === s.staffId && i.reporterStaffId === s.staffId);
      if ('reply' in g) return g.reply;
      if (g.v.submitted || g.i.versions[g.i.versions.length - 1] !== g.v.versionId) return conflict();
      g.v.submitted = true;
      g.i.taskStatus = 'PENDING_VERIFICATION';
      return applied(g.o, 'radiology.report.submitted', g.v.versionId, 'versionId', g.v.versionId);
    },
    /** [RC]: another professional with the active specialization approves or rejects (the reason is kept; the task returns to work). */
    verifyReportRadiology: (ctx) => {
      const g = versionCommand(ctx, (s, _o, i, v) => v.authorStaffId !== s.staffId && specialized(s, i.rev));
      if ('reply' in g) return g.reply;
      if (!g.v.submitted || g.v.approved !== null) return conflict();
      const approve = ctx.b.approve === true;
      g.v.approved = approve;
      g.v.rejectionReason = approve ? null : (ctx.b.reason as string);
      g.i.taskStatus = approve ? 'VERIFIED' : 'IN_PROGRESS';
      return applied(g.o, approve ? 'radiology.report.verified' : 'radiology.report.rejected', g.v.versionId, 'versionId', g.v.versionId);
    },
    /**
     * [RC]: the exact approved version, released by a specialized professional
     * other than the author (may be the verifier); it becomes the ONE
     * effective release and supersedes the previous. MOCK assumption 29: the
     * release `number` counts the item's releases; `important` is the human
     * marking recorded with it.
     */
    releaseReportRadiology: (ctx) => {
      const g = versionCommand(ctx, (s, _o, i, v) => v.authorStaffId !== s.staffId && specialized(s, i.rev));
      if ('reply' in g) return g.reply;
      if (g.v.approved !== true || g.v.releaseId !== null) return conflict();
      const prior = g.i.effectiveReleaseId ? releases.get(g.i.effectiveReleaseId)! : null;
      const r: ReleaseRow = {
        releaseId: id('radiology', '2b'),
        itemId: g.i.itemId,
        versionId: g.v.versionId,
        number: g.i.releases.length + 1,
        effective: true,
        important: ctx.b.important === true,
        releasedAt: tick(),
        narrative: g.v.narrative,
        studyId: g.v.studyId,
        acks: new Map(),
      };
      if (prior) prior.effective = false;
      releases.set(r.releaseId, r);
      g.i.releases.push(r.releaseId);
      g.i.effectiveReleaseId = r.releaseId;
      g.v.releaseId = r.releaseId;
      g.i.taskStatus = 'COMPLETED';
      return applied(g.o, 'radiology.report.released', r.releaseId, 'releaseId', r.releaseId);
    },
    /**
     * [RC]: a correction by the assigned author against the EXACT effective
     * release, with a reason; a new version that is submitted, verified and
     * released again; the prior release stays effective until then.
     */
    correctReportRadiology: (ctx) => {
      const g = itemCommand(ctx, (s, o, i) => isRad(s, o) && i.reporterStaffId === s!.staffId);
      if ('reply' in g) return g.reply;
      if (g.i.effectiveReleaseId === null || ctx.b.priorReleaseId !== g.i.effectiveReleaseId || openVersion(g.i) !== null) return conflict();
      if (!studyOk(g.i, ctx.b.studyId as string | undefined)) return conflict();
      const prior = versions.get(releases.get(g.i.effectiveReleaseId)!.versionId)!;
      const v = newVersion(g.i, g.s.staffId, ctx.b.narrative as string, (ctx.b.studyId as string | undefined) ?? null, prior.number, ctx.b.reason as string);
      g.i.taskStatus = 'IN_PROGRESS';
      return applied(g.o, 'radiology.report.corrected', v.versionId, 'versionId', v.versionId);
    },
    /** [RAPI]: the current Care team reads the effective release, or every release with `includeHistory=true`. */
    readRadiologyReleases: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      if (!o || !isCare(staffOf(ctx), o)) return notFound();
      const all = ctx.q.get('includeHistory') === 'true';
      const rows = o.itemIds.flatMap((x) => items.get(x)!.releases.map((r) => releases.get(r)!)).filter((r) => all || r.effective);
      return page(rows.map((r) => releaseRow(ctx, r)), ctx.req, ctx.op);
    },
    /**
     * [RAPI] RD-12/13: an active Care professional acknowledges the EXACT
     * effective release; reading never acknowledges; a superseded release is
     * a 409. MOCK assumption 30: a second acknowledgement of the same release
     * by the same actor under a new key is a 409; a closed order still accepts
     * the acknowledgement.
     */
    acknowledgeReportRadiology: (ctx) => {
      const r = releaseIn(ctx, ctx.p.releaseId);
      // MOCK assumption 30: the acknowledgement stays possible after the order is closed (closure never waits for it).
      const o = r ? orderOf(items.get(r.itemId)!) : null;
      if (!o) return notFound();
      if (ctx.b.version !== o.version) return stale();
      const s = staffOf(ctx);
      if (!isCare(s, o)) return forbidden();
      const g = { o, s };
      if (!r!.effective || r!.acks.has(g.s.staffId)) return conflict();
      const ack = { acknowledgementId: id('radiology', '2c'), at: tick() };
      r!.acks.set(g.s.staffId, ack);
      return applied(g.o, 'radiology.report.acknowledged', ack.acknowledgementId, 'acknowledgementId', ack.acknowledgementId);
    },
  };

  function addItem(o: OrderRow, t: TypeRow): ItemRow {
    const i: ItemRow = {
      itemId: id('radiology', '01'),
      orderId: o.orderId,
      type: t,
      rev: latestRevision(t)!,
      reviewedAt: null,
      disposition: null,
      taskStatus: 'PENDING',
      assignments: [],
      reporterStaffId: null,
      schedules: [],
      executionId: null,
      versions: [],
      releases: [],
      effectiveReleaseId: null,
    };
    items.set(i.itemId, i);
    o.itemIds.push(i.itemId);
    return i;
  }
  function newVersion(i: ItemRow, authorStaffId: string, narrative: string, studyId: string | null, replacesNumber: number | null, correctionReason: string | null): VersionRow {
    const v: VersionRow = {
      versionId: id('radiology', '06'),
      itemId: i.itemId,
      number: i.versions.length + 1,
      authorStaffId,
      recordedAt: tick(),
      submitted: false,
      approved: null,
      rejectionReason: null,
      releaseId: null,
      replacesNumber,
      correctionReason,
      narrative,
      studyId,
    };
    versions.set(v.versionId, v);
    i.versions.push(v.versionId);
    return v;
  }

  core.register(RAD_PREFIX, handlers);

  return {
    /**
     * MOCK assumption 1: seeds the RADIOLOGY_EQUIPMENT category of h1 and the
     * commissioned synthetic modalities located in the radiology rooms
     * (steward: Equipment department A, so the Equipment administrators
     * manage them). Idempotent. Called by the Radiology scenarios only.
     */
    commissionModalities() {
      equipment.seedCategory(RAD.h1, RAD.catRadiology, 'RADIOLOGY_EQUIPMENT', 'Radiology equipment', '081');
      if (shared.assets.has(RAD.modality1)) return;
      const loc = (n: string, roomId: string, departmentId: string) => ({ locationId: R(`ec${n}`), roomId, departmentId });
      equipment.seedCommissioned(RAD.modality1, RAD.catRadiology, 'RAD-SYN-01', 'Synthetic modality R1', EQ.deptA, 'd81', loc('001', RAD.room1, RAD.radDept));
      equipment.seedCommissioned(RAD.modality2, RAD.catRadiology, 'RAD-SYN-02', 'Synthetic modality R2', EQ.deptA, 'd82', loc('002', RAD.room1, RAD.radDept));
      equipment.seedCommissioned(RAD.modality3, RAD.catRadiology, 'RAD-SYN-03', 'Synthetic modality R3', EQ.deptA, 'd83', loc('003', RAD.room2, RAD.radDept));
      equipment.seedCommissioned(RAD.modalityDept2, RAD.catRadiology, 'RAD-SYN-21', 'Synthetic modality S1', EQ.deptA, 'd84', loc('021', RAD.roomDept2, RAD.radDept2));
    },
    /** The state of an order (test assertions only). */
    order: (orderId: string) => orders.get(orderId)!,
    item: (itemId: string) => items.get(itemId)!,
    schedule: (scheduleId: string) => schedules.get(scheduleId)!,
    execution: (executionId: string) => executions.get(executionId)!,
    release: (releaseId: string) => releases.get(releaseId)!,
    reservation: (scheduleId: string) => reservationOf(schedules.get(scheduleId)!),
    /** `n` extra synthetic orders of encounter 1 (pagination scenarios); fixed identifiers and instants. */
    bulkOrders(n: number) {
      const t = types.get(RAD.typeB)!;
      for (let k = 0; k < n; k += 1) {
        const orderedAt = new Date(Date.parse(SEEDED_AT) + k * 1000).toISOString();
        const orderId = R(`0b${String(1000 + k)}`);
        const o: OrderRow = {
          hospitalId: RAD.h1,
          orderId,
          patientId: RAD.patient1,
          encounterId: RAD.encounter1,
          sourceDepartmentId: RAD.wardA,
          departmentId: RAD.radDept,
          requesterStaffId: RAD.doctorA,
          version: 1,
          orderedAt,
          status: 'OPEN',
          priority: 'NORMAL',
          itemIds: [],
          history: [{ eventId: R(`0e${String(1000 + k)}`), eventType: 'radiology.request.created', resourceId: orderId, recordedAt: orderedAt }],
        };
        orders.set(o.orderId, o);
        const i: ItemRow = {
          itemId: R(`1b${String(1000 + k)}`),
          orderId,
          type: t,
          rev: latestRevision(t)!,
          reviewedAt: null,
          disposition: null,
          taskStatus: 'PENDING',
          assignments: [],
          reporterStaffId: null,
          schedules: [],
          executionId: null,
          versions: [],
          releases: [],
          effectiveReleaseId: null,
        };
        items.set(i.itemId, i);
        o.itemIds.push(i.itemId);
      }
    },
  };
}

export type RadiologyModule = ReturnType<typeof installRadiology>;
