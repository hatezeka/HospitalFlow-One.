/**
 * P16.08-B scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned P15 contract), the REAL runtime validators and
 * the REAL equipment API (`createEquipmentApi`), against the labelled MOCK
 * services backend (`src/test-utils/services-backend/`): the 39 Equipment and
 * Maintenance operations with the narrative lifecycle preconditions, sharing
 * the ONE canonical asset registry and reservation table with Internal
 * Transport.
 *
 *   A  registered ≠ serviceable; inspection ≠ release; the inspector never
 *      authorizes the return to service; inspection outcomes
 *   B  reservation ≠ availability ≠ use; only the holder releases
 *   C  restricted equipment is never usable; a restriction of equipment IN
 *      USE by Transport records attentionRequired; Transport reads the
 *      canonical eligibility; a defect from a transport coordinator
 *   D  work completion ≠ verified repair ≠ authorized restoration
 *   E  rejection raises the attempt and the safety generation
 *   F  a new checklist revision invalidates earlier releases
 *   G  category configuration
 *   H  custody: steward, location, activation, retirement
 *   I  preventive schedules and occurrences (idempotent by date)
 *   J  interval plans (P02.10.05): confirm, start in window, missed, cancel
 *   K  assignment, explicit replacement, decline, priority, cancellation
 *   R  idempotent replay and key conflict; expected-version conflict
 *      (server, and local before sending); unknown outcome reconciled
 *   L  403 for every missing code of every operation; client presentation
 *      agrees with server authorization; perspectives
 *   M  pagination beyond 100 rows; cursor binding
 *   Z  every one of the 39 operations answered 2xx at least once
 *
 * Synthetic actors and identifiers (`5e720000-`). No real backend,
 * PostgreSQL concurrency, production authorization or clinical use is
 * claimed.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import {
  allItems,
  assetStep,
  createCorrective,
  driveMaintenance,
  eqKey,
  equipmentApiAs,
  ok,
  readAsset,
  readMaintenance,
  reportDefect,
  requestStep,
} from '@/test-utils/equipment-flow';
import { createServicesBackend, EQ, EQ_ACTORS, EQ_CODES, IT, IT_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createRequest, drive, temporaryDraft, transportApiAs } from '@/test-utils/transport-flow';

import { ApiPageError } from '../care/api-helpers';
import { canOp, missingCodes } from '../ops/ops-access';
import { canOpenEquipmentHome, equipmentPerspectives, reservationPurposes } from './equipment-access';
import { registerBody, type EquipmentAction, type RegisterDraft } from './equipment-api';
import { EQUIPMENT_OPERATION_IDS, EQUIPMENT_OPERATIONS, type Asset, type AssetHistoryKind, type MaintenanceRequest } from './equipment-contracts';
import { assetCommands, isUsable, maintenanceCommands, releaseOffered, restoreOffered, usability } from './equipment-presentation';

const { hospitalAdmin: HOSP, deptAdminA: ADMIN_A, deptAdminB: ADMIN_B, techA1: TECH_A1, techA2: TECH_A2, techA3: TECH_A3, techB1: TECH_B1, reporterA: REPORTER, transportCoordinator: T_COORD, h2Admin: H2 } = EQ_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: ServiceActor, h: string = EQ.h1) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: ServicesBackend) => b.calls.filter((c) => c.method !== 'GET');
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
const api = (b: ServicesBackend, actor: ServiceActor) => equipmentApiAs(b, actor);
/** Raw typed-client call (server enforcement without the app's re-read). */
function raw(backend: ServicesBackend, actor: ServiceActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = EQ.h1) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : eqKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor = ADMIN_A): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  return b;
}
/** Sends one asset action as `actor`, built from a fresh read as `reader`; returns the raw result. */
async function attemptAsset(b: ServicesBackend, actor: ServiceActor, assetId: string, build: (a: Asset) => EquipmentAction, reader: ServiceActor = actor) {
  const a = await readAsset(b, assetId, reader);
  return api(b, actor).send(build(a), eqKey());
}
/** Sends one maintenance action as `actor`, built from a fresh read as `reader`; returns the raw result. */
async function attemptRequest(b: ServicesBackend, actor: ServiceActor, requestId: string, build: (m: MaintenanceRequest) => EquipmentAction, reader: ServiceActor = actor) {
  const m = await readMaintenance(b, requestId, reader);
  return api(b, actor).send(build(m), eqKey());
}
const reservations = async (b: ServicesBackend, actor: ServiceActor, assetId: string) => (await collectAllPages(api(b, actor).reservationsPage(assetId), { getKey: (r) => r.reservationId, signal: signal() })).items;
const history = async <K extends AssetHistoryKind>(b: ServicesBackend, actor: ServiceActor, assetId: string, kind: K) =>
  (await collectAllPages(api(b, actor).historyPage(kind)(assetId), { getKey: (e) => JSON.stringify(e), signal: signal() })).items;
const works = async (b: ServicesBackend, requestId: string, actor: ServiceActor = ADMIN_A) => (await collectAllPages(api(b, actor).maintenanceHistoryPage('work')(requestId), { getKey: (e) => e.workId, signal: signal() })).items;
const verifications = async (b: ServicesBackend, requestId: string, actor: ServiceActor = ADMIN_A) =>
  (await collectAllPages(api(b, actor).maintenanceHistoryPage('verification')(requestId), { getKey: (e) => e.submissionId, signal: signal() })).items;

const reserve = (purpose: 'OPERATIONS' | 'INSPECTION') => (a: Asset): EquipmentAction => ({ kind: 'reserve', assetId: a.assetId, version: a.version, purpose });
const release = (reservationId: string) => (a: Asset): EquipmentAction => ({ kind: 'release', assetId: a.assetId, version: a.version, reservationId });
const restore = (inspectionId: string) => (a: Asset): EquipmentAction => ({ kind: 'restoreService', assetId: a.assetId, version: a.version, inspectionId });
const inspect =
  (reservationId: string, results: Record<string, 'PASS' | 'FAILED' | 'NOT_TESTED' | 'NOT_APPLICABLE'> = allItems('PASS'), revisionId?: string) =>
  (a: Asset): EquipmentAction => ({ kind: 'recordInspection', assetId: a.assetId, version: a.version, reservationId, revisionId: revisionId ?? a.checklistRevisionId!, results });
const inspectionRequest = (a: Asset): EquipmentAction => ({ kind: 'createMaintenance', assetId: a.assetId, version: a.version, departmentId: a.stewardDepartmentId!, maintenanceKind: 'INSPECTION', defectId: null });

