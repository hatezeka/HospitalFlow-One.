/**
 * P16.08-F rendered flows of every Nutrition command screen, through
 * expo-router with the real root navigator, the real session controller,
 * the REAL typed client and the real screens (src/test-utils/nutrition-app.tsx).
 *
 * MOCKS (labelled): the auth gateway and identity API and the services
 * backend (src/test-utils/services-backend/). Fixtures are set up through the
 * same typed client (src/test-utils/nutrition-flow.ts). Synthetic
 * identifiers, meals and allergens only; nothing here recommends a diet or
 * records consumption.
 *
 * Each flow checks what is SHOWN and what is SENT: nothing is pre-selected,
 * the exact published body is sent exactly once with an Idempotency-Key and
 * the version as last read, consequential acts ask first (nothing is sent
 * before the confirmation), and the authoritative state is re-read and shown
 * afterwards. Capacity, eligibility and verification are the server's.
 */
import { screen, waitFor, within } from 'expo-router/testing-library';

import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { openNutrition, postsTo, press, pressConfirmed, pressSent, sentOnce, textOf, type } from '@/test-utils/nutrition-app';
import { nuKey, nuRequestTo, nuStep, nutritionApiAs, ok, readNuRequest } from '@/test-utils/nutrition-flow';
import { createServicesBackend, NU, NU_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';

jest.mock('@/session/runtime-services', () => ({ createRuntimeServices: () => ({ ok: false, issues: [] }) }));
jest.mock('@/components/animated-icon', () => ({ AnimatedSplashOverlay: () => null }));

const { doctorA: DOCTOR, nurseA: NURSE, cookA: COOK_A, cookB: COOK_B, admin: ADMIN, departmentAdmin: DEPT_ADMIN, patient1: PATIENT_1 } = NU_ACTORS;
const P1 = { patientId: NU.patient1, encounterId: NU.encounter1 } as const;

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  return b;
}
afterEach(() => {
  for (const b of backends.splice(0)) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

/** The request version as last written (read as `reader`). */
const versionOf = async (b: ServicesBackend, requestId: string, reader: ServiceActor = COOK_A) => (await readNuRequest(b, requestId, reader)).version;
const contextVersionOf = async (b: ServicesBackend) => ok(await nutritionApiAs(b, DOCTOR).context(P1), 'context').contextVersion;
const requestUrl = (id: string, tail = '') => `/nutrition/requests/${id}${tail}`;
/** After a confirmed command the screen re-reads: the new version is shown. */
async function showsVersion(testID: string, version: number) {
  await waitFor(() => expect(textOf(screen.getByTestId(testID))).toContain(String(version)));
}

describe('request creation', () => {
  it('needs the patient reference, an offer of the day’s catalog, the server’s eligibility, portions and an explicit source; the exact body is sent once', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/create', backend });
    expect(await screen.findByTestId('nu-create-incomplete')).toBeTruthy();
    await type('nu-create-patient-patient', NU.patient1);
    await type('nu-create-patient-encounter', NU.encounter1);
    await type('nu-create-department', NU.nutDept);
    await type('nu-create-date', NU.serviceDate);
    // Nothing is pre-selected: the offer is chosen explicitly.
    expect(await screen.findByTestId('nu-create-offer')).toBeTruthy();
    expect(screen.queryByTestId('nu-create-eligibility')).toBeNull();
    await press(`nu-create-offer-${NU.offerA}`);
    expect(await screen.findByTestId('nu-create-eligibility-NO_KNOWN_CONFLICT')).toBeTruthy();
    expect(screen.getByTestId('nu-create-offer-window')).toBeTruthy();
    expect(screen.queryByTestId('nu-cmd-create')).toBeNull();
    await type('nu-create-portions', '1');
    expect(screen.queryByTestId('nu-cmd-create')).toBeNull();
    await press('nu-create-source-CARE');
    await pressSent(backend, 'nu-cmd-create', 'nu-create-actions', '/requests');
    expect(sentOnce(backend, '/requests')).toEqual({ patientId: NU.patient1, encounterId: NU.encounter1, offerId: NU.offerA, portions: 1, source: 'CARE' });
    expect(await screen.findByTestId('nu-create-created')).toBeTruthy();
    await press('nu-create-open');
    expect(await screen.findByTestId('nu-request-header')).toBeTruthy();
  });

  it('keeps a creation with an unknown outcome locked while the draft becomes invalid or changes', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/create', backend });
    await type('nu-create-patient-patient', NU.patient1);
    await type('nu-create-patient-encounter', NU.encounter1);
    await type('nu-create-department', NU.nutDept);
    await type('nu-create-date', NU.serviceDate);
    await press(`nu-create-offer-${NU.offerA}`);
    await type('nu-create-portions', '1');
    await press('nu-create-source-CARE');
    backend.loseResponse((call) => call.method === 'POST' && call.path.endsWith('/nutrition/requests'));
    await pressSent(backend, 'nu-cmd-create', 'nu-create-actions', '/requests');
    await screen.findByTestId('nu-create-actions-unknown');
    await type('nu-create-portions', '');
    expect(screen.getByTestId('nu-create-actions-unknown')).toBeTruthy();
    expect(screen.queryByTestId('nu-cmd-create')).toBeNull();
    await type('nu-create-portions', '2');
    expect(screen.getByTestId('nu-cmd-create')).toBeDisabled();
    expect(postsTo(backend, '/requests')).toHaveLength(1);
    await press('nu-create-actions-resend');
    await screen.findByTestId('nu-create-created');
    const attempts = postsTo(backend, '/requests');
    expect(attempts).toHaveLength(2);
    expect(attempts[1].headers['Idempotency-Key']).toBe(attempts[0].headers['Idempotency-Key']);
    expect(attempts[1].body).toEqual(attempts[0].body);
  });

  it('a portion count that is not a whole number is refused locally; nothing is sent', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/create', backend });
    await type('nu-create-patient-patient', NU.patient1);
    await type('nu-create-patient-encounter', NU.encounter1);
    await type('nu-create-department', NU.nutDept);
    await type('nu-create-date', NU.serviceDate);
    await press(`nu-create-offer-${NU.offerA}`);
    await press('nu-create-source-CARE');
    for (const bad of ['1.5', '0', '-1', '1e2']) {
      await type('nu-create-portions', bad);
      expect(screen.queryByTestId('nu-cmd-create')).toBeNull();
    }
    expect(postsTo(backend, '/requests')).toEqual([]);
  });
});

