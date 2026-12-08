/**
 * Labelled MOCK: the Laboratory module (P16.08-C) of the shared services
 * backend — the 37 operations under `/api/v1/hospitals/laboratory` of the
 * pinned P15 contract.
 *
 * Lifecycle preconditions come from the narrative documents of the verified
 * P15 extraction, cited per rule as [LC] = laboratory-coordination.md and
 * [API] = laboratory-management-api.md. Every rule the narrative does not
 * state is marked `MOCK assumption` here and listed (numbered) in
 * docs/p16-08/LABORATORY_LIFECYCLE.md § 6.
 *
 * Every command carries the ORDER version and an Idempotency-Key, except the
 * creation ([API] § Kontratat: "Komandat kërkojnë Idempotency-Key dhe
 * versionin e porosisë, me përjashtim të krijimit"); the core enforces the
 * key, the published bodies and the published response shapes.
 *
 * Equipment is the CANONICAL registry ([LC] § Përpunimi dhe pajisjet): a
 * processing run of a test with an equipment category takes an exclusive
 * LABORATORY row of `core.shared.assetReservations` on a canonical asset of
 * `equipment.ts`, and the running projection reads the canonical
 * eligibility and safety generation, so a restriction recorded by Equipment
 * is what Laboratory sees (INTERRUPTION_REQUIRED).
 *
 * Install-time seeding uses fixed identifiers and fixed instants only, so the
 * Transport and Equipment scenarios see exactly what they saw before.
 *
 * It is NOT PostgreSQL: no real concurrency, authorization, RLS or clinical
 * validation is proven. Synthetic identifiers (`5e730000-`) and synthetic
 * catalog entries only: no real person, patient, analyte reference, device,
 * manufacturer or place. Values are stored as returned text; nothing here
 * interprets a result.
 */
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { fixedId, type AssetReservationRow, type Ctx, type Handler, type Reply, type ServicesCore, type StaffRow } from './core';
import { EQ, type installEquipment } from './equipment';
import { IT } from './transport';

const L = (n: string) => fixedId('laboratory', n);

export const LAB_PREFIX = '/api/v1/hospitals/laboratory';

/** The synthetic world of the Laboratory scenarios (identifiers only). Hospitals are shared with Transport and Equipment. */
export const LAB = {
  h1: IT.h1,
  h2: IT.h2,
  labDept: L('d01'),
  labDept2: L('d02'),
  wardA: L('d11'),
  labDeptH2: L('d91'),
  wardH2: L('d92'),
  // staff
  doctorA: L('a0d01'),
  doctorOff: L('a0d02'),
  nurseA: L('a0e01'),
  techA: L('b0c01'),
  techB: L('b0c02'),
  specialist: L('b0c11'),
  techLab2: L('b0c21'),
  doctorH2: L('a0d91'),
  techH2: L('b0c91'),
  // Care (synthetic patients and encounters)
  patient1: L('fa001'),
  encounter1: L('fe001'),
  patient2: L('fa002'),
  encounter2: L('fe002'),
  patientH2: L('fa091'),
  encounterH2: L('fe091'),
  // catalog
  testA: L('c0a01'),
  testB: L('c0a02'),
  testC: L('c0a03'),
  testD: L('c0a04'),
  testH2: L('c0a91'),
  revA: L('c1a01'),
  revB: L('c1a02'),
  revC: L('c1a03'),
  revD: L('c1a04'),
  revH2: L('c1a91'),
  typeMain: L('c2001'),
  typeOther: L('c2002'),
  typeH2: L('c2091'),
  // canonical laboratory analyzers (Equipment registry)
  analyzer1: L('ab001'),
  analyzer2: L('ab002'),
  analyzerLab2: L('ab021'),
} as const;

/** The narrative role matrix ([LC] § Rolet, konteksti dhe RLS). */
const CARE = [
  'laboratory.catalog.read',
  'laboratory.order.read',
  'laboratory.specimen.register',
  'laboratory.specimen.replace',
  'laboratory.specimen.collect',
  'laboratory.specimen.handover',
  'laboratory.result.read.released',
  'laboratory.result.acknowledge',
  'laboratory.history.read',
] as const;
export const LAB_CODES = {
  doctor: [...CARE, 'laboratory.order.create', 'laboratory.order.cancel'],
  nurse: CARE,
  laboratory: [
    'laboratory.catalog.read',
    'laboratory.order.read',
    'laboratory.order.review',
    'laboratory.order.complete',
    'laboratory.specimen.receive',
    'laboratory.specimen.evaluate',
    'laboratory.processing.assign',
    'laboratory.processing.accept',
    'laboratory.processing.execute',
    'laboratory.equipment.reserve',
    'laboratory.result.record',
    'laboratory.result.verify',
    'laboratory.result.release',
    'laboratory.result.correct',
    'laboratory.history.read',
  ],
} as const;

const at = (codes: readonly string[]) => ({ [LAB.h1]: codes });
/** Synthetic actors (codes + staff identity). */
export const LAB_ACTORS = {
  doctorA: { name: 'lab-doctor-a', codes: at(LAB_CODES.doctor), staffId: LAB.doctorA },
  /** A doctor of the same hospital outside the Care team of the synthetic encounters. */
  doctorOff: { name: 'lab-doctor-off', codes: at(LAB_CODES.doctor), staffId: LAB.doctorOff },
  nurseA: { name: 'lab-nurse-a', codes: at(LAB_CODES.nurse), staffId: LAB.nurseA },
  techA: { name: 'lab-tech-a', codes: at(LAB_CODES.laboratory), staffId: LAB.techA },
  techB: { name: 'lab-tech-b', codes: at(LAB_CODES.laboratory), staffId: LAB.techB },
  specialist: { name: 'lab-specialist', codes: at(LAB_CODES.laboratory), staffId: LAB.specialist },
  /** Laboratory staff of ANOTHER laboratory department of h1. */
  techLab2: { name: 'lab-tech-lab2', codes: at(LAB_CODES.laboratory), staffId: LAB.techLab2 },
  /** Technician A without `laboratory.equipment.reserve`. */
  techNoReserve: { name: 'lab-tech-no-reserve', codes: at(LAB_CODES.laboratory.filter((c) => c !== 'laboratory.equipment.reserve')), staffId: LAB.techA },
  doctorH2: { name: 'lab-doctor-h2', codes: { [LAB.h2]: LAB_CODES.doctor }, staffId: LAB.doctorH2 },
  techH2: { name: 'lab-tech-h2', codes: { [LAB.h2]: LAB_CODES.laboratory }, staffId: LAB.techH2 },
  /** A member of h1 without any laboratory code. */
  none: { name: 'lab-none', codes: at([]), staffId: LAB.doctorA },
} as const;

// ---------------------------------------------------------------- laboratory state

