/**
 * P16.08-E rendered flows of every Pharmacy form and command screen, through
 * expo-router with the real root navigator, the real session controller,
 * the REAL typed client and the real screens (same harness as
 * pharmacy-ui.test.tsx; MOB-PH-23).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/pharmacy-flow.ts). Synthetic identifiers,
 * products ("SYN-PRODUCT-A") and lot codes only; nothing here prescribes,
 * doses, substitutes or administers.
 *
 * Each flow checks what is SHOWN and what is SENT: nothing is pre-selected,
 * the exact published body is sent exactly once with an Idempotency-Key and
 * the version as last read, consequential acts ask first (nothing is sent
 * before the confirmation), and the authoritative state is re-read and shown
 * afterwards. Lots are chosen by the server (FEFO); the screen shows the
 * server's allocation and never sends a lot of its own choosing.
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import type { Locale } from '@/localization/locales';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { lineA, ok, pharmacyApiAs, phKey, phRequestTo, readItem, readRequest } from '@/test-utils/pharmacy-flow';
import { createServicesBackend, IT, PH, PH_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';

jest.mock('@/session/runtime-services', () => ({ createRuntimeServices: () => ({ ok: false, issues: [] }) }));
jest.mock('@/components/animated-icon', () => ({ AnimatedSplashOverlay: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports -- route modules are loaded after the mocks above */
const { RootNavigator } = require('@/app/_layout') as typeof import('@/app/_layout');
const routes = {
  'sign-in': require('@/app/sign-in').default,
  session: require('@/app/session').default,
  'select-hospital': require('@/app/select-hospital').default,
  '+not-found': require('@/app/+not-found').default,
  '(app)/_layout': require('@/app/(app)/_layout').default,
  '(app)/index': require('@/app/(app)/index').default,
  '(app)/workspace/[area]': require('@/app/(app)/workspace/[area]').default,
  '(app)/pharmacy/index': require('@/app/(app)/pharmacy/index').default,
  '(app)/pharmacy/catalog': require('@/app/(app)/pharmacy/catalog').default,
  '(app)/pharmacy/catalog-admin': require('@/app/(app)/pharmacy/catalog-admin').default,
  '(app)/pharmacy/create': require('@/app/(app)/pharmacy/create').default,
  '(app)/pharmacy/stock': require('@/app/(app)/pharmacy/stock').default,
  '(app)/pharmacy/revisions/[revisionId]': require('@/app/(app)/pharmacy/revisions/[revisionId]').default,
  '(app)/pharmacy/locations/[locationId]/index': require('@/app/(app)/pharmacy/locations/[locationId]/index').default,
  '(app)/pharmacy/locations/[locationId]/lots/[batchId]': require('@/app/(app)/pharmacy/locations/[locationId]/lots/[batchId]').default,
  '(app)/pharmacy/requests/[requestId]/index': require('@/app/(app)/pharmacy/requests/[requestId]/index').default,
  '(app)/pharmacy/requests/[requestId]/history': require('@/app/(app)/pharmacy/requests/[requestId]/history').default,
  '(app)/pharmacy/requests/[requestId]/items/[itemId]/index': require('@/app/(app)/pharmacy/requests/[requestId]/items/[itemId]/index').default,
  '(app)/pharmacy/requests/[requestId]/items/[itemId]/preparation': require('@/app/(app)/pharmacy/requests/[requestId]/items/[itemId]/preparation').default,
  '(app)/pharmacy/requests/[requestId]/handovers/[handoverId]': require('@/app/(app)/pharmacy/requests/[requestId]/handovers/[handoverId]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { doctorA: DOCTOR, nurseA: NURSE, pharmA: PHARM_A, pharmB: PHARM_B, admin: ADMIN } = PH_ACTORS;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function openInApp({ actor, url, backend, locale = 'en' }: { actor: ServiceActor; url: string; backend: ServicesBackend; locale?: Locale }) {
  backend.setActor(actor);
  const hospitalId = PH.h1;
  const identity = createMockIdentity({
    memberships: [{ hospitalId, membershipId: IT.m1 }],
    permissions: { [hospitalId]: actor.codes[hospitalId] ?? [] },
    overrides: {
      getContextMetadata: async (id: string): Promise<ApiResult<HospitalContextMetadataResponse>> => okResult({ hospital: { hospitalId: id, name: 'Synthetic Services Hospital', timeZone: 'Europe/Berlin' } }),
    },
  });
  const controller = new SessionController({ auth: createMockAuth(), identity, api: backend.client() });
  function Root() {
    return (
      <AppProviders store={createPreferenceStore(createMemoryBackend())} initialTheme="light" initialLocale={locale}>
        <ToastProvider durationMs={60_000}>
          <SessionProvider controller={controller}>
            <RootNavigator />
          </SessionProvider>
        </ToastProvider>
      </AppProviders>
    );
  }
  const app = await renderRouter({ _layout: Root, ...routes }, { initialUrl: '/' });
  await act(async () => {
    await Promise.resolve();
  });
  await waitFor(() => expect(controller.getState().status).toBe('ready'));
  backend.setActor(actor);
  backend.calls.length = 0;
  await act(async () => {
    router.push(url as Parameters<typeof router.push>[0]);
  });
  return { app, controller };
}

type Call = ServicesBackend['calls'][number];
const isPharmacy = (c: Call) => c.path.includes('/hospitals/pharmacy');
const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && isPharmacy(c) && c.path.endsWith(suffix));
const pharmacyPosts = (b: ServicesBackend) => b.calls.filter((c) => c.method === 'POST' && isPharmacy(c));
const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
const type = async (testID: string, text: string) => fireEvent.changeText(await screen.findByTestId(testID), text);
type Node = ReturnType<typeof screen.getByTestId>;
/** The rendered text below a node (every string child, in order). */
const textOf = (n: Node | string): string => (typeof n === 'string' ? n : n.children.map(textOf).join(''));
/** The single POST to `suffix`: its body, and that it carried an Idempotency-Key. */
function sentOnce(b: ServicesBackend, suffix: string) {
  const sent = postsTo(b, suffix);
  expect(sent).toHaveLength(1);
  expect(sent[0].headers['Idempotency-Key']).toMatch(UUID);
  return sent[0].body;
}
/** Presses a consequential command, checks nothing was sent before the confirmation, then confirms and waits for ONE send. */
async function pressConfirmed(backend: ServicesBackend, testID: string, runner: string, suffix: string) {
  const before = postsTo(backend, suffix).length;
  await press(testID);
  expect(await screen.findByTestId(`${runner}-dialog`)).toBeTruthy();
  expect(postsTo(backend, suffix)).toHaveLength(before);
  await press(`${runner}-dialog-confirm`);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(before + 1));
}
/** Presses a non-consequential command (no dialog) and waits for its single send. */
async function pressSent(backend: ServicesBackend, testID: string, suffix: string) {
  const before = postsTo(backend, suffix).length;
  await press(testID);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(before + 1));
  expect(screen.queryByTestId(`${testID}-dialog`)).toBeNull();
}
/** The request version as last written (read as `reader`); the backend actor is set back to `actor`. */
async function versionOf(b: ServicesBackend, requestId: string, actor: ServiceActor) {
  const v = (await readRequest(b, requestId)).version;
  b.setActor(actor);
  return v;
}
const itemUrl = (requestId: string, itemId: string, tail = '') => `/pharmacy/requests/${requestId}/items/${itemId}${tail}`;