afterEach(() => {
  for (const b of backends) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

const DRAFT: RegisterDraft = { categoryId: EQ.catGeneral, assetCode: 'GEN-100', displayName: 'Synthetic pump 100', manufacturer: 'Synthetic maker', model: 'SM-1', serialNumber: 'SYN-0001', stewardDepartmentId: EQ.deptA };

// ---------------------------------------------------------------- A

describe('A — registered ≠ serviceable; inspection ≠ release', () => {
  it('a registered asset is ACTIVE / UNKNOWN and not usable; a passed inspection does not release it; an authorized restoration does', async () => {
    const b = setup();
    const admin = api(b, ADMIN_A);
    const assetId = ok(await admin.send({ kind: 'register', draft: DRAFT }, eqKey()), 'register').id;
    const a = await readAsset(b, assetId);
    expect(a).toMatchObject({ lifecycle: 'ACTIVE', technicalCondition: 'UNKNOWN', eligible: false, available: false, reserved: false, version: 0, stewardDepartmentId: EQ.deptA, capabilities: ['GENERAL_USE'], manufacturer: 'Synthetic maker', retiredAt: null });
    expect(isUsable(a)).toBe(false);
    expect(usability(a)).toBe('notUsable');
    // Unique code; unique (manufacturer, model, serial).
    expect(code(await admin.send({ kind: 'register', draft: { ...DRAFT, serialNumber: 'SYN-0002' } }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await admin.send({ kind: 'register', draft: { ...DRAFT, assetCode: 'GEN-101' } }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // A department administrator registers only for its own department; an inactive category takes no asset.
    expect(code(await admin.send({ kind: 'register', draft: { ...DRAFT, assetCode: 'GEN-102', serialNumber: null, stewardDepartmentId: EQ.deptB } }, eqKey()))).toBe('PERMISSION_DENIED');
    expect(code(await api(b, HOSP).send({ kind: 'register', draft: { ...DRAFT, categoryId: EQ.catEmergency, assetCode: 'EM-001', serialNumber: null } }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // Not available: no OPERATIONS reservation.
    expect(code(await attemptAsset(b, ADMIN_A, assetId, reserve('OPERATIONS')))).toBe('BUSINESS_STATE_CONFLICT');
    // Commissioning: an INSPECTION hold of a steward-department technician.
    const hold = await assetStep(b, TECH_A1, assetId, reserve('INSPECTION'));
    expect(await readAsset(b, assetId)).toMatchObject({ reserved: true, available: false, eligible: false });
    const inspectionId = await assetStep(b, TECH_A1, assetId, inspect(hold));
    // A passed inspection is NOT a release.
    expect(await readAsset(b, assetId)).toMatchObject({ technicalCondition: 'UNKNOWN', eligible: false });
    // No restoration while the inspection hold is open.
    expect(code(await attemptAsset(b, ADMIN_A, assetId, restore(inspectionId)))).toBe('BUSINESS_STATE_CONFLICT');
    await assetStep(b, TECH_A1, assetId, release(hold));
    // The technician holds no restoration code: the server refuses.
    expect(code(await attemptAsset(b, TECH_A1, assetId, restore(inspectionId)))).toBe('PERMISSION_DENIED');
    expect(restoreOffered(perms(TECH_A1), await readAsset(b, assetId))).toBe(false);
    expect(restoreOffered(perms(ADMIN_A), await readAsset(b, assetId))).toBe(true);
    await assetStep(b, ADMIN_A, assetId, restore(inspectionId));
    const released = await readAsset(b, assetId);
    expect(released).toMatchObject({ technicalCondition: 'SERVICEABLE', eligible: true, available: true, reserved: false });
    expect(usability(released)).toBe('available');
    expect(restoreOffered(perms(ADMIN_A), released)).toBe(false);
    // Nothing left to restore.
    expect(code(await attemptAsset(b, ADMIN_A, assetId, restore(inspectionId)))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await history(b, ADMIN_A, assetId, 'event')).map((e) => e.eventType)).toEqual([
      'equipment.service.restored',
      'equipment.reservation.released',
      'equipment.inspection.recorded',
      'equipment.reservation.created',
      'equipment.asset.registered',
    ]);
  });

  it('the inspector never authorizes the return to service of the asset they inspected', async () => {
    const b = setup();
    const both: ServiceActor = { name: 'eq-inspecting-admin', codes: { [EQ.h1]: [...EQ_CODES.departmentAdmin, 'equipment.inspection.record'] }, staffId: EQ.techA1 };
    const hold = await assetStep(b, both, EQ.newAsset, reserve('INSPECTION'));
    const inspectionId = await assetStep(b, both, EQ.newAsset, inspect(hold));
    await assetStep(b, both, EQ.newAsset, release(hold));
    expect(code(await attemptAsset(b, both, EQ.newAsset, restore(inspectionId)))).toBe('PERMISSION_DENIED');
    await assetStep(b, ADMIN_A, EQ.newAsset, restore(inspectionId));
    expect(await readAsset(b, EQ.newAsset)).toMatchObject({ technicalCondition: 'SERVICEABLE', eligible: true });
  });

  it('inspection outcomes: omitted items are NOT_TESTED; a FAILED or mandatory NOT_TESTED item fails; unknown items are invalid; only the current revision and the latest positive inspection count', async () => {
    const b = setup();
    const hold = await assetStep(b, TECH_A1, EQ.newAsset, reserve('INSPECTION'));
    expect(code(await attemptAsset(b, TECH_A1, EQ.newAsset, inspect(hold, { NOT_ON_THE_LIST: 'PASS' })))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await attemptAsset(b, TECH_A1, EQ.newAsset, inspect(hold, allItems('PASS'), EQ.catWheelchair)))).toBe('BUSINESS_STATE_CONFLICT');
    // Another technician does not hold this reservation.
    expect(code(await attemptAsset(b, TECH_A2, EQ.newAsset, inspect(hold)))).toBe('PERMISSION_DENIED');
    const optionalOmitted = await assetStep(b, TECH_A1, EQ.newAsset, inspect(hold, { FRAME_INTACT: 'PASS', SAFETY_CHECK: 'PASS' }));
    const mandatoryOmitted = await assetStep(b, TECH_A1, EQ.newAsset, inspect(hold, { FRAME_INTACT: 'PASS', SURFACE_CLEAN: 'PASS' }));
    const failed = await assetStep(b, TECH_A1, EQ.newAsset, inspect(hold, { ...allItems('PASS'), SURFACE_CLEAN: 'FAILED' }));
    const list = await history(b, TECH_A1, EQ.newAsset, 'inspection');
    expect(list.map((x) => [x.inspectionId, x.passed])).toEqual([
      [failed, false],
      [mandatoryOmitted, false],
      [optionalOmitted, true],
    ]);
    expect(list[2].items.find((x) => x.code === 'SURFACE_CLEAN')).toMatchObject({ outcome: 'NOT_TESTED', mandatory: false });
    expect(list[1].items.find((x) => x.code === 'SAFETY_CHECK')).toMatchObject({ outcome: 'NOT_TESTED', mandatory: true });
    await assetStep(b, TECH_A1, EQ.newAsset, release(hold));
    // Neither an earlier positive inspection nor a failed latest one releases the asset.
    expect(code(await attemptAsset(b, ADMIN_A, EQ.newAsset, restore(optionalOmitted)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, ADMIN_A, EQ.newAsset, restore(failed)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(await readAsset(b, EQ.newAsset)).toMatchObject({ technicalCondition: 'UNKNOWN', eligible: false });
  });
});

// ---------------------------------------------------------------- B

describe('B — reservation ≠ availability ≠ use', () => {
  it('an OPERATIONS hold makes an eligible asset reserved and unavailable (not in use); only the holder releases it', async () => {
    const b = setup();
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ eligible: true, reserved: false, available: true });
    const r1 = await assetStep(b, ADMIN_A, EQ.monitor1, reserve('OPERATIONS'));
    const held = await readAsset(b, EQ.monitor1);
    expect(held).toMatchObject({ eligible: true, reserved: true, available: false, technicalCondition: 'SERVICEABLE' });
    expect(usability(held)).toBe('reserved');
    const mine = await reservations(b, ADMIN_A, EQ.monitor1);
    expect(mine).toEqual([expect.objectContaining({ reservationId: r1, purpose: 'OPERATIONS', phase: 'IMMEDIATE_HELD', heldByCaller: true, startedAt: null, releasedAt: null })]);
    const theirs = await reservations(b, HOSP, EQ.monitor1);
    expect(theirs[0].heldByCaller).toBe(false);
    expect(releaseOffered(perms(ADMIN_A), mine[0])).toBe(true);
    expect(releaseOffered(perms(HOSP), theirs[0])).toBe(false);
    // A second hold of any purpose is refused while one is unfinished.
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, reserve('OPERATIONS')))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, TECH_A1, EQ.monitor1, reserve('INSPECTION')))).toBe('BUSINESS_STATE_CONFLICT');
    // Only the original holder releases.
    expect(code(await attemptAsset(b, HOSP, EQ.monitor1, release(r1)))).toBe('PERMISSION_DENIED');
    await assetStep(b, ADMIN_A, EQ.monitor1, release(r1));
    expect((await reservations(b, ADMIN_A, EQ.monitor1))[0]).toMatchObject({ phase: 'RELEASED', releasedAt: expect.any(String) });
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ reserved: false, available: true });
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, release(r1)))).toBe('BUSINESS_STATE_CONFLICT');
    // A technician reserves only for inspection; an administrator only for operations (narrative purpose split).
    expect(reservationPurposes(perms(ADMIN_A))).toEqual(['OPERATIONS']);
    expect(reservationPurposes(perms(TECH_A1))).toEqual(['INSPECTION']);
    expect(code(await attemptAsset(b, TECH_A1, EQ.monitor1, reserve('OPERATIONS')))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- C

describe('C — restricted equipment is never usable; one canonical registry with Internal Transport', () => {
  it('restricting a wheelchair IN USE by a transport records attentionRequired, keeps the hold for Transport to resolve, and Transport sees it unavailable', async () => {
    const b = setup();
    const transportId = await createRequest(b, temporaryDraft());
    await drive(b, transportId, 'PICKUP_CONFIRMED');
    const rows = await reservations(b, HOSP, EQ.wheel1);
    expect(rows).toEqual([expect.objectContaining({ purpose: 'TRANSPORT', phase: 'ACTIVE', heldByCaller: false, startedAt: expect.any(String) })]);
    expect(await readAsset(b, EQ.wheel1, HOSP)).toMatchObject({ eligible: true, reserved: true, available: false, stewardDepartmentId: null, transportReference: 'WC-001', assetCode: 'WC-001', category: 'WHEELCHAIR' });
    // A department administrator has no scope over an unstewarded transport reference.
    expect(code(await api(b, ADMIN_A).asset(EQ.wheel1))).toBe('RESOURCE_NOT_FOUND');
    await assetStep(b, HOSP, EQ.wheel1, (a) => ({ kind: 'restrict', assetId: a.assetId, version: a.version, reason: 'SAFETY_CONCERN' }));
    const after = await readAsset(b, EQ.wheel1, HOSP);
    expect(after).toMatchObject({ technicalCondition: 'OUT_OF_SERVICE', eligible: false, reserved: true, available: false });
    expect(isUsable(after)).toBe(false);
    expect(usability(after)).toBe('notUsable');
    const events = await history(b, HOSP, EQ.wheel1, 'event');
    expect(events.slice(0, 2)).toEqual([
      expect.objectContaining({ eventType: 'equipment.transport.attention_required', resourceId: rows[0].reservationId, facts: { reservationState: 'IN_USE', attentionRequired: true } }),
      expect.objectContaining({ eventType: 'equipment.asset.restricted', facts: { reason: 'SAFETY_CONCERN', reservationState: 'IN_USE', attentionRequired: true } }),
    ]);
    // The hold is kept; Equipment never releases the Transport row.
    expect((await reservations(b, HOSP, EQ.wheel1))[0]).toMatchObject({ phase: 'ACTIVE', releasedAt: null });
    expect(code(await attemptAsset(b, HOSP, EQ.wheel1, release(rows[0].reservationId)))).toBe('BUSINESS_STATE_CONFLICT');
    // Transport reads the canonical eligibility.
    const list = (await collectAllPages(transportApiAs(b, IT_ACTORS.coordA).equipmentPage, { getKey: (e) => e.equipmentId, signal: signal() })).items;
    expect(list.find((e) => e.equipmentId === IT.wheel1)).toMatchObject({ operationallyAvailable: false, reserved: true });
    // No override: no new hold, no command that makes it usable without inspection and restoration.
    expect(code(await attemptAsset(b, HOSP, EQ.wheel1, reserve('OPERATIONS')))).toBe('BUSINESS_STATE_CONFLICT');
    expect(assetCommands(perms(HOSP), after)).not.toContain('activate');
  });

  it('a restriction without another domain in use records no attention; restriction applies regardless of the current condition', async () => {
    const b = setup();
    await assetStep(b, ADMIN_A, EQ.monitor1, (a) => ({ kind: 'restrict', assetId: a.assetId, version: a.version, reason: 'INSPECTION_REQUIRED' }));
    const [restricted] = await history(b, ADMIN_A, EQ.monitor1, 'event');
    expect(restricted).toMatchObject({ eventType: 'equipment.asset.restricted', facts: { reason: 'INSPECTION_REQUIRED', reservationState: 'NONE', attentionRequired: false } });
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ technicalCondition: 'OUT_OF_SERVICE', eligible: false });
    // Another department's administrator cannot restrict it.
    expect(code(await attemptAsset(b, ADMIN_B, EQ.monitor1, (a) => ({ kind: 'restrict', assetId: a.assetId, version: a.version, reason: 'SAFETY_CONCERN' }), ADMIN_A))).toBe('PERMISSION_DENIED');
  });

  it('a transport coordinator reports a defect of an unstewarded transport reference; Transport can no longer reserve it; scope is enforced for stewarded assets', async () => {
    const b = setup();
    const defectId = await reportDefect(b, EQ.wheel2, T_COORD, HOSP);
    expect(await readAsset(b, EQ.wheel2, HOSP)).toMatchObject({ technicalCondition: 'DEFECT_REPORTED', eligible: false });
    expect(await history(b, HOSP, EQ.wheel2, 'defect')).toEqual([expect.objectContaining({ defectId, severity: 'OBSERVED', resolvedAt: null })]);
    const list = (await collectAllPages(transportApiAs(b, IT_ACTORS.coordA).equipmentPage, { getKey: (e) => e.equipmentId, signal: signal() })).items;
    expect(list.find((e) => e.equipmentId === IT.wheel2)).toMatchObject({ operationallyAvailable: false });
    const transportId = await createRequest(b, temporaryDraft());
    const t = transportApiAs(b, IT_ACTORS.coordA);
    const r = ok(await t.request(transportId));
    expect(code(await t.send({ kind: 'reserveEquipment', requestId: transportId, version: r.version, equipmentId: IT.wheel2 }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // Department-stewarded asset: the transport coordinator is out of scope; the department's reporter is in scope.
    expect(code(await attemptAsset(b, T_COORD, EQ.monitor1, (a) => ({ kind: 'reportDefect', assetId: a.assetId, version: a.version, severity: 'URGENT', description: 'Synthetic' }), ADMIN_A))).toBe('PERMISSION_DENIED');
    await reportDefect(b, EQ.monitor1, REPORTER, ADMIN_A);
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ technicalCondition: 'DEFECT_REPORTED', eligible: false });
  });
});

// ---------------------------------------------------------------- D

describe('D — work completion ≠ verified repair ≠ authorized restoration', () => {
  it('corrective maintenance: verification by another technician, completion releases the hold, restoration is a separate authorized act', async () => {
    const b = setup();
    const req = await createCorrective(b, EQ.analyzer1, EQ.defect1);
    expect(await readMaintenance(b, req)).toMatchObject({ kind: 'CORRECTIVE', taskStatus: 'PENDING', requestStatus: 'OPEN', priority: 'NORMAL', defectId: EQ.defect1, attempt: 1, assignmentId: null, departmentId: EQ.deptA, version: 0 });
    // One open work per asset.
    expect(code(await attemptAsset(b, ADMIN_A, EQ.analyzer1, inspectionRequest))).toBe('BUSINESS_STATE_CONFLICT');
    await driveMaintenance(b, req, 'IN_PROGRESS');
    expect(await readAsset(b, EQ.analyzer1)).toMatchObject({ technicalCondition: 'UNDER_MAINTENANCE', reserved: true, eligible: false });
    const hold = (await readMaintenance(b, req, TECH_A1)).reservationId!;
    expect(await reservations(b, TECH_A1, EQ.analyzer1)).toEqual([expect.objectContaining({ reservationId: hold, purpose: 'MAINTENANCE', phase: 'ACTIVE', heldByCaller: true })]);
    // Submission needs the inspection of the hold and work of this attempt.
    expect(code(await attemptRequest(b, TECH_A1, req, (m) => ({ kind: 'submit', requestId: req, version: m.version, inspectionId: EQ.defect1 })))).toBe('BUSINESS_STATE_CONFLICT');
    const inspectionId = await assetStep(b, TECH_A1, EQ.analyzer1, inspect(hold));
    expect(code(await attemptRequest(b, TECH_A1, req, (m) => ({ kind: 'submit', requestId: req, version: m.version, inspectionId })))).toBe('BUSINESS_STATE_CONFLICT');
    await requestStep(b, TECH_A1, req, (m) => ({ kind: 'recordWork', requestId: req, version: m.version, description: 'Synthetic part replaced' }));
    const submissionId = await requestStep(b, TECH_A1, req, (m) => ({ kind: 'submit', requestId: req, version: m.version, inspectionId }));
    expect(await readAsset(b, EQ.analyzer1)).toMatchObject({ technicalCondition: 'PENDING_VERIFICATION', eligible: false });
    // Completion is not offered nor accepted before verification.
    expect(maintenanceCommands(perms(ADMIN_A), await readMaintenance(b, req))).not.toContain('complete');
    expect(code(await attemptRequest(b, ADMIN_A, req, (m) => ({ kind: 'finish', requestId: req, version: m.version, cancel: false })))).toBe('BUSINESS_STATE_CONFLICT');
    // The submitter (and inspector) never verifies; nor a technician of another department.
    expect(maintenanceCommands(perms(TECH_A1), await readMaintenance(b, req, TECH_A1))).not.toContain('verify');
    expect(code(await attemptRequest(b, TECH_A1, req, (m) => ({ kind: 'verify', requestId: req, version: m.version, submissionId, decision: 'APPROVE', reason: null })))).toBe('PERMISSION_DENIED');
    expect(code(await attemptRequest(b, TECH_B1, req, (m) => ({ kind: 'verify', requestId: req, version: m.version, submissionId, decision: 'APPROVE', reason: null }), ADMIN_A))).toBe('PERMISSION_DENIED');
    expect(maintenanceCommands(perms(TECH_A2), await readMaintenance(b, req, TECH_A2))).toContain('verify');
    await requestStep(b, TECH_A2, req, (m) => ({ kind: 'verify', requestId: req, version: m.version, submissionId, decision: 'APPROVE', reason: null }));
    // Verified repair ≠ usable.
    const verified = await readAsset(b, EQ.analyzer1);
    expect(verified).toMatchObject({ technicalCondition: 'VERIFIED', eligible: false, reserved: true });
    expect(isUsable(verified)).toBe(false);
    expect((await history(b, ADMIN_A, EQ.analyzer1, 'defect')).find((d) => d.defectId === EQ.defect1)!.resolvedAt).toEqual(expect.any(String));
    // Restoration needs the work completed (hold released) first.
    expect(code(await attemptAsset(b, ADMIN_A, EQ.analyzer1, restore(inspectionId)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(maintenanceCommands(perms(ADMIN_A), await readMaintenance(b, req))).toContain('complete');
    await requestStep(b, ADMIN_A, req, (m) => ({ kind: 'finish', requestId: req, version: m.version, cancel: false }));
    expect(await readMaintenance(b, req)).toMatchObject({ taskStatus: 'COMPLETED', requestStatus: 'COMPLETED', assignmentStatus: 'FINISHED', closedAt: expect.any(String) });
    // Completed work ≠ restored service.
    const completed = await readAsset(b, EQ.analyzer1);
    expect(completed).toMatchObject({ technicalCondition: 'VERIFIED', eligible: false, reserved: false, available: false });
    expect((await reservations(b, ADMIN_A, EQ.analyzer1))[0]).toMatchObject({ reservationId: hold, phase: 'COMPLETED' });
    await assetStep(b, ADMIN_A, EQ.analyzer1, restore(inspectionId));
    expect(await readAsset(b, EQ.analyzer1)).toMatchObject({ technicalCondition: 'SERVICEABLE', eligible: true, available: true });
    expect(await works(b, req)).toEqual([expect.objectContaining({ attempt: 1, description: 'Synthetic part replaced' })]);
    expect(await verifications(b, req)).toEqual([expect.objectContaining({ submissionId, inspectionId, attempt: 1, status: 'APPROVED', rejectionReason: null, decidedAt: expect.any(String) })]);
    // Closed: no further command.
    expect(maintenanceCommands(perms(ADMIN_A), await readMaintenance(b, req))).toEqual([]);
    expect(code(await attemptRequest(b, ADMIN_A, req, (m) => ({ kind: 'setPriority', requestId: req, version: m.version, priority: 'HIGH' })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- E

describe('E — rejection raises the attempt and the safety generation', () => {
  it('a failed inspection cannot be approved; REJECT keeps the reason, opens a new attempt and stales the earlier evidence', async () => {
    const b = setup();
    const req = await assetStep(b, ADMIN_A, EQ.newAsset, inspectionRequest);
    await driveMaintenance(b, req, 'PENDING_VERIFICATION', undefined, 'FAILED');
    const first = await readMaintenance(b, req);
    expect(code(await attemptRequest(b, TECH_A2, req, (m) => ({ kind: 'verify', requestId: req, version: m.version, submissionId: m.submissionId!, decision: 'APPROVE', reason: null })))).toBe('BUSINESS_STATE_CONFLICT');
    const generation = b.equipment.facts(EQ.newAsset).generation;
    await requestStep(b, TECH_A2, req, (m) => ({ kind: 'verify', requestId: req, version: m.version, submissionId: m.submissionId!, decision: 'REJECT', reason: 'FAILED_INSPECTION' }));
    expect(await readMaintenance(b, req)).toMatchObject({ taskStatus: 'IN_PROGRESS', attempt: 2, inspectionId: null });
    expect(b.equipment.facts(EQ.newAsset).generation).toBe(generation + 1);
    expect(await readAsset(b, EQ.newAsset)).toMatchObject({ technicalCondition: 'UNDER_MAINTENANCE', reserved: true, eligible: false });
    // New work for attempt 2, but the attempt-1 inspection no longer qualifies.
    await requestStep(b, TECH_A1, req, (m) => ({ kind: 'recordWork', requestId: req, version: m.version, description: 'Synthetic second attempt' }));
    expect(code(await attemptRequest(b, TECH_A1, req, (m) => ({ kind: 'submit', requestId: req, version: m.version, inspectionId: first.inspectionId! })))).toBe('BUSINESS_STATE_CONFLICT');
    const hold = (await readMaintenance(b, req)).reservationId!;
    const second = await assetStep(b, TECH_A1, EQ.newAsset, inspect(hold));
    const submissionId = await requestStep(b, TECH_A1, req, (m) => ({ kind: 'submit', requestId: req, version: m.version, inspectionId: second }));
    await requestStep(b, TECH_A3, req, (m) => ({ kind: 'verify', requestId: req, version: m.version, submissionId, decision: 'APPROVE', reason: null }));
    expect((await verifications(b, req)).map((v) => [v.attempt, v.status, v.rejectionReason])).toEqual([
      [2, 'APPROVED', null],
      [1, 'REJECTED', 'FAILED_INSPECTION'],
    ]);
    expect((await works(b, req)).map((w) => w.attempt)).toEqual([2, 1]);
  });
});

// ---------------------------------------------------------------- F

describe('F — a new checklist revision invalidates earlier releases', () => {
  it('publishing revision 2 makes a SERVICEABLE asset ineligible until an inspection on revision 2 and a new authorized release', async () => {
    const b = setup();
    const hosp = api(b, HOSP);
    const general = ok(await hosp.categories()).find((c) => c.categoryId === EQ.catGeneral)!;
    const before = await readAsset(b, EQ.monitor1);
    const items = [
      { code: 'POWER_TEST', label: 'Power-on self test', mandatory: true },
      { code: 'FRAME_INTACT', label: 'Frame and housing intact', mandatory: true },
    ];
    expect(code(await api(b, ADMIN_A).send({ kind: 'publishChecklist', categoryId: EQ.catGeneral, version: general.version, items }, eqKey()))).toBe('PERMISSION_DENIED');
    expect(code(await hosp.send({ kind: 'publishChecklist', categoryId: EQ.catGeneral, version: general.version, items: [items[0], items[0]] }, eqKey()))).toBe('REQUEST_VALIDATION_FAILED');
    const emergency = ok(await hosp.categories()).find((c) => c.categoryId === EQ.catEmergency)!;
    expect(code(await hosp.send({ kind: 'publishChecklist', categoryId: EQ.catEmergency, version: emergency.version, items }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const revisionId = ok(await hosp.run({ kind: 'publishChecklist', categoryId: EQ.catGeneral, version: general.version, items }, eqKey())).id;
    expect(ok(await hosp.checklist(EQ.catGeneral)).checklist).toEqual({ revisionId, revision: 2, items });
    const after = await readAsset(b, EQ.monitor1);
    expect(after).toMatchObject({ technicalCondition: 'SERVICEABLE', eligible: false, available: false, checklistRevisionId: revisionId });
    expect(after.checklistRevisionId).not.toBe(before.checklistRevisionId);
    expect(isUsable(after)).toBe(false);
    expect(restoreOffered(perms(ADMIN_A), after)).toBe(true);
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, reserve('OPERATIONS')))).toBe('BUSINESS_STATE_CONFLICT');
    // Re-qualification on revision 2 only.
    const hold = await assetStep(b, TECH_A1, EQ.monitor1, reserve('INSPECTION'));
    expect(code(await attemptAsset(b, TECH_A1, EQ.monitor1, inspect(hold, allItems('PASS'), before.checklistRevisionId!)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, TECH_A1, EQ.monitor1, inspect(hold, allItems('PASS'))))).toBe('REQUEST_VALIDATION_FAILED');
    const inspectionId = await assetStep(b, TECH_A1, EQ.monitor1, inspect(hold, allItems('PASS', ['POWER_TEST', 'FRAME_INTACT'])));
    await assetStep(b, TECH_A1, EQ.monitor1, release(hold));
    await assetStep(b, ADMIN_A, EQ.monitor1, restore(inspectionId));
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ technicalCondition: 'SERVICEABLE', eligible: true, available: true });
    // A publish on the version already superseded is refused locally (re-read first; nothing sent).
    b.calls.length = 0;
    expect(code(await hosp.run({ kind: 'publishChecklist', categoryId: EQ.catGeneral, version: general.version, items }, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });
});

// ---------------------------------------------------------------- G

describe('G — category configuration', () => {
  it('the hospital administrator configures a category by code; version 0 names an absent category; an unchanged configuration is a conflict', async () => {
    const b = setup();
    const hosp = api(b, HOSP);
    expect(ok(await hosp.categories()).map((c) => c.code)).not.toContain('RADIOLOGY_EQUIPMENT');
    expect(code(await api(b, ADMIN_A).send({ kind: 'configureCategory', version: 0, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology equipment', active: true }, eqKey()))).toBe('PERMISSION_DENIED');
    const categoryId = ok(await hosp.send({ kind: 'configureCategory', version: 0, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology equipment', active: true }, eqKey())).id;
    expect(ok(await hosp.categories()).find((c) => c.code === 'RADIOLOGY_EQUIPMENT')).toEqual({ categoryId, code: 'RADIOLOGY_EQUIPMENT', label: 'Radiology equipment', active: true, version: 0, revisionId: null });
    expect(ok(await hosp.checklist(categoryId))).toEqual({ categoryId, checklist: null });
    expect(code(await hosp.send({ kind: 'configureCategory', version: 0, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology equipment', active: true }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await hosp.send({ kind: 'configureCategory', version: 3, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology devices', active: false }, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(ok(await hosp.send({ kind: 'configureCategory', version: 0, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology devices', active: false }, eqKey())).id).toBe(categoryId);
    expect(ok(await hosp.categories()).find((c) => c.code === 'RADIOLOGY_EQUIPMENT')).toMatchObject({ label: 'Radiology devices', active: false, version: 1 });
    // An inactive category takes no new asset.
    expect(code(await hosp.send({ kind: 'register', draft: { ...DRAFT, categoryId, assetCode: 'RAD-001', serialNumber: null } }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- H

describe('H — custody: steward, location, activation, retirement', () => {
  it('stewardship is the hospital administrator’s; read scope follows the steward department', async () => {
    const b = setup();
    const toB = (a: Asset): EquipmentAction => ({ kind: 'assignSteward', assetId: a.assetId, version: a.version, departmentId: EQ.deptB });
    expect(code(await attemptAsset(b, ADMIN_A, EQ.newAsset, toB))).toBe('PERMISSION_DENIED');
    await assetStep(b, HOSP, EQ.newAsset, toB);
    expect(code(await api(b, ADMIN_A).asset(EQ.newAsset))).toBe('RESOURCE_NOT_FOUND');
    expect(await readAsset(b, EQ.newAsset, ADMIN_B)).toMatchObject({ stewardDepartmentId: EQ.deptB });
    expect(code(await attemptAsset(b, HOSP, EQ.newAsset, toB))).toBe('BUSINESS_STATE_CONFLICT');
    // Open work blocks a change of steward.
    await assetStep(b, ADMIN_B, EQ.newAsset, inspectionRequest);
    expect(code(await attemptAsset(b, HOSP, EQ.newAsset, (a) => ({ kind: 'assignSteward', assetId: a.assetId, version: a.version, departmentId: EQ.deptA })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('relocation is validated against the topology and the department; closing a location is explicit', async () => {
    const b = setup();
    const move = (location: Record<string, string> | null) => (a: Asset): EquipmentAction => ({ kind: 'relocate', assetId: a.assetId, version: a.version, location });
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, move({ buildingId: EQ.building2, floorId: EQ.floor2, roomId: EQ.room2, departmentId: EQ.deptB })))).toBe('PERMISSION_DENIED');
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, move({ buildingId: EQ.building1, floorId: EQ.floor2 })))).toBe('BUSINESS_STATE_CONFLICT');
    await assetStep(b, ADMIN_A, EQ.monitor1, move({ buildingId: EQ.building1, floorId: EQ.floor1, roomId: EQ.room1, departmentId: EQ.deptA, wardId: EQ.ward1 }));
    expect((await readAsset(b, EQ.monitor1)).location).toMatchObject({ buildingId: EQ.building1, floorId: EQ.floor1, roomId: EQ.room1, departmentId: EQ.deptA, wardId: EQ.ward1, assignedAt: expect.any(String) });
    await assetStep(b, ADMIN_A, EQ.monitor1, move(null));
    expect((await readAsset(b, EQ.monitor1)).location).toBeNull();
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, move(null)))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('activation is explicit; custody changes wait for unfinished reservations; retirement is terminal', async () => {
    const b = setup();
    const active = (on: boolean) => (a: Asset): EquipmentAction => ({ kind: 'setActivation', assetId: a.assetId, version: a.version, active: on });
    const retire = (a: Asset): EquipmentAction => ({ kind: 'retire', assetId: a.assetId, version: a.version });
    await assetStep(b, ADMIN_A, EQ.monitor1, active(false));
    const inactive = await readAsset(b, EQ.monitor1);
    expect(inactive).toMatchObject({ lifecycle: 'INACTIVE', operationalEnabled: false, eligible: false, technicalCondition: 'SERVICEABLE' });
    expect(isUsable(inactive)).toBe(false);
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, active(false)))).toBe('BUSINESS_STATE_CONFLICT');
    await assetStep(b, ADMIN_A, EQ.monitor1, active(true));
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ lifecycle: 'ACTIVE', eligible: true });
    const hold = await assetStep(b, ADMIN_A, EQ.monitor1, reserve('OPERATIONS'));
    expect(assetCommands(perms(ADMIN_A), await readAsset(b, EQ.monitor1))).toEqual(['reportDefect', 'restrict', 'createMaintenance']);
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, retire))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, active(false)))).toBe('BUSINESS_STATE_CONFLICT');
    await assetStep(b, ADMIN_A, EQ.monitor1, release(hold));
    await assetStep(b, ADMIN_A, EQ.monitor1, retire);
    const retired = await readAsset(b, EQ.monitor1);
    expect(retired).toMatchObject({ lifecycle: 'RETIRED', operationalEnabled: false, eligible: false, location: null, retiredAt: expect.any(String) });
    expect(assetCommands(perms(HOSP), retired)).toEqual([]);
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, active(true)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, retire))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, TECH_A1, EQ.monitor1, reserve('INSPECTION')))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, TECH_A1, EQ.monitor1, (a) => ({ kind: 'reportDefect', assetId: a.assetId, version: a.version, severity: 'OBSERVED', description: 'Synthetic' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptAsset(b, ADMIN_A, EQ.monitor1, inspectionRequest))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- I

describe('I — preventive schedules', () => {
  it('a schedule revision carries the hospital zone; manual generation is on the interval, reached in that zone, and idempotent by date', async () => {
    const b = setup();
    const admin = api(b, ADMIN_A);
    const cfg = { kind: 'configureSchedule', assetId: EQ.monitor1, departmentId: EQ.deptA, active: true, startDate: '2027-05-01', endDate: '2027-08-01', intervalDays: 7 } as const;
    expect(code(await admin.schedule(EQ.monitor1))).toBe('RESOURCE_NOT_FOUND');
    // A version claimed for an absent schedule is stale (re-read first; nothing sent).
    b.calls.length = 0;
    expect(code(await admin.run({ ...cfg, version: 1 }, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    expect(code(await admin.send({ ...cfg, version: 0, departmentId: EQ.deptB }, eqKey()))).toBe('PERMISSION_DENIED');
    expect(code(await admin.send({ ...cfg, version: 0, endDate: '2027-05-01' }, eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const scheduleId = ok(await admin.run({ ...cfg, version: 0 }, eqKey())).id;
    const s0 = ok(await admin.schedule(EQ.monitor1));
    expect(s0).toMatchObject({ scheduleId, assetId: EQ.monitor1, version: 0, active: true, startDate: '2027-05-01', endDate: '2027-08-01', intervalDays: 7, timeZone: 'Europe/Berlin', departmentId: EQ.deptA });
    const generate = (dueDate: string, version = 0): EquipmentAction => ({ kind: 'generateOccurrence', assetId: EQ.monitor1, scheduleId, version, dueDate });
    const requestId = ok(await admin.send(generate('2027-05-08'), eqKey())).id;
    expect(ok(await admin.send(generate('2027-05-08'), eqKey())).id).toBe(requestId);
    expect(await readMaintenance(b, requestId)).toMatchObject({ kind: 'PREVENTIVE', defectId: null, taskStatus: 'PENDING', departmentId: EQ.deptA });
    expect(code(await admin.send(generate('2027-05-09'), eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await admin.send(generate('2027-05-15'), eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await admin.send(generate('2027-05-01'), eqKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // A new revision; the old version is stale.
    ok(await admin.run({ ...cfg, version: 0, intervalDays: 14 }, eqKey()));
    const s1 = ok(await admin.schedule(EQ.monitor1));
    expect(s1).toMatchObject({ scheduleId, version: 1, intervalDays: 14 });
    expect(s1.revisionId).not.toBe(s0.revisionId);
    expect((await collectAllPages(admin.scheduleRevisionsPage(scheduleId), { getKey: (r) => r.revisionId, signal: signal() })).items.map((r) => [r.version, r.revisionId])).toEqual([
      [1, s1.revisionId],
      [0, s0.revisionId],
    ]);
    expect((await collectAllPages(admin.occurrencesPage(scheduleId), { getKey: (o) => o.occurrenceId, signal: signal() })).items).toEqual([expect.objectContaining({ requestId, dueDate: '2027-05-08', revisionId: s0.revisionId })]);
    expect(code(await admin.send(generate('2027-05-01', 0), eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    // A technician holds no schedule code.
    expect(code(await api(b, TECH_A1).schedule(EQ.monitor1))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- J

describe('J — interval plans (P02.10.05)', () => {
  it('a confirmed slot is activated by the start inside its window; offsets must match the hospital zone; one unresolved plan per request', async () => {
    const b = setup();
    const req = await createCorrective(b, EQ.analyzer1, EQ.defect1);
    await driveMaintenance(b, req, 'ACCEPTED');
    const plan = (startsAt: string, endsAt: string) => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'plan', requestId: req, version: m.version, startsAt, endsAt });
    const decide = (reservationId: string, decision: 'CONFIRM' | 'CANCEL' | 'MISSED') => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'decidePlan', requestId: req, version: m.version, reservationId, decision });
    const start = (m: MaintenanceRequest): EquipmentAction => ({ kind: 'start', requestId: req, version: m.version });
    // Europe/Berlin is +02:00 in May: another offset is invalid.
    expect(code(await attemptRequest(b, ADMIN_A, req, plan('2027-05-10T10:00:00+05:00', '2027-05-10T12:00:00+05:00')))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await attemptRequest(b, ADMIN_A, req, plan('2027-05-10T06:00:00Z', '2027-05-10T06:30:00Z')))).toBe('BUSINESS_STATE_CONFLICT');
    const planId = await requestStep(b, ADMIN_A, req, plan('2027-05-10T10:00:00+02:00', '2027-05-10T12:00:00+02:00'));
    expect((await reservations(b, ADMIN_A, EQ.analyzer1))[0]).toMatchObject({ reservationId: planId, purpose: 'MAINTENANCE', phase: 'PLANNED', startsAt: '2027-05-10T08:00:00.000Z', endsAt: '2027-05-10T10:00:00.000Z', startedAt: null });
    // Planned ≠ in use: reserved, condition unchanged.
    expect(await readAsset(b, EQ.analyzer1)).toMatchObject({ reserved: true, technicalCondition: 'DEFECT_REPORTED' });
    expect(code(await attemptRequest(b, ADMIN_A, req, plan('2027-05-10T13:00:00Z', '2027-05-10T14:00:00Z')))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptRequest(b, ADMIN_A, req, decide(planId, 'MISSED')))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptRequest(b, TECH_A1, req, start))).toBe('BUSINESS_STATE_CONFLICT');
    await requestStep(b, ADMIN_A, req, decide(planId, 'CONFIRM'));
    expect((await reservations(b, ADMIN_A, EQ.analyzer1))[0]).toMatchObject({ phase: 'CONFIRMED', confirmedAt: expect.any(String) });
    // Before the window.
    expect(code(await attemptRequest(b, TECH_A1, req, start))).toBe('BUSINESS_STATE_CONFLICT');
    b.advance(90 * 60 * 1000);
    expect(await requestStep(b, TECH_A1, req, start)).toBe(planId);
    expect((await reservations(b, ADMIN_A, EQ.analyzer1))[0]).toMatchObject({ phase: 'ACTIVE', startedAt: expect.any(String) });
    expect(await readMaintenance(b, req)).toMatchObject({ taskStatus: 'IN_PROGRESS', reservationId: planId });
    // Started: neither the plan nor the request can be cancelled.
    expect(code(await attemptRequest(b, ADMIN_A, req, decide(planId, 'CANCEL')))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptRequest(b, ADMIN_A, req, (m) => ({ kind: 'finish', requestId: req, version: m.version, cancel: true })))).toBe('BUSINESS_STATE_CONFLICT');
    b.advance(2 * 60 * 60 * 1000);
    expect((await reservations(b, ADMIN_A, EQ.analyzer1))[0]).toMatchObject({ phase: 'OVERRUN' });
  });

  it('a missed slot is recorded MISSED, a cancelled one CANCELLED; cancelling the request before its start cancels its plan; an immediate hold blocks plans', async () => {
    const b = setup();
    const req = await assetStep(b, ADMIN_A, EQ.newAsset, inspectionRequest);
    const plan = (startsAt: string, endsAt: string) => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'plan', requestId: req, version: m.version, startsAt, endsAt });
    const decide = (reservationId: string, decision: 'CONFIRM' | 'CANCEL' | 'MISSED') => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'decidePlan', requestId: req, version: m.version, reservationId, decision });
    const phaseOf = async (id: string) => (await reservations(b, ADMIN_A, EQ.newAsset)).find((r) => r.reservationId === id)!.phase;
    const p1 = await requestStep(b, ADMIN_A, req, plan('2027-05-10T07:30:00Z', '2027-05-10T08:00:00Z'));
    await requestStep(b, ADMIN_A, req, decide(p1, 'CONFIRM'));
    b.advance(2 * 60 * 60 * 1000);
    expect(await phaseOf(p1)).toBe('MISSED_PENDING');
    await requestStep(b, ADMIN_A, req, decide(p1, 'MISSED'));
    expect(await phaseOf(p1)).toBe('MISSED');
    const p2 = await requestStep(b, ADMIN_A, req, plan('2027-05-10T12:00:00Z', '2027-05-10T13:00:00Z'));
    await requestStep(b, ADMIN_A, req, decide(p2, 'CANCEL'));
    expect(await phaseOf(p2)).toBe('CANCELLED');
    const p3 = await requestStep(b, ADMIN_A, req, plan('2027-05-10T14:00:00Z', '2027-05-10T15:00:00Z'));
    await requestStep(b, ADMIN_A, req, (m) => ({ kind: 'finish', requestId: req, version: m.version, cancel: true }));
    expect(await readMaintenance(b, req)).toMatchObject({ taskStatus: 'CANCELLED', requestStatus: 'CANCELLED', closedAt: expect.any(String) });
    expect(await phaseOf(p3)).toBe('CANCELLED');
    expect(await readAsset(b, EQ.newAsset)).toMatchObject({ reserved: false });
    // An immediate hold conflicts with any plan.
    const other = await assetStep(b, ADMIN_A, EQ.monitor1, inspectionRequest);
    await assetStep(b, ADMIN_A, EQ.monitor1, reserve('OPERATIONS'));
    expect(code(await attemptRequest(b, ADMIN_A, other, (m) => ({ kind: 'plan', requestId: other, version: m.version, startsAt: '2027-05-10T16:00:00Z', endsAt: '2027-05-10T17:00:00Z' })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- K

describe('K — assignment, explicit replacement, decline, priority, cancellation', () => {
  it('only a technician of the department is assigned; replacement is explicit; a replaced or other technician cannot answer', async () => {
    const b = setup();
    const req = await assetStep(b, ADMIN_A, EQ.monitor1, inspectionRequest);
    const admin = api(b, ADMIN_A);
    expect((await collectAllPages(admin.workersPage(EQ.deptA), { getKey: (w) => w.staffId, signal: signal() })).items.map((w) => w.staffCode)).toEqual(['MNT-A1', 'MNT-A2', 'MNT-A3']);
    await expect(collectAllPages(admin.workersPage(EQ.deptB), { getKey: (w) => w.staffId, signal: signal() })).rejects.toBeInstanceOf(ApiPageError);
    expect((await collectAllPages(admin.maintenancePage({ assetId: EQ.monitor1, departmentId: null }), { getKey: (m) => m.requestId, signal: signal() })).items.map((m) => m.requestId)).toEqual([req]);
    expect((await collectAllPages(admin.maintenancePage({ assetId: null, departmentId: EQ.deptB }), { getKey: (m) => m.requestId, signal: signal() })).items).toEqual([]);
    const assign = (staffId: string, replaceActive: boolean) => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'assign', requestId: req, version: m.version, staffId, replaceActive });
    expect(code(await attemptRequest(b, ADMIN_A, req, assign(EQ.techB1, false)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptRequest(b, ADMIN_A, req, assign(EQ.techA1, true)))).toBe('BUSINESS_STATE_CONFLICT');
    const x1 = await requestStep(b, ADMIN_A, req, assign(EQ.techA1, false));
    expect(await readMaintenance(b, req, TECH_A1)).toMatchObject({ taskStatus: 'ASSIGNED', assignmentId: x1, assignmentStatus: 'OFFERED', assignedToCaller: true });
    expect(maintenanceCommands(perms(TECH_A1), await readMaintenance(b, req, TECH_A1))).toEqual(['accept', 'decline']);
    expect((await readMaintenance(b, req, TECH_A2)).assignedToCaller).toBe(false);
    expect(code(await attemptRequest(b, ADMIN_A, req, assign(EQ.techA2, false)))).toBe('BUSINESS_STATE_CONFLICT');
    const x2 = await requestStep(b, ADMIN_A, req, assign(EQ.techA2, true));
    const respond = (assignmentId: string, accept: boolean) => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'respond', requestId: req, version: m.version, assignmentId, accept });
    expect(code(await attemptRequest(b, TECH_A1, req, respond(x1, true)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attemptRequest(b, TECH_A3, req, respond(x2, true)))).toBe('PERMISSION_DENIED');
    await requestStep(b, TECH_A2, req, respond(x2, false));
    expect(await readMaintenance(b, req, TECH_A2)).toMatchObject({ taskStatus: 'PENDING', assignmentStatus: 'REJECTED', assignedToCaller: false });
    // Priority.
    const priority = (p: 'LOW' | 'HIGH') => (m: MaintenanceRequest): EquipmentAction => ({ kind: 'setPriority', requestId: req, version: m.version, priority: p });
    expect(code(await attemptRequest(b, TECH_A1, req, priority('HIGH')))).toBe('PERMISSION_DENIED');
    await requestStep(b, ADMIN_A, req, priority('HIGH'));
    expect((await readMaintenance(b, req)).priority).toBe('HIGH');
    expect(code(await attemptRequest(b, ADMIN_A, req, priority('HIGH')))).toBe('BUSINESS_STATE_CONFLICT');
    // Ordinary cancellation before the start; afterwards nothing is accepted.
    await requestStep(b, ADMIN_A, req, (m) => ({ kind: 'finish', requestId: req, version: m.version, cancel: true }));
    expect(await readMaintenance(b, req)).toMatchObject({ taskStatus: 'CANCELLED', requestStatus: 'CANCELLED' });
    expect(code(await attemptRequest(b, ADMIN_A, req, priority('LOW')))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- R

describe('R — idempotency, expected versions, unknown outcome', () => {
  it('the same key and body replays the stored result; the same key with another body is an idempotency conflict', async () => {
    const b = setup();
    const admin = api(b, ADMIN_A);
    const key = eqKey();
    const first = ok(await admin.send({ kind: 'register', draft: DRAFT }, key)).id;
    expect(ok(await admin.send({ kind: 'register', draft: DRAFT }, key)).id).toBe(first);
    const general = await collectAllPages(admin.assetsPage({ category: 'GENERAL_HOSPITAL_EQUIPMENT', departmentId: null, onlyAvailable: false }), { getKey: (a) => a.assetId, signal: signal() });
    expect(general.items.filter((a) => a.assetCode === DRAFT.assetCode)).toHaveLength(1);
    expect(code(await admin.send({ kind: 'register', draft: { ...DRAFT, displayName: 'Synthetic other' } }, key))).toBe('IDEMPOTENCY_CONFLICT');
    b.calls.length = 0;
    expect(code(await raw(b, ADMIN_A, 'registerEquipmentAsset', { body: registerBody(DRAFT), idempotencyKey: 'not-a-uuid' }))).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(posts(b)).toEqual([]);
  });

  it('a stale version is refused by the server (409) and, for consequential acts, locally before sending', async () => {
    const b = setup();
    const a = await readAsset(b, EQ.monitor1);
    await reportDefect(b, EQ.monitor1, TECH_A1);
    const admin = api(b, ADMIN_A);
    const restrict: EquipmentAction = { kind: 'restrict', assetId: EQ.monitor1, version: a.version, reason: 'SAFETY_CONCERN' };
    expect(code(await admin.send(restrict, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    b.calls.length = 0;
    const local = await admin.run(restrict, eqKey());
    expect(code(local)).toBe('EXPECTED_VERSION_CONFLICT');
    expect(local.ok ? true : local.outcomeUnknown).toBe(false);
    expect(posts(b)).toEqual([]);
    // A non-consequential command is sent and refused by the server.
    b.calls.length = 0;
    expect(code(await admin.run({ kind: 'reportDefect', assetId: EQ.monitor1, version: a.version, severity: 'URGENT', description: 'Synthetic' }, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toHaveLength(1);
    // Maintenance commands carry the REQUEST version.
    const req = await assetStep(b, ADMIN_A, EQ.newAsset, inspectionRequest);
    const m = await readMaintenance(b, req);
    await requestStep(b, ADMIN_A, req, (x) => ({ kind: 'setPriority', requestId: req, version: x.version, priority: 'HIGH' }));
    b.calls.length = 0;
    expect(code(await admin.run({ kind: 'finish', requestId: req, version: m.version, cancel: true }, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });

  it('a lost response is an unknown outcome; reading reconciles it; the same key replays without applying twice', async () => {
    const b = setup();
    const a = await readAsset(b, EQ.monitor1);
    const admin = api(b, ADMIN_A);
    const key = eqKey();
    const restrict: EquipmentAction = { kind: 'restrict', assetId: EQ.monitor1, version: a.version, reason: 'SAFETY_CONCERN' };
    b.loseResponse((c) => c.method === 'POST' && c.path.endsWith('/restrictions'));
    const lost = await admin.run(restrict, key);
    expect(lost.ok).toBe(false);
    expect(lost.ok ? false : lost.outcomeUnknown).toBe(true);
    const generation = b.equipment.facts(EQ.monitor1).generation;
    expect(await readAsset(b, EQ.monitor1)).toMatchObject({ technicalCondition: 'OUT_OF_SERVICE', version: a.version + 1 });
    ok(await admin.send(restrict, key), 'replay');
    expect((await readAsset(b, EQ.monitor1)).version).toBe(a.version + 1);
    expect(b.equipment.facts(EQ.monitor1).generation).toBe(generation);
    b.calls.length = 0;
    expect(code(await admin.run(restrict, eqKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });
});

// ---------------------------------------------------------------- L

const ALL_CODES = [...new Set([...EQ_CODES.hospitalAdmin, ...EQ_CODES.technician])];
const X = EQ.defect1;

/** A request-shaped call for every operation (authorization is checked before any business rule). */
function probe(op: OperationId): { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string> } {
  const v = { version: 0 };
  const bodies: Partial<Record<OperationId, unknown>> = {
    registerEquipmentAsset: registerBody({ ...DRAFT, assetCode: 'PROBE-001', serialNumber: null }),
    configureEquipmentCategory: { ...v, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology', active: true },
    publishEquipmentChecklist: { ...v, items: [{ code: 'FRAME_INTACT', label: 'Frame', mandatory: true }] },
    assignEquipmentSteward: { ...v, departmentId: EQ.deptB },
    relocateEquipmentAsset: { ...v, location: null },
    setEquipmentActivation: { ...v, active: false },
    reserveEquipmentAsset: { ...v, purpose: 'OPERATIONS' },
    reportEquipmentDefect: { ...v, severity: 'OBSERVED', description: 'Synthetic' },
    restrictEquipmentAsset: { ...v, reason: 'SAFETY_CONCERN' },
    recordEquipmentInspection: { ...v, reservationId: X, revisionId: X, results: { FRAME_INTACT: 'PASS' } },
    restoreEquipmentService: { ...v, inspectionId: X },
    configureEquipmentPreventiveSchedule: { ...v, departmentId: EQ.deptA, active: true, startDate: '2027-05-01', endDate: '2027-06-01', intervalDays: 7 },
    generateEquipmentPreventiveOccurrence: { ...v, dueDate: '2027-05-08' },
    createEquipmentMaintenanceRequest: { ...v, assetId: EQ.monitor1, departmentId: EQ.deptA, kind: 'INSPECTION' },
    assignEquipmentMaintenanceWorker: { ...v, staffId: EQ.techA1, replaceActive: false },
    respondToEquipmentMaintenanceAssignment: { ...v, accept: true },
    setEquipmentMaintenancePriority: { ...v, priority: 'HIGH' },
    recordEquipmentMaintenanceWork: { ...v, description: 'Synthetic' },
    submitEquipmentMaintenance: { ...v, inspectionId: X },
    verifyEquipmentMaintenance: { ...v, decision: 'APPROVE' },
    finishEquipmentMaintenance: { ...v, cancel: false },
    planEquipmentMaintenance: { ...v, startsAt: '2027-05-10T12:00:00Z', endsAt: '2027-05-10T13:00:00Z' },
    decideEquipmentMaintenancePlan: { ...v, decision: 'CONFIRM' },
  };
  const queries: Partial<Record<OperationId, Record<string, string>>> = { listEquipmentAssetHistory: { kind: 'event' }, listEquipmentMaintenanceHistory: { kind: 'work' } };
  const params: Record<string, string> = { assetId: EQ.monitor1, categoryId: EQ.catGeneral, departmentId: EQ.deptA };
  const m = OPERATIONS[op];
  const pathParams: Record<string, string> = {};
  for (const name of m.pathParams as readonly string[]) pathParams[name] = params[name] ?? X;
  return {
    ...(Object.keys(pathParams).length > 0 ? { pathParams } : {}),
    ...(m.hasRequestBody ? { body: bodies[op] ?? v } : {}),
    ...(queries[op] ? { query: queries[op] } : {}),
  };
}

describe('L — authorization: 403 for every missing code; presentation agrees with the server', () => {
  const cases = EQUIPMENT_OPERATION_IDS.flatMap((op) => {
    const auth = OPERATIONS[op].authorization;
    const reqs = auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { mode: 'ALL' | 'ANY'; codes: readonly string[] }[]) : [];
    return reqs.flatMap((req) => (req.mode === 'ALL' ? req.codes.map((c) => [op, [c]] as const) : [[op, req.codes] as const]));
  });

  it('covers all 39 operations', () => {
    expect(EQUIPMENT_OPERATION_IDS).toHaveLength(39);
    expect(new Set(cases.map(([op]) => op)).size).toBe(39);
  });

  it.each(cases)('%s without %j is refused with 403 and never offered', async (op, missing) => {
    const backend = setup();
    const actor: ServiceActor = { name: `missing-${missing.join('+')}`, codes: { [EQ.h1]: ALL_CODES.filter((c) => !missing.includes(c)) }, staffId: EQ.hospitalAdmin };
    expect(canOp(perms(actor), op)).toBe(false);
    expect(missingCodes(perms(actor), op).length).toBeGreaterThan(0);
    const r = await raw(backend, actor, op, probe(op));
    expect(r.ok ? 200 : r.status).toBe(403);
    expect(code(r)).toBe('PERMISSION_DENIED');
  });

  // A presented operation may still be refused by the server's CONTEXT rules (steward department, holder, accepted
  // technician): presentation decides visibility only. The strict direction is checked: never presented ⇒ always 403.
  it.each(Object.entries(EQ_ACTORS))('every operation the client does not present to %s is refused with 403 by the server', async (_, actor) => {
    const backend = setup(actor);
    backend.setActor(actor);
    for (const op of EQUIPMENT_OPERATION_IDS) {
      const hospitalId = Object.keys(actor.codes)[0];
      const m = OPERATIONS[op];
      const p = probe(op);
      const path = m.path.replace(/\{(\w+)\}/g, (_x, name: string) => p.pathParams![name]);
      const reply = backend.route({ method: m.method, path, query: new URLSearchParams(p.query ?? {}), headers: { 'X-Hospital-Id': hospitalId, ...(m.idempotencyKey ? { 'Idempotency-Key': eqKey() } : {}) }, body: p.body });
      const status = reply === 'network' ? 0 : reply.status;
      if (!canPresentOperation(perms(actor, hospitalId), op)) expect({ op, status }).toEqual({ op, status: 403 });
      else expect({ op, hospitalDenied: reply !== 'network' && JSON.stringify(reply.body).includes('HOSPITAL_ACCESS_DENIED') }).toEqual({ op, hospitalDenied: false });
    }
  });

  it('perspectives follow from codes; another hospital finds nothing of this one', async () => {
    expect(equipmentPerspectives(perms(HOSP))).toEqual([
      'registryReader',
      'catalogManager',
      'registrar',
      'assetManager',
      'defectReporter',
      'safetyManager',
      'serviceAuthority',
      'maintenancePlanner',
      'scheduler',
      'historyReader',
    ]);
    expect(equipmentPerspectives(perms(ADMIN_A))).toEqual(['registryReader', 'registrar', 'assetManager', 'defectReporter', 'safetyManager', 'serviceAuthority', 'maintenancePlanner', 'scheduler', 'historyReader']);
    expect(equipmentPerspectives(perms(TECH_A1))).toEqual(['registryReader', 'defectReporter', 'inspector', 'technician', 'verifier', 'historyReader']);
    expect(equipmentPerspectives(perms(REPORTER))).toEqual(['defectReporter']);
    expect(equipmentPerspectives(perms(EQ_ACTORS.none))).toEqual([]);
    expect(canOpenEquipmentHome(perms(REPORTER))).toBe(true);
    expect(canOpenEquipmentHome(perms(EQ_ACTORS.none))).toBe(false);
    const b = setup();
    const h2 = equipmentApiAs(b, H2, EQ.h2);
    const items = (await collectAllPages(h2.assetsPage({ category: null, departmentId: null, onlyAvailable: false }), { getKey: (a) => a.assetId, signal: signal() })).items.map((a) => a.assetId);
    expect(items).toEqual([EQ.wheelH2]);
    expect(code(await h2.asset(EQ.monitor1))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await equipmentApiAs(b, H2, EQ.h1).asset(EQ.monitor1))).toBe('HOSPITAL_ACCESS_DENIED');
    expect(Object.keys(EQUIPMENT_OPERATIONS)).toHaveLength(39);
  });
});

// ---------------------------------------------------------------- M

describe('M — pagination beyond 100 rows', () => {
  it('collects 232 assets in three pages of at most 100 without truncation; a cursor is bound to its filters', async () => {
    const b = setup();
    b.equipment.bulk(230);
    const admin = api(b, ADMIN_A);
    const filters = { category: 'GENERAL_HOSPITAL_EQUIPMENT', departmentId: EQ.deptA, onlyAvailable: false } as const;
    const all = await collectAllPages(admin.assetsPage(filters), { getKey: (a) => a.assetId, signal: signal(), limit: 100 });
    expect(all.truncated).toBe(false);
    expect(all.pages).toBe(3);
    expect(all.items).toHaveLength(232);
    const codes = all.items.map((a) => a.assetCode);
    expect(codes).toEqual([...codes].sort());
    expect(codes.slice(-2)).toEqual(['GEN-001', 'GEN-002']);
    const first = await admin.assetsPage(filters)({ cursor: null, limit: 100 });
    expect(first.items).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    await expect(admin.assetsPage({ ...filters, onlyAvailable: true })({ cursor: first.nextCursor, limit: 100 })).rejects.toBeInstanceOf(ApiPageError);
    expect(b.served.some((s) => s.op === 'listEquipmentAssets' && s.status === 400)).toBe(true);
    // Only the serviceable, released and free asset is available (the bulk assets are registered, not serviceable).
    expect((await collectAllPages(admin.assetsPage({ ...filters, onlyAvailable: true }), { getKey: (a) => a.assetId, signal: signal() })).items.map((a) => a.assetId)).toEqual([EQ.monitor1]);
  });
});

// ---------------------------------------------------------------- Z

describe('Z — operation coverage', () => {
  it('every one of the 39 Equipment and Maintenance operations answered 2xx at least once in these scenarios', () => {
    const succeeded = new Set(backends.flatMap((b) => b.served.filter((s) => s.status >= 200 && s.status < 300).map((s) => s.op)));
    const missing = EQUIPMENT_OPERATION_IDS.filter((op) => !succeeded.has(op));
    expect(missing).toEqual([]);
  });
});