type TaskStatus = 'PENDING' | 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'COMPLETED' | 'CANCELLED';
type Stage = 'REGISTERED' | 'COLLECTED' | 'HANDED_OVER' | 'IN_TRANSIT' | 'RECEIVED' | 'ACCEPTED' | 'REJECTED';
type RunStatus = 'PREPARED' | 'RUNNING' | 'COMPLETED' | 'INTERRUPTED' | 'CANCELLED';
type Component = { componentId: string; code: string; label: string; kind: 'NUMERIC' | 'CODED' | 'QUALITATIVE' | 'TEXT'; required: boolean; unit: string | null; choices: string[] | null };
type TestRow = {
  hospitalId: string;
  departmentId: string;
  testId: string;
  code: string;
  label: string;
  revisionId: string;
  revision: number;
  typeRevisionId: string;
  specimenLabel: string;
  equipmentCategory: string | null;
  equipmentCapability: string | null;
  active: boolean;
  components: Component[];
};
type HistoryRow = { eventType: string; resourceId: string; recordedAt: string };
type OrderRow = {
  hospitalId: string;
  orderId: string;
  patientId: string;
  encounterId: string;
  requesterStaffId: string;
  departmentId: string;
  sourceDepartmentId: string;
  version: number;
  orderedAt: string;
  reviewedAt: string | null;
  status: 'OPEN' | 'COMPLETED' | 'CANCELLED';
  itemIds: string[];
  history: HistoryRow[];
};
type Assignment = { assignmentId: string; staffId: string; status: 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'REPLACED' };
type Dependency = { dependencyId: string; predecessorId: string; rule: 'FINISH_TO_START' | 'FINISH_TO_FINISH' };
type ItemRow = {
  itemId: string;
  orderId: string;
  test: TestRow;
  taskStatus: TaskStatus;
  assignments: Assignment[];
  specimenId: string | null;
  runs: string[];
  dependencies: Dependency[];
  cancelled: boolean;
  versions: string[];
  releases: string[];
  effectiveReleaseId: string | null;
};
type CustodyRow = {
  eventId: string;
  kind: Stage | 'PROCESSED';
  actorStaffId: string;
  sourceDepartmentId: string;
  destinationDepartmentId: string;
  occurredAt: string;
  recordedAt: string;
  rejectionReason: string | null;
  processingId: string | null;
};
type SpecimenRow = { specimenId: string; hospitalId: string; orderId: string; accession: string; stage: Stage; replacesId: string | null; replacedById: string | null; typeRevisionId: string; registeredAt: string; custody: CustodyRow[] };
type RunRow = {
  processingId: string;
  itemId: string;
  specimenId: string;
  assetId: string | null;
  reservationId: string | null;
  status: RunStatus;
  preparedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  staffId: string;
  generationAtStart: number | null;
};
type ValueRow = { kind: 'NUMERIC'; value: string; unit?: string } | { kind: 'CODED' | 'QUALITATIVE' | 'TEXT'; value: string };
type VersionRow = {
  versionId: string;
  itemId: string;
  number: number;
  authorStaffId: string;
  submitted: boolean;
  approved: boolean | null;
  rejectionReason: string | null;
  releaseId: string | null;
  correctionReason: string | null;
  componentValues: Record<string, ValueRow>;
};
type ReleaseRow = {
  releaseId: string;
  itemId: string;
  versionId: string;
  number: number;
  effective: boolean;
  important: boolean;
  releasedAt: string;
  componentValues: Record<string, ValueRow>;
  required: boolean | null;
  policyNumber: number | null;
  /** staffId → the acknowledgement of that Care actor. */
  acks: Map<string, { acknowledgementId: string; at: string }>;
};

const SEEDED_AT = '2027-05-01T08:00:00.000Z';
/** [LC] § Mostra: cancellation is refused while a linked specimen is between collection and acceptance. */
const CUSTODY_HELD: readonly Stage[] = ['COLLECTED', 'HANDED_OVER', 'IN_TRANSIT', 'RECEIVED', 'ACCEPTED'];
const NUMERIC_INPUT = /^-?[0-9]{1,20}(?:\.[0-9]{1,18})?$/;
const FRACTION = 18;

/** MOCK: the response form of an accepted numeric input (`DECIMAL(38,18)` text; negative zero is zero). */
function storedDecimal(raw: string): string {
  const negative = raw.startsWith('-');
  const [integer, fraction = ''] = (negative ? raw.slice(1) : raw).split('.');
  const int = integer.replace(/^0+(?=[0-9])/, '');
  const frac = fraction.padEnd(FRACTION, '0');
  const zero = /^0$/.test(int) && /^0+$/.test(frac);
  return `${negative && !zero ? '-' : ''}${int}.${frac}`;
}

const component = (n: string, code: string, label: string, kind: Component['kind'], required: boolean, unit: string | null, choices: string[] | null): Component => ({ componentId: L(`c3${n}`), code, label, kind, required, unit, choices });