describe('request commands', () => {
  it('review: approval is confirmed and sends the version once', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend });
    await press('nu-review-decision-approve');
    await pressConfirmed(backend, 'nu-cmd-approve', 'nu-request-actions', '/review');
    expect(sentOnce(backend, '/review')).toEqual({ approved: true, version });
    await showsVersion('nu-request-header', version + 1);
  });

  it('review: a refusal needs an explicit reason first', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend });
    await press('nu-review-decision-refuse');
    expect(screen.queryByTestId('nu-cmd-refuse')).toBeNull();
    await press('nu-review-reason-CONFLICT');
    await pressConfirmed(backend, 'nu-cmd-refuse', 'nu-request-actions', '/review');
    expect(sentOnce(backend, '/review')).toEqual({ approved: false, reason: 'CONFLICT', version });
  });

  it('modification sends the new offer, portions and source with the version (a new selection revision)', async () => {
    const backend = setup(NURSE);
    const flow = await nuRequestTo(backend, 'CREATED');
    const version = await versionOf(backend, flow.requestId, NURSE);
    await openNutrition({ actor: NURSE, url: requestUrl(flow.requestId), backend });
    await type('nu-modify-offer', NU.offerB);
    await type('nu-modify-portions', '1');
    await press('nu-modify-source-CARE');
    await pressSent(backend, 'nu-cmd-modify', 'nu-request-actions', '/selections');
    expect(sentOnce(backend, '/selections')).toEqual({ offerId: NU.offerB, portions: 1, source: 'CARE', version });
    expect((await readNuRequest(backend, flow.requestId, NURSE)).selectionRevision).toBe(2);
  });

  it('assignment to a typed worker; the returned assignment is shown for this session', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'REVIEWED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend });
    await type('nu-assign-staff', NU.cookA);
    await pressSent(backend, 'nu-cmd-assign', 'nu-request-actions', '/assignments');
    expect(sentOnce(backend, '/assignments')).toEqual({ staffId: NU.cookA, replaceActive: false, version });
    expect(await screen.findByTestId('nu-request-offered')).toBeTruthy();
  });

  it('the offered worker accepts with the assignment identifier', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'ASSIGNED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId), backend });
    await type('nu-respond-assignment', flow.assignmentId!);
    await pressSent(backend, 'nu-cmd-respond-accept', 'nu-request-actions', `/assignments/${flow.assignmentId}/response`);
    expect(sentOnce(backend, `/assignments/${flow.assignmentId}/response`)).toEqual({ accepted: true, version });
  });

  it('a decline is confirmed first', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'ASSIGNED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId), backend });
    await type('nu-respond-assignment', flow.assignmentId!);
    await pressConfirmed(backend, 'nu-cmd-respond-decline', 'nu-request-actions', `/assignments/${flow.assignmentId}/response`);
    expect(sentOnce(backend, `/assignments/${flow.assignmentId}/response`)).toEqual({ accepted: false, version });
  });

  it('reservation requests a hold (the server decides capacity) and sends only the version', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'ACCEPTED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId), backend });
    expect(await screen.findByTestId('nu-request-rules-capacityServer')).toBeTruthy();
    await pressSent(backend, 'nu-cmd-reserve', 'nu-request-actions', '/reservation');
    expect(sentOnce(backend, '/reservation')).toEqual({ version });
    await waitFor(async () => expect(textOf(screen.getByTestId('nu-request-header'))).toContain(hsEn['nu.portion.HELD']));
  });

  it('release is confirmed and sends the version', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'RESERVED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId), backend });
    await pressConfirmed(backend, 'nu-cmd-release', 'nu-request-actions', '/reservation-release');
    expect(sentOnce(backend, '/reservation-release')).toEqual({ version });
  });

  it('routine cancellation needs an explicit source and a confirmation', async () => {
    const backend = setup(NURSE);
    const flow = await nuRequestTo(backend, 'CREATED');
    const version = await versionOf(backend, flow.requestId, NURSE);
    await openNutrition({ actor: NURSE, url: requestUrl(flow.requestId), backend });
    expect(screen.queryByTestId('nu-cmd-cancel')).toBeNull();
    await press('nu-cancel-source-CARE');
    await pressConfirmed(backend, 'nu-cmd-cancel', 'nu-request-actions', '/cancellation');
    expect(sentOnce(backend, '/cancellation')).toEqual({ source: 'CARE', version });
  });

  it('an exception reported here is never offered for this actor’s own resolution', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'RESERVED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId), backend });
    await press('nu-exception-reason-DAMAGED');
    await pressConfirmed(backend, 'nu-cmd-report-exception', 'nu-request-actions', '/exceptions');
    expect(sentOnce(backend, '/exceptions')).toEqual({ reason: 'DAMAGED', asPatient: false, version });
    expect(await screen.findByTestId('nu-request-rules-resolveByAnother')).toBeTruthy();
    expect(screen.queryByTestId('nu-resolve-form')).toBeNull();
  });

  it('another actor resolves the exception with an explicit outcome and reference', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'RESERVED');
    await nuStep(backend, COOK_A, flow.requestId, (r) => ({ kind: 'reportException', requestId: flow.requestId, version: r.version, reason: 'DAMAGED', asPatient: false }));
    const r = await readNuRequest(backend, flow.requestId, COOK_B);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend });
    await press('nu-resolve-outcome-CONTINUE');
    expect(screen.queryByTestId('nu-cmd-resolve-exception')).toBeNull();
    await type('nu-resolve-reference', 'SYN-RES-1');
    const suffix = `/exceptions/${r.openExceptionId}/resolution`;
    await pressConfirmed(backend, 'nu-cmd-resolve-exception', 'nu-request-actions', suffix);
    expect(sentOnce(backend, suffix)).toEqual({ outcome: 'CONTINUE', reference: 'SYN-RES-1', version: r.version });
  });

  it('completion after the receipt is confirmed and sends the version', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'RECEIVED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend });
    await pressConfirmed(backend, 'nu-cmd-complete', 'nu-request-actions', '/completion');
    expect(sentOnce(backend, '/completion')).toEqual({ version });
  });

  it('a request changed meanwhile is refused locally after the re-read; nothing is sent', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend });
    await press('nu-review-decision-approve');
    await nuStep(backend, NURSE, flow.requestId, (r) => ({ kind: 'modifyRequest', requestId: flow.requestId, version: r.version, offerId: NU.offerA, portions: 1, preferenceId: null, source: 'CARE' }));
    backend.setActor(COOK_B);
    await press('nu-cmd-approve');
    await press('nu-request-actions-dialog-confirm');
    expect(await screen.findByTestId('nu-request-actions-conflict')).toBeTruthy();
    expect(postsTo(backend, '/review')).toEqual([]);
  });
});