// ===================================================================== catalog administration

describe('catalog administration', () => {
  it('a unit is configured only after code, label and decimal places are given; the exact body is sent once', async () => {
    const backend = createServicesBackend({ actor: ADMIN });
    await openInApp({ actor: ADMIN, url: '/pharmacy/catalog-admin', backend });
    expect(await screen.findByTestId('ph-admin-unit')).toBeTruthy();
    expect(screen.getByTestId('ph-admin-boundary')).toBeTruthy();
    await type('ph-unit-code', 'syn render');
    expect(await screen.findByTestId('ph-unit-code-error')).toBeTruthy();
    await type('ph-unit-code', 'SYN_RENDER');
    await type('ph-unit-label', 'Synthetic rendered unit');
    // Nothing is pre-selected: the decimal places are an explicit choice.
    expect(screen.queryByTestId('ph-cmd-unit')).toBeNull();
    await press('ph-unit-places-3');
    await pressSent(backend, 'ph-cmd-unit', '/pharmacy/units');
    expect(sentOnce(backend, '/pharmacy/units')).toEqual({ code: 'SYN_RENDER', label: 'Synthetic rendered unit', decimalPlaces: 3 });
    expect(await screen.findByTestId('ph-unit-created')).toBeTruthy();
  });

  it('a product is configured after confirming; a new immutable revision with an exact conversion factor is published at the product version as read, and the revision screen shows the factor verbatim', async () => {
    const backend = createServicesBackend({ actor: ADMIN });
    const productVersion = ok(await pharmacyApiAs(backend, ADMIN).revision(PH.revA), 'revision').productVersion;
    await openInApp({ actor: ADMIN, url: '/pharmacy/catalog-admin', backend });
    // Product configuration (consequential: confirmed first).
    await type('ph-product-code', 'SYN_RENDER_P');
    await press(`ph-product-unit-${PH.unitBase}`);
    await type('ph-product-version', '0');
    await pressConfirmed(backend, 'ph-cmd-product', 'ph-product-actions', '/pharmacy/products');
    expect(sentOnce(backend, '/pharmacy/products')).toEqual({ code: 'SYN_RENDER_P', baseUnitId: PH.unitBase, active: true, version: 0 });
    expect(await screen.findByTestId('ph-product-saved')).toBeTruthy();
    // Publication of a new revision of product A at the version as read.
    await type('ph-admin-publish-product', PH.productA);
    await type('ph-admin-publish-version', String(productVersion));
    expect(await screen.findByTestId('ph-admin-publish-form')).toBeTruthy();
    await type('ph-admin-publish-form-displayName', 'SYN-PRODUCT-A rendered');
    await type('ph-admin-publish-form-formCode', 'SYN_FORM');
    await type('ph-admin-publish-form-strengthLabel', 'Synthetic strength');
    await type('ph-admin-publish-form-sourceCode', 'SYN_SOURCE');
    await type('ph-admin-publish-form-specializationId', PH.specA);
    await press('ph-admin-publish-form-add-conversion');
    await press(`ph-admin-publish-form-conversion-0-unit-${PH.unitPack}`);
    await press('ph-admin-publish-form-conversion-0-kind-PACKAGE');
    // The factor is exact decimal text; a binary float would not keep it.
    await type('ph-admin-publish-form-conversion-0-factor', '0.000001');
    await pressConfirmed(backend, 'ph-admin-publish-form-cmd', 'ph-admin-publish-form-actions', '/revisions');
    expect(postsTo(backend, '/revisions')[0].path).toContain(`/products/${PH.productA}/revisions`);
    expect(sentOnce(backend, '/revisions')).toEqual({
      displayName: 'SYN-PRODUCT-A rendered',
      formCode: 'SYN_FORM',
      strengthLabel: 'Synthetic strength',
      sourceCode: 'SYN_SOURCE',
      specializationId: PH.specA,
      conversions: [{ unitId: PH.unitPack, kind: 'PACKAGE', factor: '0.000001' }],
      version: productVersion,
    });
    // The published revision opens; its conversion is shown exactly as returned.
    expect(await screen.findByTestId('ph-revision-card')).toHaveTextContent(/SYN-PRODUCT-A rendered/);
    expect(screen.getByText(/0\.000001 SYN_BASE/)).toBeTruthy();
    expect(screen.getByTestId('ph-revision-publish-rules')).toBeTruthy();
  });
});

