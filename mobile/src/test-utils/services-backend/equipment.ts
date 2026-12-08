/**
 * Labelled MOCK: the Equipment and Maintenance module (P16.08-B) of the
 * shared services backend — the 39 operations under
 * `/api/v1/hospitals/equipment` of the pinned P15 contract.
 *
 * Lifecycle preconditions come from the narrative documents of the verified
 * P15 extraction, cited per rule as [EQ] = equipment-and-maintenance.md and
 * [API] = equipment-maintenance-management-api.md. Every rule the narrative
 * does not state is marked `MOCK assumption` here and listed (numbered) in
 * docs/p16-08/EQUIPMENT_LIFECYCLE.md § MOCK assumptions.
 *
 * ONE canonical registry ([EQ] § Identiteti dhe integrimi i transportit):
 * the equipment facts are attached to the SAME `core.shared.assets` rows that
 * Internal Transport seeded (same identifier, code = reference, category =
 * kind), and every reservation — Transport, Maintenance, Inspection,
 * Operations — is a row of `core.shared.assetReservations`. Transport's
 * `operationallyAvailable` becomes a read of the canonical `eligible` (a
 * getter), so a defect or restriction recorded here is what Transport sees.
 *
 * Install-time seeding uses fixed identifiers and fixed instants only (it
 * never draws from the core sequence or clock), so the Internal Transport
 * scenarios see exactly the identifiers and instants they saw before.
 *
 * It is NOT PostgreSQL: no real concurrency, authorization, RLS or clinical
 * validation is proven. Synthetic identifiers (`5e720000-`) only; no real
 * device, manufacturer, serial number, person or place.
 */
import { hospitalToday, offsetMinutesAt } from '@/features/ops/hospital-time';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { fixedId, type AssetReservationRow, type AssetRow, type Ctx, type Handler, type Reply, type ServicesCore, type StaffRow } from './core';
import { IT, IT_CODES } from './transport';

const E = (n: string) => fixedId('equipment', n);

export const EQ_PREFIX = '/api/v1/hospitals/equipment';

/** The synthetic world of the Equipment scenarios (identifiers only). Hospitals are shared with Internal Transport. */
export const EQ = {
  h1: IT.h1,
  h2: IT.h2,
  deptA: E('d01'),
  deptB: E('d02'),
  deptH2: E('d91'),
  // staff
  hospitalAdmin: E('ee001'),
  deptAdminA: E('ee0a1'),
  deptAdminB: E('ee0b1'),
  reporterA: E('ee0a5'),
  techA1: E('ee0a7'),
  techA2: E('ee0a8'),
  techA3: E('ee0a9'),
  techB1: E('ee0b7'),
  h2Admin: E('ee091'),
  // topology of the equipment locations
  building1: E('bb001'),
  building2: E('bb002'),
  floor1: E('bf001'),
  floor2: E('bf002'),
  room1: E('cc001'),
  room2: E('cc002'),
  ward1: E('ae001'),
  // categories (h1, then h2)
  catWheelchair: E('ca001'),
  catStretcher: E('ca002'),
  catTransportBed: E('ca003'),
  catLaboratory: E('ca004'),
  catEmergency: E('ca006'),
  catGeneral: E('ca007'),
  catWheelchairH2: E('ca091'),
  // canonical assets adopted from the Internal Transport registry
  wheel1: IT.wheel1,
  wheel2: IT.wheel2,
  wheelRestricted: IT.wheelRestricted,
  stretcher1: IT.stretcher1,
  transportBed1: IT.transportBed1,
  wheelH2: IT.wheelH2,
  // equipment-only assets (non-transport categories, so the Transport equipment list is unchanged)
  monitor1: E('ab001'),
  analyzer1: E('ab002'),
  newAsset: E('ab003'),
  deptBAsset: E('ab004'),
  defect1: E('ad001'),
} as const;

/**
 * Codes of each synthetic perspective, exactly the narrative role matrix
 * ([EQ] § Autorizimi dhe privilegjet). `equipment.maintenance.schedule` is not
 * in that matrix (P02.10.05 adds it): MOCK assumption — both administrator
 * perspectives hold it.
 */
const DEPARTMENT_ADMIN = [
  'equipment.asset.read',
  'equipment.asset.register',
  'equipment.asset.manage',
  'equipment.asset.retire',
  'equipment.location.manage',
  'equipment.reservation.manage',
  'equipment.defect.report',
  'equipment.restriction.manage',
  'equipment.service.restore',
  'maintenance.request.create',
  'maintenance.task.assign',
  'maintenance.priority.manage',
  'maintenance.request.close',
  'maintenance.schedule.manage',
  'maintenance.history.read',
  'equipment.maintenance.schedule',
] as const;
export const EQ_CODES = {
  hospitalAdmin: ['equipment.catalog.manage', ...DEPARTMENT_ADMIN],
  departmentAdmin: DEPARTMENT_ADMIN,
  technician: [
    'equipment.asset.read',
    'equipment.defect.report',
    'equipment.inspection.record',
    'maintenance.task.accept',
    'maintenance.task.execute',
    'maintenance.task.submit',
    'maintenance.task.verify',
    'maintenance.work.record',
    'maintenance.history.read',
  ],
  reporter: ['equipment.defect.report'],
} as const;

const at = (codes: readonly string[]) => ({ [EQ.h1]: codes });
/** Synthetic actors (codes + staff identity). */
export const EQ_ACTORS = {
  hospitalAdmin: { name: 'eq-hospital-admin', codes: at(EQ_CODES.hospitalAdmin), staffId: EQ.hospitalAdmin },
  deptAdminA: { name: 'eq-dept-admin-a', codes: at(EQ_CODES.departmentAdmin), staffId: EQ.deptAdminA },
  deptAdminB: { name: 'eq-dept-admin-b', codes: at(EQ_CODES.departmentAdmin), staffId: EQ.deptAdminB },
  techA1: { name: 'eq-tech-a1', codes: at(EQ_CODES.technician), staffId: EQ.techA1 },
  techA2: { name: 'eq-tech-a2', codes: at(EQ_CODES.technician), staffId: EQ.techA2 },
  techA3: { name: 'eq-tech-a3', codes: at(EQ_CODES.technician), staffId: EQ.techA3 },
  techB1: { name: 'eq-tech-b1', codes: at(EQ_CODES.technician), staffId: EQ.techB1 },
  reporterA: { name: 'eq-reporter-a', codes: at(EQ_CODES.reporter), staffId: EQ.reporterA },
  /** The Internal Transport coordinator who may also report a defect of an unstewarded transport asset ([EQ] § Autorizimi: Raportuesi). */
  transportCoordinator: { name: 'eq-transport-coordinator', codes: at([...IT_CODES.coordinator, 'equipment.defect.report']), staffId: IT.coordA },
  h2Admin: { name: 'eq-h2-admin', codes: { [EQ.h2]: EQ_CODES.hospitalAdmin }, staffId: EQ.h2Admin },
  /** A member of h1 without any equipment code. */
  none: { name: 'eq-none', codes: at([]), staffId: EQ.reporterA },
} as const;

// ---------------------------------------------------------------- equipment state

export type CategoryCode = 'WHEELCHAIR' | 'STRETCHER' | 'TRANSPORT_BED' | 'LABORATORY_EQUIPMENT' | 'RADIOLOGY_EQUIPMENT' | 'EMERGENCY_EQUIPMENT' | 'GENERAL_HOSPITAL_EQUIPMENT';
type Lifecycle = 'ACTIVE' | 'INACTIVE' | 'RETIRED';
export type Condition = 'UNKNOWN' | 'DEFECT_REPORTED' | 'OUT_OF_SERVICE' | 'UNDER_MAINTENANCE' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'SERVICEABLE';
type Outcome = 'PASS' | 'FAILED' | 'NOT_TESTED' | 'NOT_APPLICABLE';
type ChecklistItem = { code: string; label: string; mandatory: boolean };
type Revision = { revisionId: string; revision: number; items: ChecklistItem[] };
type CategoryRow = { hospitalId: string; categoryId: string; code: CategoryCode; label: string; active: boolean; version: number; revisions: Revision[] };
type LocationRow = { locationId: string; buildingId: string | null; floorId: string | null; roomId: string | null; departmentId: string | null; wardId: string | null; assignedAt: string };
/** The latest authorized service release (the commissioning or restoration decision). */
type ReleaseRow = { releaseId: string; revisionId: string; generation: number; inspectionId: string | null; byStaffId: string | null; releasedAt: string };
export type EquipmentFacts = {
  categoryId: string;
  assetCode: string;
  displayName: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  lifecycle: Lifecycle;
  condition: Condition;
  operationalEnabled: boolean;
  stewardDepartmentId: string | null;
  transportReference: string | null;
  location: LocationRow | null;
  createdAt: string;
  retiredAt: string | null;
  /** `safety_generation`: raised by every defect, restriction and rejection ([EQ] § Matrica e gjendjeve). */
  generation: number;
  release: ReleaseRow | null;
};
type DefectRow = { defectId: string; hospitalId: string; assetId: string; severity: 'OBSERVED' | 'URGENT'; description: string; reportedAt: string; resolvedAt: string | null };
type InspectionRow = {
  inspectionId: string;
  assetId: string;
  reservationId: string;
  revisionId: string;
  generation: number;
  passed: boolean;
  inspectedAt: string;
  items: (ChecklistItem & { outcome: Outcome })[];
  inspectorStaffId: string;
  maintenanceId: string | null;
  attempt: number | null;
};
type EventRow = { kind: 'event'; eventId: string; eventType: string; resourceId: string; occurredAt: string; facts: { reason?: string; reservationState?: 'NONE' | 'HELD' | 'IN_USE'; attentionRequired?: boolean } };
type TaskStatus = 'PENDING' | 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'COMPLETED' | 'CANCELLED';
type AssignmentRow = { assignmentId: string; staffId: string; status: 'OFFERED' | 'ACCEPTED' | 'REJECTED' | 'REVOKED' | 'FINISHED' };
type WorkRow = { workId: string; kind: 'work'; attempt: number; description: string; recordedAt: string };
type SubmissionRow = {
  submissionId: string;
  kind: 'verification';
  attempt: number;
  inspectionId: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'VOIDED';
  rejectionReason: 'FAILED_INSPECTION' | 'INCOMPLETE_WORK' | 'STALE_EVIDENCE' | null;
  submittedAt: string;
  decidedAt: string | null;
  submitterStaffId: string;
};
export type MaintenanceRow = {
  requestId: string;
  hospitalId: string;
  assetId: string;
  taskId: string;
  departmentId: string;
  defectId: string | null;
  kind: 'CORRECTIVE' | 'PREVENTIVE' | 'INSPECTION';
  taskStatus: TaskStatus;
  requestStatus: 'OPEN' | 'COMPLETED' | 'CANCELLED';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  version: number;
  attempt: number;
  assignments: AssignmentRow[];
  reservationId: string | null;
  inspectionId: string | null;
  createdAt: string;
  closedAt: string | null;
  works: WorkRow[];
  submissions: SubmissionRow[];
};
type ScheduleRevision = { revisionId: string; version: number; departmentId: string; active: boolean; startDate: string; endDate: string; intervalDays: number; timeZone: string; revisedAt: string };
type OccurrenceRow = { requestId: string; occurrenceId: string; revisionId: string; dueDate: string; createdAt: string };
type ScheduleRow = { scheduleId: string; hospitalId: string; assetId: string; version: number; revisions: ScheduleRevision[]; occurrences: OccurrenceRow[] };