describe('work: preparation, independent verification, issue, delivery, receipt', () => {
  it('preparation sends the request’s exact meal revision and portions as returned', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'RESERVED');
    const r = await readNuRequest(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId, '/work'), backend });
    expect(await screen.findByTestId('nu-prepare-exact')).toBeTruthy();
    await pressConfirmed(backend, 'nu-cmd-prepare', 'nu-work-actions', '/preparations');
    expect(sentOnce(backend, '/preparations')).toEqual({ mealRevisionId: NU.mealRevA, portions: r.portions, version: r.version });
    expect(r.mealRevisionId).toBe(NU.mealRevA);
    expect(await screen.findByTestId('nu-work-header')).toBeTruthy();
  });

  it('another cook approves the preparation', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'PREPARED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId, '/work'), backend });
    await press(`nu-verify-decision-${flow.preparationId}-approve`);
    const suffix = `/preparations/${flow.preparationId}/verification`;
    await pressConfirmed(backend, `nu-cmd-verify-${flow.preparationId}`, `nu-verify-actions-${flow.preparationId}`, suffix);
    expect(sentOnce(backend, suffix)).toEqual({ approved: true, version });
    expect(await screen.findByTestId('nu-issue-room')).toBeTruthy();
  });

  it('another cook rejects only with a reason; a rejected preparation is never issued and a new one is offered', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'PREPARED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId, '/work'), backend });
    await press(`nu-verify-decision-${flow.preparationId}-reject`);
    await press(`nu-verify-reason-${flow.preparationId}-INCORRECT_MEAL`);
    const suffix = `/preparations/${flow.preparationId}/verification`;
    await pressConfirmed(backend, `nu-cmd-verify-${flow.preparationId}`, `nu-verify-actions-${flow.preparationId}`, suffix);
    expect(sentOnce(backend, suffix)).toEqual({ approved: false, reason: 'INCORRECT_MEAL', version });
    expect(await screen.findByTestId('nu-cmd-prepare')).toBeTruthy();
    expect(screen.queryByTestId('nu-issue-room')).toBeNull();
  });

  it('issue needs a typed room and sends the approved preparation and the exact portions', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'VERIFIED');
    const r = await readNuRequest(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId, '/work'), backend });
    expect(await screen.findByTestId('nu-custody-none')).toBeTruthy();
    expect(screen.queryByTestId('nu-cmd-issue')).toBeNull();
    await type('nu-issue-room', NU.room1);
    await pressConfirmed(backend, 'nu-cmd-issue', 'nu-work-actions', '/issues');
    expect(sentOnce(backend, '/issues')).toEqual({ preparationId: flow.preparationId, portions: r.portions, roomId: NU.room1, version: r.version });
    expect(await screen.findByTestId('nu-custody-card')).toBeTruthy();
  });

  it('delivery needs a typed room and sends the issue', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'ISSUED');
    const version = await versionOf(backend, flow.requestId);
    await openNutrition({ actor: COOK_A, url: requestUrl(flow.requestId, '/work'), backend });
    expect(await screen.findByTestId('nu-custody-card')).toBeTruthy();
    await type('nu-delivery-room', NU.room1);
    await pressConfirmed(backend, 'nu-cmd-deliver', 'nu-work-actions', '/deliveries');
    expect(sentOnce(backend, '/deliveries')).toEqual({ issueId: flow.issueId, roomId: NU.room1, version });
  });

  it('the linked patient accepts with an explicit outcome, portion count and source; the receipt is custody only', async () => {
    const backend = setup(PATIENT_1);
    const flow = await nuRequestTo(backend, 'DELIVERED');
    const version = await versionOf(backend, flow.requestId, PATIENT_1);
    await openNutrition({ actor: PATIENT_1, url: requestUrl(flow.requestId, '/work'), backend });
    await press('nu-receipt-decision-accept');
    await type('nu-receipt-portions', '1');
    expect(screen.queryByTestId('nu-cmd-receipt')).toBeNull();
    await press('nu-receipt-source-PATIENT');
    const suffix = `/deliveries/${flow.deliveryId}/receipt`;
    await pressConfirmed(backend, 'nu-cmd-receipt', 'nu-work-actions', suffix);
    expect(sentOnce(backend, suffix)).toEqual({ accepted: true, reportedPortions: 1, source: 'PATIENT', version });
    const card = await screen.findByTestId('nu-custody-card');
    await waitFor(() => expect(within(card).queryAllByText(/consum|eaten/i)).toEqual([]));
    expect(screen.getByTestId('nu-work-receipt-boundary')).toBeTruthy();
  });

  it('a discrepancy (zero portions received) is a separate fact and opens an exception that blocks completion', async () => {
    const backend = setup(NURSE);
    const flow = await nuRequestTo(backend, 'DELIVERED');
    const version = await versionOf(backend, flow.requestId, NURSE);
    await openNutrition({ actor: NURSE, url: requestUrl(flow.requestId, '/work'), backend });
    await press('nu-receipt-decision-discrepancy');
    await type('nu-receipt-portions', '0');
    await press('nu-receipt-source-CARE');
    const suffix = `/deliveries/${flow.deliveryId}/receipt`;
    await pressConfirmed(backend, 'nu-cmd-receipt', 'nu-work-actions', suffix);
    expect(sentOnce(backend, suffix)).toEqual({ accepted: false, reportedPortions: 0, source: 'CARE', version });
    const after = await readNuRequest(backend, flow.requestId, COOK_B);
    expect(after.openExceptionId).not.toBeNull();
    expect(after.receiptAccepted).toBe(false);
  });
});

