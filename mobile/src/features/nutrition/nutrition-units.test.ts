/**
 * P16.08-F units: the Nutrition projections fail closed (a missing nullable
 * field, a wrong shape, an impossible date, a missing version), eligibility
 * and allergy evidence are shown as returned (REVIEW_REQUIRED ≠
 * MISSING_INFORMATION; no recorded allergy is never "no known allergies"),
 * commands are offered from codes and returned state only (stale evidence is
 * never issued), the API sends only the published fields with the published
 * page bound (99) and re-reads before consequential acts, no source names
 * consumption or recommends a diet, and the 45 operations are exactly the
 * published `/nutrition/` paths.
 *
 * Synthetic identifiers only (`5e760000-`).
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { NU_CODES, NU } from '@/test-utils/services-backend';

import type { HospitalCall } from '../care/api-helpers';
import { canOpenNutritionHome, NUTRITION_PERSPECTIVES, nutritionPerspectives } from './nutrition-access';
import { CONSEQUENTIAL_NUTRITION_ACTIONS, createNutritionApi, NUTRITION_PAGE_MAX, nutritionPageValidator, REVALIDATED_NUTRITION_ACTIONS, resultFieldOf, sameNutritionAction, type NutritionAction } from './nutrition-api';
import {
  ELIGIBILITY,
  isLocalDate,
  NUTRITION_OPERATION_IDS,
  toCapacity,
  toCatalogEntry,
  toCustody,
  toDietAuthorization,
  toHistoryEntry,
  toMealRevision,
  toPreparation,
  toRequest,
  toRequestRow,
  toRestriction,
  toSensitivity,
  toService,
} from './nutrition-contracts';
import {
  allergySection,
  approveOffered,
  cancelOffered,
  completeOffered,
  deliverOffered,
  eligibilityShown,
  issueOffered,
  portionShown,
  prepareOffered,
  provenanceOf,
  receiptOffered,
  resolveOffered,
  verifyOffered,
} from './nutrition-presentation';

const U = (n: string) => `5e760000-0000-4000-8000-${n.padStart(12, '0')}`;
const AT = '2027-05-10T07:00:00.000Z';
const perms = (...codes: readonly string[]) => parseEffectivePermissions(NU.h1, { permissions: [...codes] });
const STAFF = perms(...NU_CODES.staff);
const PATIENT = perms(...NU_CODES.patient);
const NURSE = perms(...NU_CODES.nurse);
const DOCTOR = perms(...NU_CODES.doctor);
const without = (o: Record<string, unknown>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

const REQUEST = {
  requestId: U('1'),
  requestStatus: 'OPEN',
  taskStatus: 'IN_PROGRESS',
  version: 4,
  selectionId: U('2'),
  selectionRevision: 1,
  mealRevisionId: U('e5'),
  displayName: 'SYN-MEAL-A',
  portions: 1,
  eligibility: 'NO_KNOWN_CONFLICT',
  reviewApproved: true,
  reservationId: U('4'),
  portionStatus: 'HELD',
  preparationId: null,
  preparationApproved: null,
  verificationCurrent: false,
  issueId: null,
  deliveryId: null,
  receiptAccepted: null,
  roomId: null,
  openExceptionId: null,
};
const request = (over: Record<string, unknown> = {}) => toRequest({ ...REQUEST, ...over })!;
const SENSITIVITY = { sensitivityId: U('7c'), evidenceId: U('7d'), allergenId: U('e0'), kind: 'ALLERGY', evidenceStatus: 'REPORTED', currentStatus: 'REPORTED', source: 'PATIENT', revision: 1, priorId: null, recordedAt: AT };
const PREPARATION = { preparationId: U('5'), selectionId: U('2'), reservationId: U('4'), revision: 1, portions: 1, contextVersion: 2, preparedByStaffId: U('c1'), preparedAt: AT, approved: null, rejectionReason: null, verifiedByStaffId: null, verifiedAt: null };
const CUSTODY = { issueId: U('6'), preparationId: U('5'), issuedByStaffId: U('c1'), issuedAt: AT, deliveryId: null, deliveredByStaffId: null, deliveredAt: null, accepted: null, reportedPortions: null, receivedAt: null, receivedByStaffId: null, receiptSource: null };

// ---------------------------------------------------------------- projections

describe('projections fail closed', () => {
  it('request: every published nullable field must be present; versions are whole numbers; portions are positive integers', () => {
    expect(request()).toMatchObject({ requestId: U('1'), eligibility: 'NO_KNOWN_CONFLICT', verificationCurrent: false });
    for (const k of ['reviewApproved', 'reservationId', 'portionStatus', 'preparationId', 'preparationApproved', 'issueId', 'deliveryId', 'receiptAccepted', 'roomId', 'openExceptionId', 'verificationCurrent']) expect(toRequest(without(REQUEST, k))).toBeNull();
    for (const [k, v] of [
      ['version', -1],
      ['version', 1.5],
      ['portions', 0],
      ['portions', '1'],
      ['eligibility', 'no_known_conflict'],
      ['verificationCurrent', null],
      ['reservationId', 'not-a-uuid'],
    ] as const)
      expect(toRequest({ ...REQUEST, [k]: v })).toBeNull();
    // There is no consumption field to project.
    expect(Object.keys(request()).filter((k) => /consum|eaten|intake/i.test(k))).toEqual([]);
  });

  it('catalog, meal, service, capacity: returned integers are not recomputed; dates must exist; declarations are the published enum', () => {
    const ENTRY = { offerId: U('b2'), serviceId: U('b1'), mealRevisionId: U('e5'), mealCode: 'SYN_MEAL_A', displayName: 'SYN-MEAL-A', periodCode: 'SYN_LUNCH', opensAt: AT, closesAt: AT, declaredCapacity: 3, availablePortions: 2, offerVersion: 1 };
    expect(toCatalogEntry(ENTRY)).toEqual(ENTRY);
    expect(toCatalogEntry({ ...ENTRY, declaredCapacity: -1 })).toBeNull();
    expect(toCatalogEntry(without(ENTRY, 'availablePortions'))).toBeNull();
    const MEAL = { mealRevisionId: U('e5'), mealId: U('e4'), revision: 1, displayName: 'SYN-MEAL-A', categoryCode: 'SYN_C', textureCode: 'SYN_T', compositionComplete: true, declarationsComplete: false, ingredients: [], allergens: [{ allergenId: U('e0'), declaration: 'UNKNOWN' }] };
    expect(toMealRevision(MEAL)).toMatchObject({ declarationsComplete: false, allergens: [{ declaration: 'UNKNOWN' }] });
    expect(toMealRevision({ ...MEAL, allergens: [{ allergenId: U('e0'), declaration: 'NONE' }] })).toBeNull();
    expect(toMealRevision({ ...MEAL, ingredients: [{ id: U('e2'), ingredientId: U('e1'), label: 'SYN', declarationsComplete: true }] })).toBeNull();
    const SERVICE = { serviceId: U('b1'), serviceDate: '2027-05-10', timeZone: 'Europe/Berlin', periodCode: 'SYN_LUNCH', startsAt: AT, endsAt: AT, version: 1 };
    expect(toService(SERVICE)).toEqual(SERVICE);
    expect(toService({ ...SERVICE, serviceDate: '2027-02-29' })).toBeNull();
    expect(isLocalDate('2028-02-29')).toBe(true);
    expect(toCapacity({ offerId: U('b2'), capacity: 3, committed: 1, historicalCommitments: '4', consistent: true, version: 2 })).toMatchObject({ committed: 1, historicalCommitments: '4' });
    expect(toCapacity({ offerId: U('b2'), capacity: 3, committed: 1, historicalCommitments: 4, consistent: true, version: 2 })).toBeNull();
    expect(toRequestRow({ requestId: U('1'), serviceDate: '2027-05-10', periodCode: 'SYN_LUNCH', requesterSource: 'CARE', version: 0, requestStatus: 'OPEN' })).not.toBeNull();
    expect(toHistoryEntry({ eventType: 'x'.repeat(101), resourceId: U('1'), recordedAt: AT })).toBeNull();
  });

  it('dietary context: provenance and revision links are required; a missing allergen is null, never omitted', () => {
    expect(toSensitivity(SENSITIVITY)).toMatchObject({ source: 'PATIENT', revision: 1, priorId: null });
    expect(toSensitivity({ ...SENSITIVITY, allergenId: null })).toMatchObject({ allergenId: null });
    for (const k of ['allergenId', 'priorId', 'source', 'evidenceStatus', 'recordedAt']) expect(toSensitivity(without(SENSITIVITY, k))).toBeNull();
    const DIET = { authorizationId: U('7a'), dietId: U('e3'), revision: 2, validFrom: AT, validUntil: null, supersededAt: null, priorId: U('7b') };
    expect(toDietAuthorization(DIET)).toEqual(DIET);
    expect(toDietAuthorization(without(DIET, 'supersededAt'))).toBeNull();
    const R = { restrictionId: U('7b'), kind: 'ALLERGEN', ingredientId: null, allergenId: U('e0'), policyCode: null, validFrom: AT, validUntil: null, revokedAt: null, priorId: null };
    expect(toRestriction(R)).toEqual(R);
    expect(toRestriction(without(R, 'policyCode'))).toBeNull();
    expect(toPreparation(PREPARATION)).toMatchObject({ contextVersion: 2, approved: null });
    expect(toPreparation({ ...PREPARATION, contextVersion: -1 })).toBeNull();
    expect(toCustody(CUSTODY)).toMatchObject({ deliveryId: null, accepted: null });
    expect(toCustody(without(CUSTODY, 'receiptSource'))).toBeNull();
  });
});

// ---------------------------------------------------------------- presentation

describe('presentation keeps the boundaries', () => {
  it('eligibility: six distinct published outcomes with distinct texts; REVIEW_REQUIRED is not MISSING_INFORMATION; an unknown value is shown as returned; approval only on NO_KNOWN_CONFLICT', () => {
    const keys = ELIGIBILITY.map((e) => eligibilityShown(e).key);
    expect(new Set(keys).size).toBe(6);
    expect(eligibilityShown('REVIEW_REQUIRED').key).not.toBe(eligibilityShown('MISSING_INFORMATION').key);
    expect(eligibilityShown('REVIEW_REQUIRED').key).toBe('nu.eligibility.REVIEW_REQUIRED');
    expect(eligibilityShown('MISSING_INFORMATION').key).toBe('nu.eligibility.MISSING_INFORMATION');
    expect(eligibilityShown('SOMETHING_NEW')).toEqual({ key: 'nu.status.unrecognised', tone: 'neutral', raw: 'SOMETHING_NEW' });
    expect(eligibilityShown('NO_KNOWN_CONFLICT').tone).toBe('success');
    expect(ELIGIBILITY.filter((e) => e !== 'NO_KNOWN_CONFLICT').every((e) => eligibilityShown(e).tone !== 'success')).toBe(true);
    const unreviewed = request({ reviewApproved: null, portionStatus: null, reservationId: null, taskStatus: 'PENDING' });
    expect(ELIGIBILITY.map((e) => approveOffered(STAFF, { ...unreviewed, eligibility: e }))).toEqual([true, false, false, false, false, false]);
    expect(approveOffered(NURSE, unreviewed)).toBe(false);
    expect(portionShown('RETAINED').key).toBe('nu.portion.RETAINED');
    expect(portionShown('NEW')).toMatchObject({ key: 'nu.status.unrecognised', raw: 'NEW' });
  });

  it('allergies: an empty list is "nothing recorded", never "no known allergies"; an unidentified allergen is counted for review; provenance is kept whole', () => {
    expect(allergySection([])).toEqual({ state: 'nothingRecorded' });
    const s = toSensitivity(SENSITIVITY)!;
    const unknown = toSensitivity({ ...SENSITIVITY, sensitivityId: U('7f'), allergenId: null })!;
    const disputed = toSensitivity({ ...SENSITIVITY, sensitivityId: U('7e'), currentStatus: 'DISPUTED' })!;
    expect(allergySection([s, unknown, disputed])).toEqual({ state: 'recorded', unidentified: 1, disputed: 1 });
    expect(provenanceOf(s)).toEqual({ source: 'PATIENT', evidenceStatus: 'REPORTED', currentStatus: 'REPORTED', revision: 1, priorId: null, recordedAt: AT });
  });

  it('stale evidence is never issued or delivered; a new preparation is offered instead', () => {
    const verifiedCurrent = request({ preparationId: U('5'), preparationApproved: true, verificationCurrent: true, taskStatus: 'VERIFIED' });
    const verifiedStale = { ...verifiedCurrent, verificationCurrent: false };
    expect(issueOffered(STAFF, verifiedCurrent)).toBe(true);
    expect(issueOffered(STAFF, verifiedStale)).toBe(false);
    expect(prepareOffered(STAFF, verifiedCurrent)).toBe(false);
    expect(prepareOffered(STAFF, verifiedStale)).toBe(true);
    expect(prepareOffered(STAFF, request({ preparationId: U('5'), preparationApproved: false }))).toBe(true);
    const issued = { ...verifiedCurrent, issueId: U('6') };
    expect(deliverOffered(STAFF, issued)).toBe(true);
    expect(deliverOffered(STAFF, { ...issued, verificationCurrent: false })).toBe(false);
    expect(issueOffered(PATIENT, verifiedCurrent)).toBe(false);
  });

  it('independent verification, receipt ≠ completion, cancellation before preparation, exception decided by another actor', () => {
    const r = request({ preparationId: U('5'), taskStatus: 'PENDING_VERIFICATION' });
    const x = toPreparation(PREPARATION)!;
    expect(verifyOffered(STAFF, r, x, new Set())).toBe(true);
    expect(verifyOffered(STAFF, r, x, new Set([U('5')]))).toBe(false);
    expect(verifyOffered(STAFF, r, { ...x, approved: true }, new Set())).toBe(false);
    expect(verifyOffered(STAFF, r, { ...x, preparationId: U('55') }, new Set())).toBe(false);
    const delivered = request({ issueId: U('6'), deliveryId: U('8'), preparationId: U('5') });
    expect(receiptOffered(PATIENT, delivered)).toBe(true);
    expect(receiptOffered(NURSE, delivered)).toBe(true);
    expect(receiptOffered(DOCTOR, delivered)).toBe(false);
    expect(completeOffered(STAFF, delivered)).toBe(false);
    expect(completeOffered(STAFF, { ...delivered, receiptAccepted: true })).toBe(true);
    expect(completeOffered(STAFF, { ...delivered, receiptAccepted: true, openExceptionId: U('9') })).toBe(false);
    expect(cancelOffered(NURSE, request({ preparationId: null }))).toBe(true);
    expect(cancelOffered(NURSE, request({ preparationId: U('5') }))).toBe(false);
    const withException = request({ openExceptionId: U('9') });
    expect(resolveOffered(STAFF, withException, new Set())).toBe(true);
    expect(resolveOffered(STAFF, withException, new Set([U('9')]))).toBe(false);
  });

  it('perspectives come from codes only, in order', () => {
    expect(NUTRITION_PERSPECTIVES).toHaveLength(32);
    expect(nutritionPerspectives(perms())).toEqual([]);
    expect(canOpenNutritionHome(perms())).toBe(false);
    expect(nutritionPerspectives(perms('nutrition.request.create.self'))).toEqual(['requester']);
    expect(nutritionPerspectives(perms('nutrition.request.create.assisted'))).toEqual(['requester']);
    expect(nutritionPerspectives(perms('nutrition.menu.manage'))).toEqual(['menuManager']);
    expect(nutritionPerspectives(perms('nutrition.menu.manage', 'nutrition.capacity.manage'))).toEqual(['menuManager', 'offerManager']);
  });
});

// ---------------------------------------------------------------- API

describe('the API sends only the published fields', () => {
  const sent: { op: string; body: unknown; pathParams: unknown; query: unknown; key: unknown }[] = [];
  let current: Record<string, unknown> = { ...REQUEST };
  let context = 3;
  const RESULT = Object.fromEntries(
    ['allergenId', 'ingredientId', 'ingredientRevisionId', 'dietId', 'mealId', 'mealRevisionId', 'serviceId', 'offerId', 'hospitalId', 'authorizationId', 'restrictionId', 'sensitivityId', 'evidenceId', 'preferenceId', 'requestId', 'selectionId', 'assignmentId', 'reservationId', 'preparationId', 'issueId', 'deliveryId', 'exceptionId'].map((k, n) => [k, U(`a${n}`)]),
  );
  const fake = (pages?: (op: string, q: Record<string, string>) => unknown): HospitalCall =>
    (async (op: string, o: { body?: unknown; pathParams?: unknown; query?: Record<string, string>; idempotencyKey?: string }) => {
      sent.push({ op, body: o.body, pathParams: o.pathParams, query: o.query, key: o.idempotencyKey });
      if (op === 'readNutritionRequest') return { ok: true, status: 200, data: { data: current }, requestId: 'r' };
      if (op === 'readNutritionContext') return { ok: true, status: 200, data: { data: { contextVersion: context } }, requestId: 'r' };
      if (pages && op.startsWith('readNutrition')) return { ok: true, status: 200, data: pages(op, o.query ?? {}), requestId: 'r' };
      return { ok: true, status: 200, data: { data: RESULT }, requestId: 'r' };
    }) as unknown as HospitalCall;
  const page = (data: unknown[], hasMore: boolean, limit = 99) => ({ data, meta: { requestId: U('fe'), pagination: { limit, hasMore, nextCursor: hasMore ? `c${sent.length}` : null } } });
  beforeEach(() => {
    sent.length = 0;
    current = { ...REQUEST };
    context = 3;
  });

  it('bodies: optional nullable fields are omitted when absent (never null); path identifiers never leak into bodies; the version each contract publishes is sent', async () => {
    const api = createNutritionApi(fake());
    const p = { patientId: U('fa1'), encounterId: U('fe1') };
    const on = { requestId: U('1'), version: 4 };
    const actions: NutritionAction[] = [
      { kind: 'reportSensitivity', ...p, allergenId: null, sensitivityKind: 'INTOLERANCE', source: 'CARE', sourceReference: null },
      { kind: 'recordRestriction', ...p, restrictionKind: 'ORAL_HOLD', ingredientId: null, allergenId: null, policyCode: null, validFrom: null, validUntil: null, replacesId: null, sourceReference: 'SYN-R', contextVersion: 3 },
      { kind: 'authorizeDiet', ...p, dietId: U('e3'), validUntil: null, sourceReference: 'SYN-A', version: 3 },
      { kind: 'createRequest', ...p, offerId: U('b2'), portions: 2, preferenceId: null, source: 'PATIENT' },
      { kind: 'reviewRequest', ...on, approved: true },
      { kind: 'reviewRequest', ...on, approved: false, reason: 'REVIEW_REQUIRED' },
      { kind: 'verifyPreparation', ...on, preparationId: U('5'), approved: true },
      { kind: 'confirmDelivery', ...on, deliveryId: U('8'), accepted: true, reportedPortions: 1, source: 'CARE' },
    ];
    for (const a of actions) await api.send(a, U('99'));
    expect(sent.map((s) => [s.op, s.body, s.pathParams])).toEqual([
      ['reportSensitivityNutrition', { kind: 'INTOLERANCE', source: 'CARE' }, p],
      ['recordRestrictionNutrition', { kind: 'ORAL_HOLD', sourceReference: 'SYN-R', contextVersion: 3 }, p],
      ['authorizeDietNutrition', { dietId: U('e3'), sourceReference: 'SYN-A', version: 3 }, p],
      ['createRequestNutrition', { ...p, offerId: U('b2'), portions: 2, source: 'PATIENT' }, undefined],
      ['reviewRequestNutrition', { approved: true, version: 4 }, { requestId: U('1') }],
      ['reviewRequestNutrition', { approved: false, reason: 'REVIEW_REQUIRED', version: 4 }, { requestId: U('1') }],
      ['verifyPreparationNutrition', { approved: true, version: 4 }, { requestId: U('1'), preparationId: U('5') }],
      ['confirmDeliveryNutrition', { accepted: true, reportedPortions: 1, source: 'CARE', version: 4 }, { requestId: U('1'), deliveryId: U('8') }],
    ]);
    expect(sent.every((s) => s.key === U('99'))).toBe(true);
    expect(resultFieldOf('issueMeal')).toBe('issueId');
    expect(resultFieldOf('decideSensitivity')).toBe('evidenceId');
    const a: NutritionAction = { kind: 'completeRequest', ...on };
    expect(sameNutritionAction(a, { kind: 'completeRequest', ...on })).toBe(true);
    expect(sameNutritionAction(a, { kind: 'completeRequest', requestId: U('1'), version: 5 })).toBe(false);
  });

  it('consequential acts re-read their governing version first and stop locally when it changed; issue and delivery also stop when the verification is not current', async () => {
    for (const k of ['issueMeal', 'recordDelivery', 'prepareMeal', 'verifyPreparation', 'confirmDelivery', 'completeRequest', 'authorizeDiet', 'recordRestriction', 'revokeRestriction', 'decideSensitivity'] as const) expect(REVALIDATED_NUTRITION_ACTIONS).toContain(k);
    expect(CONSEQUENTIAL_NUTRITION_ACTIONS).not.toContain('createRequest');
    const api = createNutritionApi(fake());
    const stale = await api.run({ kind: 'completeRequest', requestId: U('1'), version: 3 }, U('98'));
    expect(stale.ok ? '' : stale.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(sent.map((s) => s.op)).toEqual(['readNutritionRequest']);
    sent.length = 0;
    // Same version, but the server says the verification is no longer current: nothing is sent.
    current = { ...REQUEST, preparationId: U('5'), preparationApproved: true, verificationCurrent: false };
    const notCurrent = await api.run({ kind: 'issueMeal', requestId: U('1'), version: 4, preparationId: U('5'), portions: 1, roomId: U('f1') }, U('97'));
    expect(notCurrent.ok ? '' : notCurrent.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(sent.map((s) => s.op)).toEqual(['readNutritionRequest']);
    sent.length = 0;
    current = { ...current, verificationCurrent: true };
    expect((await api.run({ kind: 'issueMeal', requestId: U('1'), version: 4, preparationId: U('5'), portions: 1, roomId: U('f1') }, U('96'))).ok).toBe(true);
    expect(sent.map((s) => s.op)).toEqual(['readNutritionRequest', 'issueMealNutrition']);
    sent.length = 0;
    // Context commands compare the patient context version.
    context = 4;
    const ctx = await api.run({ kind: 'revokeRestriction', patientId: U('fa1'), encounterId: U('fe1'), restrictionId: U('7b'), sourceReference: 'SYN-R', contextVersion: 3 }, U('95'));
    expect(ctx.ok ? '' : ctx.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(sent.map((s) => [s.op, s.pathParams])).toEqual([['readNutritionContext', { patientId: U('fa1'), encounterId: U('fe1') }]]);
  });

  it('pages: the limit sent never exceeds the published 99; filters are sent only as set; a page above 99 rows is refused', async () => {
    const api = createNutritionApi(fake(() => page([], false, 20)));
    await api.requestsPage({ departmentId: null, encounterId: null })({ cursor: null, limit: 100 });
    await api.requestsPage({ departmentId: U('d1'), encounterId: U('fe1') })({ cursor: null, limit: 20 });
    await api.historyPage(U('1'))({ cursor: null, limit: 20 });
    expect(sent.map((s) => [s.op, s.query])).toEqual([
      ['readNutritionRequests', { limit: String(NUTRITION_PAGE_MAX) }],
      ['readNutritionRequests', { limit: '20', departmentId: U('d1'), encounterId: U('fe1') }],
      ['readNutritionHistory', { limit: '20' }],
    ]);
    const ROW = { eventType: 'nutrition.request.created', resourceId: U('1'), recordedAt: AT };
    const validate = nutritionPageValidator(toHistoryEntry);
    expect(validate(page(Array.from({ length: 99 }, () => ROW), false, 99))).toBe(true);
    expect(validate(page(Array.from({ length: 100 }, () => ROW), false, 99))).toBe(false);
    expect(validate(page([ROW], false, 100))).toBe(false);
  });
});

// ---------------------------------------------------------------- sources and operations

describe('the MOCK path-parameter check (P16.08-F `serviceDate` correction) weakens no identifier', () => {
  // The MOCK validates a path value against its published schema: `format: uuid` keeps the UUID check, anything else its own
  // schema. This pins that the ONLY non-UUID path parameter of the whole pinned contract is the Nutrition catalog date, so the
  // correction cannot have loosened any identifier parameter (a new non-UUID parameter fails here and must be reviewed).
  it('every path parameter of the pinned contract is a UUID except readNutritionCatalog serviceDate (a date with its pattern)', () => {
    const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../contracts/source/docs/architecture/openapi.json'), 'utf8')) as Record<string, unknown>;
    const resolve = (x: unknown): Record<string, unknown> => {
      let v = x as Record<string, unknown>;
      while (v && typeof v.$ref === 'string') v = (v.$ref as string).replace('#/', '').split('/').reduce<Record<string, unknown>>((o, k) => o[k] as Record<string, unknown>, spec);
      return v;
    };
    const paths = spec.paths as Record<string, Record<string, { parameters?: unknown[] }>>;
    let total = 0;
    const other: string[] = [];
    for (const [p, methods] of Object.entries(paths))
      for (const [m, op] of Object.entries(methods))
        for (const raw of (typeof op === 'object' && op?.parameters) || []) {
          const x = resolve(raw);
          if (x.in !== 'path') continue;
          total++;
          const schema = resolve(x.schema);
          if (schema?.format !== 'uuid') other.push(`${m.toUpperCase()} ${p} ${String(x.name)} ${String(schema?.format)}`);
        }
    expect(total).toBeGreaterThan(400);
    expect(other).toEqual(['GET /api/v1/hospitals/nutrition/departments/{departmentId}/catalog/{serviceDate} serviceDate date']);
    expect(OPERATIONS.readNutritionCatalog.path).toBe('/api/v1/hospitals/nutrition/departments/{departmentId}/catalog/{serviceDate}');
  });
});

describe('the feature source keeps the clinical boundaries', () => {
  // P16.08-F: the scan also covers screens/ (stronger: the screens added locally are held to the
  // same wording boundary as the core files; nothing is removed from the scan).
  const screensDir = path.join(__dirname, 'screens');
  const sources = [
    ...fs
      .readdirSync(__dirname)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
      .map((f) => path.join(__dirname, f)),
    ...fs
      .readdirSync(screensDir)
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => path.join(screensDir, f)),
  ];
  it('the scan includes the five screen modules', () => {
    expect(sources.filter((f) => f.includes(`${path.sep}screens${path.sep}`))).toHaveLength(5);
  });
  const code = (f: string) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('no code names consumption, recommends, suggests or substitutes a diet or meal, or infers the absence of allergies', () => {
    for (const f of sources) {
      const c = code(f);
      expect({ f, hits: c.match(/consum|recommend|suggest|substitut|noKnownAllerg|no known allerg|allergyFree/gi) ?? [] }).toEqual({ f, hits: [] });
    }
  });

  it('the nutrition operations are exactly the published /nutrition/ paths', () => {
    expect(NUTRITION_OPERATION_IDS).toHaveLength(45);
    const published = (Object.keys(OPERATIONS) as OperationId[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/nutrition/'));
    expect([...published].sort()).toEqual([...NUTRITION_OPERATION_IDS].sort());
    const reads = NUTRITION_OPERATION_IDS.filter((id) => OPERATIONS[id].method === 'GET');
    expect([reads.length, NUTRITION_OPERATION_IDS.length - reads.length]).toEqual([14, 31]);
  });

  it('SCREEN_OPERATION_MAPPING § F lists every Nutrition operation exactly once (45 rows) with its published codes', () => {
    const doc = fs.readFileSync(path.join(__dirname, '../../../docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const section = doc.split(/^## /m).find((s) => s.startsWith('F Nutrition'))!;
    expect(section).toBeDefined();
    const lines = section.split(/\r?\n/).filter((l) => /^\| `[a-z][A-Za-z]+` \|/.test(l));
    const rows = lines.map((l) => /^\| `([a-z][A-Za-z]+)` \|/.exec(l)![1]);
    expect(rows).toHaveLength(45);
    expect(new Set(rows).size).toBe(45);
    expect([...rows].sort()).toEqual([...NUTRITION_OPERATION_IDS].sort());
    // Every published code of the operation is named on its row (no role names stand in for codes).
    for (const l of lines) {
      const id = /^\| `([a-z][A-Za-z]+)` \|/.exec(l)![1] as OperationId;
      const codes = OPERATIONS[id].authorization.requirements.flatMap((r) => r.codes);
      expect(codes.length).toBeGreaterThan(0);
      for (const c of codes) expect({ id, has: l.includes(`\`${c}\``) }).toEqual({ id, has: true });
    }
  });
});
