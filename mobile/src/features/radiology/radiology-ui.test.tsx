/**
 * P16.08-D rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real Radiology
 * screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/radiology-flow.ts). Synthetic identifiers,
 * accessions and narratives only.
 *
 * Rendered guarantees:
 *   - denied or malformed deep links start zero Radiology requests;
 *   - the workspace opens from the home chooser with only permitted links;
 *   - the order list, the not-found order, loading and error with retry;
 *   - a released narrative is shown exactly as returned, with no image,
 *     viewer or interpretation; the acknowledgement asks first, is sent
 *     once, and a stale version is refused locally (no send); a superseded
 *     release offers nothing;
 *   - the server projections REVIEW_REQUIRED and INTERRUPTION_REQUIRED are
 *     stated as text and withhold the start / the completion;
 *   - a bounded scan that reached its limit is stated as such, never as
 *     "not found"; a truncated version history withholds record / correct.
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
import { assetStep } from '@/test-utils/equipment-flow';
import { acknowledgeRelease, correctAndRelease, createRadOrder, NARRATIVE, radOrderTo, readOrder } from '@/test-utils/radiology-flow';
import { createServicesBackend, EQ_ACTORS, IT, RAD, RAD_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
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
  '(app)/radiology/index': require('@/app/(app)/radiology/index').default,
  '(app)/radiology/catalog': require('@/app/(app)/radiology/catalog').default,
  '(app)/radiology/create': require('@/app/(app)/radiology/create').default,
  '(app)/radiology/catalog-admin': require('@/app/(app)/radiology/catalog-admin').default,
  '(app)/radiology/revisions/[revisionId]': require('@/app/(app)/radiology/revisions/[revisionId]').default,
  '(app)/radiology/orders/[orderId]/index': require('@/app/(app)/radiology/orders/[orderId]/index').default,
  '(app)/radiology/orders/[orderId]/history': require('@/app/(app)/radiology/orders/[orderId]/history').default,
  '(app)/radiology/orders/[orderId]/releases': require('@/app/(app)/radiology/orders/[orderId]/releases').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/index': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/index').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/schedule': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/schedule').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/report': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/report').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/schedules/[scheduleId]': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/schedules/[scheduleId]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { doctorA: DOCTOR, doctorOff: DOCTOR_OFF, nurseA: NURSE, operatorA: OP_A, radiologistA: RAD_A, admin: ADMIN } = RAD_ACTORS;
const OUTSIDER: ServiceActor = { name: 'cleaner-rad', codes: { [RAD.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
  backend.setActor(actor);
  const hospitalId = RAD.h1;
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

const radCalls = (b: ServicesBackend) => b.calls.filter((c) => c.path.includes('/hospitals/radiology'));
const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));
const itemUrl = (orderId: string, itemId: string, tail = '') => `/radiology/orders/${orderId}/items/${itemId}${tail}`;
const backendFor = (actor: ServiceActor) => {
  const b = createServicesBackend({ actor });
  b.radiology.commissionModalities();
  return b;
};

describe('denied Radiology screens and deep links start zero protected requests', () => {
  const o = RAD.patient1;
  const x = RAD.patient2;
  it.each([
    '/radiology',
    '/radiology/catalog',
    '/radiology/create',
    '/radiology/catalog-admin',
    `/radiology/revisions/${x}`,
    `/radiology/orders/${o}`,
    `/radiology/orders/${o}/history`,
    `/radiology/orders/${o}/releases`,
    itemUrl(o, x),
    itemUrl(o, x, '/schedule'),
    itemUrl(o, x, '/report'),
    itemUrl(o, x, `/schedules/${o}`),
  ])('a member without radiology codes navigating to %s is denied', async (url) => {
    const backend = createServicesBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(radCalls(backend)).toEqual([]);
  });

  it.each([
    ['a nurse opening order creation (no request.create)', NURSE, '/radiology/create'],
    ['a nurse opening catalog administration (no catalog.manage)', NURSE, '/radiology/catalog-admin'],
    ['a doctor opening report versions (neither report.record nor report.verify)', DOCTOR, itemUrl(o, x, '/report')],
    ['a doctor opening the scheduling form (no schedule.create)', DOCTOR, itemUrl(o, x, '/schedule')],
    ['an operator opening released reports (no report.read.released)', OP_A, `/radiology/orders/${o}/releases`],
    ['a catalog administrator opening an order (no request.read)', ADMIN, `/radiology/orders/${o}`],
    ['a doctor opening a malformed order id', DOCTOR, '/radiology/orders/not-a-uuid'],
    ['an operator opening a malformed item id', OP_A, `/radiology/orders/${o}/items/not-a-uuid/report`],
    ['an operator opening a malformed schedule id', OP_A, itemUrl(o, x, '/schedules/x')],
    ['a doctor opening a malformed revision id', DOCTOR, '/radiology/revisions/1'],
  ])('%s is denied without a request', async (_, actor, url) => {
    const backend = createServicesBackend({ actor });
    await openInApp({ actor, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(radCalls(backend)).toEqual([]);
  });
});

describe('workspace entry, lists and states', () => {
  it('the home chooser opens the Radiology workspace with only the permitted links; the list is the only read', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    await openInApp({ actor: NURSE, url: '/', backend });
    await fireEvent.press(await screen.findByTestId('workspace-radiology'));
    expect(await screen.findByTestId('screen-rad-home')).toBeTruthy();
    expect(screen.getByTestId('rad-link-catalog')).toBeTruthy();
    expect(screen.queryByTestId('rad-link-create')).toBeNull();
    expect(screen.queryByTestId('rad-link-admin')).toBeNull();
    expect(screen.getByTestId('rad-home-boundaries')).toBeTruthy();
    expect(await screen.findByTestId('rad-orders-list-empty')).toBeTruthy();
    expect(radCalls(backend).map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/v1/hospitals/radiology/orders']);
  });

  it('a catalog administrator sees the catalog and its administration only; no order is read', async () => {
    const backend = createServicesBackend({ actor: ADMIN });
    await openInApp({ actor: ADMIN, url: '/radiology', backend });
    expect(await screen.findByTestId('screen-rad-home')).toBeTruthy();
    expect(screen.getByTestId('rad-link-catalog')).toBeTruthy();
    expect(screen.getByTestId('rad-link-admin')).toBeTruthy();
    expect(screen.queryByTestId('rad-orders')).toBeNull();
    expect(radCalls(backend)).toEqual([]);
  });

  it('the order list renders the server rows newest first; a department filter is sent only when valid', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const first = await createRadOrder(backend, [RAD.typeA]);
    const second = await createRadOrder(backend, [RAD.typeA, RAD.typeB], 'URGENT');
    await openInApp({ actor: DOCTOR, url: '/radiology', backend });
    expect(await screen.findByTestId(`rad-order-${second}`)).toBeTruthy();
    expect(screen.getByTestId(`rad-order-${first}`)).toBeTruthy();
    expect(screen.getByText(/Urgent/)).toBeTruthy();
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0);
    const listCall = radCalls(backend).find((c) => c.path.endsWith('/radiology/orders'))!;
    expect(listCall.query.get('limit')).toBe('20');
    expect(listCall.query.get('departmentId')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('rad-orders-department'), 'not-a-uuid');
    expect(await screen.findByText('Enter a valid UUID identifier.')).toBeTruthy();
    expect(radCalls(backend).some((c) => c.query.get('departmentId') !== null)).toBe(false);
    await fireEvent.changeText(screen.getByTestId('rad-orders-department'), RAD.radDept2);
    await waitFor(() => expect(radCalls(backend).some((c) => c.query.get('departmentId') === RAD.radDept2)).toBe(true));
    expect(await screen.findByTestId('rad-orders-list-empty')).toBeTruthy();
  });

  it('an order outside the caller’s context is shown as not found', async () => {
    const backend = createServicesBackend({ actor: DOCTOR_OFF });
    const orderId = await createRadOrder(backend);
    await openInApp({ actor: DOCTOR_OFF, url: `/radiology/orders/${orderId}`, backend });
    expect(await screen.findByTestId('rad-order-not-found')).toBeTruthy();
  });

  it('an order read shows loading, then an error with retry, then the order with its items', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const orderId = await createRadOrder(backend, [RAD.typeA, RAD.typeB]);
    const isRead = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/orders/${orderId}`);
    const release = backend.hold(isRead);
    backend.fault(isRead, () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' }, meta: { requestId: RAD.patient2 } } }));
    await openInApp({ actor: DOCTOR, url: `/radiology/orders/${orderId}`, backend });
    expect(await screen.findByTestId('rad-order-loading')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('rad-order-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('rad-order-header')).toBeTruthy();
    expect(screen.getByTestId('rad-order-items')).toBeTruthy();
    expect(screen.getAllByText(/SYN_XRAY_A|SYN_SOUND_B/).length).toBeGreaterThanOrEqual(2);
    // The ordering doctor is offered no order closure; the rule names the unresolved items.
    expect(screen.queryByTestId('rad-cmd-close')).toBeNull();
    expect(screen.getByTestId('rad-order-rules-unresolvedItems')).toBeTruthy();
  });

  it('the history lists the recorded events newest first', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'REVIEWED');
    await openInApp({ actor: OP_A, url: `/radiology/orders/${flow.orderId}/history`, backend });
    expect(await screen.findByTestId('rad-history-list')).toBeTruthy();
    expect(await screen.findByText('radiology.request.item_accepted')).toBeTruthy();
    expect(screen.getByText('radiology.request.created')).toBeTruthy();
  });
});

describe('released reports and the acknowledgement', () => {
  it('the narrative is shown exactly as returned; reading never acknowledges; the acknowledgement asks first and is sent once', async () => {
    const backend = backendFor(DOCTOR);
    const narrative = 'Synthetic narrative line 1.\n  Line 2 — ë ç.';
    const flow = await radOrderTo(backend, 'RELEASED', { narrative, important: true });
    const before = await readOrder(backend, flow.orderId, DOCTOR);
    await openInApp({ actor: DOCTOR, url: `/radiology/orders/${flow.orderId}/releases`, backend });
    expect(await screen.findByTestId(`rad-release-${flow.releaseId}`)).toBeTruthy();
    expect(screen.getByTestId(`rad-release-narrative-${flow.releaseId}-text`).props.children).toBe(narrative);
    expect(screen.getByText('Not acknowledged by you')).toBeTruthy();
    expect(screen.getByTestId('rad-releases-rules-readingNeverAcknowledges')).toBeTruthy();
    expect(screen.getByTestId('rad-releases-rules-communicationDistinct')).toBeTruthy();
    expect(screen.getByTestId('rad-releases-rules-noInterpretation')).toBeTruthy();
    expect(screen.queryByText(/abnormal|critical|finding|impression/i)).toBeNull();
    expect((await readOrder(backend, flow.orderId, DOCTOR)).version).toBe(before.version);
    await fireEvent.press(screen.getByTestId(`rad-cmd-acknowledge-${flow.releaseId}`));
    expect(await screen.findByTestId(`rad-release-actions-${flow.releaseId}-dialog`)).toBeTruthy();
    expect(postsTo(backend, '/acknowledgement')).toEqual([]);
    await fireEvent.press(screen.getByTestId(`rad-release-actions-${flow.releaseId}-dialog-confirm`));
    await waitFor(() => expect(postsTo(backend, '/acknowledgement')).toHaveLength(1));
    expect(postsTo(backend, '/acknowledgement')[0].body).toEqual({ version: before.version });
    await waitFor(() => expect(screen.queryByTestId(`rad-cmd-acknowledge-${flow.releaseId}`)).toBeNull());
    expect(screen.queryByText('Not acknowledged by you')).toBeNull();
    expect(backend.radiology.release(flow.releaseId!).acks.size).toBe(1);
  });

  it('an acknowledgement on an order version changed meanwhile is refused locally after the re-read; nothing is sent', async () => {
    const backend = backendFor(DOCTOR);
    const flow = await radOrderTo(backend, 'RELEASED');
    await openInApp({ actor: DOCTOR, url: `/radiology/orders/${flow.orderId}/releases`, backend });
    expect(await screen.findByTestId(`rad-cmd-acknowledge-${flow.releaseId}`)).toBeTruthy();
    // The nurse acknowledges meanwhile (the order version moves on).
    await acknowledgeRelease(backend, flow.orderId, flow.releaseId!, NURSE);
    backend.setActor(DOCTOR);
    backend.calls.length = 0;
    await fireEvent.press(screen.getByTestId(`rad-cmd-acknowledge-${flow.releaseId}`));
    await fireEvent.press(await screen.findByTestId(`rad-release-actions-${flow.releaseId}-dialog-confirm`));
    expect(await screen.findByTestId(`rad-release-actions-${flow.releaseId}-conflict`)).toBeTruthy();
    expect(postsTo(backend, '/acknowledgement')).toEqual([]);
  });

  it('after a correction the superseded release offers nothing; the new release starts unacknowledged', async () => {
    const backend = backendFor(DOCTOR);
    const flow = await radOrderTo(backend, 'RELEASED');
    await acknowledgeRelease(backend, flow.orderId, flow.releaseId!);
    const corrected = await correctAndRelease(backend, flow);
    await openInApp({ actor: DOCTOR, url: `/radiology/orders/${flow.orderId}/releases`, backend });
    expect(await screen.findByTestId(`rad-release-${corrected.releaseId}`)).toBeTruthy();
    expect(screen.queryByTestId(`rad-release-${flow.releaseId}`)).toBeNull();
    expect(screen.getByTestId(`rad-cmd-acknowledge-${corrected.releaseId}`)).toBeTruthy();
    expect(screen.getByText('Synthetic corrected narrative 2.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rad-releases-history'));
    expect(await screen.findByTestId(`rad-release-${flow.releaseId}`)).toBeTruthy();
    expect(screen.getByTestId(`rad-release-superseded-${flow.releaseId}`)).toBeTruthy();
    expect(screen.queryByTestId(`rad-cmd-acknowledge-${flow.releaseId}`)).toBeNull();
    expect(screen.getByText(NARRATIVE)).toBeTruthy();
  });
});

describe('server projections and bounded scans', () => {
  it('an Equipment restriction before the start is stated as REVIEW_REQUIRED and the start is not offered', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'ARRIVED');
    await assetStep(backend, EQ_ACTORS.hospitalAdmin, RAD.modality1, (a) => ({ kind: 'restrict', assetId: RAD.modality1, version: a.version, reason: 'SAFETY_CONCERN' }));
    backend.advance(Date.parse(flow.startsAt) + 1000 - backend.now());
    await openInApp({ actor: OP_A, url: itemUrl(flow.orderId, flow.itemId, `/schedules/${flow.scheduleId}`), backend });
    expect(await screen.findByTestId('rad-schedule-review-required')).toBeTruthy();
    expect(screen.getAllByText('Review required').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('rad-cmd-start')).toBeNull();
    expect(screen.getByTestId('rad-cmd-cancel-schedule')).toBeTruthy();
  });

  it('an Equipment restriction during use is stated as INTERRUPTION_REQUIRED; only the interruption is offered', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'STARTED');
    await assetStep(backend, EQ_ACTORS.hospitalAdmin, RAD.modality1, (a) => ({ kind: 'restrict', assetId: RAD.modality1, version: a.version, reason: 'SAFETY_CONCERN' }));
    await openInApp({ actor: OP_A, url: itemUrl(flow.orderId, flow.itemId, `/schedules/${flow.scheduleId}`), backend });
    expect(await screen.findByTestId('rad-schedule-interruption-required')).toBeTruthy();
    expect(screen.getByTestId('rad-cmd-interrupt')).toBeTruthy();
    expect(screen.queryByTestId('rad-cmd-complete')).toBeNull();
  });

  it('a schedule beyond the scanned pages is stated as a scan limit, never as "not found"; a complete scan without it is "not in this item"', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'SCHEDULED');
    const isPage = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/items/${flow.itemId}/schedules`);
    let n = 0;
    backend.fault(isPage, () => ({ status: 200, body: { data: [], meta: { requestId: RAD.patient2, pagination: { limit: 100, hasMore: true, nextCursor: `sc1.synthetic.${++n}` } } } }), false);
    await openInApp({ actor: OP_A, url: itemUrl(flow.orderId, flow.itemId, `/schedules/${RAD.patient2}`), backend });
    expect(await screen.findByTestId('rad-schedule-scan-limit')).toBeTruthy();
    expect(screen.queryByTestId('rad-schedule-not-in-item')).toBeNull();
    expect(screen.queryByTestId('rad-schedule-not-found')).toBeNull();
    expect(radCalls(backend).filter(isPage)).toHaveLength(10);
  });

  it('a complete scan without the schedule is "not in this item"', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'SCHEDULED');
    await openInApp({ actor: OP_A, url: itemUrl(flow.orderId, flow.itemId, `/schedules/${RAD.patient2}`), backend });
    expect(await screen.findByTestId('rad-schedule-not-in-item')).toBeTruthy();
    expect(screen.queryByTestId('rad-schedule-scan-limit')).toBeNull();
  });

  it('a version history beyond the scanned pages is flagged and withholds a new record', async () => {
    const backend = backendFor(RAD_A);
    const flow = await radOrderTo(backend, 'STUDY');
    const isPage = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/items/${flow.itemId}/report-versions`);
    let n = 0;
    backend.fault(isPage, () => ({ status: 200, body: { data: [], meta: { requestId: RAD.patient2, pagination: { limit: 100, hasMore: true, nextCursor: `sc1.synthetic.${++n}` } } } }), false);
    await openInApp({ actor: RAD_A, url: itemUrl(flow.orderId, flow.itemId, '/report'), backend });
    expect(await screen.findByTestId('rad-report-truncated')).toBeTruthy();
    expect(screen.queryByTestId('rad-entry-form')).toBeNull();
  });
});