// ===================================================================== request creation and review

describe('request creation, review, assignment and response', () => {
  it('creation needs four identifiers, an explicit priority and at least one line in a unit of the chosen product; the exact body is sent once and the request opens', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    await openInApp({ actor: DOCTOR, url: '/pharmacy/create', backend });
    expect(await screen.findByTestId('ph-create-form')).toBeTruthy();
    expect(screen.getByTestId('ph-create-incomplete')).toBeTruthy();
    await type('ph-create-patientId', PH.patient1);
    await type('ph-create-encounterId', 'not-an-id');
    expect(await screen.findByTestId('ph-create-encounterId-error')).toBeTruthy();
    await type('ph-create-encounterId', PH.encounter1);
    await type('ph-create-sourceDepartmentId', PH.wardA);
    await type('ph-create-departmentId', PH.pharmDept);
    await press(`ph-create-product-${PH.productA}`);
    expect(await screen.findByTestId('ph-create-chosen')).toBeTruthy();
    // Only the product's own units (base unit and its published conversion) are offered.
    expect(await screen.findByTestId(`ph-create-unit-${PH.unitBase}`)).toBeTruthy();
    expect(screen.getByTestId(`ph-create-unit-${PH.unitPack}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-create-unit-${PH.unitWhole}`)).toBeNull();
    await press(`ph-create-unit-${PH.unitBase}`);
    await type('ph-create-quantity', '2,500');
    await press('ph-create-add-line');
    expect(await screen.findByTestId('ph-create-line-0')).toHaveTextContent(/2\.5 SYN_BASE/);
    // No priority is pre-selected: still nothing to send.
    expect(screen.queryByTestId('ph-cmd-create-request')).toBeNull();
    await press('ph-create-priority-HIGH');
    await pressSent(backend, 'ph-cmd-create-request', '/pharmacy/requests');
    expect(sentOnce(backend, '/pharmacy/requests')).toEqual({
      patientId: PH.patient1,
      encounterId: PH.encounter1,
      sourceDepartmentId: PH.wardA,
      departmentId: PH.pharmDept,
      items: [{ productId: PH.productA, unitId: PH.unitBase, quantity: '2.5' }],
      priority: 'HIGH',
    });
    expect(await screen.findByTestId('ph-request-header')).toBeTruthy();
    expect(await screen.findByTestId(/^ph-item-[0-9a-f-]{36}$/)).toBeTruthy();
  });

  it('keeps a lost creation response locked after a priority edit and resends the original payload only', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    await openInApp({ actor: DOCTOR, url: '/pharmacy/create', backend });
    await type('ph-create-patientId', PH.patient1);
    await type('ph-create-encounterId', PH.encounter1);
    await type('ph-create-sourceDepartmentId', PH.wardA);
    await type('ph-create-departmentId', PH.pharmDept);
    await press(`ph-create-product-${PH.productA}`);
    await press(`ph-create-unit-${PH.unitBase}`);
    await type('ph-create-quantity', '2.5');
    await press('ph-create-add-line');
    await press('ph-create-priority-HIGH');
    backend.loseResponse((call) => call.method === 'POST' && call.path.endsWith('/pharmacy/requests'));
    await pressSent(backend, 'ph-cmd-create-request', '/pharmacy/requests');
    await screen.findByTestId('ph-create-actions-unknown');
    await press('ph-create-priority-NORMAL');
    expect(screen.getByTestId('ph-create-actions-unknown')).toBeTruthy();
    expect(screen.getByTestId('ph-cmd-create-request')).toBeDisabled();
    expect(postsTo(backend, '/pharmacy/requests')).toHaveLength(1);
    await press('ph-create-actions-resend');
    await screen.findByTestId('ph-request-header');
    const attempts = postsTo(backend, '/pharmacy/requests');
    expect(attempts).toHaveLength(2);
    expect(attempts[1].headers['Idempotency-Key']).toBe(attempts[0].headers['Idempotency-Key']);
    expect(attempts[1].body).toEqual(attempts[0].body);
  });

  it('review: no decision is pre-selected; a refusal needs a reason; an approval is confirmed and sends the request version once', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'CREATED');
    const version = await versionOf(backend, flow.requestId, PHARM_A);
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId), backend });
    expect(await screen.findByTestId('ph-review-form')).toBeTruthy();
    expect(screen.queryByTestId('ph-cmd-review')).toBeNull();
    await press('ph-review-decision-REJECTED');
    expect(await screen.findByTestId('ph-review-reason')).toBeTruthy();
    expect(screen.queryByTestId('ph-cmd-review')).toBeNull();
    await press('ph-review-decision-APPROVED');
    expect(screen.queryByTestId('ph-review-reason')).toBeNull();
    await pressConfirmed(backend, 'ph-cmd-review', 'ph-item-actions', '/review');
    expect(sentOnce(backend, '/review')).toEqual({ decision: 'APPROVED', version });
    // Re-read: the decision is recorded; review is no longer offered.
    await waitFor(() => expect(screen.queryByTestId('ph-review-form')).toBeNull());
    expect((await readItem(backend, flow.requestId, flow.itemId)).reviewDecision).toBe('APPROVED');
  });

  it('assignment is offered to a typed pharmacist and shown in the session; the offered pharmacist accepts with the returned identifier', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'REVIEWED');
    const version = await versionOf(backend, flow.requestId, PHARM_A);
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId), backend });
    expect(await screen.findByTestId('ph-assign-form')).toBeTruthy();
    expect(screen.queryByTestId('ph-cmd-assign')).toBeNull();
    await type('ph-assign-staff', PH.pharmA);
    await pressSent(backend, 'ph-cmd-assign', '/assignments');
    expect(sentOnce(backend, '/assignments')).toEqual({ staffId: PH.pharmA, replaceActive: false, version });
    const offered = await screen.findByTestId('ph-item-offered');
    const assignmentId = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(textOf(offered))?.[1] ?? '';
    expect(assignmentId).toMatch(UUID);
    // The response names the assignment the server returned; nothing is guessed.
    await type('ph-respond-assignment', assignmentId);
    const v2 = (await readRequest(backend, flow.requestId)).version;
    backend.setActor(PHARM_A);
    await pressSent(backend, 'ph-cmd-respond-accept', '/response');
    expect(postsTo(backend, '/response')[0].path).toContain(`/assignments/${assignmentId}/response`);
    expect(sentOnce(backend, '/response')).toEqual({ accepted: true, version: v2 });
    await waitFor(async () => expect((await readItem(backend, flow.requestId, flow.itemId)).taskStatus).toBe('ACCEPTED'));
  });
});