const CAPABILITIES: Readonly<Record<CategoryCode, readonly string[]>> = {
  WHEELCHAIR: ['PATIENT_MOVEMENT'],
  STRETCHER: ['PATIENT_MOVEMENT'],
  TRANSPORT_BED: ['PATIENT_MOVEMENT'],
  LABORATORY_EQUIPMENT: ['SPECIMEN_PROCESSING'],
  RADIOLOGY_EQUIPMENT: ['IMAGING_SUPPORT'],
  EMERGENCY_EQUIPMENT: ['EMERGENCY_SUPPORT'],
  GENERAL_HOSPITAL_EQUIPMENT: ['GENERAL_USE'],
};
/** Restrictive technical conditions in which maintenance may start ([EQ] start_maintenance: "gjendje teknike kufizuese"). */
const RESTRICTIVE: readonly Condition[] = ['UNKNOWN', 'DEFECT_REPORTED', 'OUT_OF_SERVICE'];
/** Conditions of maintenance already in progress: a defect or restriction keeps them and only stales the evidence ([EQ] § Matrica). */
const WORK_ACTIVE: readonly Condition[] = ['UNDER_MAINTENANCE', 'PENDING_VERIFICATION'];
const BEFORE_START: readonly TaskStatus[] = ['PENDING', 'ASSIGNED', 'ACCEPTED'];
const SEEDED_AT = '2027-05-01T08:00:00.000Z';
/** Synthetic checklist of a seeded category (revision 1). */
const SEED_ITEMS: ChecklistItem[] = [
  { code: 'FRAME_INTACT', label: 'Frame and housing intact', mandatory: true },
  { code: 'SAFETY_CHECK', label: 'Safety function check', mandatory: true },
  { code: 'SURFACE_CLEAN', label: 'Surface cleaned', mandatory: false },
];
const toZ = (iso: string) => new Date(Date.parse(iso)).toISOString();

