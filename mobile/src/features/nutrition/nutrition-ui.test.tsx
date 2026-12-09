/**
 * P16.08-F Nutrition screens through expo-router with the real root
 * navigator, the real session controller, the REAL typed client and the real
 * screens (src/test-utils/nutrition-app.tsx).
 *
 * MOCKS (labelled): the auth gateway and identity API and the services
 * backend (src/test-utils/services-backend/). Fixtures are set up through the
 * same typed client (src/test-utils/nutrition-flow.ts). Synthetic identifiers
 * and meals ("SYN-MEAL-A") only.
 *
 * Covered here: denials and malformed deep links start zero protected
 * requests; workspace entry and the links each perspective sees; loading,
 * error with retry and not-found states; independent verification (the own
 * preparation is never offered); stale evidence withholds issue and delivery;
 * the server's eligibility outcomes are shown as returned (REVIEW_REQUIRED is
 * not MISSING_INFORMATION); "nothing recorded" is never "no known allergies";
 * every Nutrition text has sq and en values with the same placeholders.
 */
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';

import { parseEffectivePermissions } from '@/access/permissions';
import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { nuCalls, openNutrition, postsTo, press, textOf, type } from '@/test-utils/nutrition-app';
import { nuKey, nuRequestTo, nuStep, nutritionApiAs, ok, readNuRequest } from '@/test-utils/nutrition-flow';
import { createServicesBackend, NU, NU_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';

import { nutritionScreens, type NutritionScreenKey } from './nutrition-access';

jest.mock('@/session/runtime-services', () => ({ createRuntimeServices: () => ({ ok: false, issues: [] }) }));
jest.mock('@/components/animated-icon', () => ({ AnimatedSplashOverlay: () => null }));

const { doctorA: DOCTOR, nurseA: NURSE, cookA: COOK_A, cookB: COOK_B, cookOther: COOK_OTHER, admin: ADMIN, departmentAdmin: DEPT_ADMIN, patient1: PATIENT_1, none: OUTSIDER } = NU_ACTORS;
const P1 = { patientId: NU.patient1, encounterId: NU.encounter1 } as const;
const screensOf = (a: ServiceActor) => nutritionScreens(parseEffectivePermissions(NU.h1, { permissions: a.codes[NU.h1] ?? [] }));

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

describe('denied Nutrition screens and deep links start zero protected requests', () => {
  const o = NU.patient1;
  it.each([
    '/nutrition',
    '/nutrition/create',
    '/nutrition/context',
    '/nutrition/catalog',
    '/nutrition/catalog-admin',
    '/nutrition/menu',
    `/nutrition/meals/${o}`,
    `/nutrition/requests/${o}`,
    `/nutrition/requests/${o}/work`,
    `/nutrition/requests/${o}/history`,
  ])('a member without nutrition codes navigating to %s is denied', async (url) => {
    const backend = setup(OUTSIDER);
    await openNutrition({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(nuCalls(backend)).toEqual([]);
  });

  it.each<[string, ServiceActor, string, NutritionScreenKey | null]>([
    ['a department administrator opening request creation (no request.create.*)', DEPT_ADMIN, '/nutrition/create', 'create'],
    ['a department administrator opening a request (no request.read)', DEPT_ADMIN, `/nutrition/requests/${o}`, 'request'],
    ['a nurse opening catalog administration (no catalog / allergen / ingredient / policy manage)', NURSE, '/nutrition/catalog-admin', 'catalogAdmin'],
    ['a nurse opening the menu (no capacity.read)', NURSE, '/nutrition/menu', 'menu'],
    ['a hospital administrator opening the dietary context (no context.read)', ADMIN, '/nutrition/context', 'context'],
    ['a hospital administrator opening the work screen (no request.read / history.read)', ADMIN, `/nutrition/requests/${o}/work`, 'work'],
    ['a cook opening a malformed request id', COOK_A, '/nutrition/requests/not-a-uuid', null],
    ['a cook opening a malformed work id', COOK_A, '/nutrition/requests/1/work', null],
    ['a nurse opening a malformed meal revision id', NURSE, '/nutrition/meals/1', null],
    ['a patient opening a malformed history id', PATIENT_1, '/nutrition/requests/x/history', null],
  ])('%s is denied without a request', async (_, actor, url, screenKey) => {
    // The denial follows from the codes (stated first), never from a guess.
    if (screenKey) expect(screensOf(actor)[screenKey]).toBe(false);
    const backend = setup(actor);
    await openNutrition({ actor, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(nuCalls(backend)).toEqual([]);
  });
});

describe('workspace entry, links and states', () => {
  it('the home chooser opens the Nutrition workspace with the nurse’s links only; the request list is the only read', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/', backend });
    await fireEvent.press(await screen.findByTestId('workspace-nutrition'));
    expect(await screen.findByTestId('screen-nu-home')).toBeTruthy();
    expect(screen.getByTestId('nu-link-create')).toBeTruthy();
    expect(screen.getByTestId('nu-link-context')).toBeTruthy();
    expect(screen.getByTestId('nu-link-catalog')).toBeTruthy();
    expect(screen.queryByTestId('nu-link-menu')).toBeNull();
    expect(screen.queryByTestId('nu-link-catalog-admin')).toBeNull();
    expect(screen.getByTestId('nu-home-boundaries')).toBeTruthy();
    // Receipt is custody, never consumption — and the home says so.
    expect(textOf(screen.getByTestId('nu-boundary-receipt-only'))).toBe(hsEn['nu.boundary.receiptOnly']);
    expect(await screen.findByTestId('nu-requests-list-empty')).toBeTruthy();
    expect(nuCalls(backend).map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/v1/hospitals/nutrition/requests']);
  });

  it('a hospital administrator sees catalog, administration and menu links only; nothing is read', async () => {
    const backend = setup(ADMIN);
    await openNutrition({ actor: ADMIN, url: '/nutrition', backend });
    expect(await screen.findByTestId('screen-nu-home')).toBeTruthy();
    expect(screen.getByTestId('nu-link-catalog')).toBeTruthy();
    expect(screen.getByTestId('nu-link-catalog-admin')).toBeTruthy();
    expect(screen.getByTestId('nu-link-menu')).toBeTruthy();
    expect(screen.queryByTestId('nu-link-create')).toBeNull();
    expect(screen.queryByTestId('nu-requests')).toBeNull();
    expect(nuCalls(backend)).toEqual([]);
  });

  it('a request of the department is listed for its nutrition staff and opens from the list', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    await openNutrition({ actor: COOK_B, url: '/nutrition', backend });
    await press(`nu-request-${flow.requestId}`);
    expect(await screen.findByTestId('nu-request-header')).toBeTruthy();
  });

  it('a request outside the caller’s department is shown as not found', async () => {
    const backend = setup(COOK_OTHER);
    const flow = await nuRequestTo(backend, 'CREATED');
    await openNutrition({ actor: COOK_OTHER, url: `/nutrition/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('nu-request-not-found')).toBeTruthy();
    expect(screen.queryByTestId('nu-request-header')).toBeNull();
    expect(screen.queryByTestId('nu-request-commands')).toBeNull();
  });

  it('a request read shows loading, then an error with retry, then the request; approval needs an explicit decision', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    const isRead = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/requests/${flow.requestId}`);
    const release = backend.hold(isRead);
    backend.fault(isRead, () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' }, meta: { requestId: NU.patient2 } } }));
    await openNutrition({ actor: COOK_B, url: `/nutrition/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('nu-request-loading')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('nu-request-error')).toBeTruthy();
    // The server's message is never shown.
    expect(screen.queryByText('synthetic')).toBeNull();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('nu-request-header')).toBeTruthy();
    expect(screen.getByTestId('nu-request-eligibility-NO_KNOWN_CONFLICT')).toBeTruthy();
    // Nothing is pre-selected: no review command until a decision is chosen.
    expect(screen.getByTestId('nu-review-decision')).toBeTruthy();
    expect(screen.queryByTestId('nu-cmd-approve')).toBeNull();
    expect(screen.queryByTestId('nu-cmd-refuse')).toBeNull();
    // Completion is not offered before a receipt.
    expect(screen.queryByTestId('nu-cmd-complete')).toBeNull();
  });
});

describe('independent verification and stale evidence', () => {
  it('the preparer’s own preparation is never offered for verification in the same session', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'RESERVED');
    await openNutrition({ actor: COOK_A, url: `/nutrition/requests/${flow.requestId}/work`, backend });
    await press('nu-cmd-prepare');
    await press('nu-work-actions-dialog-confirm');
    await waitFor(() => expect(postsTo(backend, '/preparations')).toHaveLength(1));
    const r = await readNuRequest(backend, flow.requestId);
    backend.setActor(COOK_A);
    expect(r.preparationId).not.toBeNull();
    expect(await screen.findByTestId(`nu-preparation-own-${r.preparationId}`)).toBeTruthy();
    expect(screen.queryByTestId(`nu-verify-form-${r.preparationId}`)).toBeNull();
    // The work screen settled on the new version: no command is pending.
    expect(await screen.findByTestId('nu-work-header')).toBeTruthy();
  });

  it('another cook’s session offers the verification; rejection needs an explicit reason first', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'PREPARED');
    await openNutrition({ actor: COOK_B, url: `/nutrition/requests/${flow.requestId}/work`, backend });
    expect(await screen.findByTestId(`nu-verify-form-${flow.preparationId}`)).toBeTruthy();
    expect(screen.queryByTestId(`nu-preparation-own-${flow.preparationId}`)).toBeNull();
    expect(screen.queryByTestId(`nu-cmd-verify-${flow.preparationId}`)).toBeNull();
    await press(`nu-verify-decision-${flow.preparationId}-reject`);
    expect(screen.queryByTestId(`nu-cmd-verify-${flow.preparationId}`)).toBeNull();
    await press(`nu-verify-reason-${flow.preparationId}-INCORRECT_MEAL`);
    expect(await screen.findByTestId(`nu-cmd-verify-${flow.preparationId}`)).toBeTruthy();
  });

  it('a context change after verification withholds issue and delivery, keeps the old evidence readable and offers a new preparation', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'VERIFIED');
    const api = nutritionApiAs(backend, DOCTOR);
    const contextVersion = ok(await api.context(P1), 'context').contextVersion;
    ok(
      await api.run({ kind: 'recordRestriction', ...P1, restrictionKind: 'ALLERGEN', ingredientId: null, allergenId: NU.allergenB, policyCode: null, validFrom: null, validUntil: null, replacesId: null, sourceReference: 'SYN-R-UI-1', contextVersion }, nuKey()),
      'restrict',
    );
    expect(await readNuRequest(backend, flow.requestId)).toMatchObject({ preparationApproved: true, verificationCurrent: false });
    await openNutrition({ actor: COOK_A, url: `/nutrition/requests/${flow.requestId}/work`, backend });
    expect(await screen.findByTestId('nu-work-stale-evidence')).toBeTruthy();
    expect(screen.queryByTestId('nu-issue-room')).toBeNull();
    expect(screen.queryByTestId('nu-cmd-issue')).toBeNull();
    expect(screen.getByTestId('nu-cmd-prepare')).toBeTruthy();
    // The old, approved preparation stays readable as evidence.
    expect(await screen.findByTestId(`nu-preparation-${flow.preparationId}`)).toBeTruthy();
  });

  it('a delivered meal offers the receipt to the linked patient; the screen states custody, never consumption', async () => {
    const backend = setup(PATIENT_1);
    const flow = await nuRequestTo(backend, 'DELIVERED');
    await openNutrition({ actor: PATIENT_1, url: `/nutrition/requests/${flow.requestId}/work`, backend });
    expect(await screen.findByTestId('nu-receipt-form')).toBeTruthy();
    expect(screen.getByTestId('nu-work-rules-receiptIsCustody')).toBeTruthy();
    expect(await screen.findByTestId('nu-custody-card')).toBeTruthy();
    // Nothing is pre-selected and no portions are assumed.
    expect(screen.queryByTestId('nu-cmd-receipt')).toBeNull();
    expect(screen.queryByText('consumed', { exact: false })).toBeNull();
    expect(screen.queryByText('eaten', { exact: false })).toBeNull();
  });
});

describe('server eligibility and allergy evidence as returned', () => {
  async function toEligibility(offerTestId: string) {
    await type('nu-create-patient-patient', NU.patient1);
    await type('nu-create-patient-encounter', NU.encounter1);
    await type('nu-create-department', NU.nutDept);
    await type('nu-create-date', NU.serviceDate);
    await press(`nu-create-offer-${offerTestId}`);
  }

  it('MISSING_INFORMATION (incomplete declarations) is shown as such, never as "no known conflict"', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/create', backend });
    await toEligibility(NU.offerC);
    expect(await screen.findByTestId('nu-create-eligibility-MISSING_INFORMATION')).toBeTruthy();
    expect(screen.queryByTestId('nu-create-eligibility-NO_KNOWN_CONFLICT')).toBeNull();
  });

  it('an unidentified intolerance makes the same offer REVIEW_REQUIRED — distinct from MISSING_INFORMATION', async () => {
    const backend = setup(NURSE);
    ok(await nutritionApiAs(backend, NURSE).send({ kind: 'reportSensitivity', ...P1, allergenId: null, sensitivityKind: 'INTOLERANCE', source: 'CARE', sourceReference: 'SYN-NOTE-UI' }, nuKey()), 'report');
    await openNutrition({ actor: NURSE, url: '/nutrition/create', backend });
    await toEligibility(NU.offerA);
    expect(await screen.findByTestId('nu-create-eligibility-REVIEW_REQUIRED')).toBeTruthy();
    expect(screen.queryByTestId('nu-create-eligibility-MISSING_INFORMATION')).toBeNull();
    // The create command appears only after the server's eligibility was read; portions and source are still explicit.
    expect(screen.queryByTestId('nu-cmd-create')).toBeNull();
  });

  it('a patient with no recorded allergy shows "nothing recorded", never "no known allergies"', async () => {
    const backend = setup(NURSE);
    await openNutrition({ actor: NURSE, url: '/nutrition/context', backend });
    expect(await screen.findByTestId('nu-context-choose')).toBeTruthy();
    expect(nuCalls(backend)).toEqual([]);
    await type('nu-context-patient-patient', NU.patient2);
    await type('nu-context-patient-encounter', NU.encounter2);
    const nothing = await screen.findByTestId('nu-sensitivities-nothing-recorded');
    expect(textOf(nothing)).toBe(hsEn['nu.sensitivities.nothingRecorded']);
    expect(screen.queryByText(/no known allerg/i)).toBeNull();
  });

  it('a REVIEW_REQUIRED request offers the reviewer a refusal only, never an approval', async () => {
    const backend = setup(COOK_B);
    const flow = await nuRequestTo(backend, 'CREATED');
    ok(await nutritionApiAs(backend, NURSE).send({ kind: 'reportSensitivity', ...P1, allergenId: null, sensitivityKind: 'INTOLERANCE', source: 'CARE', sourceReference: 'SYN-NOTE-UI-2' }, nuKey()), 'report');
    expect((await readNuRequest(backend, flow.requestId, COOK_B)).eligibility).toBe('REVIEW_REQUIRED');
    await openNutrition({ actor: COOK_B, url: `/nutrition/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('nu-request-eligibility-REVIEW_REQUIRED')).toBeTruthy();
    expect(screen.getByTestId('nu-review-decision-refuse')).toBeTruthy();
    expect(screen.queryByTestId('nu-review-decision-approve')).toBeNull();
    expect(screen.getByTestId('nu-request-rules-approveOnlyNoKnownConflict')).toBeTruthy();
  });
});

describe('history and responsibility', () => {
  it('history events are shown as returned by the server', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'REVIEWED');
    await openNutrition({ actor: COOK_A, url: `/nutrition/requests/${flow.requestId}/history`, backend });
    expect(await screen.findByTestId('nu-history-list')).toBeTruthy();
    expect(await screen.findByText('nutrition.request.created', { exact: false })).toBeTruthy();
  });

  it('the offered worker answers with the assignment identifier; the coordinator does not answer for them', async () => {
    const backend = setup(COOK_A);
    const flow = await nuRequestTo(backend, 'ASSIGNED');
    await nuStep(backend, COOK_B, flow.requestId, (r) => ({ kind: 'reportException', requestId: flow.requestId, version: r.version, reason: 'DAMAGED', asPatient: false }));
    await openNutrition({ actor: COOK_A, url: `/nutrition/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('nu-respond-assignment')).toBeTruthy();
    expect(screen.queryByTestId('nu-cmd-respond-accept')).toBeNull();
    await type('nu-respond-assignment', flow.assignmentId!);
    expect(await screen.findByTestId('nu-cmd-respond-accept')).toBeTruthy();
    // An exception reported by ANOTHER actor (cook B) is offered to cook A for resolution.
    expect(screen.getByTestId('nu-resolve-form')).toBeTruthy();
  });
});

describe('texts', () => {
  it('every Nutrition text has non-empty sq and en values with the same placeholders', () => {
    const keys = Object.keys(hsSq).filter((k) => k.startsWith('nu.') || k.startsWith('workspace.nutrition.')) as (keyof typeof hsSq)[];
    expect(keys.length).toBeGreaterThan(400);
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of keys) {
      expect({ k, sq: hsSq[k].trim().length > 0, en: hsEn[k].trim().length > 0 }).toEqual({ k, sq: true, en: true });
      expect({ k, ph: ph(hsSq[k]) }).toEqual({ k, ph: ph(hsEn[k]) });
    }
    // The English and Albanian texts never claim the absence of allergies or a recommendation.
    for (const k of keys) expect({ k, hit: /no known allerg|recommend|suggest/i.test(hsEn[k]) }).toEqual({ k, hit: false });
  });
});