// ===================================================================== server FEFO allocation

describe('reservation: the client names a location only; the server chooses the lots (FEFO)', () => {
  it('only ordinary active locations of the request department are offered; the body names no lot; the allocation is shown in the server order', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'ACCEPTED');
    const version = await versionOf(backend, flow.requestId, PHARM_A);
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId), backend });
    expect(await screen.findByTestId('ph-reserve-form')).toBeTruthy();
    expect(await screen.findByTestId(`ph-reserve-location-${PH.locMain}`)).toBeTruthy();
    expect(screen.getByTestId(`ph-reserve-location-${PH.locSecond}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-reserve-location-${PH.locQuarantine}`)).toBeNull();
    expect(screen.queryByTestId(`ph-reserve-location-${PH.locDept2}`)).toBeNull();
    expect(screen.getByTestId('ph-item-rules-serverFefo')).toBeTruthy();
    // Partial reservation is never assumed.
    expect(screen.getByTestId('ph-reserve-partial').props.accessibilityState?.checked).toBe(false);
    expect(screen.queryByTestId('ph-cmd-reserve')).toBeNull();
    await press(`ph-reserve-location-${PH.locMain}`);
    await pressSent(backend, 'ph-cmd-reserve', '/reservations');
    const body = sentOnce(backend, '/reservations');
    expect(body).toEqual({ locationId: PH.locMain, allowPartial: false, version });
    expect(JSON.stringify(body)).not.toMatch(/batch|lot/i);
    // The server reserved the earliest-expiring eligible lot first (4 of EARLY, then 1 of LATE).
    const server = ok(await pharmacyApiAs(backend, PHARM_A).allAllocations(flow.itemId), 'allocations').allocations;
    backend.setActor(PHARM_A);
    expect(server.map((a) => a.lotCode)).toEqual(['SYN-LOT-EARLY', 'SYN-LOT-LATE']);
    for (const a of server) expect(await screen.findByTestId(`ph-allocation-${a.reservationId}`)).toBeTruthy();
    const shown = screen.getAllByTestId(/^ph-allocation-[0-9a-f-]{36}$/).map((n) => n.props.testID as string);
    expect(shown).toEqual(server.map((a) => `ph-allocation-${a.reservationId}`));
    expect(screen.getByTestId(`ph-allocation-${server[0].reservationId}`)).toHaveTextContent(/SYN-LOT-EARLY · 4 SYN_BASE/);
    expect(screen.getByTestId(`ph-allocation-${server[1].reservationId}`)).toHaveTextContent(/SYN-LOT-LATE · 1 SYN_BASE/);
    // Recalled and expired stock was never reserved.
    expect(screen.queryByText(/SYN-LOT-RECALLED|SYN-LOT-EXPIRED/)).toBeNull();
  });

  it('a shortfall without partial reservation is a business-state refusal: sent once, its own text, nothing reserved', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'ACCEPTED', { line: lineA('50') });
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId), backend });
    await press(`ph-reserve-location-${PH.locMain}`);
    await pressSent(backend, 'ph-cmd-reserve', '/reservations');
    expect(await screen.findByTestId('ph-item-actions-conflict-businessState')).toBeTruthy();
    expect(screen.getAllByText('Not allowed in the current state').length).toBeGreaterThan(0);
    expect(screen.queryByText('Changed by someone else')).toBeNull();
    expect(postsTo(backend, '/reservations')).toHaveLength(1);
    expect(ok(await pharmacyApiAs(backend, PHARM_A).allAllocations(flow.itemId), 'allocations').allocations).toEqual([]);
  });

  it('a release ends every live reservation after confirming; the request version is sent once', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'RESERVED');
    const version = await versionOf(backend, flow.requestId, PHARM_A);
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId), backend });
    await pressConfirmed(backend, 'ph-cmd-release', 'ph-item-actions', '/reservation-release');
    expect(sentOnce(backend, '/reservation-release')).toEqual({ version });
    const after = ok(await pharmacyApiAs(backend, PHARM_A).allAllocations(flow.itemId), 'allocations').allocations;
    expect(after.every((a) => a.status === 'ENDED')).toBe(true);
  });
});