describe('dietary context', () => {
  it('a clinician authorizes a diet with the current context version; the new revision supersedes the previous', async () => {
    const backend = setup(DOCTOR);
    const contextVersion = await contextVersionOf(backend);
    await openNutrition({ actor: DOCTOR, url: '/nutrition/context', backend });
    await type('nu-context-patient-patient', NU.patient1);
    await type('nu-context-patient-encounter', NU.encounter1);
    expect(await screen.findByTestId('nu-context-view')).toBeTruthy();
    await type('nu-authorize-diet-id', NU.dietSoft);
    await type('nu-authorize-diet-reference', 'SYN-DIET-1');
    const suffix = '/diet-authorizations';
    await pressConfirmed(backend, 'nu-cmd-authorize-diet', 'nu-authorize-diet-actions', suffix);
    expect(sentOnce(backend, suffix)).toEqual({ dietId: NU.dietSoft, sourceReference: 'SYN-DIET-1', version: contextVersion });
    const diets = ok(await nutritionApiAs(backend, DOCTOR).diets(P1), 'diets');
    backend.setActor(DOCTOR);
    expect(diets.filter((d) => d.supersededAt === null)).toHaveLength(1);
    for (const d of diets) expect(await screen.findByTestId(`nu-diet-${d.authorizationId}`)).toBeTruthy();
  });

  it('a restriction carries its kind-specific target and the context version', async () => {
    const backend = setup(DOCTOR);
    const contextVersion = await contextVersionOf(backend);
    await openNutrition({ actor: DOCTOR, url: '/nutrition/context', backend });
    await type('nu-context-patient-patient', NU.patient1);
    await type('nu-context-patient-encounter', NU.encounter1);
    await press('nu-restriction-kind-ALLERGEN');
    await type('nu-restriction-allergen', NU.allergenB);
    expect(screen.queryByTestId('nu-cmd-record-restriction')).toBeNull();
    await type('nu-restriction-reference', 'SYN-R-1');
    const suffix = '/restrictions';
    await pressConfirmed(backend, 'nu-cmd-record-restriction', 'nu-record-restriction-actions', suffix);
    expect(sentOnce(backend, suffix)).toEqual({ kind: 'ALLERGEN', allergenId: NU.allergenB, sourceReference: 'SYN-R-1', contextVersion });
  });

  it('a revocation names the restriction and the current context version', async () => {
    const backend = setup(DOCTOR);
    const api = nutritionApiAs(backend, DOCTOR);
    const restrictionId = ok(
      await api.run({ kind: 'recordRestriction', ...P1, restrictionKind: 'ALLERGEN', ingredientId: null, allergenId: NU.allergenB, policyCode: null, validFrom: null, validUntil: null, replacesId: null, sourceReference: 'SYN-R-2', contextVersion: await contextVersionOf(backend) }, nuKey()),
      'restrict',
    ).id;
    const contextVersion = await contextVersionOf(backend);
    await openNutrition({ actor: DOCTOR, url: '/nutrition/context', backend });
    await type('nu-context-patient-patient', NU.patient1);
    await type('nu-context-patient-encounter', NU.encounter1);
    await press(`nu-revoke-restriction-${restrictionId}`);
    await type('nu-revoke-reference', 'SYN-REV-1');
    const suffix = `/restrictions/${restrictionId}/revocation`;
    await pressConfirmed(backend, 'nu-cmd-revoke-restriction', 'nu-revoke-actions', suffix);
    expect(sentOnce(backend, suffix)).toEqual({ sourceReference: 'SYN-REV-1', contextVersion });
  });

  it('an intolerance without an identified allergen is reported as such (no allergen sent) and shown as unidentified', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/context', backend });
    await type('nu-context-patient-patient', NU.patient1);
    await type('nu-context-patient-encounter', NU.encounter1);
    expect(await screen.findByTestId('nu-sensitivities-nothing-recorded')).toBeTruthy();
    await press('nu-report-kind-INTOLERANCE');
    await press('nu-report-source-CARE');
    await type('nu-report-reference', 'SYN-NOTE-1');
    await pressSent(backend, 'nu-cmd-report-sensitivity', 'nu-report-actions', '/sensitivities');
    expect(sentOnce(backend, '/sensitivities')).toEqual({ kind: 'INTOLERANCE', source: 'CARE', sourceReference: 'SYN-NOTE-1' });
    expect(await screen.findByTestId('nu-sensitivities-unidentified')).toBeTruthy();
    expect(screen.queryByTestId('nu-sensitivities-nothing-recorded')).toBeNull();
  });

  it('a clinician decides a reported allergy with the context version; the provenance shows the new revision', async () => {
    const backend = setup(DOCTOR);
    const sensitivityId = ok(await nutritionApiAs(backend, PATIENT_1).send({ kind: 'reportSensitivity', ...P1, allergenId: NU.allergenA, sensitivityKind: 'ALLERGY', source: 'PATIENT', sourceReference: null }, nuKey()), 'report').id;
    const contextVersion = await contextVersionOf(backend);
    await openNutrition({ actor: DOCTOR, url: '/nutrition/context', backend });
    await type('nu-context-patient-patient', NU.patient1);
    await type('nu-context-patient-encounter', NU.encounter1);
    await press(`nu-decide-${sensitivityId}-decision-VERIFIED`);
    await type(`nu-decide-${sensitivityId}-reference`, 'SYN-DEC-1');
    const suffix = `/sensitivities/${sensitivityId}/decisions`;
    await pressConfirmed(backend, `nu-cmd-decide-${sensitivityId}`, `nu-decide-${sensitivityId}-actions`, suffix);
    expect(sentOnce(backend, suffix)).toEqual({ decision: 'VERIFIED', sourceReference: 'SYN-DEC-1', version: contextVersion });
    const [x] = ok(await nutritionApiAs(backend, NURSE).sensitivities(P1), 'sensitivities');
    backend.setActor(DOCTOR);
    expect(x.revision).toBe(2);
    expect(await screen.findByTestId(`nu-sensitivity-row-${x.evidenceId}`)).toBeTruthy();
  });

  it('the patient records a preference (nothing clinical changes)', async () => {
    const backend = setup(PATIENT_1);
    const before = await contextVersionOf(backend);
    await openNutrition({ actor: PATIENT_1, url: '/nutrition/context', backend });
    await type('nu-context-patient-patient', NU.patient1);
    await type('nu-context-patient-encounter', NU.encounter1);
    await type('nu-preference-meal', NU.mealB);
    await press('nu-preference-choice-AVOID');
    await pressSent(backend, 'nu-cmd-preference', 'nu-preference-actions', '/preferences');
    expect(sentOnce(backend, '/preferences')).toEqual({ mealId: NU.mealB, choice: 'AVOID' });
    expect(await screen.findByTestId('nu-preference-saved')).toBeTruthy();
    expect(await contextVersionOf(backend)).toBe(before);
  });
});

