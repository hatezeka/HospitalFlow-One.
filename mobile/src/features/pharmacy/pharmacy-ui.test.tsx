/**
 * P16.08-E rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real Pharmacy
 * screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/pharmacy-flow.ts). Synthetic identifiers,
 * products ("SYN-PRODUCT-A") and lot codes only.
 *
 * Rendered guarantees:
 *   - denied or malformed deep links start zero Pharmacy requests;
 *   - the workspace opens from the home chooser with only permitted links,
 *     and states that administration is not part of the contract;
 *   - a request outside the caller's context is "not found"; loading, then
 *     an error with retry;
 *   - recalled stock is shown as not usable; eligible stock is not flagged;
 *   - a lot beyond the bounded scan is a scan limit, never "not found";
 *   - preparation is never pre-selected, asks first and sends the exact
 *     body once; the preparer's own preparation is not offered for
 *     verification, while another pharmacist's session offers it;
 *   - a closure on a request version changed meanwhile is refused locally
 *     after the re-read; nothing is sent.
 *
 * Execution status: written 2026-12-08 in a cloud session without
 * `@testing-library/react-native` / expo-router (npm registry unreachable);
 * NOT TESTED until the local gate runs it (IMPLEMENTATION_LEDGER § P16.08-E).
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { ok, pharmacyApiAs, phKey, phRequestTo, readItem, readRequest } from '@/test-utils/pharmacy-flow';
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

const { doctorA: DOCTOR, nurseA: NURSE, pharmA: PHARM_A, pharmB: PHARM_B, pharmOther: PHARM_OTHER, admin: ADMIN, none: OUTSIDER } = PH_ACTORS;

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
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
      <AppProviders store={createPreferenceStore(createMemoryBackend())} initialTheme="light" initialLocale="en">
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
  if (url !== '/')
    await act(async () => {
      router.push(url as Parameters<typeof router.push>[0]);
    });
  return { app, controller };
}

const phCalls = (b: ServicesBackend) => b.calls.filter((c) => c.path.includes('/hospitals/pharmacy'));
const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));
const itemUrl = (requestId: string, itemId: string, tail = '') => `/pharmacy/requests/${requestId}/items/${itemId}${tail}`;

describe('denied Pharmacy screens and deep links start zero protected requests', () => {
  const o = PH.patient1;
  const x = PH.patient2;
  it.each([
    '/pharmacy',
    '/pharmacy/catalog',
    '/pharmacy/catalog-admin',
    '/pharmacy/create',
    '/pharmacy/stock',
    `/pharmacy/revisions/${x}`,
    `/pharmacy/locations/${o}`,
    `/pharmacy/locations/${o}/lots/${x}`,
    `/pharmacy/requests/${o}`,
    `/pharmacy/requests/${o}/history`,
    itemUrl(o, x),
    itemUrl(o, x, '/preparation'),
    `/pharmacy/requests/${o}/handovers/${x}`,
  ])('a member without pharmacy codes navigating to %s is denied', async (url) => {
    const backend = createServicesBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(phCalls(backend)).toEqual([]);
  });

  it.each([
    ['a nurse opening request creation (no request.create)', NURSE, '/pharmacy/create'],
    ['a nurse opening catalog administration (no catalog.manage)', NURSE, '/pharmacy/catalog-admin'],
    ['a doctor opening the stock screen (neither inventory.read nor stock.location.manage)', DOCTOR, '/pharmacy/stock'],
    ['a doctor opening a lot (no inventory.read)', DOCTOR, `/pharmacy/locations/${o}/lots/${x}`],
    ['a catalog administrator opening a request (no request.read)', ADMIN, `/pharmacy/requests/${o}`],
    ['a catalog administrator opening the preparation screen (no request.read)', ADMIN, itemUrl(o, x, '/preparation')],
    ['a doctor opening a malformed request id', DOCTOR, '/pharmacy/requests/not-a-uuid'],
    ['a pharmacist opening a malformed item id', PHARM_A, `/pharmacy/requests/${o}/items/not-a-uuid`],
    ['a pharmacist opening a malformed lot id', PHARM_A, `/pharmacy/locations/${o}/lots/x`],
    ['a pharmacist opening a malformed location id', PHARM_A, '/pharmacy/locations/1'],
    ['a pharmacist opening a malformed revision id', PHARM_A, '/pharmacy/revisions/1'],
    ['a nurse opening a malformed handover id', NURSE, `/pharmacy/requests/${o}/handovers/not-a-uuid`],
  ])('%s is denied without a request', async (_, actor, url) => {
    const backend = createServicesBackend({ actor });
    await openInApp({ actor, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(phCalls(backend)).toEqual([]);
  });
});

describe('workspace entry, lists and states', () => {
  it('the home chooser opens the Pharmacy workspace with only the permitted links; the request list is the only read', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    await openInApp({ actor: NURSE, url: '/', backend });
    await fireEvent.press(await screen.findByTestId('workspace-pharmacy'));
    expect(await screen.findByTestId('screen-ph-home')).toBeTruthy();
    expect(screen.getByTestId('ph-link-catalog')).toBeTruthy();
    expect(screen.queryByTestId('ph-link-create')).toBeNull();
    expect(screen.queryByTestId('ph-link-catalog-admin')).toBeNull();
    expect(screen.queryByTestId('ph-link-stock')).toBeNull();
    expect(screen.getByTestId('ph-home-boundaries')).toBeTruthy();
    // Administration is not part of the contract, and the home says so.
    expect(screen.getByTestId('ph-boundary-administration')).toBeTruthy();
    expect(await screen.findByTestId('ph-requests-list-empty')).toBeTruthy();
    expect(phCalls(backend).map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/v1/hospitals/pharmacy/requests']);
  });

  it('a catalog and location administrator sees the catalog, its administration and the stock link only; nothing is read', async () => {
    const backend = createServicesBackend({ actor: ADMIN });
    await openInApp({ actor: ADMIN, url: '/pharmacy', backend });
    expect(await screen.findByTestId('screen-ph-home')).toBeTruthy();
    expect(screen.getByTestId('ph-link-catalog')).toBeTruthy();
    expect(screen.getByTestId('ph-link-catalog-admin')).toBeTruthy();
    expect(screen.getByTestId('ph-link-stock')).toBeTruthy();
    expect(screen.queryByTestId('ph-requests')).toBeNull();
    expect(phCalls(backend)).toEqual([]);
  });

  it('a request outside the caller’s Care and Pharmacy context is shown as not found', async () => {
    const backend = createServicesBackend({ actor: PHARM_OTHER });
    const flow = await phRequestTo(backend, 'CREATED');
    await openInApp({ actor: PHARM_OTHER, url: `/pharmacy/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('ph-request-not-found')).toBeTruthy();
    expect(screen.queryByTestId('ph-request-header')).toBeNull();
  });

  it('a request read shows loading, then an error with retry, then the request with its items; closure is not offered yet', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'REVIEWED');
    const isRead = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/requests/${flow.requestId}`);
    const release = backend.hold(isRead);
    backend.fault(isRead, () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' }, meta: { requestId: PH.patient2 } } }));
    await openInApp({ actor: PHARM_A, url: `/pharmacy/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('ph-request-loading')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('ph-request-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('ph-request-header')).toBeTruthy();
    expect(screen.getByTestId(`ph-item-${flow.itemId}`)).toBeTruthy();
    expect(screen.getByTestId('ph-request-no-close')).toBeTruthy();
    expect(screen.queryByTestId('ph-cmd-close')).toBeNull();
    expect(screen.getByTestId('ph-request-boundary')).toBeTruthy();
  });
});

describe('stock: usability and bounded scans', () => {
  it('a recalled lot is shown as not usable with its physical quantity; an eligible lot is not flagged', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.batchRecalled}`, backend });
    expect(await screen.findByTestId('ph-lot-card')).toBeTruthy();
    expect(screen.getByTestId('ph-lot-not-usable')).toBeTruthy();
    expect(screen.getByText('SYN-LOT-RECALLED', { exact: false })).toBeTruthy();
    // The seeded recall is listed among the lot's restrictions.
    expect(await screen.findByTestId(`ph-restriction-${PH.recallSeeded}`)).toBeTruthy();
    await act(async () => {
      router.push(`/pharmacy/locations/${PH.locMain}/lots/${PH.batchEarly}`);
    });
    await waitFor(() => expect(screen.getByText('SYN-LOT-EARLY', { exact: false })).toBeTruthy());
    expect(screen.queryByTestId('ph-lot-not-usable')).toBeNull();
  });

  it('a lot beyond the scanned pages is stated as a scan limit, never as "not found"; nothing else is read', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const isPage = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/locations/${PH.locMain}/availability`);
    let n = 0;
    backend.fault(isPage, () => ({ status: 200, body: { data: [], meta: { requestId: PH.patient2, pagination: { limit: 99, hasMore: true, nextCursor: `sc1.synthetic.${++n}` } } } }), false);
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.patient2}`, backend });
    expect(await screen.findByTestId('ph-lot-scan-limit')).toBeTruthy();
    expect(screen.queryByTestId('ph-lot-not-found')).toBeNull();
    expect(screen.queryByTestId('ph-lot-card')).toBeNull();
    expect(phCalls(backend).filter(isPage)).toHaveLength(10);
    expect(phCalls(backend).every(isPage)).toBe(true);
  });

  it('a complete scan without the lot is "not found"', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    await openInApp({ actor: PHARM_A, url: `/pharmacy/locations/${PH.locMain}/lots/${PH.patient2}`, backend });
    expect(await screen.findByTestId('ph-lot-not-found')).toBeTruthy();
    expect(screen.queryByTestId('ph-lot-scan-limit')).toBeNull();
  });
});

describe('preparation and independent verification', () => {
  it('preparation is not pre-selected, asks first and sends the exact body once; the own preparation is not offered for verification', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'RESERVED');
    const before = await readRequest(backend, flow.requestId);
    const scan = ok(await pharmacyApiAs(backend, PHARM_A).allAllocations(flow.itemId), 'allocations');
    const reserved = scan.allocations.filter((a) => a.status === 'ACTIVE').map((a) => a.reservationId);
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId, '/preparation'), backend });
    expect(await screen.findByTestId('ph-prepare-reservations')).toBeTruthy();
    // Nothing is pre-selected: the command appears only after the full quantity is explicitly confirmed.
    expect(screen.queryByTestId('ph-cmd-prepare')).toBeNull();
    await fireEvent.press(screen.getByTestId('ph-prepare-full'));
    await fireEvent.press(await screen.findByTestId('ph-cmd-prepare'));
    expect(await screen.findByTestId('ph-prepare-actions-dialog')).toBeTruthy();
    expect(postsTo(backend, '/preparations')).toEqual([]);
    await fireEvent.press(screen.getByTestId('ph-prepare-actions-dialog-confirm'));
    await waitFor(() => expect(postsTo(backend, '/preparations')).toHaveLength(1));
    expect(postsTo(backend, '/preparations')[0].body).toEqual({ reservationIds: reserved, quantity: '5.000000', version: before.version });
    const preparationId = (await readItem(backend, flow.requestId, flow.itemId)).preparationId!;
    expect(await screen.findByTestId(`ph-preparation-${preparationId}`)).toBeTruthy();
    expect(screen.getByTestId(`ph-preparation-own-${preparationId}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-cmd-approve-${preparationId}`)).toBeNull();
    expect(postsTo(backend, '/preparations')).toHaveLength(1);
  });

  it('another pharmacist’s session offers the verification of the same preparation', async () => {
    const backend = createServicesBackend({ actor: PHARM_B });
    const flow = await phRequestTo(backend, 'PREPARED');
    await openInApp({ actor: PHARM_B, url: itemUrl(flow.requestId, flow.itemId, '/preparation'), backend });
    expect(await screen.findByTestId(`ph-cmd-approve-${flow.preparationId}`)).toBeTruthy();
    expect(screen.queryByTestId(`ph-preparation-own-${flow.preparationId}`)).toBeNull();
    // Rejection needs an explicit reason first.
    expect(screen.queryByTestId(`ph-cmd-reject-${flow.preparationId}`)).toBeNull();
  });

  it('a truncated allocation scan withholds the preparation and says so', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'RESERVED');
    const isPage = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/items/${flow.itemId}/allocations`);
    let n = 0;
    backend.fault(isPage, () => ({ status: 200, body: { data: [], meta: { requestId: PH.patient2, pagination: { limit: 99, hasMore: true, nextCursor: `sc1.synthetic.${++n}` } } } }), false);
    await openInApp({ actor: PHARM_A, url: itemUrl(flow.requestId, flow.itemId, '/preparation'), backend });
    expect(await screen.findByTestId('ph-prepare-scan-limit')).toBeTruthy();
    expect(screen.queryByTestId('ph-prepare-full')).toBeNull();
    expect(screen.queryByTestId('ph-cmd-prepare')).toBeNull();
  });
});

describe('closure and stale versions', () => {
  it('a closure on a request version changed meanwhile is refused locally after the re-read; nothing is sent', async () => {
    const backend = createServicesBackend({ actor: PHARM_A });
    const flow = await phRequestTo(backend, 'RECEIVED');
    await openInApp({ actor: PHARM_A, url: `/pharmacy/requests/${flow.requestId}`, backend });
    expect(await screen.findByTestId('ph-cmd-close')).toBeTruthy();
    // A return to quarantine is recorded meanwhile (MOCK assumption 8: the request version moves on).
    const api = pharmacyApiAs(backend, PHARM_A);
    const page = await api.handoverLinesPage(flow.handoverId!)({ cursor: null, limit: 99 });
    const line = page.items[0];
    ok(
      await api.send(
        { kind: 'recordReturn', requestId: flow.requestId, lineId: line.lineId, productId: line.productId, batchId: line.batchId, quarantineLocationId: PH.locQuarantine, unitId: PH.unitBase, quantity: '1', condition: 'SEALED_REPORTED', reference: 'SYN-RETURN-UI-1' },
        phKey(),
      ),
      'recordReturn',
    );
    backend.setActor(PHARM_A);
    backend.calls.length = 0;
    await fireEvent.press(screen.getByTestId('ph-cmd-close'));
    await fireEvent.press(await screen.findByTestId('ph-request-actions-dialog-confirm'));
    expect(await screen.findByTestId('ph-request-actions-conflict')).toBeTruthy();
    expect(postsTo(backend, '/completion')).toEqual([]);
    expect((await readRequest(backend, flow.requestId)).status).toBe('OPEN');
  });
});