// ===================================================================== independent verification and issue

describe('independent verification, issue and receipt', () => {
  it('the preparer opened in a new session is refused by the server (403): the failure is shown and the preparation stays pending', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'PREPARED');
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId, '/preparation'), backend });
    // The client does not know the preparer outside its session; the server decides.
    await pressConfirmed(backend, `ph-cmd-approve-${flow.preparationId}`, `ph-preparation-actions-${flow.preparationId}`, '/verification');
    expect(await screen.findByTestId(`ph-preparation-actions-${flow.preparationId}-failed`)).toBeTruthy();
    expect(backend.pharmacy.preparation(flow.preparationId!).approved).toBeNull();
  });

  it('another pharmacist rejects only with an explicit reason (confirmed); the rejected preparation offers no issue', async () => {
    const backend = createServicesBackend({ actor: PHARM_B });
    const flow = await phRequestTo(backend, 'PREPARED');
    const version = await versionOf(backend, flow.requestId, PHARM_B);
    await openInApp({ actor: PHARM_B, url: itemUrl(flow.requestId, flow.itemId, '/preparation'), backend });
    expect(await screen.findByTestId(`ph-cmd-approve-${flow.preparationId}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-cmd-reject-${flow.preparationId}`)).toBeNull();
    await press(`ph-verify-reason-${flow.preparationId}-ALLOCATION_REVIEW`);
    await pressConfirmed(backend, `ph-cmd-reject-${flow.preparationId}`, `ph-preparation-actions-${flow.preparationId}`, '/verification');
    expect(sentOnce(backend, '/verification')).toEqual({ approved: false, reason: 'ALLOCATION_REVIEW', version });
    await waitFor(() => expect(screen.getByTestId(`ph-preparation-${flow.preparationId}`)).toHaveTextContent(/Rejected|rejected/));
    expect(screen.queryByTestId(`ph-cmd-issue-${flow.preparationId}`)).toBeNull();
    expect(screen.queryByTestId(`ph-issue-receiver-${flow.preparationId}`)).toBeNull();
  });

  it('another pharmacist approves (confirmed), then issues to a named receiver (confirmed); the handover shows the issue and an awaiting receipt, never administration', async () => {
    const backend = createServicesBackend({ actor: PHARM_B });
    const flow = await phRequestTo(backend, 'PREPARED');
    const version = await versionOf(backend, flow.requestId, PHARM_B);
    await openInApp({ actor: PHARM_B, url: itemUrl(flow.requestId, flow.itemId, '/preparation'), backend });
    await pressConfirmed(backend, `ph-cmd-approve-${flow.preparationId}`, `ph-preparation-actions-${flow.preparationId}`, '/verification');
    expect(sentOnce(backend, '/verification')).toEqual({ approved: true, version });
    expect(await screen.findByTestId(`ph-issue-receiver-${flow.preparationId}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-cmd-issue-${flow.preparationId}`)).toBeNull();
    await type(`ph-issue-receiver-${flow.preparationId}`, PH.nurseA);
    const v2 = (await readRequest(backend, flow.requestId)).version;
    backend.setActor(PHARM_B);
    await pressConfirmed(backend, `ph-cmd-issue-${flow.preparationId}`, `ph-preparation-actions-${flow.preparationId}`, '/issue');
    expect(sentOnce(backend, '/issue')).toEqual({ receiverStaffId: PH.nurseA, version: v2 });
    expect(await screen.findByTestId('ph-handover-issue')).toHaveTextContent(/5 SYN_BASE/);
    expect(screen.getByTestId('ph-handover-receipt')).toHaveTextContent(/Awaiting receipt|awaiting/i);
    expect(screen.getByTestId('ph-handover-boundary')).toBeTruthy();
    // The pharmacist is not the named receiver: no receipt form.
    expect(screen.queryByTestId('ph-confirm-form')).toBeNull();
  });

  it('the named receiver chooses the outcome explicitly; a discrepancy needs a kind and a quantity; acceptance states the issued quantity exactly (confirmed, sent once)', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    const flow = await phRequestTo(backend, 'ISSUED');
    const version = await versionOf(backend, flow.requestId, NURSE);
    const issued = backend.pharmacy.handover(flow.handoverId!);
    await openInApp({ actor: NURSE, url: `/pharmacy/requests/${flow.requestId}/handovers/${flow.handoverId}`, backend });
    expect(await screen.findByTestId('ph-confirm-form')).toBeTruthy();
    expect(screen.queryByTestId('ph-cmd-accept-handover')).toBeNull();
    expect(screen.queryByTestId('ph-cmd-discrepancy')).toBeNull();
    await press('ph-confirm-mode-discrepancy');
    expect(await screen.findByTestId('ph-confirm-discrepancy')).toBeTruthy();
    expect(screen.queryByTestId('ph-cmd-discrepancy')).toBeNull();
    await press('ph-confirm-mode-accept');
    await pressConfirmed(backend, 'ph-cmd-accept-handover', 'ph-confirm-actions', '/receipt');
    expect(sentOnce(backend, '/receipt')).toEqual({ accepted: true, quantity: '5.000000', version });
    expect(issued).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('ph-handover-receipt')).toHaveTextContent(/Accepted|accepted/));
    expect(screen.queryByTestId('ph-confirm-form')).toBeNull();
  });
});

// ===================================================================== returns and closure

