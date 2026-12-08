/**
 * P16.08-B units: the Equipment and Maintenance projections fail closed, the
 * perspectives and screens come from operation codes only, the commands
 * follow the server-returned state (the domain boundaries), the API sends
 * the published bodies and re-reads before consequential acts, every label
 * exists in both languages with the same placeholders, and the 39
 * operations are exactly the workspace's and the mapping document's.
 *
 * Synthetic identifiers only (`5e720000-`).
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { workspaceById } from '@/navigation/workspace-catalog';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { EQ, EQ_CODES } from '@/test-utils/services-backend';

import type { HospitalCall } from '../care/api-helpers';
import { canOpenEquipmentHome, canReleasePurpose, equipmentPerspectives, equipmentScreens, EQUIPMENT_PERSPECTIVES, reservationPurposes } from './equipment-access';
import { CONSEQUENTIAL_EQUIPMENT_ACTIONS, createEquipmentApi, registerBody, resultFieldOf, REVALIDATED_EQUIPMENT_ACTIONS, sameEquipmentAction, type EquipmentAction } from './equipment-api';
import {
  ASSIGNMENT_STATUSES,
  CAPABILITIES,
  CATEGORY_CODES,
  CONDITIONS,
  DEFECT_SEVERITIES,
  EQUIPMENT_OPERATION_IDS,
  isLocalDate,
  LIFECYCLES,
  MAINTENANCE_KINDS,
  OUTCOMES,
  PRIORITIES,
  REJECTION_REASONS,
  REQUEST_STATUSES,
  RESERVATION_PHASES,
  RESERVATION_PURPOSES,
  RESERVATION_STATES,
  RESTRICTION_REASONS,
  resultId,
  SUBMISSION_STATUSES,
  TASK_STATUSES,
  toAsset,
  toAssetHistoryEntry,
  toAssetRow,
  toCategoryCatalog,
  toChecklistView,
  toMaintenanceHistoryEntry,
  toMaintenanceRequest,
  toOccurrence,
  toRelocation,
  toReservation,
  toSchedule,
  toWorker,
} from './equipment-contracts';
import {
  assetCommands,
  assignOffered,
  conditionStatus,
  eqRef,
  inspectionHolds,
  isUsable,
  maintenanceCommands,
  phaseStatus,
  planDecisions,
  planOffered,
  releaseOffered,
  replacesAssignment,
  reservePurposes,
  restoreOffered,
  taskStatus,
  usability,
} from './equipment-presentation';

const ROOT = path.join(__dirname, '../../..');
const U = (n: string) => `5e720000-0000-4000-8000-${n.padStart(12, '0')}`;
const AT = '2027-05-10T07:00:00.000Z';
const perms = (...codes: readonly string[]) => parseEffectivePermissions(EQ.h1, { permissions: [...codes] });
const HOSP = perms(...EQ_CODES.hospitalAdmin);
const ADMIN = perms(...EQ_CODES.departmentAdmin);
const TECH = perms(...EQ_CODES.technician);
const REPORTER = perms(...EQ_CODES.reporter);
const NONE = perms();

const ASSET = {
  assetId: U('1'),
  assetCode: 'GEN-001',
  displayName: 'Synthetic monitor',
  categoryId: U('2'),
  category: 'GENERAL_HOSPITAL_EQUIPMENT',
  categoryActive: true,
  lifecycle: 'ACTIVE',
  technicalCondition: 'SERVICEABLE',
  operationalEnabled: true,
  eligible: true,
  reserved: false,
  available: true,
  stewardDepartmentId: U('3'),
  checklistRevisionId: U('4'),
  version: 2,
  transportReference: null,
  capabilities: ['GENERAL_USE'],
  location: { locationId: U('5'), buildingId: U('6'), floorId: null, roomId: null, departmentId: null, wardId: null, assignedAt: AT },
  manufacturer: null,
  model: null,
  serialNumber: null,
  createdAt: AT,
  retiredAt: null,
} as const;
const asset = (over: Partial<Record<keyof typeof ASSET, unknown>> = {}) => toAsset({ ...ASSET, ...over })!;

const REQUEST = {
  requestId: U('11'),
  assetId: U('1'),
  taskId: U('12'),
  departmentId: U('3'),
  defectId: null,
  kind: 'CORRECTIVE',
  taskStatus: 'PENDING',
  requestStatus: 'OPEN',
  priority: 'NORMAL',
  version: 0,
  attempt: 1,
  assignmentId: null,
  assignmentStatus: null,
  assignedToCaller: false,
  reservationId: null,
  inspectionId: null,
  submissionId: null,
  createdAt: AT,
  closedAt: null,
} as const;
const request = (over: Partial<Record<keyof typeof REQUEST, unknown>> = {}) => toMaintenanceRequest({ ...REQUEST, ...over })!;

const RESERVATION = { reservationId: U('21'), purpose: 'OPERATIONS', phase: 'IMMEDIATE_HELD', reservedAt: AT, startsAt: null, endsAt: null, confirmedAt: null, startedAt: null, releasedAt: null, heldByCaller: true } as const;
const reservation = (over: Partial<Record<keyof typeof RESERVATION, unknown>> = {}) => toReservation({ ...RESERVATION, ...over })!;

// ---------------------------------------------------------------- projections

describe('projections fail closed', () => {
  it('accepts exactly the published asset shape, drops unknown fields, and rejects any malformed field', () => {
    expect(toAsset({ ...ASSET, extra: 'dropped' })).toEqual({ ...ASSET });
    expect(toAssetRow(ASSET)).not.toHaveProperty('manufacturer');
    for (const [k, bad] of [
      ['assetId', 'not-a-uuid'],
      ['assetCode', 'lower-case'],
      ['displayName', ''],
      ['displayName', 'x'.repeat(121)],
      ['category', 'SCANNER'],
      ['categoryActive', 'true'],
      ['lifecycle', 'ARCHIVED'],
      ['technicalCondition', 'BROKEN'],
      ['operationalEnabled', 1],
      ['eligible', null],
      ['reserved', undefined],
      ['available', 'yes'],
      ['stewardDepartmentId', 'x'],
      ['version', -1],
      ['version', 1.5],
      ['transportReference', ''],
      ['capabilities', ['FLYING']],
      ['location', { locationId: U('5'), assignedAt: AT }],
      ['manufacturer', 'x'.repeat(101)],
      ['createdAt', '2027-05-10'],
      ['retiredAt', 'yesterday'],
    ] as const) {
      expect({ k, bad, row: toAsset({ ...ASSET, [k]: bad }) }).toEqual({ k, bad, row: null });
    }
    const { location: _location, ...withoutLocation } = ASSET;
    expect(toAsset(withoutLocation)).toBeNull();
    expect(toAsset({ ...ASSET, location: null })).toMatchObject({ location: null });
  });

  it('projects reservations, history, maintenance, workers, schedules, occurrences, catalog and command results strictly', () => {
    expect(toReservation({ ...RESERVATION, extra: 1 })).toEqual(RESERVATION);
    expect(toReservation({ ...RESERVATION, phase: 'HELD' })).toBeNull();
    expect(toReservation({ ...RESERVATION, purpose: 'PARKING' })).toBeNull();
    const { startedAt: _s, ...noStarted } = RESERVATION;
    expect(toReservation(noStarted)).toBeNull();

    expect(toAssetHistoryEntry({ kind: 'event', eventId: U('31'), eventType: 'equipment.asset.restricted', resourceId: U('1'), occurredAt: AT, facts: { reason: 'SAFETY_CONCERN', reservationState: 'IN_USE', attentionRequired: true } })).toMatchObject({ kind: 'event', facts: { reservationState: 'IN_USE', attentionRequired: true } });
    expect(toAssetHistoryEntry({ kind: 'event', eventId: U('31'), eventType: 'x', resourceId: U('1'), occurredAt: AT, facts: { reservationState: 'BUSY' } })).toBeNull();
    expect(toAssetHistoryEntry({ kind: 'defect', defectId: U('32'), severity: 'URGENT', description: 'Synthetic', reportedAt: AT, resolvedAt: null })).toMatchObject({ kind: 'defect', severity: 'URGENT' });
    expect(toAssetHistoryEntry({ kind: 'defect', defectId: U('32'), severity: 'MINOR', description: 'Synthetic', reportedAt: AT, resolvedAt: null })).toBeNull();
    const inspection = { kind: 'inspection', inspectionId: U('33'), reservationId: U('21'), revisionId: U('4'), passed: true, inspectedAt: AT, items: [{ code: 'FRAME_INTACT', label: 'Frame', mandatory: true, outcome: 'PASS' }] };
    expect(toAssetHistoryEntry(inspection)).toMatchObject({ kind: 'inspection', passed: true });
    expect(toAssetHistoryEntry({ ...inspection, items: [{ code: 'FRAME_INTACT', label: 'Frame', mandatory: true, outcome: 'OK' }] })).toBeNull();
    expect(toAssetHistoryEntry({ ...inspection, kind: 'audit' })).toBeNull();

    expect(toMaintenanceRequest({ ...REQUEST, extra: 1 })).toEqual(REQUEST);
    for (const [k, bad] of [
      ['kind', 'EMERGENCY'],
      ['taskStatus', 'DONE'],
      ['requestStatus', 'CLOSED'],
      ['priority', 'CRITICAL'],
      ['attempt', 0],
      ['assignmentStatus', 'PENDING'],
      ['assignedToCaller', 'false'],
      ['closedAt', 'never'],
    ] as const) {
      expect({ k, row: toMaintenanceRequest({ ...REQUEST, [k]: bad }) }).toEqual({ k, row: null });
    }
    const { submissionId: _sub, ...noSubmission } = REQUEST;
    expect(toMaintenanceRequest(noSubmission)).toBeNull();

    expect(toMaintenanceHistoryEntry({ kind: 'work', workId: U('41'), attempt: 1, description: 'Synthetic', recordedAt: AT })).toMatchObject({ kind: 'work' });
    expect(toMaintenanceHistoryEntry({ kind: 'verification', submissionId: U('42'), attempt: 1, inspectionId: U('33'), status: 'REJECTED', rejectionReason: 'STALE_EVIDENCE', submittedAt: AT, decidedAt: AT })).toMatchObject({ status: 'REJECTED' });
    expect(toMaintenanceHistoryEntry({ kind: 'verification', submissionId: U('42'), attempt: 1, inspectionId: U('33'), status: 'REJECTED', rejectionReason: 'LAZY', submittedAt: AT, decidedAt: AT })).toBeNull();
    expect(toWorker({ staffId: U('51'), staffCode: 'MNT-1', name: 'dropped' })).toEqual({ staffId: U('51'), staffCode: 'MNT-1' });
    expect(toWorker({ staffId: U('51'), staffCode: '' })).toBeNull();

    const schedule = { scheduleId: U('61'), revisionId: U('62'), assetId: U('1'), departmentId: U('3'), version: 0, active: true, startDate: '2027-05-01', endDate: '2027-08-01', intervalDays: 7, timeZone: 'Europe/Berlin', revisedAt: AT };
    expect(toSchedule(schedule)).toEqual(schedule);
    expect(toSchedule({ ...schedule, startDate: '2027-02-30' })).toBeNull();
    expect(toSchedule({ ...schedule, intervalDays: 0 })).toBeNull();
    expect(toOccurrence({ requestId: U('11'), occurrenceId: U('63'), revisionId: U('62'), dueDate: '2027-05-08', createdAt: AT })).toMatchObject({ dueDate: '2027-05-08' });
    expect(toOccurrence({ requestId: U('11'), occurrenceId: U('63'), revisionId: U('62'), dueDate: '08.05.2027', createdAt: AT })).toBeNull();
    expect(isLocalDate('2027-05-08')).toBe(true);
    expect(isLocalDate('2027-13-01')).toBe(false);

    const category = { categoryId: U('2'), code: 'GENERAL_HOSPITAL_EQUIPMENT', label: 'General', active: true, version: 1, revisionId: null };
    expect(toCategoryCatalog({ categories: [category] })).toEqual({ categories: [category] });
    expect(toCategoryCatalog({ categories: [{ ...category, code: 'TOYS' }] })).toBeNull();
    expect(toCategoryCatalog({ categories: Array.from({ length: 8 }, () => category) })).toBeNull();
    expect(toChecklistView({ categoryId: U('2'), checklist: null })).toEqual({ categoryId: U('2'), checklist: null });
    expect(toChecklistView({ categoryId: U('2'), checklist: { revisionId: U('4'), revision: 1, items: [{ code: 'lower', label: 'x', mandatory: true }] } })).toBeNull();

    expect(resultId('assetId')({ assetId: U('1') })).toBe(U('1'));
    expect(resultId('assetId')({ assetId: 'x' })).toBeNull();
    expect(toRelocation({ assetId: U('1'), locationId: null })).toEqual({ assetId: U('1'), locationId: null });
    expect(toRelocation({ assetId: U('1') })).toBeNull();
  });
});

// ---------------------------------------------------------------- access

describe('perspectives and screens come from operation codes', () => {
  it('derives the thirteen perspectives and fails closed without codes', () => {
    expect(EQUIPMENT_PERSPECTIVES).toHaveLength(13);
    expect(equipmentPerspectives(NONE)).toEqual([]);
    expect(Object.values(equipmentScreens(NONE)).some(Boolean)).toBe(false);
    expect(canOpenEquipmentHome(NONE)).toBe(false);
    expect(equipmentPerspectives(perms(...EQ_CODES.hospitalAdmin, ...EQ_CODES.technician))).toEqual([...EQUIPMENT_PERSPECTIVES]);
    expect(equipmentPerspectives(REPORTER)).toEqual(['defectReporter']);
    expect(canOpenEquipmentHome(REPORTER)).toBe(true);
    // A reporter alone opens no screen: reporting needs the asset version (an asset reader's read).
    expect(Object.values(equipmentScreens(REPORTER)).some(Boolean)).toBe(false);
  });

  it('screens need every operation they read first', () => {
    expect(equipmentScreens(TECH)).toMatchObject({ assets: true, asset: true, register: false, inspection: true, schedule: false, maintenance: true, createMaintenance: false, assignment: false, plans: false });
    expect(equipmentScreens(ADMIN)).toMatchObject({ assets: true, register: true, inspection: false, schedule: true, createMaintenance: true, assignment: true, plans: true });
    // Inspection needs the asset, its reservations and the checklist besides the recording code.
    expect(equipmentScreens(perms('equipment.inspection.record')).inspection).toBe(false);
    expect(equipmentScreens(perms('equipment.asset.register')).register).toBe(false);
  });

  it('reservation purposes follow the narrative split under the published ANY requirement', () => {
    expect(reservationPurposes(ADMIN)).toEqual(['OPERATIONS']);
    expect(reservationPurposes(TECH)).toEqual(['INSPECTION']);
    expect(reservationPurposes(perms('equipment.reservation.manage', 'equipment.inspection.record'))).toEqual(['OPERATIONS', 'INSPECTION']);
    expect(reservationPurposes(REPORTER)).toEqual([]);
    expect(canReleasePurpose(ADMIN, 'OPERATIONS')).toBe(true);
    expect(canReleasePurpose(ADMIN, 'INSPECTION')).toBe(false);
    expect(canReleasePurpose(HOSP, 'TRANSPORT')).toBe(false);
    expect(canReleasePurpose(HOSP, 'MAINTENANCE')).toBe(false);
  });
});

// ---------------------------------------------------------------- domain boundaries in presentation

describe('presentation keeps the domain boundaries', () => {
  it('usable needs every returned fact (fail closed); restricted, unknown, inactive or retired is never usable', () => {
    expect(isUsable(asset())).toBe(true);
    expect(usability(asset())).toBe('available');
    expect(usability(asset({ reserved: true, available: false }))).toBe('reserved');
    for (const over of [
      { eligible: false },
      { technicalCondition: 'OUT_OF_SERVICE' },
      { technicalCondition: 'UNKNOWN' },
      { technicalCondition: 'VERIFIED' },
      { lifecycle: 'INACTIVE' },
      { lifecycle: 'RETIRED' },
      { operationalEnabled: false },
      { categoryActive: false },
    ]) {
      expect({ over, usable: isUsable(asset(over)), u: usability(asset(over)) }).toEqual({ over, usable: false, u: 'notUsable' });
    }
    // Registered ≠ serviceable: the published registration state is ACTIVE / UNKNOWN, not usable.
    expect(isUsable(asset({ technicalCondition: 'UNKNOWN', eligible: false, available: false }))).toBe(false);
    // Even a server row inconsistently claiming `eligible` on a restricted asset is not shown usable.
    expect(isUsable(asset({ technicalCondition: 'OUT_OF_SERVICE', eligible: true }))).toBe(false);
  });

  it('there is no override: no command makes a restricted asset usable; restoration is offered only when not eligible', () => {
    const restricted = asset({ technicalCondition: 'OUT_OF_SERVICE', eligible: false, available: false });
    expect(assetCommands(HOSP, restricted)).toEqual(['reportDefect', 'restrict', 'deactivate', 'retire', 'assignSteward', 'relocate', 'createMaintenance']);
    expect(reservePurposes(HOSP, restricted)).toEqual([]);
    expect(reservePurposes(TECH, restricted)).toEqual(['INSPECTION']);
    expect(restoreOffered(HOSP, restricted)).toBe(true);
    expect(restoreOffered(TECH, restricted)).toBe(false);
    expect(restoreOffered(HOSP, asset())).toBe(false);
    // A SERVICEABLE asset whose release no longer qualifies (new checklist revision).
    expect(restoreOffered(HOSP, asset({ eligible: false, available: false }))).toBe(true);
    expect(restoreOffered(HOSP, asset({ lifecycle: 'RETIRED', eligible: false }))).toBe(false);
    expect(assetCommands(HOSP, asset({ lifecycle: 'RETIRED', eligible: false }))).toEqual([]);
  });

  it('reservation ≠ availability ≠ use: HELD and ACTIVE are distinct texts; custody commands wait for the reservation', () => {
    const t = (k: string) => k;
    expect(phaseStatus(t as never, 'IMMEDIATE_HELD').label).toBe('eq.phase.IMMEDIATE_HELD');
    expect(phaseStatus(t as never, 'ACTIVE').label).toBe('eq.phase.ACTIVE');
    const reserved = asset({ reserved: true, available: false });
    expect(assetCommands(HOSP, reserved)).toEqual(['reportDefect', 'restrict', 'createMaintenance']);
    expect(reservePurposes(HOSP, reserved)).toEqual([]);
    expect(reservePurposes(HOSP, asset())).toEqual(['OPERATIONS']);
    expect(releaseOffered(ADMIN, reservation())).toBe(true);
    expect(releaseOffered(ADMIN, reservation({ heldByCaller: false }))).toBe(false);
    expect(releaseOffered(HOSP, reservation({ purpose: 'TRANSPORT', phase: 'ACTIVE' }))).toBe(false);
    expect(releaseOffered(HOSP, reservation({ purpose: 'MAINTENANCE', phase: 'ACTIVE' }))).toBe(false);
    expect(releaseOffered(ADMIN, reservation({ phase: 'RELEASED', releasedAt: AT }))).toBe(false);
    const holds = [
      reservation({ purpose: 'INSPECTION' }),
      reservation({ reservationId: U('22'), purpose: 'MAINTENANCE', phase: 'ACTIVE', startedAt: AT }),
      reservation({ reservationId: U('23'), purpose: 'MAINTENANCE', phase: 'CONFIRMED', startsAt: AT, endsAt: AT, confirmedAt: AT }),
      reservation({ reservationId: U('24'), purpose: 'TRANSPORT', phase: 'ACTIVE', startedAt: AT }),
      reservation({ reservationId: U('25'), purpose: 'INSPECTION', heldByCaller: false }),
    ];
    expect(inspectionHolds(holds).map((r) => r.reservationId)).toEqual([U('21'), U('22')]);
  });

  it('completion ≠ verification ≠ restoration: each is its own command, offered only in its state', () => {
    const t = (k: string) => k;
    for (const s of TASK_STATUSES) expect(taskStatus(t as never, s).label).toBe(`eq.task.${s}`);
    for (const c of CONDITIONS) expect(conditionStatus(t as never, c).label).toBe(`eq.condition.${c}`);
    expect(maintenanceCommands(TECH, request({ taskStatus: 'ASSIGNED', assignmentId: U('13'), assignmentStatus: 'OFFERED', assignedToCaller: true }))).toEqual(['accept', 'decline']);
    expect(maintenanceCommands(TECH, request({ taskStatus: 'ASSIGNED', assignmentId: U('13'), assignmentStatus: 'OFFERED', assignedToCaller: false }))).toEqual([]);
    expect(maintenanceCommands(TECH, request({ taskStatus: 'ACCEPTED', assignmentId: U('13'), assignmentStatus: 'ACCEPTED', assignedToCaller: true }))).toEqual(['start']);
    expect(maintenanceCommands(TECH, request({ taskStatus: 'IN_PROGRESS', assignmentStatus: 'ACCEPTED', assignedToCaller: true }))).toEqual(['recordWork']);
    expect(maintenanceCommands(TECH, request({ taskStatus: 'IN_PROGRESS', assignmentStatus: 'ACCEPTED', assignedToCaller: true, inspectionId: U('33') }))).toEqual(['recordWork', 'submit']);
    const pending = request({ taskStatus: 'PENDING_VERIFICATION', submissionId: U('42'), assignmentStatus: 'ACCEPTED' });
    expect(maintenanceCommands(TECH, { ...pending, assignedToCaller: true })).toEqual([]);
    expect(maintenanceCommands(TECH, pending)).toEqual(['verify']);
    expect(maintenanceCommands(ADMIN, pending)).toEqual(['setPriority']);
    const verified = request({ taskStatus: 'VERIFIED' });
    expect(maintenanceCommands(ADMIN, verified)).toEqual(['complete', 'setPriority']);
    expect(maintenanceCommands(TECH, verified)).toEqual([]);
    expect(maintenanceCommands(ADMIN, request())).toEqual(['cancel', 'setPriority']);
    expect(maintenanceCommands(ADMIN, request({ taskStatus: 'COMPLETED', requestStatus: 'COMPLETED', closedAt: AT }))).toEqual([]);
    expect(maintenanceCommands(NONE, request())).toEqual([]);
  });

  it('assignment and plans only before the start; plan decisions by returned phase', () => {
    expect(assignOffered(ADMIN, request())).toBe(true);
    expect(assignOffered(ADMIN, request({ taskStatus: 'IN_PROGRESS' }))).toBe(false);
    expect(assignOffered(TECH, request())).toBe(false);
    expect(replacesAssignment(request({ assignmentStatus: 'OFFERED' }))).toBe(true);
    expect(replacesAssignment(request({ assignmentStatus: 'REJECTED' }))).toBe(false);
    expect(planOffered(ADMIN, request({ taskStatus: 'ACCEPTED' }))).toBe(true);
    expect(planOffered(ADMIN, request({ taskStatus: 'IN_PROGRESS' }))).toBe(false);
    const plan = (phase: string) => reservation({ purpose: 'MAINTENANCE', phase, startsAt: AT, endsAt: AT });
    expect(planDecisions(ADMIN, request(), plan('PLANNED'))).toEqual(['CONFIRM', 'CANCEL']);
    expect(planDecisions(ADMIN, request(), plan('CONFIRMED'))).toEqual(['CANCEL']);
    expect(planDecisions(ADMIN, request(), plan('MISSED_PENDING'))).toEqual(['MISSED']);
    expect(planDecisions(ADMIN, request(), plan('ACTIVE'))).toEqual([]);
    expect(planDecisions(TECH, request(), plan('PLANNED'))).toEqual([]);
    expect(planDecisions(ADMIN, request(), reservation({ purpose: 'MAINTENANCE' }))).toEqual([]);
    expect(eqRef(U('ab001'))).toBe('000AB001');
  });
});

// ---------------------------------------------------------------- API

describe('the equipment API sends exactly the published bodies', () => {
  it('omits absent optional registration facts and re-reads before every consequential act', () => {
    expect(registerBody({ categoryId: U('2'), assetCode: 'GEN-1', displayName: 'Synthetic', manufacturer: null, model: '', serialNumber: null, stewardDepartmentId: null })).toEqual({ categoryId: U('2'), assetCode: 'GEN-1', displayName: 'Synthetic' });
    expect(REVALIDATED_EQUIPMENT_ACTIONS).toEqual(CONSEQUENTIAL_EQUIPMENT_ACTIONS);
    for (const k of ['restoreService', 'restrict', 'retire', 'verify', 'finish', 'publishChecklist', 'decidePlan', 'assign', 'release'] as const) expect(CONSEQUENTIAL_EQUIPMENT_ACTIONS).toContain(k);
    expect(resultFieldOf('restoreService')).toBe('releaseId');
    expect(resultFieldOf('generateOccurrence')).toBe('requestId');
    const a: EquipmentAction = { kind: 'retire', assetId: U('1'), version: 2 };
    expect(sameEquipmentAction(a, { kind: 'retire', assetId: U('1'), version: 2 })).toBe(true);
    expect(sameEquipmentAction(a, { kind: 'retire', assetId: U('1'), version: 3 })).toBe(false);
  });

  it('sends each command body with only the published fields', async () => {
    const sent: { op: string; body: unknown; pathParams: unknown }[] = [];
    const call = (async (op: string, o: { body?: unknown; pathParams?: unknown }) => {
      sent.push({ op, body: o.body, pathParams: o.pathParams });
      return { ok: true, status: 200, data: { data: { requestId: U('11'), reservationId: U('21'), submissionId: U('42') } }, requestId: 'r' };
    }) as unknown as HospitalCall;
    const api = createEquipmentApi(call);
    await api.send({ kind: 'createMaintenance', assetId: U('1'), version: 2, departmentId: U('3'), maintenanceKind: 'INSPECTION', defectId: U('99') }, U('100'));
    await api.send({ kind: 'createMaintenance', assetId: U('1'), version: 2, departmentId: U('3'), maintenanceKind: 'CORRECTIVE', defectId: U('99') }, U('101'));
    await api.send({ kind: 'verify', requestId: U('11'), version: 4, submissionId: U('42'), decision: 'APPROVE', reason: 'STALE_EVIDENCE' }, U('102'));
    await api.send({ kind: 'verify', requestId: U('11'), version: 4, submissionId: U('42'), decision: 'REJECT', reason: 'INCOMPLETE_WORK' }, U('103'));
    await api.send({ kind: 'plan', requestId: U('11'), version: 4, startsAt: '2027-05-10T10:00:00+02:00', endsAt: '2027-05-10T11:00:00+02:00' }, U('104'));
    expect(sent.map((s) => [s.op, s.body])).toEqual([
      ['createEquipmentMaintenanceRequest', { version: 2, assetId: U('1'), departmentId: U('3'), kind: 'INSPECTION' }],
      ['createEquipmentMaintenanceRequest', { version: 2, assetId: U('1'), departmentId: U('3'), kind: 'CORRECTIVE', defectId: U('99') }],
      ['verifyEquipmentMaintenance', { version: 4, decision: 'APPROVE' }],
      ['verifyEquipmentMaintenance', { version: 4, decision: 'REJECT', reason: 'INCOMPLETE_WORK' }],
      ['planEquipmentMaintenance', { version: 4, startsAt: '2027-05-10T10:00:00+02:00', endsAt: '2027-05-10T11:00:00+02:00' }],
    ]);
    expect(sent[2].pathParams).toEqual({ requestId: U('11'), submissionId: U('42') });
  });
});

// ---------------------------------------------------------------- i18n

describe('every label exists in both languages with the same placeholders', () => {
  it('every published value set, perspective and confirmation is labelled in sq and en', () => {
    const keys = [
      ...CATEGORY_CODES.map((x) => `eq.category.${x}`),
      'eq.category.active',
      'eq.category.inactive',
      ...LIFECYCLES.map((x) => `eq.lifecycle.${x}`),
      ...CONDITIONS.map((x) => `eq.condition.${x}`),
      ...CAPABILITIES.map((x) => `eq.capability.${x}`),
      ...RESERVATION_PURPOSES.map((x) => `eq.purpose.${x}`),
      ...RESERVATION_PHASES.map((x) => `eq.phase.${x}`),
      ...RESERVATION_STATES.map((x) => `eq.reservationState.${x}`),
      ...DEFECT_SEVERITIES.map((x) => `eq.severity.${x}`),
      ...RESTRICTION_REASONS.map((x) => `eq.restriction.${x}`),
      ...OUTCOMES.map((x) => `eq.outcome.${x}`),
      ...MAINTENANCE_KINDS.map((x) => `eq.kind.${x}`),
      ...TASK_STATUSES.map((x) => `eq.task.${x}`),
      ...REQUEST_STATUSES.map((x) => `eq.requestStatus.${x}`),
      ...PRIORITIES.map((x) => `eq.priority.${x}`),
      ...ASSIGNMENT_STATUSES.map((x) => `eq.assignment.${x}`),
      ...SUBMISSION_STATUSES.map((x) => `eq.submission.${x}`),
      ...REJECTION_REASONS.map((x) => `eq.rejection.${x}`),
      ...['available', 'reserved', 'notUsable'].map((x) => `eq.usability.${x}`),
      ...['event', 'defect', 'inspection'].map((x) => `eq.history.kind.${x}`),
      ...['work', 'verification'].map((x) => `eq.requestHistory.kind.${x}`),
      ...['buildingId', 'floorId', 'roomId', 'departmentId', 'wardId'].map((x) => `eq.form.location.${x}`),
      ...EQUIPMENT_PERSPECTIVES.map((x) => `eq.perspective.${x}`),
      ...['OPERATIONS', 'INSPECTION'].map((x) => `eq.cmd.reserve.${x}`),
      ...['CONFIRM', 'CANCEL', 'MISSED'].map((x) => `eq.cmd.plan.${x}`),
      ...['CANCEL', 'MISSED'].flatMap((x) => [`eq.cmd.plan.${x}.title`, `eq.cmd.plan.${x}.body`]),
      ...[...CONSEQUENTIAL_EQUIPMENT_ACTIONS.filter((x) => x !== 'setActivation' && x !== 'verify' && x !== 'finish' && x !== 'decidePlan'), 'complete', 'cancel', 'activate', 'deactivate', 'approve', 'reject'].flatMap((x) => [`eq.cmd.${x}.title`, `eq.cmd.${x}.body`]),
      'workspace.equipment.title',
      'workspace.equipment.description',
    ];
    const sq = hsSq as Record<string, string>;
    const en = hsEn as Record<string, string>;
    for (const k of keys) expect({ k, sq: !!sq[k]?.trim(), en: !!en[k]?.trim() }).toEqual({ k, sq: true, en: true });
    expect(Object.keys(hsEn).sort()).toEqual(Object.keys(hsSq).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(hsSq).filter((x) => x.startsWith('eq.') || x.startsWith('workspace.equipment.'))) expect({ k, v: vars(en[k]) }).toEqual({ k, v: vars(sq[k]) });
  });

  it('every literal equipment key used by the feature and its routes exists in both languages', () => {
    const files = [
      ...fs.readdirSync(path.join(__dirname)).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => path.join(__dirname, f)),
      ...fs.readdirSync(path.join(__dirname, 'screens')).map((f) => path.join(__dirname, 'screens', f)),
    ];
    const used = new Set<string>();
    for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/'((?:eq|workspace\.equipment)\.[A-Za-z0-9_.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
    expect(used.size).toBeGreaterThan(100);
    const sq = hsSq as Record<string, string>;
    const en = hsEn as Record<string, string>;
    for (const k of used) expect({ k, sq: !!sq[k], en: !!en[k] }).toEqual({ k, sq: true, en: true });
  });
});

// ---------------------------------------------------------------- the 39 operations

describe('the 39 operations: workspace, mapping document', () => {
  it('the equipment operations are exactly the workspace operations', () => {
    expect(EQUIPMENT_OPERATION_IDS).toHaveLength(39);
    expect(new Set(EQUIPMENT_OPERATION_IDS).size).toBe(39);
    expect([...EQUIPMENT_OPERATION_IDS].sort()).toEqual([...workspaceById('equipment').operations].sort());
    for (const id of EQUIPMENT_OPERATION_IDS) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/equipment/')).toBe(true);
  });

  it('SCREEN_OPERATION_MAPPING § B lists every Equipment and Maintenance operation exactly once (39 rows)', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const section = doc.split(/^## /m).find((s) => s.startsWith('B Equipment and Maintenance'))!;
    expect(section).toBeDefined();
    const rows = section
      .split(/\r?\n/)
      .map((l) => /^\| `?([a-z][A-Za-z]+)`? \|/.exec(l)?.[1])
      .filter((id): id is string => !!id && id !== 'operationId');
    expect(rows).toHaveLength(39);
    expect(new Set(rows).size).toBe(39);
    expect([...rows].sort()).toEqual([...EQUIPMENT_OPERATION_IDS].sort());
    for (const id of rows) expect(OPERATIONS[id as OperationId]).toBeDefined();
  });
});