export function installLaboratory(core: ServicesCore, equipment: ReturnType<typeof installEquipment>) {
  const { shared } = core;
  const { id, tick, now, resource, error, invalid, notFound, conflict, stale, page, holds, actorStaff } = core.kit;
  const forbidden = () => error(403, 'PERMISSION_DENIED');

  // ---------------------------------------------------------------- seed (fixed identifiers and instants only)
  shared.zones[LAB.h1] ??= 'Europe/Berlin';
  shared.zones[LAB.h2] ??= 'Asia/Tokyo';
  /** Laboratory departments (hospital) and the Care departments that order from them. */
  const labDepartments = new Map<string, string>([
    [LAB.labDept, LAB.h1],
    [LAB.labDept2, LAB.h1],
    [LAB.labDeptH2, LAB.h2],
  ]);
  const careDepartments = new Map<string, string>([
    [LAB.wardA, LAB.h1],
    [LAB.wardH2, LAB.h2],
  ]);
  const staffRow = (hospitalId: string, staffId: string, staffCode: string, departmentId: string): StaffRow => ({ hospitalId, staffId, staffCode, departmentId, active: true, transportWorker: false });
  /** Laboratory staff of their department (identifier flag only; never a role grant on the client). */
  const labStaff = new Set<string>([LAB.techA, LAB.techB, LAB.specialist, LAB.techLab2, LAB.techH2]);
  for (const s of [
    staffRow(LAB.h1, LAB.doctorA, 'LDR-A1', LAB.wardA),
    staffRow(LAB.h1, LAB.doctorOff, 'LDR-A2', LAB.wardA),
    staffRow(LAB.h1, LAB.nurseA, 'LNR-A1', LAB.wardA),
    staffRow(LAB.h1, LAB.techA, 'LTC-A1', LAB.labDept),
    staffRow(LAB.h1, LAB.techB, 'LTC-A2', LAB.labDept),
    staffRow(LAB.h1, LAB.specialist, 'LSP-A1', LAB.labDept),
    staffRow(LAB.h1, LAB.techLab2, 'LTC-B1', LAB.labDept2),
    staffRow(LAB.h2, LAB.doctorH2, 'LDR-H2', LAB.wardH2),
    staffRow(LAB.h2, LAB.techH2, 'LTC-H2', LAB.labDeptH2),
  ])
    shared.staff.set(s.staffId, s);
  for (const [encounterId, patientId, hospitalId, reference, team] of [
    [LAB.encounter1, LAB.patient1, LAB.h1, 'SYN-LAB-001', [LAB.doctorA, LAB.nurseA]],
    [LAB.encounter2, LAB.patient2, LAB.h1, 'SYN-LAB-002', [LAB.doctorA]],
    [LAB.encounterH2, LAB.patientH2, LAB.h2, 'SYN-LAB-H2', [LAB.doctorH2]],
  ] as const) {
    shared.encounters.set(encounterId, { hospitalId, encounterId, patientId, active: true, patientReference: reference });
    shared.careTeams.set(encounterId, new Set(team));
  }

  const tests = new Map<string, TestRow>();
  const seedTest = (t: Omit<TestRow, 'revision' | 'specimenLabel'> & { specimenLabel?: string }) => tests.set(t.testId, { revision: 1, specimenLabel: 'Synthetic specimen type 1', ...t });
  seedTest({
    hospitalId: LAB.h1,
    departmentId: LAB.labDept,
    testId: LAB.testA,
    code: 'SYN_PANEL_A',
    label: 'Synthetic panel A',
    revisionId: LAB.revA,
    typeRevisionId: LAB.typeMain,
    equipmentCategory: null,
    equipmentCapability: null,
    active: true,
    components: [
      component('a01', 'VALUE_A', 'Synthetic value A', 'NUMERIC', true, 'unit-a', null),
      component('a02', 'CODE_A', 'Synthetic coded A', 'CODED', true, null, ['CHOICE_1', 'CHOICE_2']),
      component('a03', 'NOTE_A', 'Synthetic note A', 'TEXT', false, null, null),
    ],
  });
  seedTest({
    hospitalId: LAB.h1,
    departmentId: LAB.labDept,
    testId: LAB.testB,
    code: 'SYN_PANEL_B',
    label: 'Synthetic panel B (analyzer)',
    revisionId: LAB.revB,
    typeRevisionId: LAB.typeMain,
    equipmentCategory: 'LABORATORY_EQUIPMENT',
    equipmentCapability: 'SPECIMEN_PROCESSING',
    active: true,
    components: [
      component('b01', 'VALUE_B', 'Synthetic value B', 'NUMERIC', true, null, null),
      component('b02', 'QUAL_B', 'Synthetic qualitative B', 'QUALITATIVE', false, null, ['PRESENT', 'ABSENT']),
    ],
  });
  // MOCK fixture: an inactive catalog entry (not listed, refused on order).
  seedTest({ hospitalId: LAB.h1, departmentId: LAB.labDept, testId: LAB.testC, code: 'SYN_RETIRED_C', label: 'Synthetic retired C', revisionId: LAB.revC, typeRevisionId: LAB.typeMain, equipmentCategory: null, equipmentCapability: null, active: false, components: [] });
  seedTest({
    hospitalId: LAB.h1,
    departmentId: LAB.labDept,
    testId: LAB.testD,
    code: 'SYN_PANEL_D',
    label: 'Synthetic panel D',
    revisionId: LAB.revD,
    typeRevisionId: LAB.typeOther,
    specimenLabel: 'Synthetic specimen type 2',
    equipmentCategory: null,
    equipmentCapability: null,
    active: true,
    components: [component('d01', 'TEXT_D', 'Synthetic text D', 'TEXT', true, null, null)],
  });
  seedTest({
    hospitalId: LAB.h2,
    departmentId: LAB.labDeptH2,
    testId: LAB.testH2,
    code: 'SYN_PANEL_H2',
    label: 'Synthetic panel H2',
    revisionId: LAB.revH2,
    typeRevisionId: LAB.typeH2,
    equipmentCategory: null,
    equipmentCapability: null,
    active: true,
    components: [component('h01', 'VALUE_H', 'Synthetic value H', 'NUMERIC', true, null, null)],
  });
  const testByRevision = (hospitalId: string, revisionId: string) => [...tests.values()].find((t) => t.hospitalId === hospitalId && t.revisionId === revisionId) ?? null;

  // Canonical analyzers: two of the laboratory department, one of another laboratory department (steward mismatch).
  equipment.seedCommissioned(LAB.analyzer1, EQ.catLaboratory, 'LAB-SYN-01', 'Synthetic analyzer L1', LAB.labDept, 'c01');
  equipment.seedCommissioned(LAB.analyzer2, EQ.catLaboratory, 'LAB-SYN-02', 'Synthetic analyzer L2', LAB.labDept, 'c02');
  equipment.seedCommissioned(LAB.analyzerLab2, EQ.catLaboratory, 'LAB-SYN-21', 'Synthetic analyzer M1', LAB.labDept2, 'c21');

  const orders = new Map<string, OrderRow>();
  const items = new Map<string, ItemRow>();
  const specimens = new Map<string, SpecimenRow>();
  const runs = new Map<string, RunRow>();
  const versions = new Map<string, VersionRow>();
  const releases = new Map<string, ReleaseRow>();

  // ---------------------------------------------------------------- context
  const staffOf = (ctx: Ctx) => actorStaff(ctx.hospitalId);
  /** Care context: the acting staff is in the current Care team of the order's encounter ([LC] § Rolet). */
  const isCare = (s: StaffRow | null, o: OrderRow): s is StaffRow => !!s && (shared.careTeams.get(o.encounterId)?.has(s.staffId) ?? false);
  /** Laboratory context: laboratory staff of the order's laboratory department ([LC] § Rolet). */
  const isLab = (s: StaffRow | null, o: OrderRow): s is StaffRow => !!s && labStaff.has(s.staffId) && s.departmentId === o.departmentId;
  /** MOCK assumption: an order is visible in the Care or the Laboratory context only; otherwise it is the published 404. */
  const sees = (ctx: Ctx, o: OrderRow) => isCare(staffOf(ctx), o) || isLab(staffOf(ctx), o);
  const orderIn = (ctx: Ctx, orderId: string | undefined) => {
    const o = orderId ? orders.get(orderId) : undefined;
    return o && o.hospitalId === ctx.hospitalId ? o : null;
  };
  const itemIn = (ctx: Ctx, itemId: string) => {
    const i = items.get(itemId);
    return i && orderIn(ctx, i.orderId) ? i : null;
  };
  const specimenIn = (ctx: Ctx, specimenId: string) => {
    const s = specimens.get(specimenId);
    return s && s.hospitalId === ctx.hospitalId ? s : null;
  };
  const runIn = (ctx: Ctx, processingId: string) => {
    const r = runs.get(processingId);
    return r && itemIn(ctx, r.itemId) ? r : null;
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
    return { o, s };
  }
  const result = (field: string, value: string): Reply => resource({ [field]: value });
  /** MOCK assumption: every applied command raises the order version by one and appends one history event. */
  const applied = (o: OrderRow, eventType: string, resourceId: string, field: string, value: string): Reply => {
    o.version += 1;
    o.history.push({ eventType, resourceId, recordedAt: tick() });
    return result(field, value);
  };

  // ---------------------------------------------------------------- derived facts
  const currentAssignment = (i: ItemRow) => i.assignments.find((a) => a.status === 'OFFERED' || a.status === 'ACCEPTED') ?? null;
  const acceptedTechnician = (i: ItemRow) => i.assignments.find((a) => a.status === 'ACCEPTED')?.staffId ?? null;
  const latestRun = (i: ItemRow) => (i.runs.length ? runs.get(i.runs[i.runs.length - 1])! : null);
  /** The one effective run of an item ([LC] § Përpunimi: "një ekzekutim efektiv për zë"); a cancelled preparation is not effective. */
  const effectiveRun = (i: ItemRow) => i.runs.map((r) => runs.get(r)!).find((r) => r.status !== 'CANCELLED') ?? null;
  /**
   * RUNNING after a technical change of the canonical asset is projected as
   * INTERRUPTION_REQUIRED ([LC] § Përpunimi: lost eligibility or a new safety
   * generation since the start). The reservation stays.
   */
  const runStatus = (r: RunRow): RunRow['status'] | 'INTERRUPTION_REQUIRED' => {
    if (r.status !== 'RUNNING' || r.assetId === null) return r.status;
    return !equipment.eligible(r.assetId) || equipment.facts(r.assetId).generation !== r.generationAtStart ? 'INTERRUPTION_REQUIRED' : 'RUNNING';
  };
  const resolved = (i: ItemRow) => i.cancelled || i.effectiveReleaseId !== null;
  const pendingAck = (i: ItemRow) => {
    const r = i.effectiveReleaseId ? releases.get(i.effectiveReleaseId)! : null;
    return !!r && r.required === true && r.acks.size === 0;
  };
  const openVersion = (i: ItemRow) => i.versions.map((v) => versions.get(v)!).find((v) => v.releaseId === null && v.approved !== false) ?? null;
  const reservationOf = (r: RunRow) => (r.reservationId ? shared.assetReservations.get(r.reservationId)! : null);
  const releaseReservation = (r: RunRow) => {
    const res = reservationOf(r);
    if (res && res.releasedAt === null) {
      res.releasedAt = tick();
      res.endReason = 'RELEASED';
    }
  };

  // ---------------------------------------------------------------- projections (exactly the published shapes)
  const orderRow = (o: OrderRow) => {
    const list = o.itemIds.map((x) => items.get(x)!);
    return {
      orderId: o.orderId,
      patientId: o.patientId,
      encounterId: o.encounterId,
      requesterStaffId: o.requesterStaffId,
      departmentId: o.departmentId,
      sourceDepartmentId: o.sourceDepartmentId,
      version: o.version,
      orderedAt: o.orderedAt,
      reviewedAt: o.reviewedAt,
      status: o.status,
      totalItems: list.length,
      resolvedItems: list.filter(resolved).length,
      pendingRequiredAcknowledgements: list.filter(pendingAck).length,
    };
  };
  const itemRow = (i: ItemRow) => {
    const run = latestRun(i);
    return {
      itemId: i.itemId,
      testCode: i.test.code,
      testRevisionId: i.test.revisionId,
      taskStatus: i.taskStatus,
      assignmentId: currentAssignment(i)?.assignmentId ?? null,
      specimenId: i.specimenId,
      processingId: run?.processingId ?? null,
      processingStatus: run ? runStatus(run) : null,
      effectiveReleaseId: i.effectiveReleaseId,
    };
  };
  const catalogRow = (t: TestRow) => ({
    testId: t.testId,
    code: t.code,
    label: t.label,
    testRevisionId: t.revisionId,
    revision: t.revision,
    specimenTypeRevisionId: t.typeRevisionId,
    specimenLabel: t.specimenLabel,
    equipmentCategory: t.equipmentCategory,
    equipmentCapability: t.equipmentCapability,
  });
  const specimenRow = (s: SpecimenRow) => ({ specimenId: s.specimenId, accession: s.accession, stage: s.stage, replacesId: s.replacesId, typeRevisionId: s.typeRevisionId, registeredAt: s.registeredAt });
  const runRow = (r: RunRow) => ({ processingId: r.processingId, specimenId: r.specimenId, assetId: r.assetId, reservationId: r.reservationId, status: runStatus(r), preparedAt: r.preparedAt, startedAt: r.startedAt, endedAt: r.endedAt });
  const versionRow = (v: VersionRow) => ({
    versionId: v.versionId,
    number: v.number,
    submitted: v.submitted,
    approved: v.approved,
    rejectionReason: v.rejectionReason,
    releaseId: v.releaseId,
    correctionReason: v.correctionReason,
    componentValues: v.componentValues,
  });
  /**
   * `acknowledgedAt` is the READING actor's acknowledgement of this exact
   * release (MOCK assumption: per reader); `acknowledgementSatisfied` = at
   * least one authorized acknowledgement of this release exists ([API]
   * P14.03.02: one authorized acknowledgement suffices).
   */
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
      componentValues: r.componentValues,
      acknowledgedAt: (s && r.acks.get(s.staffId)?.at) ?? null,
      acknowledgementRequired: r.required,
      acknowledgementPolicyNumber: r.policyNumber,
      acknowledgementSatisfied: r.acks.size > 0,
    };
  };
  const newest = <R,>(rows: readonly R[]) => [...rows].reverse();

  // ---------------------------------------------------------------- shared rules
  /**
   * `occurredAt` normalized to UTC ([API] § Mostra); absent = the recording
   * instant. MOCK assumption: a future instant or one before the previous
   * custody event is a 409 ([LC]: "kohët kronologjike dhe jo në të ardhmen").
   */
  function occurred(ctx: Ctx, s: SpecimenRow, recordedAt: string): string | null {
    const raw = ctx.b.occurredAt as string | undefined;
    if (raw === undefined) return recordedAt;
    const ms = Date.parse(raw);
    const last = s.custody[s.custody.length - 1];
    if (ms > now() || (last && ms < Date.parse(last.occurredAt))) return null;
    return new Date(ms).toISOString();
  }
  function custody(ctx: Ctx, s: SpecimenRow, kind: CustodyRow['kind'], actorStaffId: string, extra: Partial<CustodyRow> = {}): CustodyRow | null {
    const o = orders.get(s.orderId)!;
    const recordedAt = tick();
    const occurredAt = occurred(ctx, s, recordedAt);
    if (occurredAt === null) return null;
    const row: CustodyRow = { eventId: id('laboratory', '0e'), kind, actorStaffId, sourceDepartmentId: o.sourceDepartmentId, destinationDepartmentId: o.departmentId, occurredAt, recordedAt, rejectionReason: null, processingId: null, ...extra };
    s.custody.push(row);
    return row;
  }

  /**
   * [LC] § Rezultati: NUMERIC up to 20 integer and 18 fractional digits, no
   * exponent, no rounding, the exact configured unit; TEXT at most 240
   * characters without control characters; CODED / QUALITATIVE one of the
   * configured choices. MOCK assumptions: a key outside the revision, a unit
   * on a unitless component or a missing unit is a 400.
   */
  function parseValues(t: TestRow, raw: Record<string, { value: string; unit?: string }>): Record<string, ValueRow> | null {
    const out: Record<string, ValueRow> = {};
    for (const [code, v] of Object.entries(raw)) {
      const c = t.components.find((x) => x.code === code);
      if (!c) return null;
      if (c.kind === 'NUMERIC') {
        if (!NUMERIC_INPUT.test(v.value) || (c.unit ?? undefined) !== v.unit) return null;
        out[code] = c.unit ? { kind: 'NUMERIC', value: storedDecimal(v.value), unit: c.unit } : { kind: 'NUMERIC', value: storedDecimal(v.value) };
        continue;
      }
      if (v.unit !== undefined) return null;
      if (c.kind === 'TEXT' ? /\p{Cc}/u.test(v.value) : !c.choices!.includes(v.value)) return null;
      out[code] = { kind: c.kind, value: v.value };
    }
    return out;
  }

  function stageStep(ctx: Ctx, from: Stage, to: Stage, context: 'care' | 'lab', eventType: string): Reply {
    const sp = specimenIn(ctx, ctx.p.specimenId);
    const g = command(ctx, sp ? orderIn(ctx, sp.orderId) : null, context === 'care' ? isCare : isLab);
    if ('reply' in g) return g.reply;
    if (g.o.status !== 'OPEN' || sp!.stage !== from) return conflict();
    // [API] § Mostra: receipt requires the exact accession; elsewhere an accession, when given, must match (MOCK assumption).
    if (ctx.b.accession !== undefined && ctx.b.accession !== sp!.accession) return conflict();
    const ev = custody(ctx, sp!, to, g.s.staffId);
    if (!ev) return conflict();
    sp!.stage = to;
    return applied(g.o, eventType, sp!.specimenId, 'eventId', ev.eventId);
  }

  function dependenciesMet(i: ItemRow, rule: Dependency['rule']): boolean {
    return i.dependencies
      .filter((d) => d.rule === rule)
      .every((d) => {
        const p = items.get(d.predecessorId)!;
        return p.cancelled || effectiveRun(p)?.status === 'COMPLETED';
      });
  }

  // ---------------------------------------------------------------- handlers
  const handlers: Partial<Record<OperationId, Handler>> = {
    // ---------------- catalog
    /** Active tests of a laboratory department of this hospital ([LC] § Katalogu). MOCK assumption: ordered by code. */
    readLaboratoryCatalog: (ctx) => {
      if (labDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      const rows = [...tests.values()].filter((t) => t.departmentId === ctx.p.departmentId && t.active).sort((a, b) => a.code.localeCompare(b.code));
      return page(rows.map(catalogRow), ctx.req, ctx.op);
    },
    readLaboratoryComponents: (ctx) => {
      const t = testByRevision(ctx.hospitalId, ctx.p.testRevisionId);
      return t ? resource({ components: t.components }) : notFound();
    },

    // ---------------- orders
    /** MOCK assumption: newest first; only orders of the caller's Care or Laboratory context. */
    readLaboratoryOrders: (ctx) => {
      const dept = ctx.q.get('departmentId');
      const enc = ctx.q.get('encounterId');
      const rows = [...orders.values()]
        .filter((o) => o.hospitalId === ctx.hospitalId && sees(ctx, o) && (dept === null || o.departmentId === dept) && (enc === null || o.encounterId === enc))
        .sort((a, b) => (a.orderedAt === b.orderedAt ? b.orderId.localeCompare(a.orderId) : b.orderedAt.localeCompare(a.orderedAt)));
      return page(rows.map(orderRow), ctx.req, ctx.op);
    },
    readLaboratoryOrder: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      return o && sees(ctx, o) ? resource(orderRow(o)) : notFound();
    },
    readLaboratoryItems: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      return o && sees(ctx, o) ? resource({ items: o.itemIds.map((x) => itemRow(items.get(x)!)) }) : notFound();
    },
    /** MOCK assumption: newest first. */
    readLaboratoryHistory: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      return o && sees(ctx, o) ? page(newest(o.history), ctx.req, ctx.op) : notFound();
    },
    /**
     * [LC] § Katalogu dhe porosia: a Care professional of the encounter orders
     * active tests of one laboratory department. MOCK assumptions: an unknown
     * encounter is a 404; a patient that is not the encounter's, a source
     * department other than the orderer's, an unknown laboratory department,
     * an inactive / foreign / repeated test is a 409.
     */
    createOrderLaboratory: (ctx) => {
      const b = ctx.b as { patientId: string; encounterId: string; sourceDepartmentId: string; departmentId: string; testIds: string[] };
      const e = shared.encounters.get(b.encounterId);
      if (!e || e.hospitalId !== ctx.hospitalId) return notFound();
      const s = staffOf(ctx);
      if (!s || !(shared.careTeams.get(e.encounterId)?.has(s.staffId) ?? false)) return forbidden();
      if (!e.active || e.patientId !== b.patientId || b.sourceDepartmentId !== s.departmentId || careDepartments.get(b.sourceDepartmentId) !== ctx.hospitalId) return conflict();
      if (labDepartments.get(b.departmentId) !== ctx.hospitalId) return conflict();
      if (new Set(b.testIds).size !== b.testIds.length) return conflict();
      const list = b.testIds.map((t) => tests.get(t));
      if (list.some((t) => !t || !t.active || t.departmentId !== b.departmentId)) return conflict();
      const at_ = tick();
      const o: OrderRow = {
        hospitalId: ctx.hospitalId,
        orderId: id('laboratory', '0a'),
        patientId: b.patientId,
        encounterId: b.encounterId,
        requesterStaffId: s.staffId,
        departmentId: b.departmentId,
        sourceDepartmentId: b.sourceDepartmentId,
        version: 1,
        orderedAt: at_,
        reviewedAt: null,
        status: 'OPEN',
        itemIds: [],
        history: [],
      };
      orders.set(o.orderId, o);
      for (const t of list) addItem(o, t!);
      o.history.push({ eventType: 'laboratory.order.created', resourceId: o.orderId, recordedAt: at_ });
      return result('orderId', o.orderId);
    },
    /** [LC]: items are added before the review. MOCK assumptions: at most 32 items; a repeated test is a 409. */
    addItemLaboratory: (ctx) => {
      const g = command(ctx, orderIn(ctx, ctx.p.orderId), isCare);
      if ('reply' in g) return g.reply;
      const t = tests.get(ctx.b.testId as string);
      if (g.o.status !== 'OPEN' || g.o.reviewedAt !== null || g.o.itemIds.length >= 32) return conflict();
      if (!t || !t.active || t.departmentId !== g.o.departmentId || g.o.itemIds.some((x) => !items.get(x)!.cancelled && items.get(x)!.test.testId === t.testId)) return conflict();
      const i = addItem(g.o, t);
      return applied(g.o, 'laboratory.item.added', i.itemId, 'itemId', i.itemId);
    },
    /** [LC]: the review needs at least one active item, by laboratory staff of the order's laboratory. */
    reviewOrderLaboratory: (ctx) => {
      const g = command(ctx, orderIn(ctx, ctx.p.orderId), isLab);
      if ('reply' in g) return g.reply;
      if (g.o.status !== 'OPEN' || g.o.reviewedAt !== null || !g.o.itemIds.some((x) => !items.get(x)!.cancelled)) return conflict();
      g.o.reviewedAt = tick();
      return applied(g.o, 'laboratory.order.reviewed', g.o.orderId, 'orderId', g.o.orderId);
    },
    /**
     * MOCK assumptions: laboratory staff of the order's laboratory, while the
     * order is open and neither item has started processing; same order, not
     * itself, not repeated and no reverse edge (no cycle).
     */
    addDependencyLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const g = command(ctx, i ? orderOf(i) : null, isLab);
      if ('reply' in g) return g.reply;
      const p = items.get(ctx.b.predecessorId as string);
      if (!p || p.orderId !== i!.orderId || p.itemId === i!.itemId || g.o.status !== 'OPEN' || i!.cancelled || p.cancelled) return conflict();
      if (i!.runs.length > 0 || i!.dependencies.some((d) => d.predecessorId === p.itemId) || p.dependencies.some((d) => d.predecessorId === i!.itemId)) return conflict();
      const d: Dependency = { dependencyId: id('laboratory', '0d'), predecessorId: p.itemId, rule: ctx.b.rule as Dependency['rule'] };
      i!.dependencies.push(d);
      return applied(g.o, 'laboratory.dependency.added', d.dependencyId, 'dependencyId', d.dependencyId);
    },
    /**
     * [LC] cancel_api_item: refused while a linked specimen is between
     * collection and acceptance, while an effective reservation exists, or
     * while unresolved successors depend on the item. MOCK assumption: a
     * released item cannot be cancelled.
     */
    cancelItemLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const g = command(ctx, i ? orderOf(i) : null, isCare);
      if ('reply' in g) return g.reply;
      if (g.o.status !== 'OPEN' || resolved(i!)) return conflict();
      const sp = i!.specimenId ? specimens.get(i!.specimenId)! : null;
      const run = effectiveRun(i!);
      const heldReservation = run ? reservationOf(run)?.releasedAt === null : false;
      const successors = g.o.itemIds.map((x) => items.get(x)!).filter((x) => !resolved(x) && x.dependencies.some((d) => d.predecessorId === i!.itemId));
      if ((sp && CUSTODY_HELD.includes(sp.stage)) || heldReservation || successors.length > 0) return conflict();
      i!.cancelled = true;
      i!.taskStatus = 'CANCELLED';
      const offer = currentAssignment(i!);
      if (offer) offer.status = 'REPLACED';
      return applied(g.o, 'laboratory.item.cancelled', i!.itemId, 'itemId', i!.itemId);
    },
    /**
     * [LC] close_order: every item released or cancelled, no pending
     * correction and no pending required acknowledgement (409). All cancelled
     * → CANCELLED; otherwise COMPLETED (the Workflow request values).
     */
    completeOrderLaboratory: (ctx) => {
      const g = command(ctx, orderIn(ctx, ctx.p.orderId), isLab);
      if ('reply' in g) return g.reply;
      const list = g.o.itemIds.map((x) => items.get(x)!);
      if (g.o.status !== 'OPEN' || g.o.reviewedAt === null || !list.every(resolved) || list.some((i) => openVersion(i) !== null) || list.some(pendingAck)) return conflict();
      g.o.status = list.every((i) => i.cancelled) ? 'CANCELLED' : 'COMPLETED';
      return applied(g.o, 'laboratory.order.completed', g.o.orderId, 'orderId', g.o.orderId);
    },

    // ---------------- specimens and custody
    readLaboratorySpecimens: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      if (!o || !sees(ctx, o)) return notFound();
      const rows = [...specimens.values()].filter((s) => s.orderId === o.orderId);
      return page(rows.map(specimenRow), ctx.req, ctx.op);
    },
    /** MOCK assumption: chronological (the chain of custody in recording order). */
    readLaboratoryCustody: (ctx) => {
      const sp = specimenIn(ctx, ctx.p.specimenId);
      const o = sp ? orderIn(ctx, sp.orderId) : null;
      return sp && o && sees(ctx, o) ? page(sp.custody, ctx.req, ctx.op) : notFound();
    },
    /**
     * [LC] § Identiteti dhe cikli i mostrës: a reviewed order; the order's
     * patient and encounter; items of the same order and the same specimen
     * type revision, each with at most one current link; the accession is
     * unique in the hospital. MOCK assumption: every violation is a 409.
     */
    registerSpecimenLaboratory: (ctx) => {
      const g = command(ctx, orderIn(ctx, ctx.p.orderId), isCare);
      if ('reply' in g) return g.reply;
      const b = ctx.b as { patientId: string; encounterId: string; typeRevisionId: string; accession: string; itemIds: string[] };
      if (g.o.status !== 'OPEN' || g.o.reviewedAt === null || b.patientId !== g.o.patientId || b.encounterId !== g.o.encounterId) return conflict();
      if ([...specimens.values()].some((s) => s.hospitalId === ctx.hospitalId && s.accession === b.accession)) return conflict();
      if (new Set(b.itemIds).size !== b.itemIds.length) return conflict();
      const list = b.itemIds.map((x) => items.get(x));
      if (list.some((i) => !i || i.orderId !== g.o.orderId || i.cancelled || i.specimenId !== null || i.test.typeRevisionId !== b.typeRevisionId)) return conflict();
      const sp: SpecimenRow = { specimenId: id('laboratory', '05'), hospitalId: ctx.hospitalId, orderId: g.o.orderId, accession: b.accession, stage: 'REGISTERED', replacesId: null, replacedById: null, typeRevisionId: b.typeRevisionId, registeredAt: '', custody: [] };
      const ev = custody(ctx, sp, 'REGISTERED', g.s.staffId);
      sp.registeredAt = ev!.recordedAt;
      specimens.set(sp.specimenId, sp);
      for (const i of list) i!.specimenId = sp.specimenId;
      return applied(g.o, 'laboratory.specimen.registered', sp.specimenId, 'specimenId', sp.specimenId);
    },
    collectSpecimenLaboratory: (ctx) => stageStep(ctx, 'REGISTERED', 'COLLECTED', 'care', 'laboratory.specimen.collected'),
    handoverSpecimenLaboratory: (ctx) => stageStep(ctx, 'COLLECTED', 'HANDED_OVER', 'care', 'laboratory.specimen.handed_over'),
    transferSpecimenLaboratory: (ctx) => stageStep(ctx, 'HANDED_OVER', 'IN_TRANSIT', 'care', 'laboratory.specimen.in_transit'),
    receiveSpecimenLaboratory: (ctx) => stageStep(ctx, 'IN_TRANSIT', 'RECEIVED', 'lab', 'laboratory.specimen.received'),
    /** [LC]: RECEIVED → ACCEPTED, or REJECTED with its reason (laboratory staff). */
    evaluateSpecimenLaboratory: (ctx) => {
      const sp = specimenIn(ctx, ctx.p.specimenId);
      const g = command(ctx, sp ? orderIn(ctx, sp.orderId) : null, isLab);
      if ('reply' in g) return g.reply;
      if (g.o.status !== 'OPEN' || sp!.stage !== 'RECEIVED') return conflict();
      if (ctx.b.accession !== undefined && ctx.b.accession !== sp!.accession) return conflict();
      const decision = ctx.b.decision as 'ACCEPTED' | 'REJECTED';
      const ev = custody(ctx, sp!, decision, g.s.staffId, { rejectionReason: decision === 'REJECTED' ? (ctx.b.reason as string) : null });
      if (!ev) return conflict();
      sp!.stage = decision;
      return applied(g.o, `laboratory.specimen.${decision.toLowerCase()}`, sp!.specimenId, 'eventId', ev.eventId);
    },
    /**
     * [LC]: a REJECTED specimen gets one replacement successor (REGISTERED,
     * `replacesId` set) that re-links the unresolved items. MOCK assumption:
     * a new accession unique in the hospital; the same type revision.
     */
    replaceSpecimenLaboratory: (ctx) => {
      const old = specimenIn(ctx, ctx.p.specimenId);
      const g = command(ctx, old ? orderIn(ctx, old.orderId) : null, isCare);
      if ('reply' in g) return g.reply;
      const accession = ctx.b.accession as string;
      if (g.o.status !== 'OPEN' || old!.stage !== 'REJECTED' || old!.replacedById !== null) return conflict();
      if ([...specimens.values()].some((s) => s.hospitalId === ctx.hospitalId && s.accession === accession)) return conflict();
      const sp: SpecimenRow = { specimenId: id('laboratory', '05'), hospitalId: ctx.hospitalId, orderId: g.o.orderId, accession, stage: 'REGISTERED', replacesId: old!.specimenId, replacedById: null, typeRevisionId: old!.typeRevisionId, registeredAt: '', custody: [] };
      const ev = custody(ctx, sp, 'REGISTERED', g.s.staffId);
      sp.registeredAt = ev!.recordedAt;
      specimens.set(sp.specimenId, sp);
      old!.replacedById = sp.specimenId;
      for (const i of items.values()) if (i.specimenId === old!.specimenId && !resolved(i)) i.specimenId = sp.specimenId;
      return applied(g.o, 'laboratory.specimen.replaced', sp.specimenId, 'specimenId', sp.specimenId);
    },

    // ---------------- assignment and processing
    /**
     * [LC] § Përpunimi: laboratory staff assign a technician of the order's
     * laboratory. MOCK assumptions: the order is reviewed; no started run; an
     * active assignment is replaced only with `replaceActive`.
     */
    assignProcessingLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const g = command(ctx, i ? orderOf(i) : null, isLab);
      if ('reply' in g) return g.reply;
      const target = shared.staff.get(ctx.b.staffId as string);
      if (g.o.status !== 'OPEN' || g.o.reviewedAt === null || resolved(i!) || effectiveRun(i!) !== null) return conflict();
      if (!target || !target.active || !labStaff.has(target.staffId) || target.departmentId !== g.o.departmentId) return conflict();
      const current = currentAssignment(i!);
      if (current && !ctx.b.replaceActive) return conflict();
      if (current) current.status = 'REPLACED';
      const a: Assignment = { assignmentId: id('laboratory', '0b'), staffId: target.staffId, status: 'OFFERED' };
      i!.assignments.push(a);
      i!.taskStatus = 'ASSIGNED';
      return applied(g.o, 'laboratory.processing.assigned', a.assignmentId, 'assignmentId', a.assignmentId);
    },
    /** The offered technician accepts (task ACCEPTED) or declines (task back to PENDING; MOCK assumption). */
    respondAssignmentLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const a = i?.assignments.find((x) => x.assignmentId === ctx.p.assignmentId);
      const g = command(ctx, i && a ? orderOf(i) : null, (s) => !!s && s.staffId === a!.staffId);
      if ('reply' in g) return g.reply;
      if (a!.status !== 'OFFERED' || resolved(i!)) return conflict();
      a!.status = ctx.b.accept ? 'ACCEPTED' : 'DECLINED';
      i!.taskStatus = ctx.b.accept ? 'ACCEPTED' : 'PENDING';
      return applied(g.o, ctx.b.accept ? 'laboratory.processing.accepted' : 'laboratory.processing.declined', a!.assignmentId, 'assignmentId', a!.assignmentId);
    },
    readLaboratoryProcessing: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      return i && sees(ctx, orderOf(i)) ? page(i.runs.map((r) => runRow(runs.get(r)!)), ctx.req, ctx.op) : notFound();
    },
    /**
     * [LC] § Përpunimi: PREPARED needs the ACCEPTED task of the acting
     * technician, the linked ACCEPTED specimen and resolved FINISH_TO_START
     * dependencies. A test with an equipment category needs a canonical
     * asset (with `laboratory.equipment.reserve`) of that category and
     * capability, stewarded by the order's laboratory, eligible and free; an
     * immediate exclusive LABORATORY reservation is taken. MOCK assumptions: a
     * missing asset for such a test, or an asset for a manual test, is a 409.
     */
    prepareProcessingLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const g = command(ctx, i ? orderOf(i) : null, (s) => !!s && acceptedTechnician(i!) === s.staffId);
      if ('reply' in g) return g.reply;
      const sp = specimens.get(ctx.b.specimenId as string);
      if (g.o.status !== 'OPEN' || resolved(i!) || effectiveRun(i!) !== null || i!.taskStatus !== 'ACCEPTED') return conflict();
      if (!sp || sp.specimenId !== i!.specimenId || sp.stage !== 'ACCEPTED' || !dependenciesMet(i!, 'FINISH_TO_START')) return conflict();
      const assetId = (ctx.b.assetId as string | null | undefined) ?? null;
      const t = i!.test;
      if ((t.equipmentCategory === null) !== (assetId === null)) return conflict();
      let reservationId: string | null = null;
      if (assetId !== null) {
        if (!holds(ctx.hospitalId, 'laboratory.equipment.reserve')) return forbidden();
        const a = shared.assets.get(assetId);
        if (!a || a.hospitalId !== ctx.hospitalId || a.equipment === undefined) return conflict();
        const free = [...shared.assetReservations.values()].every((r) => r.assetId !== assetId || r.releasedAt !== null);
        if (a.kind !== t.equipmentCategory || !equipment.capabilities(assetId).includes(t.equipmentCapability!) || equipment.facts(assetId).stewardDepartmentId !== g.o.departmentId || !equipment.eligible(assetId) || !free) return conflict();
        const res: AssetReservationRow = { reservationId: id('laboratory', '0f'), hospitalId: ctx.hospitalId, assetId, purpose: 'LABORATORY', requestId: g.o.orderId, reservedByStaffId: g.s.staffId, reservedAt: tick(), releasedAt: null, endReason: null, startsAt: null, endsAt: null, confirmedAt: null, startedAt: null };
        shared.assetReservations.set(res.reservationId, res);
        reservationId = res.reservationId;
      }
      const r: RunRow = { processingId: id('laboratory', '0c'), itemId: i!.itemId, specimenId: sp.specimenId, assetId, reservationId, status: 'PREPARED', preparedAt: tick(), startedAt: null, endedAt: null, staffId: g.s.staffId, generationAtStart: null };
      runs.set(r.processingId, r);
      i!.runs.push(r.processingId);
      return applied(g.o, 'laboratory.processing.prepared', r.processingId, 'processingId', r.processingId);
    },
    /** PREPARED → RUNNING re-checks the canonical eligibility; the task becomes IN_PROGRESS and the reservation is in use ([LC]). */
    startProcessingLaboratory: (ctx) => {
      const g = runCommand(ctx);
      if ('reply' in g) return g.reply;
      if (g.r.status !== 'PREPARED' || (g.r.assetId !== null && !equipment.eligible(g.r.assetId))) return conflict();
      g.r.status = 'RUNNING';
      g.r.startedAt = tick();
      if (g.r.assetId !== null) {
        reservationOf(g.r)!.startedAt = g.r.startedAt;
        g.r.generationAtStart = equipment.facts(g.r.assetId).generation;
      }
      g.i.taskStatus = 'IN_PROGRESS';
      return applied(g.o, 'laboratory.processing.started', g.r.processingId, 'processingId', g.r.processingId);
    },
    /** PREPARED → CANCELLED releases the reservation ([LC]); the task stays ACCEPTED (MOCK assumption). */
    cancelPreparationLaboratory: (ctx) => {
      const g = runCommand(ctx);
      if ('reply' in g) return g.reply;
      if (g.r.status !== 'PREPARED') return conflict();
      g.r.status = 'CANCELLED';
      g.r.endedAt = tick();
      releaseReservation(g.r);
      return applied(g.o, 'laboratory.processing.cancelled', g.r.processingId, 'processingId', g.r.processingId);
    },
    /**
     * RUNNING → COMPLETED while the authorization still holds; releases the
     * reservation and records custody PROCESSED ([LC]). INTERRUPTION_REQUIRED
     * blocks the finish. MOCK assumption: FINISH_TO_FINISH predecessors finish first.
     */
    finishProcessingLaboratory: (ctx) => {
      const g = runCommand(ctx);
      if ('reply' in g) return g.reply;
      if (runStatus(g.r) !== 'RUNNING' || !dependenciesMet(g.i, 'FINISH_TO_FINISH')) return conflict();
      const sp = specimens.get(g.r.specimenId)!;
      g.r.status = 'COMPLETED';
      g.r.endedAt = tick();
      releaseReservation(g.r);
      const recordedAt = tick();
      sp.custody.push({ eventId: id('laboratory', '0e'), kind: 'PROCESSED', actorStaffId: g.s.staffId, sourceDepartmentId: g.o.departmentId, destinationDepartmentId: g.o.departmentId, occurredAt: recordedAt, recordedAt, rejectionReason: null, processingId: g.r.processingId });
      return applied(g.o, 'laboratory.processing.finished', g.r.processingId, 'processingId', g.r.processingId);
    },
    /**
     * INTERRUPTION_REQUIRED → INTERRUPTED; the reservation is kept and the
     * finish, cancellation and result recording stay blocked ([LC]; no
     * disposition contract). MOCK assumption: any other state is a 409.
     */
    recordInterruptionLaboratory: (ctx) => {
      const g = runCommand(ctx);
      if ('reply' in g) return g.reply;
      if (runStatus(g.r) !== 'INTERRUPTION_REQUIRED') return conflict();
      g.r.status = 'INTERRUPTED';
      g.r.endedAt = tick();
      return applied(g.o, 'laboratory.processing.interrupted', g.r.processingId, 'processingId', g.r.processingId);
    },

    // ---------------- results
    readLaboratoryVersions: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      return i && isLab(staffOf(ctx), orderOf(i)) ? page(i.versions.map((v) => versionRow(versions.get(v)!)), ctx.req, ctx.op) : notFound();
    },
    /**
     * [LC] record_result: the COMPLETED run's technician records an immutable
     * draft. MOCK assumption: one open (unreleased, not rejected) version at a
     * time; after a release, corrections go through `correctResult`.
     */
    recordResultLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const run = i ? effectiveRun(i) : null;
      const g = command(ctx, i ? orderOf(i) : null, (s) => !!s && run?.status === 'COMPLETED' && run.staffId === s.staffId);
      if ('reply' in g) return g.reply;
      if (g.o.status !== 'OPEN' || resolved(i!) || openVersion(i!) !== null) return conflict();
      const values = parseValues(i!.test, ctx.b.values as Record<string, { value: string; unit?: string }>);
      if (!values) return invalid();
      const v = newVersion(i!, g.s.staffId, values, null);
      return applied(g.o, 'laboratory.result.recorded', v.versionId, 'versionId', v.versionId);
    },
    /** [LC]: the author submits; every required component must be present (409). */
    submitResultLaboratory: (ctx) => {
      const g = versionCommand(ctx, (s, v) => v.authorStaffId === s.staffId);
      if ('reply' in g) return g.reply;
      if (g.v.submitted || !g.i.test.components.every((c) => !c.required || c.code in g.v.componentValues)) return conflict();
      g.v.submitted = true;
      g.i.taskStatus = 'PENDING_VERIFICATION';
      return applied(g.o, 'laboratory.result.submitted', g.v.versionId, 'versionId', g.v.versionId);
    },
    /** [LC]: a specialist other than the author verifies; a rejection keeps its reason and returns the task to work. */
    verifyResultLaboratory: (ctx) => {
      const g = versionCommand(ctx, (s, v) => v.authorStaffId !== s.staffId);
      if ('reply' in g) return g.reply;
      if (!g.v.submitted || g.v.approved !== null) return conflict();
      g.v.approved = ctx.b.approve === true;
      g.v.rejectionReason = ctx.b.approve === true ? null : (ctx.b.reason as string);
      g.i.taskStatus = ctx.b.approve === true ? 'VERIFIED' : 'IN_PROGRESS';
      return applied(g.o, ctx.b.approve === true ? 'laboratory.result.verified' : 'laboratory.result.rejected', g.v.versionId, 'versionId', g.v.versionId);
    },
    /**
     * [LC] / [API] P14.03.02: the approved version is released by an actor
     * other than the author, with `important`; the release becomes effective
     * atomically and supersedes the previous one. The acknowledgement policy
     * is declared true / false or left unspecified; a re-release after a
     * correction inherits the policy and its origin, and a conflicting
     * declaration is refused (409). MOCK assumption: the release `number`
     * counts the item's releases; `acknowledgementPolicyNumber` is the number
     * of the release that declared the policy.
     */
    releaseResultLaboratory: (ctx) => {
      const g = versionCommand(ctx, (s, v) => v.authorStaffId !== s.staffId);
      if ('reply' in g) return g.reply;
      if (g.v.approved !== true || g.v.releaseId !== null) return conflict();
      const prior = g.i.effectiveReleaseId ? releases.get(g.i.effectiveReleaseId)! : null;
      const declared = ctx.b.acknowledgementRequired as boolean | undefined;
      if (prior && prior.required !== null && declared !== undefined && declared !== prior.required) return conflict();
      const number = g.i.releases.length + 1;
      const inherited = prior && prior.required !== null;
      const r: ReleaseRow = {
        releaseId: id('laboratory', '07'),
        itemId: g.i.itemId,
        versionId: g.v.versionId,
        number,
        effective: true,
        important: ctx.b.important === true,
        releasedAt: tick(),
        componentValues: g.v.componentValues,
        required: inherited ? prior.required : (declared ?? null),
        policyNumber: inherited ? prior.policyNumber : declared === undefined ? null : number,
        acks: new Map(),
      };
      if (prior) prior.effective = false;
      releases.set(r.releaseId, r);
      g.i.releases.push(r.releaseId);
      g.i.effectiveReleaseId = r.releaseId;
      g.v.releaseId = r.releaseId;
      g.i.taskStatus = 'COMPLETED';
      return applied(g.o, 'laboratory.result.released', r.releaseId, 'releaseId', r.releaseId);
    },
    /**
     * [LC]: a correction against the EXACT effective release by the technician
     * of the processing creates a new version that is submitted, verified and
     * released again; the prior release stays effective until then.
     */
    correctResultLaboratory: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const run = i ? effectiveRun(i) : null;
      const g = command(ctx, i ? orderOf(i) : null, (s) => !!s && run?.status === 'COMPLETED' && run.staffId === s.staffId);
      if ('reply' in g) return g.reply;
      if (g.o.status !== 'OPEN' || i!.effectiveReleaseId === null || ctx.b.priorReleaseId !== i!.effectiveReleaseId || openVersion(i!) !== null) return conflict();
      const values = parseValues(i!.test, ctx.b.values as Record<string, { value: string; unit?: string }>);
      if (!values) return invalid();
      const v = newVersion(i!, g.s.staffId, values, ctx.b.reason as string);
      i!.taskStatus = 'IN_PROGRESS';
      return applied(g.o, 'laboratory.result.corrected', v.versionId, 'versionId', v.versionId);
    },
    /**
     * Released results: the effective release of each item, or every release
     * with `includeHistory=true` ([API] P14.03.01). Care context only (the
     * matrix grants `result.read.released` to Care roles).
     */
    readLaboratoryReleases: (ctx) => {
      const o = orderIn(ctx, ctx.p.orderId);
      if (!o || !isCare(staffOf(ctx), o)) return notFound();
      const all = ctx.q.get('includeHistory') === 'true';
      const rows = o.itemIds.flatMap((x) => items.get(x)!.releases.map((r) => releases.get(r)!)).filter((r) => all || r.effective);
      return page(rows.map((r) => releaseRow(ctx, r)), ctx.req, ctx.op);
    },
    /**
     * [API] P14.03.02: a Care actor acknowledges the EXACT effective release;
     * reading never acknowledges; a superseded release is a 409. MOCK
     * assumption: a second acknowledgement of the same release by the same
     * actor under a new key is a 409 (a retry under the same key replays).
     */
    acknowledgeResultLaboratory: (ctx) => {
      const r = releaseIn(ctx, ctx.p.releaseId);
      const g = command(ctx, r ? orderOf(items.get(r.itemId)!) : null, isCare);
      if ('reply' in g) return g.reply;
      if (!r!.effective || r!.acks.has(g.s.staffId)) return conflict();
      const ack = { acknowledgementId: id('laboratory', '0ac'), at: tick() };
      r!.acks.set(g.s.staffId, ack);
      return applied(g.o, 'laboratory.result.acknowledged', ack.acknowledgementId, 'acknowledgementId', ack.acknowledgementId);
    },
  };

  function addItem(o: OrderRow, t: TestRow): ItemRow {
    const i: ItemRow = { itemId: id('laboratory', '01'), orderId: o.orderId, test: t, taskStatus: 'PENDING', assignments: [], specimenId: null, runs: [], dependencies: [], cancelled: false, versions: [], releases: [], effectiveReleaseId: null };
    items.set(i.itemId, i);
    o.itemIds.push(i.itemId);
    return i;
  }
  function newVersion(i: ItemRow, authorStaffId: string, componentValues: Record<string, ValueRow>, correctionReason: string | null): VersionRow {
    const v: VersionRow = { versionId: id('laboratory', '06'), itemId: i.itemId, number: i.versions.length + 1, authorStaffId, submitted: false, approved: null, rejectionReason: null, releaseId: null, correctionReason, componentValues };
    versions.set(v.versionId, v);
    i.versions.push(v.versionId);
    return v;
  }
  type RunGuard = { reply: Reply } | { o: OrderRow; s: StaffRow; i: ItemRow; r: RunRow };
  /** Processing commands: the technician of the run ([LC]: the assigned technician executes). */
  function runCommand(ctx: Ctx): RunGuard {
    const r = runIn(ctx, ctx.p.processingId);
    const i = r ? items.get(r.itemId)! : null;
    const g = command(ctx, i ? orderOf(i) : null, (s) => !!s && r!.staffId === s.staffId);
    if ('reply' in g) return g;
    if (g.o.status !== 'OPEN') return { reply: conflict() };
    return { ...g, i: i!, r: r! };
  }
  type VersionGuard = { reply: Reply } | { o: OrderRow; s: StaffRow; i: ItemRow; v: VersionRow };
  function versionCommand(ctx: Ctx, context: (s: StaffRow, v: VersionRow) => boolean): VersionGuard {
    const v = versionIn(ctx, ctx.p.versionId);
    const i = v ? items.get(v.itemId)! : null;
    const g = command(ctx, i ? orderOf(i) : null, (s, o) => isLab(s, o) && context(s!, v!));
    if ('reply' in g) return g;
    if (g.o.status !== 'OPEN') return { reply: conflict() };
    return { ...g, i: i!, v: v! };
  }

  core.register(LAB_PREFIX, handlers);

  return {
    /** The state of an order (test assertions only). */
    order: (orderId: string) => orders.get(orderId)!,
    item: (itemId: string) => items.get(itemId)!,
    specimen: (specimenId: string) => specimens.get(specimenId)!,
    run: (processingId: string) => runs.get(processingId)!,
    release: (releaseId: string) => releases.get(releaseId)!,
    reservation: (processingId: string) => reservationOf(runs.get(processingId)!),
    /** `n` extra synthetic orders of encounter 1 (pagination scenarios); fixed identifiers and instants. */
    bulkOrders(n: number) {
      const t = tests.get(LAB.testA)!;
      for (let k = 0; k < n; k += 1) {
        const orderedAt = new Date(Date.parse(SEEDED_AT) + k * 1000).toISOString();
        const o: OrderRow = {
          hospitalId: LAB.h1,
          orderId: L(`0b${String(1000 + k)}`),
          patientId: LAB.patient1,
          encounterId: LAB.encounter1,
          requesterStaffId: LAB.doctorA,
          departmentId: LAB.labDept,
          sourceDepartmentId: LAB.wardA,
          version: 1,
          orderedAt,
          reviewedAt: null,
          status: 'OPEN',
          itemIds: [],
          history: [{ eventType: 'laboratory.order.created', resourceId: L(`0b${String(1000 + k)}`), recordedAt: orderedAt }],
        };
        orders.set(o.orderId, o);
        const i: ItemRow = { itemId: L(`1b${String(1000 + k)}`), orderId: o.orderId, test: t, taskStatus: 'PENDING', assignments: [], specimenId: null, runs: [], dependencies: [], cancelled: false, versions: [], releases: [], effectiveReleaseId: null };
        items.set(i.itemId, i);
        o.itemIds.push(i.itemId);
      }
    },
  };
}

export type LaboratoryModule = ReturnType<typeof installLaboratory>;