describe('returns to quarantine and closure', () => {
  it('a return lands in a quarantine location only; it needs a unit, an exact quantity, a condition and a reference; it is confirmed and sent once', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'RECEIVED');
    const [line] = backend.pharmacy.lines(flow.handoverId!);
    await openInApp({ actor: PHARM_A, url: `/pharmacy/requests/${flow.requestId}/handovers/${flow.handoverId}`, backend });
    await press(`ph-line-return-open-${line.lineId}`);
    expect(await screen.findByTestId(`ph-return-location-${line.lineId}-${PH.locQuarantine}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-return-location-${line.lineId}-${PH.locMain}`)).toBeNull();
    expect(screen.queryByTestId(`ph-return-location-${line.lineId}-${PH.locSecond}`)).toBeNull();
    await press(`ph-return-location-${line.lineId}-${PH.locQuarantine}`);
    await press(`ph-return-unit-${line.lineId}-${PH.unitBase}`);
    await type(`ph-return-quantity-${line.lineId}`, '1.5');
    await press(`ph-return-condition-${line.lineId}-SEALED_REPORTED`);
    expect(screen.queryByTestId(`ph-cmd-return-${line.lineId}`)).toBeNull();
    await type(`ph-return-reference-${line.lineId}`, 'SYN-RETURN-R1');
    await pressConfirmed(backend, `ph-cmd-return-${line.lineId}`, `ph-return-actions-${line.lineId}`, '/returns');
    expect(sentOnce(backend, '/returns')).toEqual({
      productId: line.productId,
      batchId: line.batchId,
      quarantineLocationId: PH.locQuarantine,
      unitId: PH.unitBase,
      quantity: '1.5',
      condition: 'SEALED_REPORTED',
      reference: 'SYN-RETURN-R1',
    });
    await waitFor(() => expect(screen.getByTestId(`ph-line-row-${line.lineId}`)).toHaveTextContent(/1\.5 SYN_BASE/));
  });

  it('closure is offered when every item is received, is confirmed and sends the request version once; the request is shown closed', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'RECEIVED');
    const version = await versionOf(backend, flow.requestId, PHARM_A);
    await openInApp({ actor: PHARM_A, url: `/pharmacy/requests/${flow.requestId}`, backend });
    await pressConfirmed(backend, 'ph-cmd-close', 'ph-request-actions', '/completion');
    expect(sentOnce(backend, '/completion')).toEqual({ version });
    await waitFor(() => expect(screen.queryByTestId('ph-cmd-close')).toBeNull());
    expect((await readRequest(backend, flow.requestId)).status).not.toBe('OPEN');
  });
});

// ===================================================================== stock, ledger and lots