describe('catalog, administration and menu', () => {
  it('the day’s catalog opens a meal; an undeclared allergen is shown as unknown, never as absent', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/catalog', backend });
    await type('nu-catalog-department', NU.nutDept);
    await type('nu-catalog-date', NU.serviceDate);
    await press(`nu-catalog-${NU.offerC}`);
    expect(await screen.findByTestId('nu-meal-card')).toBeTruthy();
    // Meal C's own declaration of allergen A is UNKNOWN (declarations incomplete): shown as unknown, never as absent.
    const row = textOf(screen.getByTestId(`nu-meal-allergen-${NU.allergenA}`));
    expect(row).toContain(hsEn['nu.declaration.UNKNOWN']);
    expect(row).not.toContain(hsEn['nu.declaration.ABSENT']);
    expect(textOf(screen.getByTestId('nu-meal-card'))).toContain(hsEn['nu.meal.incomplete']);
  });

  it('an allergen and an ingredient are configured with their exact bodies', async () => {
    const backend = setup(ADMIN);
    await openNutrition({ actor: ADMIN, url: '/nutrition/catalog-admin', backend });
    await type('nu-allergen-code', 'SYN_SESAME');
    await type('nu-allergen-label', 'Synthetic sesame');
    await type('nu-allergen-reference', 'SYN-SRC-1');
    await pressSent(backend, 'nu-allergen-cmd', 'nu-allergen-actions', '/allergens');
    expect(sentOnce(backend, '/allergens')).toEqual({ code: 'SYN_SESAME', label: 'Synthetic sesame', sourceReference: 'SYN-SRC-1' });
    await type('nu-ingredient-code', 'SYN_OATS');
    await pressSent(backend, 'nu-ingredient-cmd', 'nu-ingredient-actions', '/ingredients');
    expect(sentOnce(backend, '/ingredients')).toEqual({ code: 'SYN_OATS' });
  });

  it('the server’s capacity is shown exactly as returned', async () => {
    const backend = setup(DEPT_ADMIN);
    const capacity = ok(await nutritionApiAs(backend, DEPT_ADMIN).capacity(NU.offerA), 'capacity');
    await openNutrition({ actor: DEPT_ADMIN, url: '/nutrition/menu', backend });
    await type('nu-capacity-id', NU.offerA);
    const card = await screen.findByTestId('nu-capacity-card');
    expect(textOf(card)).toContain(String(capacity.capacity));
    expect(textOf(card)).toContain(String(capacity.committed));
    expect(textOf(card)).toContain(String(capacity.historicalCommitments));
  });
});

describe('Albanian', () => {
  it('the request screen speaks Albanian', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    await openNutrition({ actor: COOK_B, url: requestUrl(flow.requestId), backend, locale: 'sq' });
    expect(await screen.findByTestId('nu-request-header')).toBeTruthy();
    expect(screen.getByText(hsSq['nu.request.title'])).toBeTruthy();
    expect(screen.getByTestId('nu-review-decision')).toBeTruthy();
    expect(screen.getByText(hsSq['nu.review.approve'])).toBeTruthy();
  });
});