export function installEquipment(core: ServicesCore) {
  const { shared } = core;
  const { id, tick, now, resource, error, invalid, notFound, conflict, stale, page, holds, actorStaff, actor } = core.kit;
  const forbidden = () => error(403, 'PERMISSION_DENIED');

  // ---------------------------------------------------------------- seed (fixed identifiers and instants only)
  shared.zones[EQ.h1] ??= 'Europe/Berlin';
  shared.zones[EQ.h2] ??= 'Asia/Tokyo';
  const staffRow = (hospitalId: string, staffId: string, staffCode: string, departmentId: string, flags: Partial<StaffRow> = {}): StaffRow => ({ hospitalId, staffId, staffCode, departmentId, active: true, transportWorker: false, ...flags });
  for (const s of [
    staffRow(EQ.h1, EQ.hospitalAdmin, 'EQA-001', EQ.deptA, { hospitalScope: true }),
    staffRow(EQ.h1, EQ.deptAdminA, 'EQD-A1', EQ.deptA),
    staffRow(EQ.h1, EQ.deptAdminB, 'EQD-B1', EQ.deptB),
    staffRow(EQ.h1, EQ.reporterA, 'EQR-A1', EQ.deptA),
    staffRow(EQ.h1, EQ.techA1, 'MNT-A1', EQ.deptA, { maintenanceTechnician: true }),
    staffRow(EQ.h1, EQ.techA2, 'MNT-A2', EQ.deptA, { maintenanceTechnician: true }),
    staffRow(EQ.h1, EQ.techA3, 'MNT-A3', EQ.deptA, { maintenanceTechnician: true }),
    staffRow(EQ.h1, EQ.techB1, 'MNT-B1', EQ.deptB, { maintenanceTechnician: true }),
    staffRow(EQ.h2, EQ.h2Admin, 'EQA-H2', EQ.deptH2, { hospitalScope: true }),
  ])
    shared.staff.set(s.staffId, s);
  /** Departments known to the equipment registry (its own and the ones Transport seeded). */
  const departments = new Map<string, string>([
    [EQ.deptA, EQ.h1],
    [EQ.deptB, EQ.h1],
    [EQ.deptH2, EQ.h2],
    [IT.deptA, EQ.h1],
    [IT.deptB, EQ.h1],
    [IT.deptC, EQ.h1],
    [IT.deptH2, EQ.h2],
  ]);
  /** MOCK assumption: a minimal location topology (building → floor → room; ward → department). */
  const buildings = new Map([
    [EQ.building1, EQ.h1],
    [EQ.building2, EQ.h1],
  ]);
  const floors = new Map([
    [EQ.floor1, { hospitalId: EQ.h1, buildingId: EQ.building1 }],
    [EQ.floor2, { hospitalId: EQ.h1, buildingId: EQ.building2 }],
  ]);
  const rooms = new Map([
    [EQ.room1, { hospitalId: EQ.h1, floorId: EQ.floor1, departmentId: EQ.deptA }],
    [EQ.room2, { hospitalId: EQ.h1, floorId: EQ.floor2, departmentId: EQ.deptB }],
  ]);
  const wards = new Map([[EQ.ward1, { hospitalId: EQ.h1, departmentId: EQ.deptA }]]);

  const categories = new Map<string, CategoryRow>();
  const seedCategory = (hospitalId: string, categoryId: string, code: CategoryCode, label: string, active: boolean, n: string) =>
    categories.set(categoryId, { hospitalId, categoryId, code, label, active, version: 1, revisions: [{ revisionId: E(`cf${n}`), revision: 1, items: SEED_ITEMS.map((x) => ({ ...x })) }] });
  seedCategory(EQ.h1, EQ.catWheelchair, 'WHEELCHAIR', 'Wheelchairs', true, '001');
  seedCategory(EQ.h1, EQ.catStretcher, 'STRETCHER', 'Stretchers', true, '002');
  seedCategory(EQ.h1, EQ.catTransportBed, 'TRANSPORT_BED', 'Transport beds', true, '003');
  seedCategory(EQ.h1, EQ.catLaboratory, 'LABORATORY_EQUIPMENT', 'Laboratory equipment', true, '004');
  // MOCK fixture: the hospital keeps the emergency category inactive (shown as returned).
  seedCategory(EQ.h1, EQ.catEmergency, 'EMERGENCY_EQUIPMENT', 'Emergency equipment', false, '006');
  seedCategory(EQ.h1, EQ.catGeneral, 'GENERAL_HOSPITAL_EQUIPMENT', 'General hospital equipment', true, '007');
  seedCategory(EQ.h2, EQ.catWheelchairH2, 'WHEELCHAIR', 'Wheelchairs', true, '091');
  const categoryFor = (hospitalId: string, code: string) => [...categories.values()].find((c) => c.hospitalId === hospitalId && c.code === code) ?? null;
  const currentRevision = (c: CategoryRow) => c.revisions[c.revisions.length - 1] ?? null;

  const defects = new Map<string, DefectRow>();
  const inspections = new Map<string, InspectionRow>();
  const events = new Map<string, EventRow[]>();
  const maintenance = new Map<string, MaintenanceRow>();
  const schedules = new Map<string, ScheduleRow>();

  const F = (a: AssetRow) => a.equipment as EquipmentFacts;
  const equipmentAssets = () => [...shared.assets.values()].filter((a) => a.equipment !== undefined);
  const openRows = (assetId: string) => [...shared.assetReservations.values()].filter((r) => r.assetId === assetId && r.releasedAt === null);
  const openMaintenance = (assetId: string) => [...maintenance.values()].find((m) => m.assetId === assetId && m.requestStatus === 'OPEN') ?? null;

  /**
   * Eligibility ([API] § Identiteti, disponueshmëria; [EQ] § Matrica):
   * ACTIVE, operationally enabled, SERVICEABLE, an active category, and an
   * authorized release on the CURRENT checklist revision and safety generation.
   */
  function eligible(a: AssetRow): boolean {
    const f = F(a);
    const c = categories.get(f.categoryId);
    if (!c || !c.active || f.lifecycle !== 'ACTIVE' || !f.operationalEnabled || f.condition !== 'SERVICEABLE' || !f.release) return false;
    return f.release.revisionId === currentRevision(c)?.revisionId && f.release.generation === f.generation;
  }
  /** `available` = eligible and no unfinished reservation ([API]: "Pamja available del nga eligible dhe mungesa e një rezervimi të papërfunduar"). */
  const available = (a: AssetRow) => eligible(a) && openRows(a.assetId).length === 0;

  const attach = (a: AssetRow, facts: EquipmentFacts) => {
    a.equipment = facts;
    // Transport reads the canonical eligibility (MOCK assumption: transport `operationallyAvailable` = canonical `eligible`).
    Object.defineProperty(a, 'operationallyAvailable', { get: () => eligible(a), enumerable: true, configurable: true });
  };
  const facts = (over: Partial<EquipmentFacts> & Pick<EquipmentFacts, 'categoryId' | 'assetCode' | 'displayName'>): EquipmentFacts => ({
    manufacturer: null,
    model: null,
    serialNumber: null,
    lifecycle: 'ACTIVE',
    condition: 'UNKNOWN',
    operationalEnabled: true,
    stewardDepartmentId: null,
    transportReference: null,
    location: null,
    createdAt: SEEDED_AT,
    retiredAt: null,
    generation: 1,
    release: null,
    ...over,
  });
  /** MOCK assumption: the synthetic fixture commissioned these assets earlier (a release on revision 1, generation 1). */
  const commissioned = (categoryId: string, n: string): Pick<EquipmentFacts, 'condition' | 'release'> => ({
    condition: 'SERVICEABLE',
    release: { releaseId: E(`ba${n}`), revisionId: currentRevision(categories.get(categoryId)!)!.revisionId, generation: 1, inspectionId: null, byStaffId: null, releasedAt: SEEDED_AT },
  });

  // Adoption of the Transport registry: same identifiers, code = reference, category = kind ([EQ] § Identiteti dhe integrimi i transportit).
  let adopted = 0;
  for (const a of [...shared.assets.values()]) {
    if (a.equipment !== undefined) continue;
    const c = categoryFor(a.hospitalId, a.kind);
    if (!c) continue;
    adopted += 1;
    const n = String(900 + adopted);
    // The import keeps the transport operational declaration: an operationally available reference was commissioned by the fixture;
    // the unavailable one is held OUT_OF_SERVICE for a safety concern (MOCK assumption: [EQ] says the import itself starts UNKNOWN).
    const base = a.operationallyAvailable ? commissioned(c.categoryId, n) : { condition: 'OUT_OF_SERVICE' as const, release: null };
    attach(a, facts({ categoryId: c.categoryId, assetCode: a.reference, displayName: a.reference, transportReference: a.reference, ...base }));
  }
  const seedAsset = (assetId: string, categoryId: string, code: string, name: string, steward: string, over: Partial<EquipmentFacts> = {}) => {
    const a: AssetRow = { hospitalId: categories.get(categoryId)!.hospitalId, assetId, reference: code, kind: categories.get(categoryId)!.code, operationallyAvailable: false, version: 1 };
    attach(a, facts({ categoryId, assetCode: code, displayName: name, stewardDepartmentId: steward, ...over }));
    shared.assets.set(assetId, a);
  };
  seedAsset(EQ.monitor1, EQ.catGeneral, 'GEN-001', 'Synthetic monitor 1', EQ.deptA, { ...commissioned(EQ.catGeneral, '001'), location: { locationId: E('ec001'), buildingId: EQ.building1, floorId: EQ.floor1, roomId: EQ.room1, departmentId: EQ.deptA, wardId: null, assignedAt: SEEDED_AT } });
  seedAsset(EQ.analyzer1, EQ.catLaboratory, 'LAB-001', 'Synthetic analyzer 1', EQ.deptA, { condition: 'DEFECT_REPORTED', generation: 2 });
  defects.set(EQ.defect1, { defectId: EQ.defect1, hospitalId: EQ.h1, assetId: EQ.analyzer1, severity: 'OBSERVED', description: 'Synthetic fault indicator lit', reportedAt: SEEDED_AT, resolvedAt: null });
  seedAsset(EQ.newAsset, EQ.catGeneral, 'GEN-002', 'Synthetic pump 2', EQ.deptA);
  seedAsset(EQ.deptBAsset, EQ.catGeneral, 'GEN-B01', 'Synthetic monitor B1', EQ.deptB, commissioned(EQ.catGeneral, '004'));

  // ---------------------------------------------------------------- derived facts and context
  const staffOf = (ctx: Ctx) => actorStaff(ctx.hospitalId);
  /** Hospital scope, or the asset's steward department ([EQ] § Autorizimi: Regjistri, Leximi). */
  const inScope = (s: StaffRow | null, departmentId: string | null): s is StaffRow => !!s && (s.hospitalScope === true || (departmentId !== null && s.departmentId === departmentId));
  const isTechnician = (s: StaffRow | null, departmentId: string) => !!s && s.maintenanceTechnician === true && s.departmentId === departmentId && s.active;
  /** The asset of the path in the caller's read context, else the published 404 (MOCK assumption for the exact read context). */
  function visibleAsset(ctx: Ctx): AssetRow | null {
    const a = shared.assets.get(ctx.p.assetId);
    if (!a || a.hospitalId !== ctx.hospitalId || a.equipment === undefined) return null;
    return inScope(staffOf(ctx), F(a).stewardDepartmentId) ? a : null;
  }
  /** The asset of the path in this hospital (commands: 404, then the version, then the context). */
  function assetIn(ctx: Ctx): AssetRow | null {
    const a = shared.assets.get(ctx.p.assetId);
    return a && a.hospitalId === ctx.hospitalId && a.equipment !== undefined ? a : null;
  }
  const visibleMaintenance = (ctx: Ctx, m: MaintenanceRow | undefined): m is MaintenanceRow => !!m && m.hospitalId === ctx.hospitalId && inScope(staffOf(ctx), m.departmentId);

  function phaseOf(r: AssetReservationRow): string {
    if (r.releasedAt !== null) return r.endReason ?? 'RELEASED';
    const t = now();
    if (!r.startsAt) return r.startedAt ? 'ACTIVE' : 'IMMEDIATE_HELD';
    if (r.startedAt) return t >= Date.parse(r.endsAt!) ? 'OVERRUN' : 'ACTIVE';
    if (t >= Date.parse(r.endsAt!)) return 'MISSED_PENDING';
    return r.confirmedAt ? 'CONFIRMED' : 'PLANNED';
  }
  /** The open hold or use (immediate, or a started plan). Unstarted plans are not a hold. */
  const holdOf = (assetId: string) => openRows(assetId).find((r) => !r.startsAt || r.startedAt) ?? null;
  const reservationState = (assetId: string): 'NONE' | 'HELD' | 'IN_USE' => {
    const h = holdOf(assetId);
    return !h ? 'NONE' : h.startedAt ? 'IN_USE' : 'HELD';
  };
  const acceptedTechnician = (m: MaintenanceRow) => m.assignments.find((x) => x.status === 'ACCEPTED')?.staffId ?? null;
  const currentAssignment = (m: MaintenanceRow) => m.assignments.find((x) => x.status === 'OFFERED' || x.status === 'ACCEPTED') ?? null;
  const heldByCaller = (ctx: Ctx, r: AssetReservationRow) => {
    const s = staffOf(ctx);
    if (!s) return false;
    if (r.reservedByStaffId === s.staffId) return true;
    const m = r.purpose === 'MAINTENANCE' && r.requestId ? maintenance.get(r.requestId) : undefined;
    return !!m && acceptedTechnician(m) === s.staffId;
  };

  const event = (assetId: string, eventType: string, resourceId: string, f: EventRow['facts'] = {}) => {
    const list = events.get(assetId) ?? [];
    list.push({ kind: 'event', eventId: id('equipment', '0e'), eventType, resourceId, occurredAt: tick(), facts: f });
    events.set(assetId, list);
  };
  const bumpAsset = (a: AssetRow) => {
    a.version += 1;
  };

  // ---------------------------------------------------------------- projections (exactly the published shapes)
  const assetRow = (a: AssetRow) => {
    const f = F(a);
    const c = categories.get(f.categoryId)!;
    return {
      assetId: a.assetId,
      assetCode: f.assetCode,
      displayName: f.displayName,
      categoryId: c.categoryId,
      category: c.code,
      categoryActive: c.active,
      lifecycle: f.lifecycle,
      technicalCondition: f.condition,
      operationalEnabled: f.operationalEnabled,
      eligible: eligible(a),
      reserved: openRows(a.assetId).length > 0,
      available: available(a),
      stewardDepartmentId: f.stewardDepartmentId,
      // MOCK assumption: the checklist revision of the asset is the current revision of its category.
      checklistRevisionId: currentRevision(c)?.revisionId ?? null,
      version: a.version,
      transportReference: f.transportReference,
      capabilities: [...CAPABILITIES[c.code]],
      location: f.location ? { ...f.location } : null,
    };
  };
  const assetDetail = (a: AssetRow) => {
    const f = F(a);
    return { ...assetRow(a), manufacturer: f.manufacturer, model: f.model, serialNumber: f.serialNumber, createdAt: f.createdAt, retiredAt: f.retiredAt };
  };
  const reservationRow = (ctx: Ctx, r: AssetReservationRow) => ({
    reservationId: r.reservationId,
    purpose: r.purpose,
    phase: phaseOf(r),
    reservedAt: r.reservedAt,
    startsAt: r.startsAt ?? null,
    endsAt: r.endsAt ?? null,
    confirmedAt: r.confirmedAt ?? null,
    startedAt: r.startedAt ?? null,
    releasedAt: r.releasedAt,
    heldByCaller: heldByCaller(ctx, r),
  });
  const maintenanceRow = (ctx: Ctx, m: MaintenanceRow) => {
    const cur = m.assignments[m.assignments.length - 1] ?? null;
    const s = staffOf(ctx);
    const latest = m.submissions[m.submissions.length - 1] ?? null;
    return {
      requestId: m.requestId,
      assetId: m.assetId,
      taskId: m.taskId,
      departmentId: m.departmentId,
      defectId: m.defectId,
      kind: m.kind,
      taskStatus: m.taskStatus,
      requestStatus: m.requestStatus,
      priority: m.priority,
      version: m.version,
      attempt: m.attempt,
      assignmentId: cur?.assignmentId ?? null,
      assignmentStatus: cur?.status ?? null,
      assignedToCaller: !!s && !!currentAssignment(m) && currentAssignment(m)!.staffId === s.staffId,
      reservationId: m.reservationId,
      inspectionId: m.inspectionId,
      submissionId: latest?.submissionId ?? null,
      createdAt: m.createdAt,
      closedAt: m.closedAt,
    };
  };
  const scheduleView = (sc: ScheduleRow, r: ScheduleRevision) => ({
    scheduleId: sc.scheduleId,
    revisionId: r.revisionId,
    assetId: sc.assetId,
    departmentId: r.departmentId,
    version: r.version,
    active: r.active,
    startDate: r.startDate,
    endDate: r.endDate,
    intervalDays: r.intervalDays,
    timeZone: r.timeZone,
    revisedAt: r.revisedAt,
  });
  const newest = <R,>(rows: readonly R[]) => [...rows].reverse();

  // ---------------------------------------------------------------- command guards
  type AssetGuard = { a: AssetRow; f: EquipmentFacts; s: StaffRow } | { reply: Reply };
  /** 404 → stale version → missing staff context (403). State checks follow in each handler. */
  function assetCommand(ctx: Ctx, context: (s: StaffRow | null, a: AssetRow) => boolean): AssetGuard {
    const a = assetIn(ctx);
    if (!a) return { reply: notFound() };
    if (ctx.b.version !== a.version) return { reply: stale() };
    const s = staffOf(ctx);
    if (!s || !context(s, a)) return { reply: forbidden() };
    return { a, f: F(a), s };
  }
  const adminOf = (s: StaffRow | null, a: AssetRow) => inScope(s, F(a).stewardDepartmentId);
  type MaintenanceGuard = { m: MaintenanceRow; a: AssetRow; s: StaffRow } | { reply: Reply };
  function maintenanceCommand(ctx: Ctx, context: (s: StaffRow, m: MaintenanceRow) => boolean, open = true): MaintenanceGuard {
    const m = maintenance.get(ctx.p.requestId);
    if (!m || m.hospitalId !== ctx.hospitalId) return { reply: notFound() };
    if (ctx.b.version !== m.version) return { reply: stale() };
    const s = staffOf(ctx);
    if (!s || !context(s, m)) return { reply: forbidden() };
    if (open && m.requestStatus !== 'OPEN') return { reply: conflict() };
    return { m, a: shared.assets.get(m.assetId)!, s };
  }
  const maintenanceAdmin = (s: StaffRow, m: MaintenanceRow) => inScope(s, m.departmentId);
  const isAcceptedTechnician = (s: StaffRow, m: MaintenanceRow) => acceptedTechnician(m) === s.staffId;
  const bumpMaintenance = (m: MaintenanceRow) => {
    m.version += 1;
  };
  const result = (field: string, value: string): Reply => resource({ [field]: value });

  function createMaintenance(hospitalId: string, a: AssetRow, departmentId: string, kind: MaintenanceRow['kind'], defectId: string | null): MaintenanceRow {
    const m: MaintenanceRow = {
      requestId: id('equipment', '1c'),
      hospitalId,
      assetId: a.assetId,
      taskId: id('equipment', '1d'),
      departmentId,
      defectId,
      kind,
      taskStatus: 'PENDING',
      requestStatus: 'OPEN',
      // MOCK assumption: a new request starts at NORMAL priority (the priority command changes it).
      priority: 'NORMAL',
      version: 0,
      attempt: 1,
      assignments: [],
      reservationId: null,
      inspectionId: null,
      createdAt: tick(),
      closedAt: null,
      works: [],
      submissions: [],
    };
    maintenance.set(m.requestId, m);
    event(a.assetId, 'maintenance.request.created', m.requestId);
    return m;
  }
  const releaseRow = (r: AssetReservationRow, reason: string) => {
    r.releasedAt = tick();
    r.endReason = reason;
  };
  const cancelPlans = (m: MaintenanceRow) => {
    for (const r of openRows(m.assetId)) if (r.purpose === 'MAINTENANCE' && r.requestId === m.requestId && r.startsAt && !r.startedAt) releaseRow(r, 'CANCELLED');
  };

  /** Location of the relocate body, validated against the topology fixture (MOCK assumption for the exact consistency rules). */
  function locationOf(hospitalId: string, l: Record<string, string> | null): LocationRow | null | 'invalid' {
    if (l === null) return null;
    const { buildingId = null, floorId = null, roomId = null, departmentId = null, wardId = null } = l;
    if (Object.keys(l).length === 0) return 'invalid';
    if (buildingId && buildings.get(buildingId) !== hospitalId) return 'invalid';
    if (departmentId && departments.get(departmentId) !== hospitalId) return 'invalid';
    if (floorId) {
      const fl = floors.get(floorId);
      if (!fl || fl.hospitalId !== hospitalId || (buildingId && fl.buildingId !== buildingId)) return 'invalid';
    }
    if (roomId) {
      const r = rooms.get(roomId);
      if (!r || r.hospitalId !== hospitalId || !floorId || r.floorId !== floorId || !departmentId || r.departmentId !== departmentId) return 'invalid';
    }
    if (wardId) {
      const w = wards.get(wardId);
      if (!w || w.hospitalId !== hospitalId || (departmentId && w.departmentId !== departmentId)) return 'invalid';
    }
    return { locationId: id('equipment', '2e'), buildingId, floorId, roomId, departmentId, wardId, assignedAt: tick() };
  }

  /** `startsAt`/`endsAt`: an instant whose offset (when not Z) matches the hospital wall time ([OpenAPI] description; MOCK check). */
  function planInstant(value: string, zone: string): number | null {
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) return null;
    if (value.endsWith('Z')) return ms;
    const m = /([+-])(\d\d):(\d\d)$/.exec(value);
    if (!m) return null;
    const offset = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
    return offset === offsetMinutesAt(ms, zone) ? ms : null;
  }

  // ---------------------------------------------------------------- handlers
  const handlers: Partial<Record<OperationId, Handler>> = {
    // ---------------- catalog and checklists
    listEquipmentCategories: (ctx) =>
      resource({
        categories: [...categories.values()]
          .filter((c) => c.hospitalId === ctx.hospitalId)
          .sort((x, y) => (x.code < y.code ? -1 : 1))
          .map((c) => ({ categoryId: c.categoryId, code: c.code, label: c.label, active: c.active, version: c.version, revisionId: currentRevision(c)?.revisionId ?? null })),
      }),
    getEquipmentChecklist: (ctx) => {
      const c = categories.get(ctx.p.categoryId);
      if (!c || c.hospitalId !== ctx.hospitalId) return notFound();
      const r = currentRevision(c);
      return resource({ categoryId: c.categoryId, checklist: r ? { revisionId: r.revisionId, revision: r.revision, items: r.items.map((x) => ({ ...x })) } : null });
    },
    /** Upsert by code: `version` 0 names an absent category (MOCK assumption); the hospital administrator only ([EQ] configure_category). */
    configureEquipmentCategory: (ctx) => {
      const b = ctx.b as { version: number; code: CategoryCode; name: string; active: boolean };
      const c = categoryFor(ctx.hospitalId, b.code);
      if ((c ? c.version : 0) !== b.version) return stale();
      if (!staffOf(ctx)?.hospitalScope) return forbidden();
      if (c) {
        if (c.label === b.name && c.active === b.active) return conflict();
        c.label = b.name;
        c.active = b.active;
        c.version += 1;
        return result('categoryId', c.categoryId);
      }
      const categoryId = id('equipment', '0c');
      categories.set(categoryId, { hospitalId: ctx.hospitalId, categoryId, code: b.code, label: b.name, active: b.active, version: 0, revisions: [] });
      return result('categoryId', categoryId);
    },
    /** Immutable revision; earlier releases stop qualifying ([EQ] publish_checklist; § Matrica: Revision i ri i checklistës). */
    publishEquipmentChecklist: (ctx) => {
      const c = categories.get(ctx.p.categoryId);
      if (!c || c.hospitalId !== ctx.hospitalId) return notFound();
      if (ctx.b.version !== c.version) return stale();
      if (!staffOf(ctx)?.hospitalScope) return forbidden();
      const items = ctx.b.items as ChecklistItem[];
      if (new Set(items.map((x) => x.code)).size !== items.length) return invalid();
      if (!c.active) return conflict();
      const r: Revision = { revisionId: id('equipment', '2f'), revision: (currentRevision(c)?.revision ?? 0) + 1, items: items.map((x) => ({ code: x.code, label: x.label, mandatory: x.mandatory })) };
      c.revisions.push(r);
      c.version += 1;
      return result('revisionId', r.revisionId);
    },

    // ---------------- registry
    listEquipmentAssets: (ctx) => {
      const s = staffOf(ctx);
      const category = ctx.q.get('category');
      const dept = ctx.q.get('departmentId');
      const onlyAvailable = ctx.q.get('onlyAvailable') === 'true';
      return page(
        equipmentAssets()
          .filter((a) => a.hospitalId === ctx.hospitalId && inScope(s, F(a).stewardDepartmentId))
          .filter((a) => (category === null || categories.get(F(a).categoryId)!.code === category) && (dept === null || F(a).stewardDepartmentId === dept) && (!onlyAvailable || available(a)))
          .sort((x, y) => (F(x).assetCode < F(y).assetCode ? -1 : 1))
          .map(assetRow),
        ctx.req,
        ctx.op,
      );
    },
    getEquipmentAsset: (ctx) => {
      const a = visibleAsset(ctx);
      return a ? resource(assetDetail(a)) : notFound();
    },
    /** `ACTIVE / UNKNOWN`, declared capability, `asset.registered` ([EQ] register_asset); unique code and (manufacturer, model, serial) ([EQ] § Identiteti). */
    registerEquipmentAsset: (ctx) => {
      const b = ctx.b as { categoryId: string; assetCode: string; displayName: string; manufacturer?: string; model?: string; serialNumber?: string; stewardDepartmentId?: string };
      const s = staffOf(ctx);
      const steward = b.stewardDepartmentId ?? null;
      if (!s || !(s.hospitalScope || (steward !== null && s.departmentId === steward))) return forbidden();
      const c = categories.get(b.categoryId);
      if (!c || c.hospitalId !== ctx.hospitalId || !c.active) return conflict();
      if (steward !== null && departments.get(steward) !== ctx.hospitalId) return conflict();
      const mine = equipmentAssets().filter((a) => a.hospitalId === ctx.hospitalId);
      if (mine.some((a) => F(a).assetCode === b.assetCode)) return conflict();
      if (b.manufacturer && b.model && b.serialNumber && mine.some((a) => F(a).manufacturer === b.manufacturer && F(a).model === b.model && F(a).serialNumber === b.serialNumber)) return conflict();
      const assetId = id('equipment', '0a');
      const a: AssetRow = { hospitalId: ctx.hospitalId, assetId, reference: b.assetCode, kind: c.code, operationallyAvailable: false, version: 0 };
      attach(a, facts({ categoryId: c.categoryId, assetCode: b.assetCode, displayName: b.displayName, manufacturer: b.manufacturer ?? null, model: b.model ?? null, serialNumber: b.serialNumber ?? null, stewardDepartmentId: steward, createdAt: tick() }));
      shared.assets.set(assetId, a);
      event(assetId, 'equipment.asset.registered', assetId);
      return result('assetId', assetId);
    },
    /** Hospital administrator only; no hold and no open work ([EQ] assign_steward; § Autorizimi: "Caktimin e kujdestarit e autorizon vetëm admini i spitalit"). */
    assignEquipmentSteward: (ctx) => {
      const g = assetCommand(ctx, (s) => s?.hospitalScope === true);
      if ('reply' in g) return g.reply;
      const target = ctx.b.departmentId as string;
      if (departments.get(target) !== ctx.hospitalId || g.f.stewardDepartmentId === target || g.f.lifecycle === 'RETIRED') return conflict();
      if (openRows(g.a.assetId).length > 0 || openMaintenance(g.a.assetId)) return conflict();
      g.f.stewardDepartmentId = target;
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.steward.assigned', target);
      return result('assetId', g.a.assetId);
    },
    relocateEquipmentAsset: (ctx) => {
      const g = assetCommand(ctx, adminOf);
      if ('reply' in g) return g.reply;
      const body = ctx.b.location as Record<string, string> | null;
      // A department administrator relocates only into its own department (MOCK assumption for "kontrolle në departamentin e destinacionit").
      if (!g.s.hospitalScope && body?.departmentId && body.departmentId !== g.s.departmentId) return forbidden();
      if (g.f.lifecycle === 'RETIRED' || openRows(g.a.assetId).length > 0 || openMaintenance(g.a.assetId)) return conflict();
      const loc = locationOf(ctx.hospitalId, body);
      if (loc === 'invalid') return conflict();
      if (loc === null && g.f.location === null) return conflict();
      g.f.location = loc;
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.asset.relocated', loc?.locationId ?? g.a.assetId);
      return resource({ assetId: g.a.assetId, locationId: loc?.locationId ?? null });
    },
    /** Explicit `ACTIVE ↔ INACTIVE`; RETIRED is terminal; no hold or open work ([EQ] set_activation). */
    setEquipmentActivation: (ctx) => {
      const g = assetCommand(ctx, adminOf);
      if ('reply' in g) return g.reply;
      const active = ctx.b.active === true;
      if (g.f.lifecycle === 'RETIRED' || (g.f.lifecycle === 'ACTIVE') === active) return conflict();
      if (openRows(g.a.assetId).length > 0 || openMaintenance(g.a.assetId)) return conflict();
      g.f.lifecycle = active ? 'ACTIVE' : 'INACTIVE';
      // MOCK assumption: the activation also sets the operational flag (the import is the only other source of it).
      g.f.operationalEnabled = active;
      bumpAsset(g.a);
      event(g.a.assetId, active ? 'equipment.asset.activated' : 'equipment.asset.deactivated', g.a.assetId);
      return result('assetId', g.a.assetId);
    },
    /** Terminal; keeps the identity and closes the location ([EQ] retire). */
    retireEquipmentAsset: (ctx) => {
      const g = assetCommand(ctx, adminOf);
      if ('reply' in g) return g.reply;
      if (g.f.lifecycle === 'RETIRED' || openRows(g.a.assetId).length > 0 || openMaintenance(g.a.assetId)) return conflict();
      g.f.lifecycle = 'RETIRED';
      g.f.operationalEnabled = false;
      g.f.retiredAt = tick();
      g.f.location = null;
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.asset.retired', g.a.assetId);
      return result('assetId', g.a.assetId);
    },

    // ---------------- reservations (Equipment API purposes OPERATIONS / INSPECTION)
    listEquipmentReservations: (ctx) => {
      const a = visibleAsset(ctx);
      if (!a) return notFound();
      const rows = [...shared.assetReservations.values()].filter((r) => r.assetId === a.assetId);
      return page(newest(rows).map((r) => reservationRow(ctx, r)), ctx.req, ctx.op);
    },
    /**
     * Administrator for OPERATIONS (needs `available`), steward-department
     * technician for INSPECTION ([EQ] reserve). MOCK assumption: INSPECTION
     * needs an ACTIVE asset with no unfinished reservation (an UNKNOWN or
     * restricted asset may be inspected; that is how it is commissioned).
     */
    reserveEquipmentAsset: (ctx) => {
      const purpose = ctx.b.purpose as 'OPERATIONS' | 'INSPECTION';
      const code = purpose === 'OPERATIONS' ? 'equipment.reservation.manage' : 'equipment.inspection.record';
      if (!holds(ctx.hospitalId, code)) return forbidden();
      const g = assetCommand(ctx, (s, a) => (purpose === 'OPERATIONS' ? adminOf(s, a) : !!F(a).stewardDepartmentId && isTechnician(s, F(a).stewardDepartmentId!)));
      if ('reply' in g) return g.reply;
      if (purpose === 'OPERATIONS' ? !available(g.a) : g.f.lifecycle !== 'ACTIVE' || openRows(g.a.assetId).length > 0 || WORK_ACTIVE.includes(g.f.condition)) return conflict();
      const r: AssetReservationRow = { reservationId: id('equipment', '0f'), hospitalId: ctx.hospitalId, assetId: g.a.assetId, purpose, requestId: null, reservedByStaffId: g.s.staffId, reservedAt: tick(), releasedAt: null, endReason: null, startsAt: null, endsAt: null, confirmedAt: null, startedAt: null };
      shared.assetReservations.set(r.reservationId, r);
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.reservation.created', r.reservationId);
      return result('reservationId', r.reservationId);
    },
    /** Only the original holder; TRANSPORT / MAINTENANCE (and other domain) rows are released only by their own domain ([EQ] reserve, release). */
    releaseEquipmentReservation: (ctx) => {
      const a = assetIn(ctx);
      const r = shared.assetReservations.get(ctx.p.reservationId);
      if (!a || !r || r.assetId !== a.assetId) return notFound();
      if (ctx.b.version !== a.version) return stale();
      const code = r.purpose === 'OPERATIONS' ? 'equipment.reservation.manage' : r.purpose === 'INSPECTION' ? 'equipment.inspection.record' : null;
      if (code === null || r.releasedAt !== null) return conflict();
      const s = staffOf(ctx);
      if (!holds(ctx.hospitalId, code) || !s || r.reservedByStaffId !== s.staffId) return forbidden();
      releaseRow(r, 'RELEASED');
      bumpAsset(a);
      event(a.assetId, 'equipment.reservation.released', r.reservationId);
      return result('reservationId', r.reservationId);
    },

    // ---------------- safety: defects, restrictions, inspections, restoration
    /**
     * Steward-department reporter, or — for an unstewarded transport reference —
     * the hospital administrator or transport staff of that hospital ([EQ]
     * § Autorizimi: Raportuesi). Raises the version and the safety
     * generation; work in progress keeps its condition ([EQ] § Matrica).
     */
    reportEquipmentDefect: (ctx) => {
      const g = assetCommand(ctx, (s, a) => {
        const f = F(a);
        if (inScope(s, f.stewardDepartmentId)) return true;
        return f.stewardDepartmentId === null && f.transportReference !== null && (actor().codes[ctx.hospitalId] ?? []).some((c) => c.startsWith('transport.'));
      });
      if ('reply' in g) return g.reply;
      if (g.f.lifecycle === 'RETIRED') return conflict();
      const d: DefectRow = { defectId: id('equipment', '0d'), hospitalId: ctx.hospitalId, assetId: g.a.assetId, severity: ctx.b.severity as DefectRow['severity'], description: ctx.b.description as string, reportedAt: tick(), resolvedAt: null };
      defects.set(d.defectId, d);
      if (!WORK_ACTIVE.includes(g.f.condition) && g.f.condition !== 'OUT_OF_SERVICE') g.f.condition = 'DEFECT_REPORTED';
      g.f.generation += 1;
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.defect.reported', d.defectId, { reservationState: reservationState(g.a.assetId) });
      return result('defectId', d.defectId);
    },
    /**
     * OUT_OF_SERVICE (or the work state kept); generation raised; the hold is
     * kept and its phase recorded; a restriction of equipment IN USE by another
     * domain records `attentionRequired` ([EQ] § Matrica; § Identiteti). MOCK
     * assumption: the attention event is named `equipment.<purpose>.attention_required`.
     */
    restrictEquipmentAsset: (ctx) => {
      const g = assetCommand(ctx, adminOf);
      if ('reply' in g) return g.reply;
      if (g.f.lifecycle === 'RETIRED') return conflict();
      const state = reservationState(g.a.assetId);
      const hold = holdOf(g.a.assetId);
      const attention = state === 'IN_USE' && !!hold && hold.purpose !== 'MAINTENANCE';
      if (!WORK_ACTIVE.includes(g.f.condition)) g.f.condition = 'OUT_OF_SERVICE';
      g.f.generation += 1;
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.asset.restricted', g.a.assetId, { reason: ctx.b.reason as string, reservationState: state, attentionRequired: attention });
      if (attention) event(g.a.assetId, `equipment.${hold!.purpose.toLowerCase()}.attention_required`, hold!.reservationId, { reservationState: state, attentionRequired: true });
      return result('assetId', g.a.assetId);
    },
    /**
     * The holder of the INSPECTION reservation, or the accepted technician under
     * the active MAINTENANCE hold; current revision; missing items are recorded
     * as NOT_TESTED ([EQ] record_inspection). MOCK assumptions: a result key
     * outside the revision is a 400; `passed` = no FAILED item and no mandatory
     * NOT_TESTED item.
     */
    recordEquipmentInspection: (ctx) => {
      const g = assetCommand(ctx, () => true);
      if ('reply' in g) return g.reply;
      const r = shared.assetReservations.get(ctx.b.reservationId as string);
      const c = categories.get(g.f.categoryId)!;
      const rev = currentRevision(c);
      const results = ctx.b.results as Record<string, Outcome>;
      if (!r || r.assetId !== g.a.assetId || r.releasedAt !== null) return conflict();
      const m = r.purpose === 'MAINTENANCE' && r.requestId ? maintenance.get(r.requestId) ?? null : null;
      const mine = r.purpose === 'INSPECTION' ? r.reservedByStaffId === g.s.staffId : !!m && m.taskStatus === 'IN_PROGRESS' && m.reservationId === r.reservationId && isAcceptedTechnician(g.s, m);
      if (!mine) return forbidden();
      if (!rev || rev.revisionId !== ctx.b.revisionId) return conflict();
      if (Object.keys(results).some((k) => !rev.items.some((x) => x.code === k))) return invalid();
      const items = rev.items.map((x) => ({ ...x, outcome: results[x.code] ?? ('NOT_TESTED' as Outcome) }));
      const passed = items.every((x) => x.outcome !== 'FAILED' && !(x.mandatory && x.outcome === 'NOT_TESTED'));
      const ins: InspectionRow = {
        inspectionId: id('equipment', '1a'),
        assetId: g.a.assetId,
        reservationId: r.reservationId,
        revisionId: rev.revisionId,
        generation: g.f.generation,
        passed,
        inspectedAt: tick(),
        items,
        inspectorStaffId: g.s.staffId,
        maintenanceId: m?.requestId ?? null,
        attempt: m?.attempt ?? null,
      };
      inspections.set(ins.inspectionId, ins);
      if (m) {
        m.inspectionId = ins.inspectionId;
        bumpMaintenance(m);
      }
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.inspection.recorded', ins.inspectionId);
      return result('inspectionId', ins.inspectionId);
    },
    /**
     * A separate authorized act: an administrator other than the inspector,
     * the LATEST inspection positive on the current revision and generation,
     * no open defect, work or hold; evidence from maintenance needs an
     * APPROVED submission and a COMPLETED request ([EQ] restore_service).
     */
    restoreEquipmentService: (ctx) => {
      const g = assetCommand(ctx, adminOf);
      if ('reply' in g) return g.reply;
      const ins = inspections.get(ctx.b.inspectionId as string);
      if (!ins || ins.assetId !== g.a.assetId) return conflict();
      if (ins.inspectorStaffId === g.s.staffId) return forbidden();
      const latest = [...inspections.values()].filter((x) => x.assetId === g.a.assetId).pop()!;
      const rev = currentRevision(categories.get(g.f.categoryId)!);
      if (latest.inspectionId !== ins.inspectionId || !ins.passed || ins.revisionId !== rev?.revisionId || ins.generation !== g.f.generation) return conflict();
      // Nothing to restore when the current release still qualifies (a new checklist revision or safety generation re-opens it).
      const qualifies = g.f.condition === 'SERVICEABLE' && g.f.release?.revisionId === rev?.revisionId && g.f.release?.generation === g.f.generation;
      if (g.f.lifecycle === 'RETIRED' || qualifies) return conflict();
      if ([...defects.values()].some((d) => d.assetId === g.a.assetId && d.resolvedAt === null)) return conflict();
      if (openMaintenance(g.a.assetId) || openRows(g.a.assetId).length > 0) return conflict();
      if (ins.maintenanceId) {
        const m = maintenance.get(ins.maintenanceId)!;
        const approved = m.submissions.some((x) => x.status === 'APPROVED' && x.inspectionId === ins.inspectionId);
        if (m.requestStatus !== 'COMPLETED' || !approved) return conflict();
      }
      const release: ReleaseRow = { releaseId: id('equipment', '1b'), revisionId: ins.revisionId, generation: g.f.generation, inspectionId: ins.inspectionId, byStaffId: g.s.staffId, releasedAt: tick() };
      g.f.release = release;
      g.f.condition = 'SERVICEABLE';
      bumpAsset(g.a);
      event(g.a.assetId, 'equipment.service.restored', release.releaseId);
      return result('releaseId', release.releaseId);
    },
    listEquipmentAssetHistory: (ctx) => {
      const a = visibleAsset(ctx);
      if (!a) return notFound();
      const kind = ctx.q.get('kind');
      const rows =
        kind === 'event'
          ? (events.get(a.assetId) ?? []).map((e) => ({ ...e, facts: { ...e.facts } }))
          : kind === 'defect'
            ? [...defects.values()].filter((d) => d.assetId === a.assetId).map((d) => ({ defectId: d.defectId, kind: 'defect', severity: d.severity, description: d.description, reportedAt: d.reportedAt, resolvedAt: d.resolvedAt }))
            : [...inspections.values()].filter((x) => x.assetId === a.assetId).map((x) => ({ inspectionId: x.inspectionId, kind: 'inspection', reservationId: x.reservationId, revisionId: x.revisionId, passed: x.passed, inspectedAt: x.inspectedAt, items: x.items.map((i) => ({ ...i })) }));
      return page(newest(rows as object[]), ctx.req, ctx.op);
    },

    // ---------------- maintenance
    listEquipmentMaintenanceRequests: (ctx) => {
      const assetId = ctx.q.get('assetId');
      const dept = ctx.q.get('departmentId');
      const rows = [...maintenance.values()].filter((m) => visibleMaintenance(ctx, m) && (assetId === null || m.assetId === assetId) && (dept === null || m.departmentId === dept));
      return page(newest(rows).map((m) => maintenanceRow(ctx, m)), ctx.req, ctx.op);
    },
    getEquipmentMaintenanceRequest: (ctx) => {
      const m = maintenance.get(ctx.p.requestId);
      return visibleMaintenance(ctx, m) ? resource(maintenanceRow(ctx, m)) : notFound();
    },
    listEquipmentMaintenanceHistory: (ctx) => {
      const m = maintenance.get(ctx.p.requestId);
      if (!visibleMaintenance(ctx, m)) return notFound();
      const rows = ctx.q.get('kind') === 'work' ? m.works.map((w) => ({ ...w })) : m.submissions.map(({ submitterStaffId: _ignored, ...x }) => ({ ...x }));
      return page(newest(rows as object[]), ctx.req, ctx.op);
    },
    listEquipmentMaintenanceWorkers: (ctx) => {
      const dept = ctx.p.departmentId;
      if (departments.get(dept) !== ctx.hospitalId || !inScope(staffOf(ctx), dept)) return notFound();
      const rows = [...shared.staff.values()].filter((s) => isTechnician(s, dept) && s.hospitalId === ctx.hospitalId).sort((x, y) => (x.staffCode < y.staffCode ? -1 : 1));
      return page(
        rows.map((s) => ({ staffId: s.staffId, staffCode: s.staffCode })),
        ctx.req,
        ctx.op,
      );
    },
    /**
     * Administrator of the steward department; CORRECTIVE names an open defect
     * of this asset; one open work per asset ([EQ] create_maintenance; [API]
     * § Mirëmbajtja). MOCK assumptions: `version` is the ASSET version (not
     * raised); `departmentId` must be the steward department.
     */
    createEquipmentMaintenanceRequest: (ctx) => {
      const b = ctx.b as { version: number; assetId: string; departmentId: string; kind: 'CORRECTIVE' | 'INSPECTION'; defectId?: string };
      const a = shared.assets.get(b.assetId);
      if (!a || a.hospitalId !== ctx.hospitalId || a.equipment === undefined) return conflict();
      if (b.version !== a.version) return stale();
      const f = F(a);
      const s = staffOf(ctx);
      if (!inScope(s, f.stewardDepartmentId)) return forbidden();
      if (f.stewardDepartmentId === null || b.departmentId !== f.stewardDepartmentId || f.lifecycle === 'RETIRED' || openMaintenance(a.assetId)) return conflict();
      if (b.kind === 'CORRECTIVE') {
        const d = defects.get(b.defectId!);
        if (!d || d.assetId !== a.assetId || d.resolvedAt !== null) return conflict();
      }
      const m = createMaintenance(ctx.hospitalId, a, b.departmentId, b.kind, b.kind === 'CORRECTIVE' ? b.defectId! : null);
      return result('requestId', m.requestId);
    },
    /** `PENDING → ASSIGNED`; a technician of the department; `replaceActive` states the replacement explicitly ([EQ] assign_task). */
    assignEquipmentMaintenanceWorker: (ctx) => {
      const g = maintenanceCommand(ctx, maintenanceAdmin);
      if ('reply' in g) return g.reply;
      const staffId = ctx.b.staffId as string;
      const active = currentAssignment(g.m);
      if (!BEFORE_START.includes(g.m.taskStatus) || staffId === g.s.staffId) return conflict();
      if (!isTechnician(shared.staff.get(staffId) ?? null, g.m.departmentId)) return conflict();
      if ((ctx.b.replaceActive === true) !== (active !== null)) return conflict();
      if (active) active.status = 'REVOKED';
      const x: AssignmentRow = { assignmentId: id('equipment', '1e'), staffId, status: 'OFFERED' };
      g.m.assignments.push(x);
      g.m.taskStatus = 'ASSIGNED';
      bumpMaintenance(g.m);
      return result('assignmentId', x.assignmentId);
    },
    /** The offered technician answers: `ASSIGNED → ACCEPTED`, or back to `PENDING` ([EQ] respond_assignment). */
    respondToEquipmentMaintenanceAssignment: (ctx) => {
      const g = maintenanceCommand(ctx, () => true);
      if ('reply' in g) return g.reply;
      const x = g.m.assignments.find((y) => y.assignmentId === ctx.p.assignmentId);
      if (!x) return notFound();
      if (x.staffId !== g.s.staffId) return forbidden();
      if (x.status !== 'OFFERED') return conflict();
      x.status = ctx.b.accept === true ? 'ACCEPTED' : 'REJECTED';
      g.m.taskStatus = ctx.b.accept === true ? 'ACCEPTED' : 'PENDING';
      bumpMaintenance(g.m);
      return result('assignmentId', x.assignmentId);
    },
    setEquipmentMaintenancePriority: (ctx) => {
      const g = maintenanceCommand(ctx, maintenanceAdmin);
      if ('reply' in g) return g.reply;
      if (g.m.priority === ctx.b.priority) return conflict();
      g.m.priority = ctx.b.priority as MaintenanceRow['priority'];
      bumpMaintenance(g.m);
      return result('requestId', g.m.requestId);
    },
    /**
     * The accepted technician; a restrictive technical condition; no competing
     * reservation. A CONFIRMED plan inside its window is activated; otherwise an
     * immediate MAINTENANCE hold is taken ([EQ] start_maintenance; § P02.10.05).
     */
    startEquipmentMaintenance: (ctx) => {
      const g = maintenanceCommand(ctx, isAcceptedTechnician);
      if ('reply' in g) return g.reply;
      const f = F(g.a);
      if (g.m.taskStatus !== 'ACCEPTED' || !RESTRICTIVE.includes(f.condition) || f.lifecycle !== 'ACTIVE') return conflict();
      const open = openRows(g.a.assetId);
      const own = open.filter((r) => r.purpose === 'MAINTENANCE' && r.requestId === g.m.requestId);
      if (open.some((r) => !own.includes(r))) return conflict();
      let r: AssetReservationRow;
      if (own.length > 0) {
        const plan = own[0];
        const t = now();
        if (!plan.confirmedAt || t < Date.parse(plan.startsAt!) || t >= Date.parse(plan.endsAt!)) return conflict();
        plan.startedAt = tick();
        r = plan;
      } else {
        const at_ = tick();
        r = { reservationId: id('equipment', '0f'), hospitalId: ctx.hospitalId, assetId: g.a.assetId, purpose: 'MAINTENANCE', requestId: g.m.requestId, reservedByStaffId: g.s.staffId, reservedAt: at_, releasedAt: null, endReason: null, startsAt: null, endsAt: null, confirmedAt: null, startedAt: at_ };
        shared.assetReservations.set(r.reservationId, r);
      }
      g.m.reservationId = r.reservationId;
      g.m.taskStatus = 'IN_PROGRESS';
      f.condition = 'UNDER_MAINTENANCE';
      bumpMaintenance(g.m);
      bumpAsset(g.a);
      event(g.a.assetId, 'maintenance.started', r.reservationId, { reservationState: 'IN_USE' });
      return result('reservationId', r.reservationId);
    },
    /** Immutable, tied to the attempt; the accepted technician on the active task ([EQ] record_work). */
    recordEquipmentMaintenanceWork: (ctx) => {
      const g = maintenanceCommand(ctx, isAcceptedTechnician);
      if ('reply' in g) return g.reply;
      if (g.m.taskStatus !== 'IN_PROGRESS') return conflict();
      const w: WorkRow = { workId: id('equipment', '1f'), kind: 'work', attempt: g.m.attempt, description: ctx.b.description as string, recordedAt: tick() };
      g.m.works.push(w);
      bumpMaintenance(g.m);
      return result('workId', w.workId);
    },
    /** Work recorded in this attempt and the effective inspection of the hold; a negative result may be submitted for an explicit rejection ([EQ] submit_maintenance). */
    submitEquipmentMaintenance: (ctx) => {
      const g = maintenanceCommand(ctx, isAcceptedTechnician);
      if ('reply' in g) return g.reply;
      const ins = inspections.get(ctx.b.inspectionId as string);
      if (g.m.taskStatus !== 'IN_PROGRESS' || !g.m.works.some((w) => w.attempt === g.m.attempt)) return conflict();
      if (!ins || ins.inspectionId !== g.m.inspectionId || ins.maintenanceId !== g.m.requestId || ins.attempt !== g.m.attempt) return conflict();
      const sub: SubmissionRow = { submissionId: id('equipment', '2a'), kind: 'verification', attempt: g.m.attempt, inspectionId: ins.inspectionId, status: 'PENDING', rejectionReason: null, submittedAt: tick(), decidedAt: null, submitterStaffId: g.s.staffId };
      g.m.submissions.push(sub);
      g.m.taskStatus = 'PENDING_VERIFICATION';
      F(g.a).condition = 'PENDING_VERIFICATION';
      bumpMaintenance(g.m);
      bumpAsset(g.a);
      return result('submissionId', sub.submissionId);
    },
    /**
     * Another technician of the department, neither inspector nor submitter.
     * APPROVE needs current positive evidence → VERIFIED and resolves only the
     * linked defect; REJECT keeps the reason, raises attempt and generation and
     * keeps the hold ([EQ] verify_repair; § Matrica).
     */
    verifyEquipmentMaintenance: (ctx) => {
      const g = maintenanceCommand(ctx, (s, m) => isTechnician(s, m.departmentId));
      if ('reply' in g) return g.reply;
      const sub = g.m.submissions.find((x) => x.submissionId === ctx.p.submissionId);
      if (!sub) return notFound();
      const ins = inspections.get(sub.inspectionId)!;
      if (g.s.staffId === sub.submitterStaffId || g.s.staffId === ins.inspectorStaffId) return forbidden();
      if (sub.status !== 'PENDING' || g.m.taskStatus !== 'PENDING_VERIFICATION') return conflict();
      const f = F(g.a);
      if (ctx.b.decision === 'APPROVE') {
        const rev = currentRevision(categories.get(f.categoryId)!);
        if (!ins.passed || ins.revisionId !== rev?.revisionId || ins.generation !== f.generation) return conflict();
        sub.status = 'APPROVED';
        sub.decidedAt = tick();
        g.m.taskStatus = 'VERIFIED';
        f.condition = 'VERIFIED';
        if (g.m.defectId) defects.get(g.m.defectId)!.resolvedAt = sub.decidedAt;
      } else {
        sub.status = 'REJECTED';
        sub.rejectionReason = ctx.b.reason as SubmissionRow['rejectionReason'];
        sub.decidedAt = tick();
        g.m.attempt += 1;
        g.m.inspectionId = null;
        g.m.taskStatus = 'IN_PROGRESS';
        f.condition = 'UNDER_MAINTENANCE';
        f.generation += 1;
      }
      bumpMaintenance(g.m);
      bumpAsset(g.a);
      return result('submissionId', sub.submissionId);
    },
    /**
     * Completion needs VERIFIED and releases the MAINTENANCE hold, keeping the
     * asset's condition (authorization for service stays separate); ordinary
     * cancellation only before the start ([EQ] finish_maintenance).
     */
    finishEquipmentMaintenance: (ctx) => {
      const g = maintenanceCommand(ctx, maintenanceAdmin);
      if ('reply' in g) return g.reply;
      const cancel = ctx.b.cancel === true;
      if (cancel ? !BEFORE_START.includes(g.m.taskStatus) : g.m.taskStatus !== 'VERIFIED') return conflict();
      cancelPlans(g.m);
      if (cancel) {
        const x = currentAssignment(g.m);
        if (x) x.status = 'REVOKED';
        g.m.taskStatus = 'CANCELLED';
        g.m.requestStatus = 'CANCELLED';
      } else {
        const hold = g.m.reservationId ? shared.assetReservations.get(g.m.reservationId) : undefined;
        if (hold && hold.releasedAt === null) releaseRow(hold, 'COMPLETED');
        const x = currentAssignment(g.m);
        if (x) x.status = 'FINISHED';
        g.m.taskStatus = 'COMPLETED';
        g.m.requestStatus = 'COMPLETED';
      }
      g.m.closedAt = tick();
      bumpMaintenance(g.m);
      bumpAsset(g.a);
      event(g.a.assetId, cancel ? 'maintenance.request.cancelled' : 'maintenance.request.completed', g.m.requestId);
      return result('requestId', g.m.requestId);
    },
    /**
     * A plan `[startsAt, endsAt)` of an open request before its start. An
     * immediate hold conflicts with every unresolved plan and plans may not
     * overlap ([EQ] § P02.10.05). MOCK assumption: one unresolved plan per
     * request; the plan must end in the future.
     */
    planEquipmentMaintenance: (ctx) => {
      const g = maintenanceCommand(ctx, maintenanceAdmin);
      if ('reply' in g) return g.reply;
      const zone = shared.zones[ctx.hospitalId] ?? 'Europe/Berlin';
      const from = planInstant(ctx.b.startsAt as string, zone);
      const until = planInstant(ctx.b.endsAt as string, zone);
      if (from === null || until === null || from >= until) return invalid();
      if (!BEFORE_START.includes(g.m.taskStatus) || until <= now()) return conflict();
      const open = openRows(g.a.assetId);
      if (open.some((r) => !r.startsAt)) return conflict();
      if (open.some((r) => r.purpose === 'MAINTENANCE' && r.requestId === g.m.requestId)) return conflict();
      if (open.some((r) => Date.parse(r.startsAt!) < until && from < Date.parse(r.endsAt!))) return conflict();
      const r: AssetReservationRow = {
        reservationId: id('equipment', '0f'),
        hospitalId: ctx.hospitalId,
        assetId: g.a.assetId,
        purpose: 'MAINTENANCE',
        requestId: g.m.requestId,
        reservedByStaffId: g.s.staffId,
        reservedAt: tick(),
        releasedAt: null,
        endReason: null,
        startsAt: toZ(ctx.b.startsAt as string),
        endsAt: toZ(ctx.b.endsAt as string),
        confirmedAt: null,
        startedAt: null,
      };
      shared.assetReservations.set(r.reservationId, r);
      bumpMaintenance(g.m);
      bumpAsset(g.a);
      return result('reservationId', r.reservationId);
    },
    /** CONFIRM a PLANNED slot; CANCEL an unstarted one; MISSED only after its end without a start ([EQ] § P02.10.05). */
    decideEquipmentMaintenancePlan: (ctx) => {
      const g = maintenanceCommand(ctx, maintenanceAdmin);
      if ('reply' in g) return g.reply;
      const r = shared.assetReservations.get(ctx.p.reservationId);
      if (!r || r.purpose !== 'MAINTENANCE' || r.requestId !== g.m.requestId || !r.startsAt) return notFound();
      const phase = phaseOf(r);
      const decision = ctx.b.decision as 'CONFIRM' | 'CANCEL' | 'MISSED';
      if (decision === 'CONFIRM' && phase === 'PLANNED') r.confirmedAt = tick();
      else if (decision === 'CANCEL' && (phase === 'PLANNED' || phase === 'CONFIRMED')) releaseRow(r, 'CANCELLED');
      else if (decision === 'MISSED' && phase === 'MISSED_PENDING') releaseRow(r, 'MISSED');
      else return conflict();
      bumpMaintenance(g.m);
      bumpAsset(g.a);
      return result('reservationId', r.reservationId);
    },

    // ---------------- preventive schedules
    getEquipmentPreventiveSchedule: (ctx) => {
      const a = visibleAsset(ctx);
      const sc = a ? [...schedules.values()].find((x) => x.assetId === a.assetId) : undefined;
      return sc ? resource(scheduleView(sc, sc.revisions[sc.revisions.length - 1])) : notFound();
    },
    /** A new immutable revision carrying the hospital zone; `version` 0 names an absent schedule (MOCK assumption) ([EQ] § Orari parandalues). */
    configureEquipmentPreventiveSchedule: (ctx) => {
      const a = assetIn(ctx);
      if (!a) return notFound();
      const sc = [...schedules.values()].find((x) => x.assetId === a.assetId);
      if ((sc ? sc.version : 0) !== ctx.b.version) return stale();
      const s = staffOf(ctx);
      const dept = ctx.b.departmentId as string;
      if (!adminOf(s, a) || !(s!.hospitalScope || s!.departmentId === dept)) return forbidden();
      if (departments.get(dept) !== ctx.hospitalId || F(a).lifecycle === 'RETIRED' || (ctx.b.startDate as string) >= (ctx.b.endDate as string)) return conflict();
      const row: ScheduleRow = sc ?? { scheduleId: id('equipment', '2b'), hospitalId: ctx.hospitalId, assetId: a.assetId, version: -1, revisions: [], occurrences: [] };
      row.version += 1;
      row.revisions.push({
        revisionId: id('equipment', '2c'),
        version: row.version,
        departmentId: dept,
        active: ctx.b.active === true,
        startDate: ctx.b.startDate as string,
        endDate: ctx.b.endDate as string,
        intervalDays: ctx.b.intervalDays as number,
        timeZone: shared.zones[ctx.hospitalId] ?? 'Europe/Berlin',
        revisedAt: tick(),
      });
      schedules.set(row.scheduleId, row);
      return result('scheduleId', row.scheduleId);
    },
    listEquipmentPreventiveScheduleRevisions: (ctx) => {
      const sc = schedules.get(ctx.p.scheduleId);
      const s = staffOf(ctx);
      if (!sc || sc.hospitalId !== ctx.hospitalId || !adminOf(s, shared.assets.get(sc.assetId)!)) return notFound();
      return page(newest(sc.revisions.map((r) => scheduleView(sc, r))), ctx.req, ctx.op);
    },
    listEquipmentPreventiveOccurrences: (ctx) => {
      const sc = schedules.get(ctx.p.scheduleId);
      const s = staffOf(ctx);
      if (!sc || sc.hospitalId !== ctx.hospitalId || !adminOf(s, shared.assets.get(sc.assetId)!)) return notFound();
      return page(newest(sc.occurrences.map((o) => ({ ...o }))), ctx.req, ctx.op);
    },
    /**
     * Manual generation: active revision, `dueDate` in `[startDate, endDate)`
     * on the `intervalDays` step and reached in the hospital zone; the same
     * schedule and date return the same request ([EQ] § Orari parandalues;
     * [API] § Mirëmbajtja). MOCK assumption: `version` is the schedule version.
     */
    generateEquipmentPreventiveOccurrence: (ctx) => {
      const sc = schedules.get(ctx.p.scheduleId);
      if (!sc || sc.hospitalId !== ctx.hospitalId) return notFound();
      if (ctx.b.version !== sc.version) return stale();
      const a = shared.assets.get(sc.assetId)!;
      const rev = sc.revisions[sc.revisions.length - 1];
      if (!adminOf(staffOf(ctx), a)) return forbidden();
      const due = ctx.b.dueDate as string;
      const same = sc.occurrences.find((o) => o.dueDate === due);
      if (same) return result('requestId', same.requestId);
      const step = (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${rev.startDate}T00:00:00Z`)) / 86400000;
      const today = hospitalToday(rev.timeZone, now());
      if (!rev.active || due < rev.startDate || due >= rev.endDate || step % rev.intervalDays !== 0 || due > today) return conflict();
      if (F(a).lifecycle === 'RETIRED' || openMaintenance(a.assetId)) return conflict();
      const m = createMaintenance(ctx.hospitalId, a, rev.departmentId, 'PREVENTIVE', null);
      sc.occurrences.push({ requestId: m.requestId, occurrenceId: id('equipment', '2d'), revisionId: rev.revisionId, dueDate: due, createdAt: m.createdAt });
      return result('requestId', m.requestId);
    },
  };

  core.register(EQ_PREFIX, handlers);

  return {
    /** The canonical facts of an asset (test assertions only). */
    facts: (assetId: string) => F(shared.assets.get(assetId)!),
    eligible: (assetId: string) => eligible(shared.assets.get(assetId)!),
    maintenance: (requestId: string) => maintenance.get(requestId)!,
    events: (assetId: string) => events.get(assetId) ?? [],
    /**
     * P16.08-C (additive): another area module seeds a commissioned (released,
     * SERVICEABLE) canonical asset with ITS OWN fixed identifiers and the fixed
     * seed instant — the Laboratory analyzers. Draws nothing from the core
     * sequence or clock; `n` names the release (`ba<n>`, outside 001/004/9xx).
     */
    seedCommissioned(assetId: string, categoryId: string, code: string, name: string, steward: string, n: string, location: { readonly locationId: string; readonly roomId: string; readonly departmentId: string } | null = null) {
      // P16.08-D (additive, optional): a fixed location of the asset (Radiology needs its modality located in the scheduled room).
      const at = location ? { location: { locationId: location.locationId, buildingId: null, floorId: null, roomId: location.roomId, departmentId: location.departmentId, wardId: null, assignedAt: SEEDED_AT } } : {};
      seedAsset(assetId, categoryId, code, name, steward, { ...commissioned(categoryId, n), ...at });
    },
    /**
     * P16.08-D (additive): another area module configures an ACTIVE category
     * with its own fixed identifiers (revision `cf<n>`) — Radiology's
     * RADIOLOGY_EQUIPMENT category, seeded lazily by the Radiology scenarios
     * only, so the Equipment scenarios still see the category absent.
     */
    seedCategory(hospitalId: string, categoryId: string, code: CategoryCode, label: string, n: string) {
      if (!categories.has(categoryId)) seedCategory(hospitalId, categoryId, code, label, true, n);
    },
    /** P16.08-D (additive): whether the hospital's equipment catalog has an active category of `code` (Radiology's publish rule). */
    hasCategory: (hospitalId: string, code: string): boolean => categoryFor(hospitalId, code)?.active === true,
    /** P16.08-D (additive): the canonical capabilities of a category code (Radiology's category–capability pair rule). */
    categoryCapabilities: (code: string): readonly string[] => [...(CAPABILITIES[code as CategoryCode] ?? [])],
    /** P16.08-D (additive): the location room of an asset's canonical facts (Radiology's eligibility read). */
    roomOf: (assetId: string): string | null => F(shared.assets.get(assetId)!).location?.roomId ?? null,
    /** P16.08-C (additive): the capabilities of an asset's canonical category (Laboratory's eligibility read). */
    capabilities: (assetId: string): readonly string[] => [...CAPABILITIES[categories.get(F(shared.assets.get(assetId)!).categoryId)!.code]],
    /** `n` extra synthetic GENERAL assets of department A (pagination scenarios). */
    bulk(n: number) {
      for (let i = 0; i < n; i += 1) seedAsset(E(`ab${String(1000 + i)}`), EQ.catGeneral, `BULK-${String(i).padStart(4, '0')}`, `Synthetic bulk ${i}`, EQ.deptA);
    },
  };
}