describe('stock: receipt, immutable ledger, lot commands and separation of duties', () => {
  it('a receipt keeps every digit of an exact quantity beyond binary floating point; the ledger shows the new movement and offers no edit', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}`, backend });
    expect(await screen.findByTestId(`ph-stock-${PH.batchEarly}`)).toHaveTextContent(/physical 4 SYN_BASE/);
    const ledgerBefore = backend.pharmacy.ledger();
    await type('ph-receive-batch', PH.batchEarly);
    await press(`ph-receive-unit-${PH.unitBase}`);
    // 123456789012.345678 is not representable as a binary double (it would read 123456789012.34568).
    await type('ph-receive-quantity', '123456789012.345678');
    await pressSent(backend, 'ph-cmd-receive', '/receipts');
    expect(postsTo(backend, '/receipts')[0].path).toContain(`/lots/${PH.batchEarly}/receipts`);
    expect(sentOnce(backend, '/receipts')).toEqual({ locationId: PH.locMain, unitId: PH.unitBase, quantity: '123456789012.345678' });
    await waitFor(() => expect(screen.getByTestId(`ph-stock-${PH.batchEarly}`)).toHaveTextContent(/physical 123456789016\.345678 SYN_BASE/));
    // The ledger is append-only: earlier entries unchanged, one new entry, rendered with the exact signed quantity.
    const ledgerAfter = backend.pharmacy.ledger();
    expect(ledgerAfter.slice(0, ledgerBefore.length)).toEqual(ledgerBefore);
    expect(ledgerAfter).toHaveLength(ledgerBefore.length + 1);
    const entry = ledgerAfter[ledgerAfter.length - 1];
    const row = await screen.findByTestId(`ph-ledger-${entry.entryId}`);
    expect(row).toHaveTextContent(/\+?123456789012\.345678 SYN_BASE/);
    expect(screen.getByTestId('ph-location-rules-ledgerImmutable')).toBeTruthy();
    // No command inside the ledger: nothing edits or deletes a movement.
    expect(within(screen.getByTestId('ph-ledger')).queryAllByRole('button')).toHaveLength(0);
  });

  it('a restriction needs a reason and an evidence reference (confirmed) at the safety generation as read; the lot is then not usable and the recorder is not offered its clearance', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchLate}`, backend });
    expect(await screen.findByTestId('ph-lot-card')).toBeTruthy();
    expect(screen.queryByTestId('ph-lot-not-usable')).toBeNull();
    const generation = backend.pharmacy.batch(PH.batchLate).safetyGeneration;
    await press('ph-lot-restriction-reason-RECALL');
    expect(screen.queryByTestId('ph-cmd-restrict')).toBeNull();
    await type('ph-lot-reference', 'SYN-EVIDENCE-R1');
    await pressConfirmed(backend, 'ph-cmd-restrict', 'ph-lot-actions', `/lots/${PH.batchLate}/restrictions`);
    expect(sentOnce(backend, `/lots/${PH.batchLate}/restrictions`)).toEqual({ reason: 'RECALL', evidenceReference: 'SYN-EVIDENCE-R1', safetyGeneration: generation });
    // Restricted stock is not usable; the recorder's own restriction is listed but not offered for clearance.
    expect(await screen.findByTestId('ph-lot-not-usable')).toBeTruthy();
    const own = await screen.findByTestId(/^ph-restriction-own-/);
    const restrictionId = String(own.props.testID).replace('ph-restriction-own-', '');
    expect(screen.getByTestId(`ph-restriction-${restrictionId}`)).toBeTruthy();
    await type('ph-restrictions-clearance', 'SYN-CLEARANCE-R1');
    expect(screen.queryByTestId(`ph-cmd-clear-${restrictionId}`)).toBeNull();
    expect(postsTo(backend, '/clearance')).toHaveLength(0);
  });

  it('a restriction recorded by one pharmacist is cleared by another only with a clearance reference (confirmed) at the safety generation as read; the lot is usable again', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const restrictionId = ok(
      await pharmacyApiAs(backend, PHARM_A).send(
        { kind: 'restrictBatch', batchId: PH.batchLate, locationId: PH.locMain, reason: 'QUALITY', evidenceReference: 'SYN-EVIDENCE-R1', safetyGeneration: backend.pharmacy.batch(PH.batchLate).safetyGeneration },
        phKey(),
      ),
      'restrict',
    ).id;
    const generation = backend.pharmacy.batch(PH.batchLate).safetyGeneration;
    await openInApp({ actor: PHARM_B, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchLate}`, backend });
    expect(await screen.findByTestId('ph-lot-not-usable')).toBeTruthy();
    expect(await screen.findByTestId(`ph-restriction-${restrictionId}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-restriction-own-${restrictionId}`)).toBeNull();
    // No clearance reference yet: nothing to send.
    expect(screen.queryByTestId(`ph-cmd-clear-${restrictionId}`)).toBeNull();
    await type('ph-restrictions-clearance', 'SYN-CLEARANCE-R1');
    await pressConfirmed(backend, `ph-cmd-clear-${restrictionId}`, `ph-restriction-actions-${restrictionId}`, '/clearance');
    expect(postsTo(backend, '/clearance')[0].path).toContain(`/restrictions/${restrictionId}/clearance`);
    expect(sentOnce(backend, '/clearance')).toEqual({ clearanceReference: 'SYN-CLEARANCE-R1', safetyGeneration: generation });
    await waitFor(() => expect(screen.queryByTestId('ph-lot-not-usable')).toBeNull());
  });

  it('a count is recorded at the balance version (confirmed); the recorder is not offered its approval', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchLate}`, backend });
    expect(await screen.findByTestId('ph-lot-card')).toBeTruthy();
    const balanceVersion = backend.pharmacy.balance(PH.locMain, PH.batchLate)!.balanceVersion;
    await type('ph-lot-quantity', '9.25');
    expect(screen.queryByTestId('ph-cmd-count')).toBeNull();
    await press('ph-lot-count-reason-COUNT_VARIANCE');
    await pressConfirmed(backend, 'ph-cmd-count', 'ph-lot-actions', `/lots/${PH.batchLate}/counts`);
    expect(sentOnce(backend, `/lots/${PH.batchLate}/counts`)).toEqual({ locationId: PH.locMain, quantity: '9.25', reason: 'COUNT_VARIANCE', balanceVersion });
    const own = await screen.findByTestId(/^ph-count-own-/);
    const countId = String(own.props.testID).replace('ph-count-own-', '');
    expect(screen.getByTestId(`ph-count-${countId}`)).toHaveTextContent(/9\.25/);
    expect(screen.queryByTestId(`ph-cmd-approve-${countId}`)).toBeNull();
    expect(postsTo(backend, '/approval')).toHaveLength(0);
  });

  it('a count recorded by one pharmacist is approved by another (confirmed) at the balance version as read', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const countId = ok(
      await pharmacyApiAs(backend, PHARM_A).send(
        { kind: 'recordCount', batchId: PH.batchLate, locationId: PH.locMain, quantity: '9.25', reason: 'COUNT_VARIANCE', replacesId: null, balanceVersion: backend.pharmacy.balance(PH.locMain, PH.batchLate)!.balanceVersion },
        phKey(),
      ),
      'count',
    ).id;
    const balanceVersion = backend.pharmacy.balance(PH.locMain, PH.batchLate)!.balanceVersion;
    await openInApp({ actor: PHARM_B, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchLate}`, backend });
    expect(await screen.findByTestId(`ph-count-${countId}`)).toHaveTextContent(/9\.25/);
    expect(screen.queryByTestId(`ph-count-own-${countId}`)).toBeNull();
    await pressConfirmed(backend, `ph-cmd-approve-${countId}`, `ph-count-actions-${countId}`, '/approval');
    expect(postsTo(backend, '/approval')[0].path).toContain(`/counts/${countId}/approval`);
    expect(sentOnce(backend, '/approval')).toEqual({ balanceVersion });
    await waitFor(() => expect(screen.queryByTestId(`ph-cmd-approve-${countId}`)).toBeNull());
  });

  it('a transfer needs a unit, an exact quantity and a destination (confirmed); a disposal needs a reference (confirmed); each is sent once', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchLate}`, backend });
    expect(await screen.findByTestId('ph-lot-card')).toBeTruthy();
    await press(`ph-lot-unit-${PH.unitBase}`);
    await type('ph-lot-quantity', '1.000001');
    expect(screen.queryByTestId('ph-cmd-transfer')).toBeNull();
    expect(screen.queryByTestId('ph-cmd-dispose')).toBeNull();
    await type('ph-lot-destination', PH.locSecond);
    await pressConfirmed(backend, 'ph-cmd-transfer', 'ph-lot-actions', '/transfers');
    expect(sentOnce(backend, '/transfers')).toEqual({ sourceLocationId: PH.locMain, destinationLocationId: PH.locSecond, unitId: PH.unitBase, quantity: '1.000001' });
    await waitFor(() => expect(screen.getByTestId('ph-lot-card')).toHaveTextContent(/8\.999999 SYN_BASE/));
    // A disposal (the form state is kept by the screen; the command needs a reference).
    await press(`ph-lot-unit-${PH.unitBase}`);
    await type('ph-lot-quantity', '0.5');
    await type('ph-lot-destination', '');
    await type('ph-lot-reference', 'SYN-DISPOSAL-R1');
    await pressConfirmed(backend, 'ph-cmd-dispose', 'ph-lot-actions', '/disposals');
    expect(sentOnce(backend, '/disposals')).toEqual({ locationId: PH.locMain, unitId: PH.unitBase, quantity: '0.5', reference: 'SYN-DISPOSAL-R1' });
    await waitFor(() => expect(screen.getByTestId('ph-lot-card')).toHaveTextContent(/8\.499999 SYN_BASE/));
  });

  it('a restriction on a lot whose safety generation changed meanwhile is refused locally after the re-read as a version conflict; nothing is sent', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchLate}`, backend });
    expect(await screen.findByTestId('ph-lot-card')).toBeTruthy();
    // Another pharmacist restricts the lot meanwhile: its safety generation moves on.
    ok(await pharmacyApiAs(backend, PHARM_B).send({ kind: 'restrictBatch', batchId: PH.batchLate, locationId: PH.locMain, reason: 'QUARANTINE', evidenceReference: 'SYN-EVIDENCE-OTHER', safetyGeneration: 0 }, phKey()), 'restrict');
    backend.setActor(PHARM_A);
    backend.calls.length = 0;
    await press('ph-lot-restriction-reason-QUALITY');
    await type('ph-lot-reference', 'SYN-EVIDENCE-R2');
    await press('ph-cmd-restrict');
    await press('ph-lot-actions-dialog-confirm');
    expect(await screen.findByTestId('ph-lot-actions-conflict-version')).toBeTruthy();
    expect(screen.getAllByText('Changed by someone else').length).toBeGreaterThan(0);
    expect(pharmacyPosts(backend)).toEqual([]);
  });
});

// ===================================================================== lists, states and language

describe('pagination, not-found states and Albanian rendering', () => {
  it('the request list pages in bounded pages beyond 100 without silent truncation: "more" is shown while the server has more, and every request is reached', async () => {
    const TOTAL = 105;
    const backend = createServicesBackend({ actor: PHARM_A });
    backend.pharmacy.bulkRequests(TOTAL);
    await openInApp({ actor: PHARM_A, url: '/pharmacy', backend });
    const rows = () => screen.queryAllByTestId(/^ph-request-[0-9a-f-]{36}$/).length;
    expect(await screen.findByTestId('ph-requests-list-more')).toBeTruthy();
    expect(rows()).toBeLessThan(TOTAL);
    // The "more" button ignores a repeated press within its 650 ms cooldown (Date.now based): a person waits.
    // The clock is moved on by the cooldown before each press instead of sleeping.
    const realNow = Date.now.bind(Date);
    let skew = 0;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + skew);
    let pages = 1;
    try {
      while (screen.queryByTestId('ph-requests-list-more')) {
        const shown = rows();
        skew += 650;
        await press('ph-requests-list-more');
        await waitFor(() => expect(rows()).toBeGreaterThan(shown));
        pages += 1;
        expect(pages).toBeLessThanOrEqual(TOTAL);
      }
    } finally {
      clock.mockRestore();
    }
    expect(rows()).toBe(TOTAL);
    expect(pages).toBeGreaterThan(1);
    const reads = backend.calls.filter((c) => c.method === 'GET' && c.path.endsWith('/pharmacy/requests'));
    expect(reads).toHaveLength(pages);
    for (const r of reads) expect(Number(r.query.get('limit'))).toBeLessThanOrEqual(99);
    for (const r of reads.slice(1)) expect(r.query.get('cursor')).toBeTruthy();
  });

  it('an unknown revision and a handover outside the request are explicit "not found" states; nothing is sent', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'REVIEWED');
    await openInApp({ actor: PHARM_A, url: `/pharmacy/revisions/${PH.patient2}`, backend });
    expect(await screen.findByTestId('ph-revision-not-found')).toBeTruthy();
    expect(screen.queryByTestId('ph-revision-card')).toBeNull();
    await act(async () => {
      router.push(`/pharmacy/requests/${flow.requestId}/handovers/${PH.patient2}`);
    });
    expect(await screen.findByTestId('ph-handover-not-in-request')).toBeTruthy();
    expect(screen.queryByTestId('ph-confirm-form')).toBeNull();
    expect(pharmacyPosts(backend)).toEqual([]);
  });

  it('in Albanian the lot screen is labelled in Albanian and quantities use the Albanian decimal separator without losing a digit', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    ok(
      await pharmacyApiAs(backend, PHARM_A).send({ kind: 'receiveStock', batchId: PH.batchEarly, locationId: PH.locMain, unitId: PH.unitBase, quantity: '0.000001', reference: null }, phKey()),
      'receive',
    );
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchEarly}`, backend, locale: 'sq' });
    const card = await screen.findByTestId('ph-lot-card');
    expect(card).toHaveTextContent(/Sasia fizike/);
    expect(card).toHaveTextContent(/4,000001 SYN_BASE/);
    expect(card).not.toHaveTextContent(/Physical quantity/);
    expect(screen.queryByText(/4\.000001/)).toBeNull();
  });
});
