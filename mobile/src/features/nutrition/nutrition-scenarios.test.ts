/**
 * P16.08-F Nutrition scenarios through the REAL typed client and the REAL
 * nutrition API against the labelled MOCK services backend.
 *
 * Sections: A lifecycle · B capacity and selections · C catalog and
 * configuration · E eligibility and allergy provenance · V diet and
 * restriction revisions · S stale-evidence invalidation · D independent
 * verification · H delivery ≠ receipt ≠ consumption · X cancellation and
 * exceptions · R idempotency, versions, unknown outcome · I isolation and
 * visibility · L authorization · M pagination · Z operation coverage.
 *
 * Synthetic identifiers (`5e760000-`), meals and allergens only. Nothing here
 * recommends, substitutes or prescribes a diet; nothing records consumption.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createNuRequest, nuKey, nuRequestTo, nuStep, nutritionApiAs, ok, readNuRequest } from '@/test-utils/nutrition-flow';
import { createServicesBackend, NU, NU_ACTORS, NU_CODES, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';

import { ApiPageError } from '../care/api-helpers';
import { canOp, missingCodes } from '../ops/ops-access';
import { canOpenNutritionHome, nutritionPerspectives, nutritionScreens } from './nutrition-access';
import type { NutritionAction } from './nutrition-api';
import { NUTRITION_OPERATION_IDS, NUTRITION_OPERATIONS } from './nutrition-contracts';
import { allergySection, approveOffered, issueOffered, prepareOffered } from './nutrition-presentation';

const { doctorA: DOCTOR, doctorOff: DOCTOR_OFF, nurseA: NURSE, cookA: COOK_A, cookB: COOK_B, cookOther: COOK_OTHER, admin: ADMIN, departmentAdmin: DEPT_ADMIN, patient1: PATIENT_1, patient2: PATIENT_2, cookH2: COOK_H2 } = NU_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: ServiceActor, h: string = NU.h1) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: ServicesBackend) => b.calls.filter((c) => c.method !== 'GET');
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
const api = (b: ServicesBackend, actor: ServiceActor) => nutritionApiAs(b, actor);
const P1 = { patientId: NU.patient1, encounterId: NU.encounter1 } as const;
const P2 = { patientId: NU.patient2, encounterId: NU.encounter2 } as const;
/** Raw typed-client call (server enforcement without the app's re-read). */
function raw(backend: ServicesBackend, actor: ServiceActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = NU.h1) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : nuKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor = NURSE): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  return b;
}
/** Sends one action as `actor`, built from a fresh read of the request; returns the raw result. */
async function attempt(b: ServicesBackend, actor: ServiceActor, requestId: string, build: (version: number) => NutritionAction, reader: ServiceActor = COOK_A) {
  const r = await readNuRequest(b, requestId, reader);
  return api(b, actor).send(build(r.version), nuKey());
}
const eligibility = async (b: ServicesBackend, p: typeof P1 | typeof P2, offerId: string, actor: ServiceActor = NURSE) => ok(await api(b, actor).eligibility(p, offerId), 'eligibility').eligibility;
const contextVersion = async (b: ServicesBackend, p: typeof P1 | typeof P2 = P1) => ok(await api(b, DOCTOR).context(p), 'context').contextVersion;
const historyOf = async (b: ServicesBackend, requestId: string, actor: ServiceActor = COOK_A) =>
  (await collectAllPages(api(b, actor).historyPage(requestId), { getKey: (e) => `${e.recordedAt}|${e.eventType}|${e.resourceId}`, signal: signal(), limit: 99 })).items;
const available = async (b: ServicesBackend, offerId: string) => ok(await api(b, NURSE).catalog(NU.nutDept, NU.serviceDate), 'catalog').find((c) => c.offerId === offerId)!.availablePortions;

afterEach(() => {
  for (const b of backends) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

// ---------------------------------------------------------------- A

describe('A — the full lifecycle', () => {
  it('Care request → review → offer to ANOTHER worker → acceptance → hold → preparation → independent verification → issue → delivery → receipt → completion', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'COMPLETED');
    const r = await readNuRequest(b, flow.requestId, PATIENT_1);
    expect(r).toMatchObject({ requestStatus: 'COMPLETED', taskStatus: 'COMPLETED', reviewApproved: true, portionStatus: 'ISSUED', preparationApproved: true, verificationCurrent: true, receiptAccepted: true, roomId: NU.room1, openExceptionId: null });
    expect(r.issueId).toBe(flow.issueId);
    expect(r.deliveryId).toBe(flow.deliveryId);
    // Issue, delivery and receipt are three facts with their own actors and instants.
    const c = ok(await api(b, PATIENT_1).custody(flow.requestId), 'custody');
    expect(c).toMatchObject({ issueId: flow.issueId, preparationId: flow.preparationId, issuedByStaffId: NU.cookA, deliveryId: flow.deliveryId, deliveredByStaffId: NU.cookA, accepted: true, reportedPortions: 1, receivedByStaffId: null, receiptSource: 'PATIENT' });
    expect(c.issuedAt < c.deliveredAt! && c.deliveredAt! < c.receivedAt!).toBe(true);
    const events = (await historyOf(b, flow.requestId)).map((e) => e.eventType);
    expect(events).toEqual([
      'nutrition.request.created',
      'nutrition.selection.approved',
      'nutrition.task.assigned',
      'nutrition.task.accepted',
      'nutrition.capacity.reserved',
      'nutrition.preparation.recorded',
      'nutrition.preparation.verified',
      'nutrition.meal.issued',
      'nutrition.meal.delivered',
      'nutrition.receipt.accepted',
      'nutrition.request.completed',
    ]);
    const preparations = (await collectAllPages(api(b, COOK_A).preparationsPage(flow.requestId), { getKey: (x) => x.preparationId, signal: signal(), limit: 99 })).items;
    expect(preparations.map((x) => [x.revision, x.approved, x.preparedByStaffId, x.verifiedByStaffId, x.contextVersion])).toEqual([[1, true, NU.cookA, NU.cookB, 1]]);
    // The issued portion stays committed (ISSUED counts); the server's projection is consistent.
    expect(ok(await api(b, COOK_A).capacity(NU.offerA), 'capacity')).toMatchObject({ capacity: 3, committed: 1, historicalCommitments: '1', consistent: true });
  });

  it('no operation, path or projected field names consumption: receipt is custody evidence only', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'RECEIVED');
    expect(NUTRITION_OPERATION_IDS.filter((op) => /consum|eaten|intake/i.test(op) || /consum|eaten|intake/i.test(OPERATIONS[op].path))).toEqual([]);
    const r = await readNuRequest(b, flow.requestId, NURSE);
    const c = ok(await api(b, NURSE).custody(flow.requestId), 'custody');
    expect([...Object.keys(r), ...Object.keys(c)].filter((k) => /consum|eaten|intake|ate\b/i.test(k))).toEqual([]);
  });
});

// ---------------------------------------------------------------- B

