/**
 * P16.08-C units: the Laboratory projections fail closed (a JSON-number
 * decimal, an absent acknowledgement field, an unknown enum value), the
 * perspectives and screens come from operation codes only, the presentation
 * keeps the boundaries (unspecified ≠ not required; absent ≠ zero; unknown
 * status offers nothing; no interpretation), the API sends only the published
 * fields and re-reads before consequential acts, every label exists in both
 * languages with the same placeholders, and the 37 operations are exactly the
 * workspace's and the mapping document's.
 *
 * Synthetic identifiers only (`5e730000-`).
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { workspaceById } from '@/navigation/workspace-catalog';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { LAB, LAB_CODES } from '@/test-utils/services-backend';

import type { HospitalCall } from '../care/api-helpers';
import { canOpenLaboratoryHome, LABORATORY_PERSPECTIVES, laboratoryPerspectives, laboratoryScreens } from './laboratory-access';
import { CONSEQUENTIAL_LABORATORY_ACTIONS, createLaboratoryApi, resultFieldOf, REVALIDATED_LABORATORY_ACTIONS, sameLaboratoryAction, type LaboratoryAction } from './laboratory-api';
import {
  CANCEL_REASONS,
  CORRECTION_REASONS,
  CUSTODY_KINDS,
  DEPENDENCY_RULES,
  EVALUATION_DECISIONS,
  KNOWN_ORDER_STATUSES,
  KNOWN_TASK_STATUSES,
  LABORATORY_OPERATION_IDS,
  PROCESSING_STATUSES,
  SPECIMEN_REJECTION_REASONS,
  STAGES,
  toCatalogEntry,
  toComponents,
  toCustodyEvent,
  toHistoryEntry,
  toItems,
  toOrder,
  toProcessingRun,
  toResultRelease,
  toResultVersion,
  toSpecimen,
  VERIFY_REJECTION_REASONS,
} from './laboratory-contracts';
import {
  ackPolicyText,
  ackSatisfiedText,
  acknowledgeOffered,
  addItemOffered,
  checkValues,
  componentValueText,
  correctOffered,
  hasOpenVersion,
  isResolved,
  itemCommands,
  labRef,
  orderCommands,
  orderStatus,
  pendingAcksText,
  prepareOffered,
  recordOffered,
  registerOffered,
  runCommands,
  specimenCommand,
  taskStatus,
  versionCommands,
  versionState,
} from './laboratory-presentation';

const ROOT = path.join(__dirname, '../../..');
const U = (n: string) => `5e730000-0000-4000-8000-${n.padStart(12, '0')}`;
const AT = '2027-05-10T07:00:00.000Z';
const perms = (...codes: readonly string[]) => parseEffectivePermissions(LAB.h1, { permissions: [...codes] });
const DOCTOR = perms(...LAB_CODES.doctor);
const NURSE = perms(...LAB_CODES.nurse);
const TECH = perms(...LAB_CODES.laboratory);
const NONE = perms();
const t = ((k: string, v?: Record<string, string>) => (v ? `${k}${JSON.stringify(v)}` : k)) as never;

const ORDER = {
  orderId: U('1'),
  patientId: U('2'),
  encounterId: U('3'),
  requesterStaffId: U('4'),
  departmentId: U('5'),
  sourceDepartmentId: U('6'),
  version: 3,
  orderedAt: AT,
  reviewedAt: null,
  status: 'OPEN',
  totalItems: 1,
  resolvedItems: 0,
  pendingRequiredAcknowledgements: 0,
};
const order = (over: Record<string, unknown> = {}) => toOrder({ ...ORDER, ...over })!;
const ITEM = { itemId: U('11'), testCode: 'SYN_PANEL_A', testRevisionId: U('12'), taskStatus: 'PENDING', assignmentId: null, specimenId: null, processingId: null, processingStatus: null, effectiveReleaseId: null };
const item = (over: Record<string, unknown> = {}) => toItems({ items: [{ ...ITEM, ...over }] })!.items[0];
const VALUE = { kind: 'NUMERIC', value: '12.500000000000000000', unit: 'unit-a' };
const VERSION = { versionId: U('21'), number: 1, submitted: false, approved: null, rejectionReason: null, releaseId: null, correctionReason: null, componentValues: { VALUE_A: VALUE } };
const version = (over: Record<string, unknown> = {}) => toResultVersion({ ...VERSION, ...over })!;
const RELEASE = {
  releaseId: U('31'),
  itemId: U('11'),
  versionId: U('21'),
  number: 1,
  effective: true,
  important: false,
  releasedAt: AT,
  componentValues: { VALUE_A: VALUE },
  acknowledgedAt: null,
  acknowledgementRequired: true,
  acknowledgementPolicyNumber: 1,
  acknowledgementSatisfied: false,
};
const release = (over: Record<string, unknown> = {}) => toResultRelease({ ...RELEASE, ...over })!;
const RUN = { processingId: U('41'), specimenId: U('42'), assetId: null, reservationId: null, status: 'PREPARED', preparedAt: AT, startedAt: null, endedAt: null };
const SPECIMEN = { specimenId: U('42'), accession: 'SYN-ACC-1', stage: 'REGISTERED', replacesId: null, typeRevisionId: U('43'), registeredAt: AT };

// ---------------------------------------------------------------- projections

describe('projections fail closed', () => {
  it('order: absent reviewedAt, a non-string status or out-of-range counts are refused; an absent pending count is null, never zero', () => {
    expect(order()).toMatchObject({ status: 'OPEN', pendingRequiredAcknowledgements: 0 });
    const { pendingRequiredAcknowledgements: _p, ...withoutPending } = ORDER;
    expect(toOrder(withoutPending)!.pendingRequiredAcknowledgements).toBeNull();
    const { reviewedAt: _r, ...withoutReviewed } = ORDER;
    expect(toOrder(withoutReviewed)).toBeNull();
    expect(toOrder({ ...ORDER, status: 3 })).toBeNull();
    expect(toOrder({ ...ORDER, totalItems: 33 })).toBeNull();
    expect(toOrder({ ...ORDER, pendingRequiredAcknowledgements: -1 })).toBeNull();
    expect(toOrder({ ...ORDER, pendingRequiredAcknowledgements: null })).toBeNull();
    expect(toOrder({ ...ORDER, version: -1 })).toBeNull();
    expect(toOrder({ ...ORDER, version: 1.5 })).toBeNull();
    expect(toOrder({ ...ORDER, orderId: 'not-a-uuid' })).toBeNull();
    // The status is a published free string: kept as returned.
    expect(order({ status: 'ON_HOLD' }).status).toBe('ON_HOLD');
  });

  it('items: every nullable field must be present; an unknown processing status and more than 32 items are refused', () => {
    expect(item()).toMatchObject({ taskStatus: 'PENDING', processingStatus: null });
    const { effectiveReleaseId: _e, ...missing } = ITEM;
    expect(toItems({ items: [missing] })).toBeNull();
    expect(toItems({ items: [{ ...ITEM, processingStatus: 'PAUSED' }] })).toBeNull();
    expect(toItems({ items: [{ ...ITEM, testCode: 'lower' }] })).toBeNull();
    expect(toItems({ items: Array.from({ length: 33 }, () => ITEM) })).toBeNull();
    expect(item({ taskStatus: 'SOMETHING_NEW' }).taskStatus).toBe('SOMETHING_NEW');
  });

  it('catalog, components, specimen, custody, run and history entries refuse what is not published', () => {
    const entry = { testId: U('51'), code: 'SYN_PANEL_A', label: 'Synthetic', testRevisionId: U('52'), revision: 1, specimenTypeRevisionId: U('53'), specimenLabel: 'Synthetic type', equipmentCategory: null, equipmentCapability: null };
    expect(toCatalogEntry(entry)).toEqual(entry);
    const { equipmentCategory: _c, ...noCategory } = entry;
    expect(toCatalogEntry(noCategory)).toBeNull();
    expect(toCatalogEntry({ ...entry, revision: 0 })).toBeNull();
    const component = { componentId: U('54'), code: 'VALUE_A', label: 'Value', kind: 'NUMERIC', required: true, unit: 'unit-a', choices: null };
    expect(toComponents({ components: [component] })!.components[0]).toEqual(component);
    expect(toComponents({ components: [{ ...component, kind: 'RATIO' }] })).toBeNull();
    expect(toComponents({ components: [{ ...component, unit: '' }] })).toBeNull();
    expect(toComponents({ components: [{ ...component, choices: [1] }] })).toBeNull();
    expect(toSpecimen(SPECIMEN)).toEqual(SPECIMEN);
    expect(toSpecimen({ ...SPECIMEN, accession: 'lower case' })).toBeNull();
    expect(toSpecimen({ ...SPECIMEN, stage: 'LOST' })).toBeNull();
    const event = { eventId: U('61'), kind: 'PROCESSED', actorStaffId: U('62'), sourceDepartmentId: U('63'), destinationDepartmentId: U('64'), occurredAt: AT, recordedAt: AT, rejectionReason: null, processingId: U('41') };
    expect(toCustodyEvent(event)).toEqual(event);
    const { processingId: _x, ...noProcessing } = event;
    expect(toCustodyEvent(noProcessing)).toBeNull();
    expect(toCustodyEvent({ ...event, rejectionReason: 'OTHER' })).toBeNull();
    expect(toProcessingRun(RUN)).toEqual(RUN);
    expect(toProcessingRun({ ...RUN, status: 'PAUSED' })).toBeNull();
    expect(toProcessingRun({ ...RUN, startedAt: 'yesterday' })).toBeNull();
    expect(toHistoryEntry({ eventType: 'laboratory.order.created', resourceId: U('1'), recordedAt: AT })).not.toBeNull();
    expect(toHistoryEntry({ eventType: 'x'.repeat(101), resourceId: U('1'), recordedAt: AT })).toBeNull();
  });

  it('values: a NUMERIC value must be an exact contract decimal string — a JSON number, a short or exponent form is refused', () => {
    expect(version().componentValues.VALUE_A).toEqual(VALUE);
    expect(toResultVersion({ ...VERSION, componentValues: { VALUE_A: { kind: 'NUMERIC', value: 12.5, unit: 'unit-a' } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, componentValues: { VALUE_A: { kind: 'NUMERIC', value: '12.5', unit: 'unit-a' } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, componentValues: { VALUE_A: { kind: 'NUMERIC', value: '1.25e1', unit: 'unit-a' } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, componentValues: { VALUE_A: { kind: 'NUMERIC', value: '123456789012345678901.000000000000000000' } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, componentValues: { VALUE_A: { kind: 'NUMERIC', value: '1.000000000000000000' } } })!.componentValues.VALUE_A).toEqual({ kind: 'NUMERIC', value: '1.000000000000000000', unit: null });
    expect(toResultVersion({ ...VERSION, componentValues: { VALUE_A: { kind: 'RANGE', value: '1' } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, componentValues: { lower: { kind: 'TEXT', value: 'x' } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, componentValues: { NOTE_A: { kind: 'TEXT', value: 'x'.repeat(241) } } })).toBeNull();
    expect(toResultVersion({ ...VERSION, rejectionReason: 'OTHER' })).toBeNull();
    const { approved: _a, ...noApproved } = VERSION;
    expect(toResultVersion(noApproved)).toBeNull();
  });

  it('release: absent policy fields are null (not specified / not returned), never false or zero', () => {
    expect(release()).toMatchObject({ acknowledgementRequired: true, acknowledgementPolicyNumber: 1, acknowledgementSatisfied: false });
    const { acknowledgementRequired: _r, acknowledgementPolicyNumber: _n, acknowledgementSatisfied: _s, ...bare } = RELEASE;
    expect(toResultRelease(bare)).toMatchObject({ acknowledgementRequired: null, acknowledgementPolicyNumber: null, acknowledgementSatisfied: null });
    expect(release({ acknowledgementRequired: null }).acknowledgementRequired).toBeNull();
    expect(release({ acknowledgementRequired: false }).acknowledgementRequired).toBe(false);
    expect(toResultRelease({ ...RELEASE, acknowledgementRequired: 'yes' })).toBeNull();
    expect(toResultRelease({ ...RELEASE, acknowledgementSatisfied: null })).toBeNull();
    expect(toResultRelease({ ...RELEASE, acknowledgementPolicyNumber: 0 })).toBeNull();
    const { acknowledgedAt: _x, ...noAck } = RELEASE;
    expect(toResultRelease(noAck)).toBeNull();
  });
});

// ---------------------------------------------------------------- access

describe('perspectives and screens come from operation codes', () => {
  it('lists every perspective in order and none without codes', () => {
    expect(laboratoryPerspectives(perms(...new Set([...LAB_CODES.doctor, ...LAB_CODES.laboratory])))).toEqual([...LABORATORY_PERSPECTIVES]);
    expect(laboratoryPerspectives(NONE)).toEqual([]);
    expect(canOpenLaboratoryHome(NONE)).toBe(false);
    expect(Object.values(laboratoryScreens(NONE)).some(Boolean)).toBe(false);
    // One code alone opens only what it governs.
    expect(laboratoryScreens(perms('laboratory.history.read'))).toMatchObject({ history: true, orders: false, order: false });
    expect(canOpenLaboratoryHome(perms('laboratory.history.read'))).toBe(true);
    expect(laboratoryScreens(perms('laboratory.order.create'))).toMatchObject({ create: false });
    expect(laboratoryScreens(perms('laboratory.order.create', 'laboratory.catalog.read'))).toMatchObject({ create: true });
    expect(laboratoryScreens(perms('laboratory.order.read', 'laboratory.result.record'))).toMatchObject({ results: false });
    expect(laboratoryScreens(perms('laboratory.order.read', 'laboratory.result.record', 'laboratory.catalog.read'))).toMatchObject({ results: true });
  });
});

// ---------------------------------------------------------------- presentation

describe('presentation keeps the boundaries', () => {
  it('known statuses are labelled; an unrecognised status is shown with its raw text and offers no item command', () => {
    for (const s of KNOWN_ORDER_STATUSES) expect(orderStatus(t, s).label).toBe(`lab.orderStatus.${s}`);
    for (const s of KNOWN_TASK_STATUSES) expect(taskStatus(t, s).label).toBe(`lab.task.${s}`);
    expect(orderStatus(t, 'ON_HOLD')).toEqual({ label: 'lab.status.unrecognised{"value":"ON_HOLD"}', tone: 'warning' });
    expect(taskStatus(t, 'PAUSED')).toEqual({ label: 'lab.status.unrecognised{"value":"PAUSED"}', tone: 'warning' });
    const o = order({ reviewedAt: AT });
    expect(itemCommands(TECH, o, item({ taskStatus: 'PAUSED' }))).toEqual([]);
    expect(itemCommands(perms(...LAB_CODES.doctor, ...LAB_CODES.laboratory), o, item())).toEqual(['cancel', 'assign', 'dependency']);
    expect(orderCommands(TECH, order({ status: 'ON_HOLD' }))).toEqual([]);
    expect(labRef(U('abcdef12'))).toBe('ABCDEF12');
  });

  it('the acknowledgement policy: unspecified is never "not required"; an absent pending count is never zero', () => {
    expect(ackPolicyText(t, true)).toBe('lab.ack.policy.required');
    expect(ackPolicyText(t, false)).toBe('lab.ack.policy.notRequired');
    expect(ackPolicyText(t, null)).toBe('lab.ack.policy.unspecified');
    expect(ackSatisfiedText(t, null)).toBe('lab.notReturned');
    expect(ackSatisfiedText(t, false)).toBe('lab.ack.satisfied.no');
    expect(pendingAcksText(t, order({ pendingRequiredAcknowledgements: 0 }))).toBe('0');
    const { pendingRequiredAcknowledgements: _p, ...noPending } = ORDER;
    expect(pendingAcksText(t, toOrder(noPending)!)).toBe('lab.notReturned');
  });

  it('acknowledgement is offered on the effective, unacknowledged release only, and only with the code', () => {
    expect(acknowledgeOffered(DOCTOR, release())).toBe(true);
    expect(acknowledgeOffered(NURSE, release({ acknowledgementRequired: null }))).toBe(true);
    expect(acknowledgeOffered(DOCTOR, release({ effective: false }))).toBe(false);
    expect(acknowledgeOffered(DOCTOR, release({ acknowledgedAt: AT }))).toBe(false);
    expect(acknowledgeOffered(TECH, release())).toBe(false);
  });

  it('values are shown exactly, in the locale separator, with the configured unit; nothing is interpreted', () => {
    expect(componentValueText(t, 'sq', { kind: 'NUMERIC', value: '0.100000000000000001', unit: null })).toBe('0,100000000000000001');
    expect(componentValueText(t, 'en', { kind: 'NUMERIC', value: '-12345678901234567890.123456789012345678', unit: null })).toBe('-12345678901234567890.123456789012345678');
    expect(componentValueText(t, 'en', { kind: 'NUMERIC', value: '12.500000000000000000', unit: 'unit-a' })).toMatch(/^lab\.value\.withUnit\{"value":"12\.50*","unit":"unit-a"\}$/);
    expect(componentValueText(t, 'en', { kind: 'NUMERIC', value: '12.5', unit: null })).toBe('lab.value.unavailable');
    expect(componentValueText(t, 'en', { kind: 'CODED', value: 'CHOICE_1' })).toBe('CHOICE_1');
    expect(componentValueText(t, 'en', { kind: 'TEXT', value: 'Synthetic text' })).toBe('Synthetic text');
  });

  it('commands follow the returned state', () => {
    const open = order();
    const reviewed = order({ reviewedAt: AT });
    expect(orderCommands(TECH, open)).toEqual(['review']);
    expect(orderCommands(TECH, reviewed)).toEqual(['complete']);
    expect(orderCommands(DOCTOR, reviewed)).toEqual([]);
    expect(addItemOffered(DOCTOR, open)).toBe(true);
    expect(addItemOffered(DOCTOR, reviewed)).toBe(false);
    expect(registerOffered(NURSE, open)).toBe(false);
    expect(registerOffered(NURSE, reviewed)).toBe(true);
    expect(isResolved(item({ taskStatus: 'CANCELLED' }))).toBe(true);
    expect(isResolved(item({ effectiveReleaseId: U('31') }))).toBe(true);
    expect(isResolved(item())).toBe(false);
    const specimen = (stage: string) => toSpecimen({ ...SPECIMEN, stage })!;
    expect(STAGES.map((s) => [s, specimenCommand(NURSE, reviewed, specimen(s))])).toEqual([
      ['REGISTERED', 'collect'],
      ['COLLECTED', 'handover'],
      ['HANDED_OVER', 'transfer'],
      ['IN_TRANSIT', null],
      ['RECEIVED', null],
      ['ACCEPTED', null],
      ['REJECTED', 'replace'],
    ]);
    expect(STAGES.map((s) => specimenCommand(TECH, reviewed, specimen(s)))).toEqual([null, null, null, 'receive', 'evaluate', null, null]);
    expect(specimenCommand(NURSE, order({ status: 'COMPLETED', reviewedAt: AT }), specimen('REGISTERED'))).toBeNull();
    expect(prepareOffered(TECH, reviewed, item({ taskStatus: 'ACCEPTED', specimenId: U('42') }))).toBe(true);
    expect(prepareOffered(TECH, reviewed, item({ taskStatus: 'ACCEPTED', specimenId: null }))).toBe(false);
    expect(prepareOffered(TECH, reviewed, item({ taskStatus: 'ACCEPTED', specimenId: U('42'), processingId: U('41'), processingStatus: 'RUNNING' }))).toBe(false);
    expect(prepareOffered(TECH, reviewed, item({ taskStatus: 'ACCEPTED', specimenId: U('42'), processingId: U('41'), processingStatus: 'CANCELLED' }))).toBe(true);
    const run = (status: string) => toProcessingRun({ ...RUN, status })!;
    expect(PROCESSING_STATUSES.map((s) => [s, runCommands(TECH, reviewed, run(s))])).toEqual([
      ['PREPARED', ['start', 'cancelPreparation']],
      ['RUNNING', ['finish']],
      ['COMPLETED', []],
      ['INTERRUPTED', []],
      ['CANCELLED', []],
      ['INTERRUPTION_REQUIRED', ['interrupt']],
    ]);
    expect(runCommands(DOCTOR, reviewed, run('PREPARED'))).toEqual([]);
    const done = item({ processingStatus: 'COMPLETED', processingId: U('41') });
    expect(recordOffered(TECH, reviewed, done, [])).toBe(true);
    expect(recordOffered(TECH, reviewed, done, [version()])).toBe(false);
    expect(recordOffered(TECH, reviewed, done, [version({ submitted: true, approved: false, rejectionReason: 'VALUE_REVIEW' })])).toBe(true);
    expect(recordOffered(DOCTOR, reviewed, done, [])).toBe(false);
    const released = item({ processingStatus: 'COMPLETED', processingId: U('41'), effectiveReleaseId: U('31') });
    expect(correctOffered(TECH, reviewed, released, [version({ submitted: true, approved: true, releaseId: U('31') })])).toBe(true);
    expect(correctOffered(TECH, reviewed, done, [])).toBe(false);
    expect(hasOpenVersion([version({ submitted: true, approved: true })])).toBe(true);
    expect(versionCommands(TECH, reviewed, version())).toEqual(['submit']);
    expect(versionCommands(TECH, reviewed, version({ submitted: true }))).toEqual(['verify']);
    expect(versionCommands(TECH, reviewed, version({ submitted: true, approved: true }))).toEqual(['release']);
    expect(versionCommands(TECH, reviewed, version({ submitted: true, approved: true, releaseId: U('31') }))).toEqual([]);
    expect(versionCommands(TECH, order({ status: 'COMPLETED' }), version())).toEqual([]);
    expect(['draft', 'submitted', 'approved', 'rejected', 'released'].map((s) => s)).toEqual([
      versionState(version()),
      versionState(version({ submitted: true })),
      versionState(version({ submitted: true, approved: true })),
      versionState(version({ submitted: true, approved: false, rejectionReason: 'VALUE_REVIEW' })),
      versionState(version({ submitted: true, approved: true, releaseId: U('31') })),
    ]);
  });

  it('value entry: exact canonical decimals with the configured unit; choices; text bounds; missing required listed', () => {
    const components = toComponents({
      components: [
        { componentId: U('71'), code: 'VALUE_A', label: 'Value', kind: 'NUMERIC', required: true, unit: 'unit-a', choices: null },
        { componentId: U('72'), code: 'CODE_A', label: 'Coded', kind: 'CODED', required: true, unit: null, choices: ['CHOICE_1', 'CHOICE_2'] },
        { componentId: U('73'), code: 'NOTE_A', label: 'Note', kind: 'TEXT', required: false, unit: null, choices: null },
      ],
    })!.components;
    expect(checkValues(components, { VALUE_A: ' 007,50 ', CODE_A: 'CHOICE_2', NOTE_A: 'x' })).toEqual({
      values: { VALUE_A: { value: '7.5', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_2' }, NOTE_A: { value: 'x' } },
      invalid: [],
      missingRequired: [],
    });
    expect(checkValues(components, {})).toEqual({ values: {}, invalid: [], missingRequired: ['VALUE_A', 'CODE_A'] });
    expect(checkValues(components, { VALUE_A: '1', CODE_A: 'choice_1', NOTE_A: 'a\u0007b' }).invalid).toEqual(['CODE_A', 'NOTE_A']);
    expect(checkValues(components, { VALUE_A: '1', CODE_A: 'CHOICE_1', NOTE_A: 'x'.repeat(241) }).invalid).toEqual(['NOTE_A']);
  });
});

// ---------------------------------------------------------------- API

describe('the API sends only the published fields', () => {
  const sent: { op: string; body: unknown; pathParams: unknown; query: unknown; key: unknown }[] = [];
  const fake = (pages?: (op: string, query: Record<string, string>) => unknown) =>
    (async (op: string, o: { body?: unknown; pathParams?: unknown; query?: Record<string, string>; idempotencyKey?: string }) => {
      sent.push({ op, body: o.body, pathParams: o.pathParams, query: o.query, key: o.idempotencyKey });
      if (op === 'readLaboratoryOrder') return { ok: true, status: 200, data: { data: { ...ORDER, version: 3 } }, requestId: 'r' };
      if (pages && op.startsWith('readLaboratory')) return { ok: true, status: 200, data: pages(op, o.query ?? {}), requestId: 'r' };
      return {
        ok: true,
        status: 200,
        data: { data: { orderId: U('1'), itemId: U('11'), dependencyId: U('12'), assignmentId: U('13'), eventId: U('14'), specimenId: U('15'), processingId: U('16'), versionId: U('17'), releaseId: U('18'), acknowledgementId: U('19') } },
        requestId: 'r',
      };
    }) as unknown as HospitalCall;
  beforeEach(() => {
    sent.length = 0;
  });

  it('bodies: absent optional fields are omitted (never null, never false); the release policy is sent only when declared', async () => {
    const api = createLaboratoryApi(fake());
    const base = { orderId: U('1'), version: 3 };
    const actions: LaboratoryAction[] = [
      { kind: 'release', ...base, versionId: U('21'), important: true, acknowledgementRequired: null },
      { kind: 'release', ...base, versionId: U('21'), important: false, acknowledgementRequired: false },
      { kind: 'prepare', ...base, itemId: U('11'), specimenId: U('42'), assetId: null },
      { kind: 'prepare', ...base, itemId: U('11'), specimenId: U('42'), assetId: U('81') },
      { kind: 'collect', ...base, specimenId: U('42'), accession: null, occurredAt: null },
      { kind: 'receive', ...base, specimenId: U('42'), accession: 'SYN-ACC-1', occurredAt: '2027-05-10T09:00:00+02:00' },
      { kind: 'evaluate', ...base, specimenId: U('42'), accession: null, occurredAt: null, decision: 'REJECTED', reason: 'TYPE_MISMATCH' },
      { kind: 'evaluate', ...base, specimenId: U('42'), accession: null, occurredAt: null, decision: 'ACCEPTED' },
      { kind: 'verify', ...base, versionId: U('21'), approve: false, reason: 'VALUE_REVIEW' },
      { kind: 'verify', ...base, versionId: U('21'), approve: true },
      { kind: 'record', ...base, itemId: U('11'), values: { VALUE_A: { value: '0.100000000000000001', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } } },
      { kind: 'correct', ...base, itemId: U('11'), priorReleaseId: U('31'), reason: 'VALUE_CORRECTION', values: { CODE_A: { value: 'CHOICE_2' } } },
      { kind: 'respond', ...base, itemId: U('11'), assignmentId: U('13'), accept: false },
      { kind: 'createOrder', draft: { patientId: U('2'), encounterId: U('3'), sourceDepartmentId: U('6'), departmentId: U('5'), testIds: [U('51')] } },
    ];
    for (const [n, a] of actions.entries()) await api.send(a, U(`9${n}`));
    expect(sent.map((s) => [s.op, s.body])).toEqual([
      ['releaseResultLaboratory', { version: 3, important: true }],
      ['releaseResultLaboratory', { version: 3, important: false, acknowledgementRequired: false }],
      ['prepareProcessingLaboratory', { version: 3, specimenId: U('42') }],
      ['prepareProcessingLaboratory', { version: 3, specimenId: U('42'), assetId: U('81') }],
      ['collectSpecimenLaboratory', { version: 3 }],
      ['receiveSpecimenLaboratory', { version: 3, accession: 'SYN-ACC-1', occurredAt: '2027-05-10T09:00:00+02:00' }],
      ['evaluateSpecimenLaboratory', { version: 3, decision: 'REJECTED', reason: 'TYPE_MISMATCH' }],
      ['evaluateSpecimenLaboratory', { version: 3, decision: 'ACCEPTED' }],
      ['verifyResultLaboratory', { version: 3, approve: false, reason: 'VALUE_REVIEW' }],
      ['verifyResultLaboratory', { version: 3, approve: true }],
      ['recordResultLaboratory', { version: 3, values: { VALUE_A: { value: '0.100000000000000001', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } } }],
      ['correctResultLaboratory', { version: 3, values: { CODE_A: { value: 'CHOICE_2' } }, priorReleaseId: U('31'), reason: 'VALUE_CORRECTION' }],
      ['respondAssignmentLaboratory', { version: 3, accept: false }],
      ['createOrderLaboratory', { patientId: U('2'), encounterId: U('3'), sourceDepartmentId: U('6'), departmentId: U('5'), testIds: [U('51')] }],
    ]);
    expect(sent[12].pathParams).toEqual({ itemId: U('11'), assignmentId: U('13') });
    expect(sent.every((s, n) => s.key === U(`9${n}`))).toBe(true);
  });

  it('consequential acts re-read the order version first and stop locally when it changed; others are sent directly', async () => {
    const api = createLaboratoryApi(fake());
    const stale = await api.run({ kind: 'acknowledge', orderId: U('1'), version: 2, releaseId: U('31') }, U('99'));
    expect(stale.ok ? '' : stale.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(sent.map((s) => s.op)).toEqual(['readLaboratoryOrder']);
    sent.length = 0;
    ok(await api.run({ kind: 'acknowledge', orderId: U('1'), version: 3, releaseId: U('31') }, U('98')));
    expect(sent.map((s) => s.op)).toEqual(['readLaboratoryOrder', 'acknowledgeResultLaboratory']);
    sent.length = 0;
    ok(await api.run({ kind: 'start', orderId: U('1'), version: 2, processingId: U('41') }, U('97')));
    expect(sent.map((s) => s.op)).toEqual(['startProcessingLaboratory']);
    expect(CONSEQUENTIAL_LABORATORY_ACTIONS).toEqual(REVALIDATED_LABORATORY_ACTIONS);
    for (const k of ['cancelItem', 'completeOrder', 'evaluate', 'replaceSpecimen', 'cancelPreparation', 'finish', 'interrupt', 'verify', 'release', 'correct', 'acknowledge'] as const) expect(CONSEQUENTIAL_LABORATORY_ACTIONS).toContain(k);
    expect(CONSEQUENTIAL_LABORATORY_ACTIONS).not.toContain('start');
    expect(resultFieldOf('acknowledge')).toBe('acknowledgementId');
    expect(resultFieldOf('correct')).toBe('versionId');
    const a: LaboratoryAction = { kind: 'acknowledge', orderId: U('1'), version: 3, releaseId: U('31') };
    expect(sameLaboratoryAction(a, { kind: 'acknowledge', orderId: U('1'), version: 3, releaseId: U('31') })).toBe(true);
    expect(sameLaboratoryAction(a, { kind: 'acknowledge', orderId: U('1'), version: 3, releaseId: U('32') })).toBe(false);
  });

  it('reads: filters and includeHistory are sent only when set; a specimen outside the scanned pages is "not found"; long version histories are truncated', async () => {
    const page = (data: unknown[], hasMore: boolean) => ({ data, meta: { requestId: 'r', pagination: { limit: 100, hasMore, nextCursor: hasMore ? `c${sent.length}` : null } } });
    const api = createLaboratoryApi(fake((op) => (op === 'readLaboratorySpecimens' ? page([SPECIMEN], sent.length < 3) : page([VERSION], true))));
    await api.ordersPage({ departmentId: null, encounterId: null })({ cursor: null, limit: 20 });
    await api.ordersPage({ departmentId: U('5'), encounterId: U('3') })({ cursor: 'c', limit: 20 });
    await api.releasesPage(false)(U('1'))({ cursor: null, limit: 20 });
    await api.releasesPage(true)(U('1'))({ cursor: null, limit: 20 });
    expect(sent.map((s) => s.query)).toEqual([{ limit: '20' }, { limit: '20', cursor: 'c', departmentId: U('5'), encounterId: U('3') }, { limit: '20' }, { limit: '20', includeHistory: 'true' }]);
    sent.length = 0;
    const found = await api.specimen(U('1'), U('42'));
    expect(found.ok && found.data.specimenId).toBe(U('42'));
    expect(sent).toHaveLength(1);
    sent.length = 0;
    const missing = await api.specimen(U('1'), U('99'));
    expect(missing.ok ? '' : missing.error.code).toBe('RESOURCE_NOT_FOUND');
    expect(sent).toHaveLength(3);
    sent.length = 0;
    const versions = await api.allVersions(U('11'));
    expect(versions.ok && versions.data.truncated).toBe(true);
    expect(sent).toHaveLength(10);
  });

  it('a specimen scan stopped at its page limit is stated as such, never as "not found" (no silent truncation)', async () => {
    const page = (data: unknown[], hasMore: boolean) => ({ data, meta: { requestId: 'r', pagination: { limit: 100, hasMore, nextCursor: hasMore ? `c${sent.length}` : null } } });
    // Every page reports more: the scan stops after 10 pages of 100 without having seen all specimens.
    const endless = createLaboratoryApi(fake(() => page([SPECIMEN], true)));
    const limited = ok(await endless.specimenLookup(U('1'), U('99')));
    expect(limited).toEqual({ specimen: null, scanLimitReached: true });
    expect(sent).toHaveLength(10);
    sent.length = 0;
    const wrapped = await endless.specimen(U('1'), U('99'));
    expect(wrapped.ok).toBe(false);
    expect(wrapped.ok ? 'ok' : [wrapped.status, wrapped.error.code, wrapped.error.category]).toEqual([null, null, 'unknown']);
    sent.length = 0;
    // A complete scan without it is a plain miss; a hit is returned with the flag off.
    const complete = createLaboratoryApi(fake(() => page([SPECIMEN], false)));
    expect(ok(await complete.specimenLookup(U('1'), U('99')))).toEqual({ specimen: null, scanLimitReached: false });
    expect(ok(await complete.specimenLookup(U('1'), U('42')))).toEqual({ specimen: expect.objectContaining({ specimenId: U('42') }), scanLimitReached: false });
  });
});

function ok<T>(r: { ok: boolean; data?: T }): T {
  if (!r.ok) throw new Error('expected success');
  return r.data as T;
}

// ---------------------------------------------------------------- i18n

describe('every label exists in both languages with the same placeholders', () => {
  const sq = hsSq as Record<string, string>;
  const en = hsEn as Record<string, string>;
  const labKeys = Object.keys(hsSq).filter((k) => k.startsWith('lab.') || k.startsWith('workspace.laboratory.'));

  it('every published value set, perspective, command and confirmation is labelled in sq and en', () => {
    const keys = [
      ...KNOWN_ORDER_STATUSES.map((x) => `lab.orderStatus.${x}`),
      ...KNOWN_TASK_STATUSES.map((x) => `lab.task.${x}`),
      ...STAGES.map((x) => `lab.stage.${x}`),
      ...CUSTODY_KINDS.map((x) => `lab.custody.${x}`),
      ...PROCESSING_STATUSES.map((x) => `lab.run.${x}`),
      ...['draft', 'submitted', 'approved', 'rejected', 'released'].map((x) => `lab.version.${x}`),
      ...SPECIMEN_REJECTION_REASONS.map((x) => `lab.specimenReason.${x}`),
      ...VERIFY_REJECTION_REASONS.map((x) => `lab.verifyReason.${x}`),
      ...CORRECTION_REASONS.map((x) => `lab.correctionReason.${x}`),
      ...CANCEL_REASONS.map((x) => `lab.cancelReason.${x}`),
      ...DEPENDENCY_RULES.map((x) => `lab.dependency.${x}`),
      ...EVALUATION_DECISIONS.map((x) => `lab.decision.${x}`),
      ...['collect', 'handover', 'transfer', 'receive', 'evaluate', 'replace'].map((x) => `lab.specimen.next.${x}`),
      ...['required', 'notRequired', 'unspecified'].map((x) => `lab.form.ackPolicy.${x}`),
      ...LABORATORY_PERSPECTIVES.map((x) => `lab.perspective.${x}`),
      ...['collect', 'handover', 'transfer', 'start', 'cancelPreparation', 'finish', 'interrupt'].map((x) => `lab.cmd.${x}`),
      ...['completeOrder', 'cancelItem', 'accept', 'reject', 'replaceSpecimen', 'decline', 'cancelPreparation', 'finish', 'interrupt', 'approve', 'release', 'correct', 'acknowledge'].flatMap((x) => [`lab.cmd.${x}.title`, `lab.cmd.${x}.body`]),
      'workspace.laboratory.title',
      'workspace.laboratory.description',
    ];
    for (const k of keys) expect({ k, sq: !!sq[k]?.trim(), en: !!en[k]?.trim() }).toEqual({ k, sq: true, en: true });
    expect(Object.keys(hsEn).sort()).toEqual(Object.keys(hsSq).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of labKeys) expect({ k, v: vars(en[k]) }).toEqual({ k, v: vars(sq[k]) });
    for (const k of labKeys) expect({ k, sq: sq[k].trim() !== '', en: en[k].trim() !== '' }).toEqual({ k, sq: true, en: true });
  });

  it('every literal laboratory key used by the feature and its routes exists in both languages', () => {
    const files = [
      ...fs.readdirSync(path.join(__dirname)).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => path.join(__dirname, f)),
      ...fs.readdirSync(path.join(__dirname, 'screens')).map((f) => path.join(__dirname, 'screens', f)),
    ];
    const used = new Set<string>();
    for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/'((?:lab|workspace\.laboratory)\.[A-Za-z0-9_.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
    expect(used.size).toBeGreaterThan(150);
    for (const k of used) expect({ k, sq: !!sq[k], en: !!en[k] }).toEqual({ k, sq: true, en: true });
  });

  it('no text or code interprets a result (no range, flag, abnormal / critical label, trend or recommendation)', () => {
    for (const k of labKeys) expect({ k, en: /abnormal|critical|panic|recommend|reference range|normal range/i.test(en[k]), sq: /anormal|kritik|rekomand/i.test(sq[k]) }).toEqual({ k, en: false, sq: false });
    const code = (f: string) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const files = [
      ...fs.readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => path.join(__dirname, f)),
      ...fs.readdirSync(path.join(__dirname, 'screens')).map((f) => path.join(__dirname, 'screens', f)),
    ];
    for (const f of files) expect({ f: path.basename(f), hit: /abnormal|critical|referenceRange|normalRange|trend|isHigh|isLow/i.exec(code(f))?.[0] ?? null }).toEqual({ f: path.basename(f), hit: null });
  });
});

// ---------------------------------------------------------------- the 37 operations

describe('the 37 operations: workspace, mapping document', () => {
  it('the laboratory operations are exactly the workspace operations', () => {
    expect(LABORATORY_OPERATION_IDS).toHaveLength(37);
    expect(new Set(LABORATORY_OPERATION_IDS).size).toBe(37);
    expect([...LABORATORY_OPERATION_IDS].sort()).toEqual([...workspaceById('laboratory').operations].sort());
    for (const id of LABORATORY_OPERATION_IDS) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/laboratory/')).toBe(true);
  });

  it('SCREEN_OPERATION_MAPPING § C lists every Laboratory operation exactly once (37 rows)', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const section = doc.split(/^## /m).find((s) => s.startsWith('C Laboratory'))!;
    expect(section).toBeDefined();
    const rows = section
      .split(/\r?\n/)
      .map((l) => /^\| `?([a-z][A-Za-z]+)`? \|/.exec(l)?.[1])
      .filter((id): id is string => !!id && id !== 'operationId');
    expect(rows).toHaveLength(37);
    expect(new Set(rows).size).toBe(37);
    expect([...rows].sort()).toEqual([...LABORATORY_OPERATION_IDS].sort());
    for (const id of rows) expect(OPERATIONS[id as OperationId]).toBeDefined();
  });
});
