/**
 * P16.08-C rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real Laboratory
 * screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/laboratory-flow.ts). Synthetic identifiers,
 * accessions and values only.
 *
 * Rendered guarantees:
 *   - denied or malformed deep links start zero Laboratory requests;
 *   - the workspace opens from the home chooser with only permitted links;
 *   - the order list, the not-found order, loading and error with retry;
 *   - released values are shown exactly (20 + 18 digits), with no
 *     interpretation; the acknowledgement policy reads "Required" /
 *     "Not required" / "Not specified" as returned;
 *   - the acknowledgement asks first, is sent once, and a stale version is
 *     refused locally (no send); a superseded release offers nothing.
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
import { acknowledge, correctAndRelease, createLabOrder, laboratoryApiAs, labOrderTo, ok, readOrder } from '@/test-utils/laboratory-flow';
import { createServicesBackend, IT, LAB, LAB_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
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
  '(app)/laboratory/index': require('@/app/(app)/laboratory/index').default,
  '(app)/laboratory/catalog': require('@/app/(app)/laboratory/catalog').default,
  '(app)/laboratory/create': require('@/app/(app)/laboratory/create').default,
  '(app)/laboratory/orders/[orderId]/index': require('@/app/(app)/laboratory/orders/[orderId]/index').default,
  '(app)/laboratory/orders/[orderId]/history': require('@/app/(app)/laboratory/orders/[orderId]/history').default,
  '(app)/laboratory/orders/[orderId]/releases': require('@/app/(app)/laboratory/orders/[orderId]/releases').default,
  '(app)/laboratory/orders/[orderId]/register-specimen': require('@/app/(app)/laboratory/orders/[orderId]/register-specimen').default,
  '(app)/laboratory/orders/[orderId]/specimens/[specimenId]': require('@/app/(app)/laboratory/orders/[orderId]/specimens/[specimenId]').default,
  '(app)/laboratory/orders/[orderId]/items/[itemId]/index': require('@/app/(app)/laboratory/orders/[orderId]/items/[itemId]/index').default,
  '(app)/laboratory/orders/[orderId]/items/[itemId]/processing': require('@/app/(app)/laboratory/orders/[orderId]/items/[itemId]/processing').default,
  '(app)/laboratory/orders/[orderId]/items/[itemId]/results': require('@/app/(app)/laboratory/orders/[orderId]/items/[itemId]/results').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { doctorA: DOCTOR, doctorOff: DOCTOR_OFF, nurseA: NURSE, techA: TECH } = LAB_ACTORS;
const OUTSIDER: ServiceActor = { name: 'cleaner-lab', codes: { [LAB.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
  backend.setActor(actor);
  const hospitalId = LAB.h1;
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

const labCalls = (b: ServicesBackend) => b.calls.filter((c) => c.path.includes('/hospitals/laboratory'));
const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));

describe('denied Laboratory screens and deep links start zero protected requests', () => {
  const o = LAB.patient1;
  const x = LAB.patient2;
  it.each([
    '/laboratory',
    '/laboratory/catalog',
    '/laboratory/create',
    `/laboratory/orders/${o}`,
    `/laboratory/orders/${o}/history`,
    `/laboratory/orders/${o}/releases`,
    `/laboratory/orders/${o}/register-specimen`,
    `/laboratory/orders/${o}/specimens/${x}`,
    `/laboratory/orders/${o}/items/${x}`,
    `/laboratory/orders/${o}/items/${x}/processing`,
    `/laboratory/orders/${o}/items/${x}/results`,
  ])('a member without laboratory codes navigating to %s is denied', async (url) => {
    const backend = createServicesBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(labCalls(backend)).toEqual([]);
  });

  it.each([
    ['a nurse opening order creation (no order.create)', NURSE, '/laboratory/create'],
    ['a doctor opening result versions (no result.record)', DOCTOR, `/laboratory/orders/${o}/items/${x}/results`],
    ['a technician opening released results (no result.read.released)', TECH, `/laboratory/orders/${o}/releases`],
    ['a technician opening specimen registration (no specimen.register)', TECH, `/laboratory/orders/${o}/register-specimen`],
    ['a doctor opening a malformed order id', DOCTOR, '/laboratory/orders/not-a-uuid'],
    ['a technician opening a malformed item id', TECH, `/laboratory/orders/${o}/items/not-a-uuid/processing`],
    ['a nurse opening a malformed specimen id', NURSE, `/laboratory/orders/${o}/specimens/x`],
  ])('%s is denied without a request', async (_, actor, url) => {
    const backend = createServicesBackend({ actor });
    await openInApp({ actor, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(labCalls(backend)).toEqual([]);
  });
});

describe('workspace entry, lists and states', () => {
  it('the home chooser opens the Laboratory workspace with only the permitted links; the list is the only read', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    await openInApp({ actor: NURSE, url: '/', backend });
    await fireEvent.press(await screen.findByTestId('workspace-laboratory'));
    expect(await screen.findByTestId('screen-lab-home')).toBeTruthy();
    expect(screen.getByTestId('lab-link-catalog')).toBeTruthy();
    // The nurse holds no order.create code.
    expect(screen.queryByTestId('lab-link-create')).toBeNull();
    expect(screen.getByTestId('lab-home-boundaries')).toBeTruthy();
    expect(await screen.findByTestId('lab-orders-list-empty')).toBeTruthy();
    expect(labCalls(backend).map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/v1/hospitals/laboratory/orders']);
  });

  it('the order list renders the server rows newest first; a department filter is sent only when valid', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const first = await createLabOrder(backend, [LAB.testA]);
    const second = await createLabOrder(backend, [LAB.testA, LAB.testD]);
    await openInApp({ actor: DOCTOR, url: '/laboratory', backend });
    expect(await screen.findByTestId(`lab-order-${second}`)).toBeTruthy();
    expect(screen.getByTestId(`lab-order-${first}`)).toBeTruthy();
    expect(screen.getByText(/· 0\/2 resolved/)).toBeTruthy();
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0);
    const listCall = labCalls(backend).find((c) => c.path.endsWith('/laboratory/orders'))!;
    expect(listCall.query.get('limit')).toBe('20');
    expect(listCall.query.get('departmentId')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('lab-orders-department'), 'not-a-uuid');
    expect(await screen.findByText('Enter a complete identifier.')).toBeTruthy();
    expect(labCalls(backend).some((c) => c.query.get('departmentId') !== null)).toBe(false);
    await fireEvent.changeText(screen.getByTestId('lab-orders-department'), LAB.labDept2);
    await waitFor(() => expect(labCalls(backend).some((c) => c.query.get('departmentId') === LAB.labDept2)).toBe(true));
    expect(await screen.findByTestId('lab-orders-list-empty')).toBeTruthy();
  });

  it('an order outside the caller’s context is shown as not found', async () => {
    const backend = createServicesBackend({ actor: DOCTOR_OFF });
    const orderId = await createLabOrder(backend, [LAB.testA]);
    await openInApp({ actor: DOCTOR_OFF, url: `/laboratory/orders/${orderId}`, backend });
    expect(await screen.findByTestId('lab-order-not-found')).toBeTruthy();
  });

  it('an order read shows loading, then an error with retry, then the order with its items', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const orderId = await createLabOrder(backend, [LAB.testA, LAB.testB]);
    const isRead = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/orders/${orderId}`);
    const release = backend.hold(isRead);
    backend.fault(isRead, () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' }, meta: { requestId: LAB.patient2 } } }));
    await openInApp({ actor: DOCTOR, url: `/laboratory/orders/${orderId}`, backend });
    expect(await screen.findByTestId('lab-order-loading')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('lab-order-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('lab-order-header')).toBeTruthy();
    const items = ok(await laboratoryApiAs(backend, DOCTOR).items(orderId));
    expect(items.map((i) => i.testCode)).toEqual(['SYN_PANEL_A', 'SYN_PANEL_B']);
    for (const i of items) expect(screen.getByTestId(`lab-item-${i.itemId}`)).toBeTruthy();
    expect(screen.getAllByText('Not reviewed yet').length).toBeGreaterThan(0);
    // The doctor adds items before the review only, and never reviews.
    expect(screen.queryByTestId('lab-cmd-review')).toBeNull();
    expect(await screen.findByTestId('lab-add-item-form')).toBeTruthy();
    expect(screen.getByTestId('lab-order-rules-itemsBeforeReview')).toBeTruthy();
  });

  it('the history lists the recorded events newest first', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'REVIEWED');
    await openInApp({ actor: TECH, url: `/laboratory/orders/${flow.orderId}/history`, backend });
    expect(await screen.findByTestId('lab-history-list')).toBeTruthy();
    expect(await screen.findByText('laboratory.order.reviewed')).toBeTruthy();
    expect(screen.getByText('laboratory.order.created')).toBeTruthy();
  });
});

describe('released results and the acknowledgement', () => {
  it('values are shown exactly; the policy reads as returned; reading never acknowledges; the acknowledgement asks first and is sent once', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const exact = '12345678901234567890.123456789012345678';
    const required = await labOrderTo(backend, 'RELEASED', { testId: LAB.testB, values: { VALUE_B: { value: exact } }, acknowledgementRequired: true });
    const before = await readOrder(backend, required.orderId, DOCTOR);
    await openInApp({ actor: DOCTOR, url: `/laboratory/orders/${required.orderId}/releases`, backend });
    expect(await screen.findByTestId(`lab-release-${required.releaseId}`)).toBeTruthy();
    expect(screen.getByText(exact)).toBeTruthy();
    expect(screen.getByText('Required')).toBeTruthy();
    expect(screen.getByText('Not acknowledged by you')).toBeTruthy();
    expect(screen.getByTestId('lab-releases-rules-readingNeverAcknowledges')).toBeTruthy();
    expect(screen.getByTestId('lab-releases-rules-communicationDistinct')).toBeTruthy();
    expect(screen.queryByText(/abnormal|critical|reference range/i)).toBeNull();
    expect((await readOrder(backend, required.orderId, DOCTOR)).version).toBe(before.version);
    await fireEvent.press(screen.getByTestId(`lab-cmd-acknowledge-${required.releaseId}`));
    expect(await screen.findByTestId(`lab-release-actions-${required.releaseId}-dialog`)).toBeTruthy();
    expect(postsTo(backend, '/acknowledgement')).toEqual([]);
    await fireEvent.press(screen.getByTestId(`lab-release-actions-${required.releaseId}-dialog-confirm`));
    await waitFor(() => expect(postsTo(backend, '/acknowledgement')).toHaveLength(1));
    expect(postsTo(backend, '/acknowledgement')[0].body).toEqual({ version: before.version });
    await waitFor(() => expect(screen.queryByTestId(`lab-cmd-acknowledge-${required.releaseId}`)).toBeNull());
    expect(screen.queryByText('Not acknowledged by you')).toBeNull();
    expect(backend.laboratory.release(required.releaseId!).acks.size).toBe(1);
  });

  it('an unspecified policy reads "Not specified", never "Not required"', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    const unspecified = await labOrderTo(backend, 'RELEASED', { acknowledgementRequired: null });
    await openInApp({ actor: NURSE, url: `/laboratory/orders/${unspecified.orderId}/releases`, backend });
    expect(await screen.findByTestId(`lab-release-${unspecified.releaseId}`)).toBeTruthy();
    expect(screen.getByText('Not specified')).toBeTruthy();
    expect(screen.queryByText('Not required')).toBeNull();
    expect(screen.getAllByText('Not returned').length).toBeGreaterThan(0);
  });

  it('an acknowledgement on an order version changed meanwhile is refused locally after the re-read; nothing is sent', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const flow = await labOrderTo(backend, 'RELEASED', { acknowledgementRequired: true });
    await openInApp({ actor: DOCTOR, url: `/laboratory/orders/${flow.orderId}/releases`, backend });
    expect(await screen.findByTestId(`lab-cmd-acknowledge-${flow.releaseId}`)).toBeTruthy();
    // The nurse acknowledges meanwhile (the order version moves on).
    await acknowledge(backend, flow.orderId, flow.releaseId!, NURSE);
    backend.setActor(DOCTOR);
    backend.calls.length = 0;
    await fireEvent.press(screen.getByTestId(`lab-cmd-acknowledge-${flow.releaseId}`));
    await fireEvent.press(await screen.findByTestId(`lab-release-actions-${flow.releaseId}-dialog-confirm`));
    expect(await screen.findByTestId(`lab-release-actions-${flow.releaseId}-conflict`)).toBeTruthy();
    expect(postsTo(backend, '/acknowledgement')).toEqual([]);
  });

  it('after a correction the superseded release offers nothing; the new release starts unacknowledged', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const flow = await labOrderTo(backend, 'RELEASED', { acknowledgementRequired: true });
    await acknowledge(backend, flow.orderId, flow.releaseId!);
    const corrected = await correctAndRelease(backend, flow, { VALUE_A: { value: '13', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_2' } });
    await openInApp({ actor: DOCTOR, url: `/laboratory/orders/${flow.orderId}/releases`, backend });
    expect(await screen.findByTestId(`lab-release-${corrected.releaseId}`)).toBeTruthy();
    expect(screen.queryByTestId(`lab-release-${flow.releaseId}`)).toBeNull();
    expect(screen.getByTestId(`lab-cmd-acknowledge-${corrected.releaseId}`)).toBeTruthy();
    // Shown without trailing fractional zeros (the same exact value), with its configured unit.
    expect(screen.getByText('13 unit-a')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('lab-releases-history'));
    expect(await screen.findByTestId(`lab-release-${flow.releaseId}`)).toBeTruthy();
    expect(screen.getByTestId(`lab-release-superseded-${flow.releaseId}`)).toBeTruthy();
    expect(screen.queryByTestId(`lab-cmd-acknowledge-${flow.releaseId}`)).toBeNull();
    expect(screen.getAllByText('Superseded').length).toBeGreaterThan(0);
  });
});