describe('B — capacity and selections (server-held; never computed on the client)', () => {
  it('a hold commits the requested portions; capacity cannot drop below the commitment; a release returns them', async () => {
    const b = setup();
    expect(await available(b, NU.offerA)).toBe(3);
    const flow = await nuRequestTo(b, 'RESERVED', { portions: 3 });
    expect(await available(b, NU.offerA)).toBe(0);
    const cap = ok(await api(b, ADMIN).capacity(NU.offerA), 'capacity');
    expect(cap).toMatchObject({ capacity: 3, committed: 3, consistent: true });
    expect(code(await api(b, ADMIN).send({ kind: 'configureOffer', serviceId: NU.lunch, mealRevisionId: NU.mealRevA, capacity: 2, active: true, version: cap.version }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
    await nuStep(b, COOK_A, flow.requestId, (r) => ({ kind: 'releasePortions', requestId: flow.requestId, version: r.version }));
    expect(await available(b, NU.offerA)).toBe(3);
    expect((await readNuRequest(b, flow.requestId)).portionStatus).toBeNull();
    expect(ok(await api(b, ADMIN).capacity(NU.offerA), 'capacity')).toMatchObject({ committed: 0, historicalCommitments: '3', consistent: true });
  });

  it('creation needs enough available portions; one occupied slot per patient, date and period; another period is free', async () => {
    const b = setup();
    expect(code(await api(b, NURSE).send({ kind: 'createRequest', ...P1, offerId: NU.offerA, portions: 4, preferenceId: null, source: 'CARE' }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
    await createNuRequest(b, NU.offerA);
    expect(code(await api(b, NURSE).send({ kind: 'createRequest', ...P1, offerId: NU.offerB, portions: 1, preferenceId: null, source: 'CARE' }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await api(b, NURSE).send({ kind: 'createRequest', ...P1, offerId: NU.offerDinnerA, portions: 1, preferenceId: null, source: 'CARE' }, nuKey())).ok).toBe(true);
  });

  it('a modification keeps the previous selection, releases the old hold and needs a new review; a failed modification keeps everything', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'RESERVED', { portions: 2 });
    const before = await readNuRequest(b, flow.requestId);
    // Beyond the offer's capacity: refused, nothing changes.
    expect(code(await attempt(b, NURSE, flow.requestId, (version) => ({ kind: 'modifyRequest', requestId: flow.requestId, version, offerId: NU.offerB, portions: 6, preferenceId: null, source: 'CARE' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(await readNuRequest(b, flow.requestId)).toEqual(before);
    expect(await available(b, NU.offerA)).toBe(1);
    // Another offer of the same period: a new selection revision, the hold is released, review again.
    const selectionId = ok(await attempt(b, NURSE, flow.requestId, (version) => ({ kind: 'modifyRequest', requestId: flow.requestId, version, offerId: NU.offerB, portions: 1, preferenceId: null, source: 'CARE' })), 'modify').id;
    const after = await readNuRequest(b, flow.requestId);
    expect(after).toMatchObject({ selectionId, selectionRevision: 2, displayName: 'SYN-MEAL-B', portions: 1, reviewApproved: null, portionStatus: null, taskStatus: 'PENDING' });
    expect(selectionId).not.toBe(before.selectionId);
    expect(await available(b, NU.offerA)).toBe(3);
    // An offer of ANOTHER period is not a modification of this slot.
    expect(code(await attempt(b, NURSE, flow.requestId, (version) => ({ kind: 'modifyRequest', requestId: flow.requestId, version, offerId: NU.offerDinnerA, portions: 1, preferenceId: null, source: 'CARE' })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- C

describe('C — catalog and configuration', () => {
  it('allergens, diets and ingredients by unique code; immutable ingredient and meal revisions carry their declarations; versions are checked', async () => {
    const b = setup(ADMIN);
    const admin = api(b, ADMIN);
    const allergenId = ok(await admin.send({ kind: 'configureAllergen', code: 'SYN_ALLERGEN_C', label: 'Synthetic allergen C', sourceReference: 'SYN-SRC-1' }, nuKey()), 'allergen').id;
    expect(code(await admin.send({ kind: 'configureAllergen', code: 'SYN_ALLERGEN_C', label: 'Other', sourceReference: 'SYN-SRC-2' }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const dietId = ok(await admin.send({ kind: 'configureDiet', code: 'SYN_DIET_C', label: 'Synthetic diet C', sourceReference: 'SYN-SRC-3' }, nuKey()), 'diet').id;
    const ingredientId = ok(await admin.send({ kind: 'configureIngredient', code: 'SYN_INGREDIENT_C' }, nuKey()), 'ingredient').id;
    const declarations = [{ allergenId, declaration: 'ABSENT' as const, sourceReference: 'SYN-SRC-4' }];
    const ingredientRevisionId = ok(await admin.send({ kind: 'publishIngredient', ingredientId, label: 'SYN-INGREDIENT-C', declarationsComplete: true, sourceReference: 'SYN-SRC-5', declarations, version: 0 }, nuKey()), 'publish ingredient').id;
    expect(code(await admin.send({ kind: 'publishIngredient', ingredientId, label: 'SYN-INGREDIENT-C2', declarationsComplete: true, sourceReference: 'SYN-SRC-6', declarations, version: 0 }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    const mealId = ok(await admin.send({ kind: 'configureMeal', code: 'SYN_MEAL_D', active: true, version: 0 }, nuKey()), 'meal').id;
    expect(code(await admin.send({ kind: 'configureMeal', code: 'SYN_MEAL_D', active: true, version: 0 }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    const mealRevisionId = ok(
      await admin.send(
        {
          kind: 'publishMeal',
          mealId,
          label: 'SYN-MEAL-D',
          categoryCode: 'SYN_CATEGORY_MAIN',
          textureCode: 'SYN_TEXTURE_REGULAR',
          compositionComplete: true,
          declarationsComplete: true,
          sourceReference: 'SYN-SRC-7',
          ingredientRevisionIds: [ingredientRevisionId],
          dietIds: [dietId],
          declarations,
          version: 1,
        },
        nuKey(),
      ),
      'publish meal',
    ).id;
    const m = ok(await admin.meal(mealRevisionId), 'meal');
    expect(m).toMatchObject({ mealId, revision: 1, displayName: 'SYN-MEAL-D', compositionComplete: true, declarationsComplete: true, allergens: [{ allergenId, declaration: 'ABSENT' }] });
    expect(m.ingredients).toEqual([{ id: ingredientRevisionId, ingredientId, label: 'SYN-INGREDIENT-C', declarationsComplete: true, allergens: [{ allergenId, declaration: 'ABSENT' }] }]);
    // The policy names a known specialization; only the hospital administrator configures it.
    expect(ok(await admin.send({ kind: 'configurePolicy', specializationId: NU.specDiet }, nuKey()), 'policy').id).toBe(NU.h1);
    expect(code(await admin.send({ kind: 'configurePolicy', specializationId: NU.patient2 }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('a department administrator configures a period (offset input stored as the UTC instant) and an offer; the day catalog lists it with server capacity', async () => {
    const b = setup(DEPT_ADMIN);
    const dept = api(b, DEPT_ADMIN);
    const serviceId = ok(await dept.send({ kind: 'configurePeriod', departmentId: NU.nutDept, serviceDate: '2027-05-11', periodCode: 'SYN_LUNCH', startsAt: '2027-05-11T12:00:00+02:00', endsAt: '2027-05-11T14:00:00+02:00', active: true, version: 0 }, nuKey()), 'period').id;
    expect(ok(await dept.service(serviceId), 'service')).toEqual({ serviceId, serviceDate: '2027-05-11', timeZone: 'Europe/Berlin', periodCode: 'SYN_LUNCH', startsAt: '2027-05-11T10:00:00.000Z', endsAt: '2027-05-11T12:00:00.000Z', version: 1 });
    expect(code(await dept.send({ kind: 'configurePeriod', departmentId: NU.nutDept, serviceDate: '2027-05-11', periodCode: 'SYN_DINNER', startsAt: '2027-05-11T14:00:00Z', endsAt: '2027-05-11T14:00:00Z', active: true, version: 0 }, nuKey()))).toBe('REQUEST_VALIDATION_FAILED');
    const offerId = ok(await dept.send({ kind: 'configureOffer', serviceId, mealRevisionId: NU.mealRevA, capacity: 7, active: true, version: 0 }, nuKey()), 'offer').id;
    const day = ok(await dept.catalog(NU.nutDept, '2027-05-11'), 'catalog');
    expect(day).toEqual([{ offerId, serviceId, mealRevisionId: NU.mealRevA, mealCode: 'SYN_MEAL_A', displayName: 'SYN-MEAL-A', periodCode: 'SYN_LUNCH', opensAt: '2027-05-11T10:00:00.000Z', closesAt: '2027-05-11T12:00:00.000Z', declaredCapacity: 7, availablePortions: 7, offerVersion: 1 }]);
    // The one non-identifier path parameter is checked against its published schema: an impossible date is refused.
    const route = (date: string) => b.route({ method: 'GET', path: `/api/v1/hospitals/nutrition/departments/${NU.nutDept}/catalog/${date}`, query: new URLSearchParams(), headers: { 'X-Hospital-Id': NU.h1 }, body: undefined });
    for (const date of ['2027-02-30', '2027-5-11', 'not-a-date']) expect(route(date)).toMatchObject({ status: 400, body: { error: { code: 'REQUEST_PATH_INVALID' } } });
    expect(route('2027-05-11')).toMatchObject({ status: 200 });
    expect(route('%E0%A4%A')).toMatchObject({ status: 400, body: { error: { code: 'REQUEST_PATH_INVALID' } } });
    const invalidIdentifiers = [
      `/api/v1/hospitals/nutrition/departments/2027-05-11/catalog/${NU.serviceDate}`,
      '/api/v1/hospitals/pharmacy/revisions/2027-05-11',
    ];
    b.setActor({ ...DEPT_ADMIN, codes: { [NU.h1]: [...DEPT_ADMIN.codes[NU.h1], 'pharmacy.catalog.read'] } });
    for (const path of invalidIdentifiers) {
      const invalid = b.route({ method: 'GET', path, query: new URLSearchParams(), headers: { 'X-Hospital-Id': NU.h1 }, body: undefined });
      expect(invalid).toMatchObject({ status: 400, body: { error: { code: 'REQUEST_PATH_INVALID' } } });
    }
    // Catalog definitions stay with the hospital administrator.
    expect(code(await dept.send({ kind: 'configureMeal', code: 'SYN_MEAL_E', active: true, version: 0 }, nuKey()))).toBe('PERMISSION_DENIED');
    // Another department's administrator scope is refused.
    expect(code(await dept.send({ kind: 'configurePeriod', departmentId: NU.nutDept2, serviceDate: '2027-05-11', periodCode: 'SYN_LUNCH', startsAt: '2027-05-11T10:00:00Z', endsAt: '2027-05-11T12:00:00Z', active: true, version: 0 }, nuKey()))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- E

describe('E — eligibility (server) and allergy provenance', () => {
  it('the six outcomes come from the server: NO_KNOWN_CONFLICT, MISSING_INFORMATION (incomplete declarations), AUTHORIZATION_EXPIRED (no diet), CONFLICT, REVIEW_REQUIRED, UNAVAILABLE', async () => {
    const b = setup();
    expect(await eligibility(b, P1, NU.offerA)).toBe('NO_KNOWN_CONFLICT');
    expect(await eligibility(b, P1, NU.offerB)).toBe('NO_KNOWN_CONFLICT');
    expect(await eligibility(b, P1, NU.offerC)).toBe('MISSING_INFORMATION');
    expect(await eligibility(b, P2, NU.offerA)).toBe('AUTHORIZATION_EXPIRED');
    // A reported allergy to allergen A: meal B declares it PRESENT → CONFLICT; meal A declares it ABSENT twice → no known conflict.
    ok(await api(b, PATIENT_1).send({ kind: 'reportSensitivity', ...P1, allergenId: NU.allergenA, sensitivityKind: 'ALLERGY', source: 'PATIENT', sourceReference: null }, nuKey()), 'report');
    expect(await eligibility(b, P1, NU.offerB)).toBe('CONFLICT');
    expect(await eligibility(b, P1, NU.offerA)).toBe('NO_KNOWN_CONFLICT');
    // An intolerance without an identified allergen needs review — and REVIEW_REQUIRED is not MISSING_INFORMATION.
    ok(await api(b, NURSE).send({ kind: 'reportSensitivity', ...P1, allergenId: null, sensitivityKind: 'INTOLERANCE', source: 'CARE', sourceReference: 'SYN-NOTE-1' }, nuKey()), 'report');
    expect(await eligibility(b, P1, NU.offerA)).toBe('REVIEW_REQUIRED');
    expect(await eligibility(b, P1, NU.offerC)).toBe('REVIEW_REQUIRED');
    expect(await eligibility(b, P1, NU.offerB)).toBe('CONFLICT');
    // After the period ends nothing is available.
    b.advance(Date.parse('2027-05-10T12:00:00.000Z') - b.now());
    expect(await eligibility(b, P1, NU.offerA)).toBe('UNAVAILABLE');
    // The client never approves on anything but NO_KNOWN_CONFLICT.
    expect(['CONFLICT', 'REVIEW_REQUIRED', 'MISSING_INFORMATION', 'AUTHORIZATION_EXPIRED', 'UNAVAILABLE', 'NEW_VALUE'].map((e) => approveOffered(perms(COOK_B), { ...fakeRequest(), eligibility: e }))).toEqual([false, false, false, false, false, false]);
  });

  it('evidence keeps its provenance: the patient reports, a clinician decides (revision, prior evidence, source); a repeated report never weakens the decision; a dispute goes back to review', async () => {
    const b = setup();
    const v0 = await contextVersion(b);
    const sensitivityId = ok(await api(b, PATIENT_1).send({ kind: 'reportSensitivity', ...P1, allergenId: NU.allergenA, sensitivityKind: 'ALLERGY', source: 'PATIENT', sourceReference: null }, nuKey()), 'report').id;
    expect(await contextVersion(b)).toBe(v0 + 1);
    const [reported] = ok(await api(b, NURSE).sensitivities(P1), 'sensitivities');
    expect(reported).toMatchObject({ sensitivityId, allergenId: NU.allergenA, kind: 'ALLERGY', evidenceStatus: 'REPORTED', currentStatus: 'REPORTED', source: 'PATIENT', revision: 1, priorId: null });
    // Only the clinical authority decides (Care-team doctor with the policy's specialization).
    expect(code(await api(b, DOCTOR_OFF).send({ kind: 'decideSensitivity', ...P1, sensitivityId, decision: 'VERIFIED', sourceReference: 'SYN-DEC-0', version: v0 + 1 }, nuKey()))).toBe('RESOURCE_NOT_FOUND');
    ok(await api(b, DOCTOR).send({ kind: 'decideSensitivity', ...P1, sensitivityId, decision: 'VERIFIED', sourceReference: 'SYN-DEC-1', version: v0 + 1 }, nuKey()), 'decide');
    const [verified] = ok(await api(b, NURSE).sensitivities(P1), 'sensitivities');
    expect(verified).toMatchObject({ evidenceStatus: 'VERIFIED', currentStatus: 'VERIFIED', source: 'CARE', revision: 2, priorId: reported.evidenceId });
    // The patient reports again: new evidence, the verified decision stays.
    ok(await api(b, PATIENT_1).send({ kind: 'reportSensitivity', ...P1, allergenId: NU.allergenA, sensitivityKind: 'ALLERGY', source: 'PATIENT', sourceReference: null }, nuKey()), 'report again');
    const [again] = ok(await api(b, NURSE).sensitivities(P1), 'sensitivities');
    expect(again).toMatchObject({ sensitivityId, evidenceStatus: 'REPORTED', currentStatus: 'VERIFIED', source: 'PATIENT', revision: 3, priorId: verified.evidenceId });
    // A disputed exposure is reviewed, not decided by the client.
    ok(await api(b, DOCTOR).send({ kind: 'decideSensitivity', ...P1, sensitivityId, decision: 'DISPUTED', sourceReference: 'SYN-DEC-2', version: await contextVersion(b) }, nuKey()), 'dispute');
    expect(await eligibility(b, P1, NU.offerB)).toBe('REVIEW_REQUIRED');
    // A nurse cannot report as the patient; a report of another hospital's allergen is refused.
    expect(code(await api(b, NURSE).send({ kind: 'reportSensitivity', ...P1, allergenId: NU.allergenA, sensitivityKind: 'ALLERGY', source: 'PATIENT', sourceReference: null }, nuKey()))).toBe('PERMISSION_DENIED');
    expect(code(await api(b, NURSE).send({ kind: 'reportSensitivity', ...P1, allergenId: NU.allergenH2, sensitivityKind: 'ALLERGY', source: 'CARE', sourceReference: null }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('no recorded allergy is "nothing recorded", never "no known allergies"; a preference is the patient\'s own choice and changes nothing clinical', async () => {
    const b = setup();
    const empty = ok(await api(b, NURSE).sensitivities(P2), 'sensitivities');
    expect(empty).toEqual([]);
    expect(allergySection(empty)).toEqual({ state: 'nothingRecorded' });
    const v = await contextVersion(b);
    const before = await eligibility(b, P1, NU.offerB);
    const preferenceId = ok(await api(b, PATIENT_1).send({ kind: 'recordPreference', ...P1, mealId: NU.mealB, choice: 'AVOID' }, nuKey()), 'preference').id;
    expect(preferenceId).toMatch(/^5e760000-/);
    expect(await contextVersion(b)).toBe(v);
    expect(await eligibility(b, P1, NU.offerB)).toBe(before);
    expect(code(await api(b, NURSE).send({ kind: 'recordPreference', ...P1, mealId: NU.mealB, choice: 'PREFER' }, nuKey()))).toBe('PERMISSION_DENIED');
    // The patient may name the preference in a request of their own.
    const requestId = ok(await api(b, PATIENT_1).send({ kind: 'createRequest', ...P1, offerId: NU.offerA, portions: 1, preferenceId, source: 'PATIENT' }, nuKey()), 'create').id;
    expect((await readNuRequest(b, requestId, PATIENT_1)).requestId).toBe(requestId);
  });
});

/** A projected request for presentation checks (synthetic identifiers). */
function fakeRequest() {
  return {
    requestId: NU.patient2,
    requestStatus: 'OPEN',
    taskStatus: 'PENDING',
    version: 1,
    selectionId: NU.patient2,
    selectionRevision: 1,
    mealRevisionId: NU.mealRevA,
    displayName: 'SYN-MEAL-A',
    portions: 1,
    eligibility: 'NO_KNOWN_CONFLICT',
    reviewApproved: null,
    reservationId: null,
    portionStatus: null,
    preparationId: null,
    preparationApproved: null,
    verificationCurrent: false,
    issueId: null,
    deliveryId: null,
    receiptAccepted: null,
    roomId: null,
    openExceptionId: null,
  };
}

// ---------------------------------------------------------------- V

describe('V — diet authorizations and restrictions are revisions; stale context versions are refused', () => {
  it('a clinician authorizes a diet with the current context version; a new authorization supersedes and links the previous; a stale version is refused (server 409, client before sending)', async () => {
    const b = setup();
    const doctor = api(b, DOCTOR);
    const v = await contextVersion(b, P2);
    const first = ok(await doctor.run({ kind: 'authorizeDiet', ...P2, dietId: NU.dietStandard, validUntil: null, sourceReference: 'SYN-AUTH-1', version: v }, nuKey()), 'authorize').id;
    expect(await eligibility(b, P2, NU.offerA)).toBe('NO_KNOWN_CONFLICT');
    expect(code(await doctor.send({ kind: 'authorizeDiet', ...P2, dietId: NU.dietSoft, validUntil: null, sourceReference: 'SYN-AUTH-2', version: v }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    b.calls.length = 0;
    expect(code(await doctor.run({ kind: 'authorizeDiet', ...P2, dietId: NU.dietSoft, validUntil: null, sourceReference: 'SYN-AUTH-2', version: v }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    const second = ok(await doctor.run({ kind: 'authorizeDiet', ...P2, dietId: NU.dietSoft, validUntil: '2027-05-20T00:00:00Z', sourceReference: 'SYN-AUTH-2', version: v + 1 }, nuKey()), 'authorize').id;
    const list = ok(await api(b, NURSE).diets(P2), 'diets');
    expect(list.map((d) => [d.authorizationId, d.dietId, d.revision, d.supersededAt !== null, d.priorId, d.validUntil])).toEqual([
      [first, NU.dietStandard, 1, true, null, null],
      [second, NU.dietSoft, 2, false, first, '2027-05-20T00:00:00.000Z'],
    ]);
    // Meal B allows only the standard diet: a diet mismatch is a CONFLICT.
    expect(await eligibility(b, P2, NU.offerB)).toBe('CONFLICT');
    // A doctor outside the Care team sees nothing; the nurse has no authority (no code).
    expect(code(await api(b, DOCTOR_OFF).send({ kind: 'authorizeDiet', ...P2, dietId: NU.dietStandard, validUntil: null, sourceReference: 'SYN-AUTH-3', version: v + 2 }, nuKey()))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await api(b, NURSE).send({ kind: 'authorizeDiet', ...P2, dietId: NU.dietStandard, validUntil: null, sourceReference: 'SYN-AUTH-3', version: v + 2 }, nuKey()))).toBe('PERMISSION_DENIED');
  });

  it('restrictions carry their kind-specific scope; a replacement revokes and links its predecessor; a revocation needs the current context', async () => {
    const b = setup();
    const doctor = api(b, DOCTOR);
    const base = { ...P1, ingredientId: null, allergenId: null, policyCode: null, validFrom: null, validUntil: null, replacesId: null } as const;
    expect(code(await doctor.send({ kind: 'recordRestriction', ...base, restrictionKind: 'ALLERGEN', sourceReference: 'SYN-R-0', contextVersion: await contextVersion(b) }, nuKey()))).toBe('REQUEST_VALIDATION_FAILED');
    const r1 = ok(await doctor.run({ kind: 'recordRestriction', ...base, restrictionKind: 'INGREDIENT', ingredientId: NU.ingredientB, sourceReference: 'SYN-R-1', contextVersion: await contextVersion(b) }, nuKey()), 'restrict').id;
    expect(await eligibility(b, P1, NU.offerB)).toBe('CONFLICT');
    expect(await eligibility(b, P1, NU.offerA)).toBe('NO_KNOWN_CONFLICT');
    const r2 = ok(await doctor.run({ kind: 'recordRestriction', ...base, restrictionKind: 'TEXTURE', policyCode: 'SYN_TEXTURE_SOFT', replacesId: r1, sourceReference: 'SYN-R-2', contextVersion: await contextVersion(b) }, nuKey()), 'replace').id;
    const list = ok(await api(b, NURSE).restrictions(P1), 'restrictions');
    expect(list.map((x) => [x.restrictionId, x.kind, x.revokedAt !== null, x.priorId, x.policyCode])).toEqual([
      [r1, 'INGREDIENT', true, null, null],
      [r2, 'TEXTURE', false, r1, 'SYN_TEXTURE_SOFT'],
    ]);
    // Every seeded meal is regular texture: the allowed-texture restriction conflicts with each of them.
    expect(await eligibility(b, P1, NU.offerA)).toBe('CONFLICT');
    expect(code(await doctor.send({ kind: 'revokeRestriction', ...P1, restrictionId: r2, sourceReference: 'SYN-R-3', contextVersion: 0 }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    ok(await doctor.run({ kind: 'revokeRestriction', ...P1, restrictionId: r2, sourceReference: 'SYN-R-3', contextVersion: await contextVersion(b) }, nuKey()), 'revoke');
    expect(await eligibility(b, P1, NU.offerA)).toBe('NO_KNOWN_CONFLICT');
    expect(code(await doctor.send({ kind: 'revokeRestriction', ...P1, restrictionId: r2, sourceReference: 'SYN-R-4', contextVersion: await contextVersion(b) }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- S

describe('S — stale evidence: a context change invalidates the verification; issue and delivery need the current generation', () => {
  it('a restriction after verification: the evidence stays readable but is no longer current; issue is withheld locally and refused by the server; a new preparation and verification restore it', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'VERIFIED');
    expect(await readNuRequest(b, flow.requestId)).toMatchObject({ preparationApproved: true, verificationCurrent: true });
    const before = await readNuRequest(b, flow.requestId);
    // Allergen B is declared ABSENT for meal A: eligibility stays NO_KNOWN_CONFLICT, but the context moved on.
    ok(await api(b, DOCTOR).run({ kind: 'recordRestriction', ...P1, restrictionKind: 'ALLERGEN', ingredientId: null, allergenId: NU.allergenB, policyCode: null, validFrom: null, validUntil: null, replacesId: null, sourceReference: 'SYN-R-5', contextVersion: await contextVersion(b) }, nuKey()), 'restrict');
    const after = await readNuRequest(b, flow.requestId);
    expect(after).toMatchObject({ eligibility: 'NO_KNOWN_CONFLICT', preparationApproved: true, verificationCurrent: false, preparationId: flow.preparationId });
    expect(after.version).toBe(before.version + 1);
    expect((await historyOf(b, flow.requestId)).map((e) => e.eventType)).toContain('nutrition.context.changed');
    expect(issueOffered(perms(COOK_A), after)).toBe(false);
    expect(prepareOffered(perms(COOK_A), after)).toBe(true);
    const issue = (version: number): NutritionAction => ({ kind: 'issueMeal', requestId: flow.requestId, version, preparationId: flow.preparationId!, portions: 1, roomId: NU.room1 });
    b.calls.length = 0;
    expect(code(await api(b, COOK_A).run(issue(after.version), nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    expect(code(await api(b, COOK_A).send(issue(after.version), nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // The old evidence is still history: the old preparation cannot be verified again.
    expect(code(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'verifyPreparation', requestId: flow.requestId, version, preparationId: flow.preparationId!, approved: true })))).toBe('BUSINESS_STATE_CONFLICT');
    const second = await nuStep(b, COOK_A, flow.requestId, (r) => ({ kind: 'prepareMeal', requestId: flow.requestId, version: r.version, mealRevisionId: r.mealRevisionId, portions: r.portions }));
    await nuStep(b, COOK_B, flow.requestId, (r) => ({ kind: 'verifyPreparation', requestId: flow.requestId, version: r.version, preparationId: second, approved: true }));
    expect(await readNuRequest(b, flow.requestId)).toMatchObject({ preparationId: second, verificationCurrent: true });
    ok(await api(b, COOK_A).run({ ...issue((await readNuRequest(b, flow.requestId)).version), preparationId: second } as NutritionAction, nuKey()), 'issue');
    const preparations = (await collectAllPages(api(b, COOK_A).preparationsPage(flow.requestId), { getKey: (x) => x.preparationId, signal: signal(), limit: 99 })).items;
    expect(preparations.map((x) => [x.revision, x.approved, x.contextVersion])).toEqual([
      [1, true, 1],
      [2, true, 2],
    ]);
  });

  it('a change after issue withholds the delivery; an oral hold makes the meal a CONFLICT and refuses a new preparation', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'ISSUED');
    ok(await api(b, DOCTOR).run({ kind: 'recordRestriction', ...P1, restrictionKind: 'ORAL_HOLD', ingredientId: null, allergenId: null, policyCode: null, validFrom: null, validUntil: null, replacesId: null, sourceReference: 'SYN-R-6', contextVersion: await contextVersion(b) }, nuKey()), 'hold');
    const r = await readNuRequest(b, flow.requestId);
    expect(r).toMatchObject({ eligibility: 'CONFLICT', verificationCurrent: false });
    b.calls.length = 0;
    expect(code(await api(b, COOK_A).run({ kind: 'recordDelivery', requestId: flow.requestId, version: r.version, issueId: flow.issueId!, roomId: NU.room1 }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    expect(code(await api(b, COOK_A).send({ kind: 'recordDelivery', requestId: flow.requestId, version: r.version, issueId: flow.issueId!, roomId: NU.room1 }, nuKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- D

describe('D — independent verification and task responsibility', () => {
  it('the preparer is refused (403); a rejection needs a reason; a rejected preparation is never issued and a new one is recorded', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'PREPARED');
    const verify = (approved: boolean, reason?: 'INCORRECT_MEAL') => (version: number): NutritionAction =>
      approved ? { kind: 'verifyPreparation', requestId: flow.requestId, version, preparationId: flow.preparationId!, approved: true } : { kind: 'verifyPreparation', requestId: flow.requestId, version, preparationId: flow.preparationId!, approved: false, reason: reason! };
    expect(code(await attempt(b, COOK_A, flow.requestId, verify(true)))).toBe('PERMISSION_DENIED');
    expect(code(await raw(b, COOK_B, 'verifyPreparationNutrition', { pathParams: { requestId: flow.requestId, preparationId: flow.preparationId! }, body: { approved: false, version: (await readNuRequest(b, flow.requestId)).version } }))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await attempt(b, COOK_B, flow.requestId, verify(false, 'INCORRECT_MEAL')), 'reject');
    const rejected = await readNuRequest(b, flow.requestId);
    expect(rejected).toMatchObject({ preparationApproved: false, verificationCurrent: false, taskStatus: 'IN_PROGRESS' });
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'issueMeal', requestId: flow.requestId, version, preparationId: flow.preparationId!, portions: 1, roomId: NU.room1 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'prepareMeal', requestId: flow.requestId, version, mealRevisionId: NU.mealRevB, portions: 1 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'prepareMeal', requestId: flow.requestId, version, mealRevisionId: NU.mealRevA, portions: 2 })))).toBe('BUSINESS_STATE_CONFLICT');
    const second = await nuStep(b, COOK_A, flow.requestId, (r) => ({ kind: 'prepareMeal', requestId: flow.requestId, version: r.version, mealRevisionId: r.mealRevisionId, portions: r.portions }));
    expect(second).not.toBe(flow.preparationId);
    expect((await readNuRequest(b, flow.requestId)).taskStatus).toBe('PENDING_VERIFICATION');
  });

  it('the task is offered to ANOTHER worker of the department; only the offered worker answers; a decline returns the task', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'REVIEWED');
    const assign = (staffId: string) => (version: number): NutritionAction => ({ kind: 'assignTask', requestId: flow.requestId, version, staffId, replaceActive: false });
    expect(code(await attempt(b, COOK_B, flow.requestId, assign(NU.cookB)))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, COOK_B, flow.requestId, assign(NU.cookOther)))).toBe('BUSINESS_STATE_CONFLICT');
    const assignmentId = ok(await attempt(b, COOK_B, flow.requestId, assign(NU.cookA)), 'assign').id;
    expect(code(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'respondAssignment', requestId: flow.requestId, version, assignmentId, accepted: true })))).toBe('PERMISSION_DENIED');
    // Reservation needs the accepted task of the acting worker.
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'reservePortions', requestId: flow.requestId, version })))).toBe('PERMISSION_DENIED');
    ok(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'respondAssignment', requestId: flow.requestId, version, assignmentId, accepted: false })), 'decline');
    expect((await readNuRequest(b, flow.requestId)).taskStatus).toBe('PENDING');
  });

  it('review approval needs the server\'s current NO_KNOWN_CONFLICT; a refusal names a reason', async () => {
    const b = setup();
    const requestId = await createNuRequest(b, NU.offerC);
    expect((await readNuRequest(b, requestId)).eligibility).toBe('MISSING_INFORMATION');
    expect(code(await attempt(b, COOK_B, requestId, (version) => ({ kind: 'reviewRequest', requestId, version, approved: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await raw(b, COOK_B, 'reviewRequestNutrition', { pathParams: { requestId }, body: { approved: false, version: (await readNuRequest(b, requestId)).version } }))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await attempt(b, COOK_B, requestId, (version) => ({ kind: 'reviewRequest', requestId, version, approved: false, reason: 'MISSING_INFORMATION' })), 'refuse');
    expect((await readNuRequest(b, requestId)).reviewApproved).toBe(false);
  });
});

// ---------------------------------------------------------------- H

describe('H — issue ≠ delivery ≠ receipt; receipt is not consumption', () => {
  it('the destination is the patient\'s current room at issue and at delivery', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'VERIFIED');
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'issueMeal', requestId: flow.requestId, version, preparationId: flow.preparationId!, portions: 1, roomId: NU.room2 })))).toBe('BUSINESS_STATE_CONFLICT');
    const issueId = await nuStep(b, COOK_A, flow.requestId, (r) => ({ kind: 'issueMeal', requestId: flow.requestId, version: r.version, preparationId: flow.preparationId!, portions: 1, roomId: NU.room1 }));
    b.nutrition.movePatient(NU.encounter1, NU.room2);
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'recordDelivery', requestId: flow.requestId, version, issueId, roomId: NU.room1 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'recordDelivery', requestId: flow.requestId, version, issueId, roomId: NU.room2 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await readNuRequest(b, flow.requestId)).deliveryId).toBeNull();
  });

  it('receipt by the linked patient or the Care team only; acceptance states the exact portions; a discrepancy opens an exception that blocks completion', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'DELIVERED');
    const receipt = (accepted: boolean, reportedPortions: number, source: 'PATIENT' | 'CARE') => (version: number): NutritionAction => ({ kind: 'confirmDelivery', requestId: flow.requestId, version, deliveryId: flow.deliveryId!, accepted, reportedPortions, source });
    expect(code(await attempt(b, NURSE, flow.requestId, receipt(true, 1, 'PATIENT')))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, PATIENT_2, flow.requestId, receipt(true, 1, 'PATIENT')))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await attempt(b, NURSE, flow.requestId, receipt(true, 2, 'CARE')))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await attempt(b, NURSE, flow.requestId, receipt(false, 0, 'CARE')), 'discrepancy');
    const r = await readNuRequest(b, flow.requestId);
    expect(r).toMatchObject({ receiptAccepted: false, requestStatus: 'OPEN' });
    expect(r.openExceptionId).not.toBeNull();
    expect(ok(await api(b, NURSE).custody(flow.requestId), 'custody')).toMatchObject({ accepted: false, reportedPortions: 0, receivedByStaffId: NU.nurseA, receiptSource: 'CARE' });
    expect(code(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'completeRequest', requestId: flow.requestId, version })))).toBe('BUSINESS_STATE_CONFLICT');
    // CONTINUE is only for work not yet delivered; closing unfulfilled keeps the issued portions.
    expect(code(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'resolveException', requestId: flow.requestId, version, exceptionId: r.openExceptionId!, outcome: 'CONTINUE', reference: 'SYN-DISP-1' })))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'resolveException', requestId: flow.requestId, version, exceptionId: r.openExceptionId!, outcome: 'CLOSE_UNFULFILLED', reference: 'SYN-DISP-1' })), 'close unfulfilled');
    expect(await readNuRequest(b, flow.requestId, NURSE)).toMatchObject({ requestStatus: 'CANCELLED', portionStatus: 'ISSUED', openExceptionId: null });
  });
});

// ---------------------------------------------------------------- X

describe('X — cancellation and exceptions', () => {
  it('routine cancellation before preparation releases the slot and the held portions', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'RESERVED', { portions: 2 });
    expect(await available(b, NU.offerA)).toBe(1);
    ok(await attempt(b, NURSE, flow.requestId, (version) => ({ kind: 'cancelRequest', requestId: flow.requestId, version, source: 'CARE' })), 'cancel');
    expect(await readNuRequest(b, flow.requestId, NURSE)).toMatchObject({ requestStatus: 'CANCELLED', taskStatus: 'CANCELLED' });
    expect(await available(b, NU.offerA)).toBe(3);
    // The slot is free again.
    expect((await api(b, NURSE).send({ kind: 'createRequest', ...P1, offerId: NU.offerB, portions: 1, preferenceId: null, source: 'CARE' }, nuKey())).ok).toBe(true);
  });

  it('after preparation a cancellation is an exception; another actor decides it; closing unfulfilled RETAINS the prepared portions', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'PREPARED');
    expect(code(await attempt(b, NURSE, flow.requestId, (version) => ({ kind: 'cancelRequest', requestId: flow.requestId, version, source: 'CARE' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, NURSE, flow.requestId, (version) => ({ kind: 'reportException', requestId: flow.requestId, version, reason: 'CANCELLATION_REQUESTED', asPatient: true })))).toBe('PERMISSION_DENIED');
    const exceptionId = ok(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'reportException', requestId: flow.requestId, version, reason: 'CANCELLATION_REQUESTED', asPatient: false })), 'report').id;
    expect(code(await attempt(b, PATIENT_1, flow.requestId, (version) => ({ kind: 'reportException', requestId: flow.requestId, version, reason: 'PATIENT_DECLINED', asPatient: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, COOK_A, flow.requestId, (version) => ({ kind: 'resolveException', requestId: flow.requestId, version, exceptionId, outcome: 'CLOSE_UNFULFILLED', reference: 'SYN-DISP-2' })))).toBe('PERMISSION_DENIED');
    ok(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'resolveException', requestId: flow.requestId, version, exceptionId, outcome: 'CLOSE_UNFULFILLED', reference: 'SYN-DISP-2' })), 'resolve');
    expect(await readNuRequest(b, flow.requestId, NURSE)).toMatchObject({ requestStatus: 'CANCELLED', portionStatus: 'RETAINED' });
    // Retained portions are not free capacity.
    expect(await available(b, NU.offerA)).toBe(2);
    expect(ok(await api(b, ADMIN).capacity(NU.offerA), 'capacity')).toMatchObject({ committed: 1, consistent: true });
  });

  it('the linked patient reports an exception as the patient; CONTINUE before delivery keeps the work going', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'VERIFIED');
    const exceptionId = ok(await attempt(b, PATIENT_1, flow.requestId, (version) => ({ kind: 'reportException', requestId: flow.requestId, version, reason: 'PATIENT_UNAVAILABLE', asPatient: true })), 'report').id;
    ok(await attempt(b, COOK_B, flow.requestId, (version) => ({ kind: 'resolveException', requestId: flow.requestId, version, exceptionId, outcome: 'CONTINUE', reference: 'SYN-DISP-3' })), 'continue');
    expect(await readNuRequest(b, flow.requestId)).toMatchObject({ requestStatus: 'OPEN', openExceptionId: null, verificationCurrent: true });
  });
});

// ---------------------------------------------------------------- R

describe('R — idempotency, expected versions, unknown outcome', () => {
  it('the same key and body replays the stored result; the same key with another body is an idempotency conflict', async () => {
    const b = setup();
    const key = nuKey();
    const action: NutritionAction = { kind: 'createRequest', ...P1, offerId: NU.offerA, portions: 1, preferenceId: null, source: 'CARE' };
    const first = ok(await api(b, NURSE).send(action, key)).id;
    expect(ok(await api(b, NURSE).send(action, key)).id).toBe(first);
    expect(code(await api(b, NURSE).send({ ...action, portions: 2 }, key))).toBe('IDEMPOTENCY_CONFLICT');
    const mine = (await collectAllPages(api(b, NURSE).requestsPage({ departmentId: null, encounterId: NU.encounter1 }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items;
    expect(mine.map((r) => r.requestId)).toEqual([first]);
  });

  it('a stale request version is refused by the server (409) and, for consequential acts, locally before sending', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'CREATED');
    const r = await readNuRequest(b, flow.requestId);
    await nuStep(b, COOK_B, flow.requestId, (x) => ({ kind: 'reviewRequest', requestId: flow.requestId, version: x.version, approved: true }));
    expect(code(await api(b, NURSE).send({ kind: 'cancelRequest', requestId: flow.requestId, version: r.version, source: 'CARE' }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    b.calls.length = 0;
    expect(code(await api(b, NURSE).run({ kind: 'cancelRequest', requestId: flow.requestId, version: r.version, source: 'CARE' }, nuKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });

  it('a lost reservation response is an unknown outcome; reading reconciles it; the same key replays without a second commitment', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'ACCEPTED');
    const r = await readNuRequest(b, flow.requestId);
    const key = nuKey();
    b.loseResponse((x) => x.method === 'POST' && x.path.endsWith('/reservation'));
    const lost = await api(b, COOK_A).send({ kind: 'reservePortions', requestId: flow.requestId, version: r.version }, key);
    expect(lost.ok).toBe(false);
    expect(lost.ok ? false : lost.outcomeUnknown).toBe(true);
    expect((await readNuRequest(b, flow.requestId)).portionStatus).toBe('HELD');
    const replay = ok(await api(b, COOK_A).send({ kind: 'reservePortions', requestId: flow.requestId, version: r.version }, key), 'replay');
    expect(replay.id).toBe((await readNuRequest(b, flow.requestId)).reservationId);
    expect(ok(await api(b, ADMIN).capacity(NU.offerA), 'capacity')).toMatchObject({ committed: 1, consistent: true });
  });
});

// ---------------------------------------------------------------- I

describe('I — hospital isolation and context visibility', () => {
  it('another hospital finds nothing of this one; a member of one hospital is denied in the other', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'CREATED');
    expect(code(await raw(b, COOK_H2, 'readNutritionRequest', { pathParams: { requestId: flow.requestId } }))).toBe('HOSPITAL_ACCESS_DENIED');
    expect(code(await raw(b, COOK_H2, 'readNutritionRequest', { pathParams: { requestId: flow.requestId } }, NU.h2))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await raw(b, COOK_H2, 'readNutritionMeal', { pathParams: { mealRevisionId: NU.mealRevA } }, NU.h2))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await raw(b, COOK_H2, 'readNutritionCapacity', { pathParams: { offerId: NU.offerA } }, NU.h2))).toBe('RESOURCE_NOT_FOUND');
    expect(ok(await nutritionApiAs(b, COOK_H2, NU.h2).catalog(NU.nutDeptH2, NU.serviceDate), 'h2 catalog').map((c) => c.offerId)).toEqual([NU.offerH2]);
  });

  it('a request is visible to its linked patient, its Care team and its department\'s nutrition staff; the issue room only to the patient, Care and the assigned worker', async () => {
    const b = setup();
    const flow = await nuRequestTo(b, 'ISSUED');
    for (const outsider of [DOCTOR_OFF, COOK_OTHER, PATIENT_2]) expect(code(await raw(b, outsider, 'readNutritionRequest', { pathParams: { requestId: flow.requestId } }))).toBe('RESOURCE_NOT_FOUND');
    for (const outsider of [DOCTOR_OFF, PATIENT_2]) expect(code(await raw(b, outsider, 'readNutritionContext', { pathParams: { ...P1 } }))).toBe('RESOURCE_NOT_FOUND');
    expect((await readNuRequest(b, flow.requestId, PATIENT_1)).roomId).toBe(NU.room1);
    expect((await readNuRequest(b, flow.requestId, NURSE)).roomId).toBe(NU.room1);
    expect((await readNuRequest(b, flow.requestId, COOK_A)).roomId).toBe(NU.room1);
    expect((await readNuRequest(b, flow.requestId, COOK_B)).roomId).toBeNull();
    const own = (await collectAllPages(api(b, PATIENT_2).requestsPage({ departmentId: null, encounterId: null }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items;
    expect(own).toEqual([]);
    // The patient creates only for themselves.
    expect(code(await api(b, PATIENT_2).send({ kind: 'createRequest', ...P1, offerId: NU.offerDinnerA, portions: 1, preferenceId: null, source: 'PATIENT' }, nuKey()))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- L

const ALL_CODES = [...new Set([...NU_CODES.doctor, ...NU_CODES.nurse, ...NU_CODES.staff, ...NU_CODES.hospitalAdmin, ...NU_CODES.patient])];
const X = NU.patient2;

/** A request-shaped call for every operation (authorization is checked before any business rule). */
function probe(op: OperationId): { pathParams?: Record<string, string>; body?: unknown } {
  const v = { version: 1 };
  const decl = [{ allergenId: NU.allergenA, declaration: 'ABSENT', sourceReference: 'SYN-PROBE' }];
  const bodies: Partial<Record<OperationId, unknown>> = {
    configurePolicyNutrition: { specializationId: NU.specDiet },
    configureAllergenNutrition: { code: 'SYN_PROBE', label: 'Synthetic probe', sourceReference: 'SYN-PROBE' },
    configureIngredientNutrition: { code: 'SYN_PROBE' },
    publishIngredientNutrition: { label: 'Synthetic probe', declarationsComplete: true, sourceReference: 'SYN-PROBE', declarations: decl, version: 99 },
    configureDietNutrition: { code: 'SYN_PROBE', label: 'Synthetic probe', sourceReference: 'SYN-PROBE' },
    configureMealNutrition: { code: 'SYN_PROBE', active: true, version: 99 },
    publishMealNutrition: { label: 'Synthetic probe', categoryCode: 'SYN_C', textureCode: 'SYN_T', compositionComplete: true, declarationsComplete: true, sourceReference: 'SYN-PROBE', ingredientRevisionIds: [], dietIds: [], declarations: decl, version: 99 },
    configurePeriodNutrition: { serviceDate: '2027-05-12', periodCode: 'SYN_PROBE', startsAt: '2027-05-12T10:00:00Z', endsAt: '2027-05-12T11:00:00Z', active: true, version: 99 },
    configureOfferNutrition: { mealRevisionId: NU.mealRevA, capacity: 1, active: true, version: 99 },
    authorizeDietNutrition: { dietId: NU.dietStandard, sourceReference: 'SYN-PROBE', version: 99 },
    recordRestrictionNutrition: { kind: 'ORAL_HOLD', sourceReference: 'SYN-PROBE', contextVersion: 99 },
    revokeRestrictionNutrition: { sourceReference: 'SYN-PROBE', contextVersion: 99 },
    reportSensitivityNutrition: { kind: 'ALLERGY', source: 'CARE' },
    decideSensitivityNutrition: { decision: 'VERIFIED', sourceReference: 'SYN-PROBE', version: 99 },
    recordPreferenceNutrition: { mealId: NU.mealA, choice: 'PREFER' },
    createRequestNutrition: { patientId: NU.patient1, encounterId: NU.encounter1, offerId: NU.offerA, portions: 1, source: 'CARE' },
    reviewRequestNutrition: { ...v, approved: true },
    modifyRequestNutrition: { ...v, offerId: NU.offerA, portions: 1, source: 'CARE' },
    assignTaskNutrition: { ...v, staffId: NU.cookA, replaceActive: false },
    respondAssignmentNutrition: { ...v, accepted: true },
    prepareMealNutrition: { ...v, mealRevisionId: NU.mealRevA, portions: 1 },
    verifyPreparationNutrition: { ...v, approved: true },
    issueMealNutrition: { ...v, preparationId: X, portions: 1, roomId: NU.room1 },
    recordDeliveryNutrition: { ...v, issueId: X, roomId: NU.room1 },
    confirmDeliveryNutrition: { ...v, accepted: true, reportedPortions: 1, source: 'CARE' },
    reportExceptionNutrition: { ...v, reason: 'DAMAGED', asPatient: false },
    resolveExceptionNutrition: { ...v, outcome: 'CONTINUE', reference: 'SYN-PROBE' },
    cancelRequestNutrition: { ...v, source: 'CARE' },
  };
  const params: Record<string, string> = { departmentId: NU.nutDept, patientId: NU.patient1, encounterId: NU.encounter1, offerId: NU.offerA, serviceId: NU.lunch, mealRevisionId: NU.mealRevA, mealId: NU.mealA, ingredientId: NU.ingredientA };
  const m = OPERATIONS[op];
  const pathParams: Record<string, string> = {};
  for (const name of m.pathParams as readonly string[]) pathParams[name] = name === 'serviceDate' ? NU.serviceDate : (params[name] ?? X);
  return { ...(Object.keys(pathParams).length > 0 ? { pathParams } : {}), ...(m.hasRequestBody ? { body: bodies[op] ?? v } : {}) };
}

describe('L — authorization: 403 for every missing code; presentation agrees with the server', () => {
  const cases = NUTRITION_OPERATION_IDS.flatMap((op) => {
    const auth = OPERATIONS[op].authorization;
    const reqs = auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { mode: 'ALL' | 'ANY'; codes: readonly string[] }[]) : [];
    return reqs.flatMap((req) => (req.mode === 'ALL' ? req.codes.map((c) => [op, [c]] as const) : [[op, req.codes] as const]));
  });

  it('covers all 45 operations: 43 with one ALL code, the offer configuration with two, the creation with one ANY pair', () => {
    expect(NUTRITION_OPERATION_IDS).toHaveLength(45);
    expect(new Set(NUTRITION_OPERATION_IDS).size).toBe(45);
    const published = (Object.keys(OPERATIONS) as OperationId[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/nutrition/'));
    expect([...published].sort()).toEqual([...NUTRITION_OPERATION_IDS].sort());
    expect(cases).toHaveLength(46);
    expect(cases.filter(([op]) => op === 'configureOfferNutrition').map(([, c]) => c)).toEqual([['nutrition.menu.manage'], ['nutrition.capacity.manage']]);
    expect(cases.filter(([op]) => op === 'createRequestNutrition')).toEqual([['createRequestNutrition', ['nutrition.request.create.self', 'nutrition.request.create.assisted']]]);
  });

  it.each(cases)('%s without %j is refused with 403 and never offered', async (op, missing) => {
    const backend = setup();
    const actor: ServiceActor = { name: `missing-${missing.join('+')}`, codes: { [NU.h1]: ALL_CODES.filter((c) => !missing.includes(c)) }, staffId: NU.cookA };
    expect(canOp(perms(actor), op)).toBe(false);
    expect(canPresentOperation(perms(actor), op)).toBe(false);
    expect(missingCodes(perms(actor), op).length).toBeGreaterThan(0);
    const r = await raw(backend, actor, op, probe(op));
    expect(r.ok ? 200 : r.status).toBe(403);
    expect(code(r)).toBe('PERMISSION_DENIED');
  });

  it.each(Object.entries(NU_ACTORS))('every operation the client does not present to %s is refused with 403 by the server', async (_, actor) => {
    const backend = setup(actor);
    backend.setActor(actor);
    for (const op of NUTRITION_OPERATION_IDS) {
      const hospitalId = Object.keys(actor.codes)[0];
      const m = OPERATIONS[op];
      const p = probe(op);
      const path = m.path.replace(/\{(\w+)\}/g, (_x, name: string) => p.pathParams![name]);
      const reply = backend.route({ method: m.method, path, query: new URLSearchParams(), headers: { 'X-Hospital-Id': hospitalId, ...(m.idempotencyKey ? { 'Idempotency-Key': nuKey() } : {}) }, body: p.body });
      const st = reply === 'network' ? 0 : reply.status;
      if (!canPresentOperation(perms(actor, hospitalId), op)) expect({ op, status: st }).toEqual({ op, status: 403 });
      else expect({ op, hospitalDenied: reply !== 'network' && JSON.stringify(reply.body).includes('HOSPITAL_ACCESS_DENIED') }).toEqual({ op, hospitalDenied: false });
    }
  });

  it('perspectives and screens follow from codes', () => {
    expect(nutritionPerspectives(perms(PATIENT_1))).toEqual(['catalogReader', 'contextReader', 'sensitivityReporter', 'preferenceManager', 'requestReader', 'requester', 'modifier', 'receiver', 'exceptionReporter', 'canceller', 'historyReader']);
    expect(nutritionPerspectives(perms(DOCTOR))).toEqual(['catalogReader', 'contextReader', 'dietAuthorizer', 'restrictionManager', 'sensitivityReporter', 'sensitivityVerifier', 'requestReader', 'requester', 'modifier', 'exceptionReporter', 'canceller', 'historyReader']);
    expect(nutritionPerspectives(perms(COOK_A))).toEqual([
      'catalogReader',
      'capacityReader',
      'requestReader',
      'reviewer',
      'coordinator',
      'assignee',
      'reserver',
      'releaser',
      'preparer',
      'verifier',
      'issuer',
      'deliverer',
      'exceptionReporter',
      'exceptionResolver',
      'completer',
      'historyReader',
    ]);
    expect(nutritionPerspectives(perms(ADMIN))).toEqual(['catalogReader', 'policyManager', 'allergenManager', 'ingredientManager', 'catalogManager', 'menuManager', 'offerManager', 'capacityReader']);
    expect(nutritionPerspectives(perms(DEPT_ADMIN))).toEqual(['catalogReader', 'menuManager', 'offerManager', 'capacityReader']);
    expect(nutritionPerspectives(perms(NU_ACTORS.none))).toEqual([]);
    // The linked patient confirms the receipt on the work screen (preparations and custody need `history.read`, which the patient holds).
    expect(nutritionScreens(perms(PATIENT_1))).toMatchObject({ requests: true, request: true, create: true, context: true, work: true, catalogAdmin: false, menu: false });
    expect(nutritionScreens(perms(COOK_A))).toMatchObject({ requests: true, create: false, context: false, work: true, menu: true, catalogAdmin: false });
    expect(nutritionScreens(perms(ADMIN))).toMatchObject({ requests: false, request: false, catalog: true, meal: true, catalogAdmin: true, menu: true });
    expect(canOpenNutritionHome(perms(NURSE))).toBe(true);
    expect(canOpenNutritionHome(perms(NU_ACTORS.none))).toBe(false);
    expect(Object.keys(NUTRITION_OPERATIONS)).toHaveLength(45);
  });
});

// ---------------------------------------------------------------- M

describe('M — pagination beyond 100 rows', () => {
  it('collects 231 requests in three pages of at most 99 without truncation, newest first; a cursor is bound to its filters and actor; 100 is beyond the published limit', async () => {
    const b = setup();
    b.nutrition.bulkRequests(230);
    const created = await createNuRequest(b);
    const nurse = api(b, NURSE);
    const filters = { departmentId: NU.nutDept, encounterId: null } as const;
    const all = await collectAllPages(nurse.requestsPage(filters), { getKey: (r) => r.requestId, signal: signal(), limit: 99 });
    expect(all.truncated).toBe(false);
    expect(all.pages).toBe(3);
    expect(all.items).toHaveLength(231);
    expect(all.items[0].requestId).toBe(created);
    const first = await nurse.requestsPage(filters)({ cursor: null, limit: 100 });
    expect(first.items).toHaveLength(99);
    expect(first.hasMore).toBe(true);
    await expect(nurse.requestsPage({ ...filters, encounterId: NU.encounter1 })({ cursor: first.nextCursor, limit: 99 })).rejects.toBeInstanceOf(ApiPageError);
    await expect(api(b, DOCTOR).requestsPage(filters)({ cursor: first.nextCursor, limit: 99 })).rejects.toBeInstanceOf(ApiPageError);
    expect(code(await raw(b, NURSE, 'readNutritionRequests', { query: { limit: '100' } } as never))).toBe('REQUEST_VALIDATION_FAILED');
    // The patient sees the same 231 of their own.
    expect((await collectAllPages(api(b, PATIENT_1).requestsPage({ departmentId: null, encounterId: null }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items).toHaveLength(231);
  });
});

// ---------------------------------------------------------------- Z

describe('Z — operation coverage', () => {
  it('every one of the 45 Nutrition operations answered 2xx at least once in these scenarios', () => {
    const answered = new Set(backends.flatMap((b) => b.served.filter((s) => s.status >= 200 && s.status < 300).map((s) => s.op)));
    expect(NUTRITION_OPERATION_IDS.filter((op) => !answered.has(op))).toEqual([]);
  });
});
