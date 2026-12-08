/**
 * P16.08-A rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real Internal
 * Transport screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/transport-flow.ts). Synthetic identifiers
 * only.
 *
 * Rendered guarantees:
 *   - denied or malformed deep links start zero Internal Transport requests;
 *   - the workspace opens from the home chooser;
 *   - lists render the server's rows with the phase as TEXT; empty, error
 *     (with retry) and loading states are shown;
 *   - a consequential command asks for confirmation; nothing is sent before
 *     it; it is sent once and the request is re-read;
 *   - completion obligations are shown as the server reports them and the
 *     completion is not offered as available; after pickup no cancellation
 *     is offered.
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
import { createServicesBackend, IT, IT_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';
import { createRequest, drive, permanentDraft, readRequest, temporaryDraft } from '@/test-utils/transport-flow';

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
  '(app)/emergency-team/index': require('@/app/(app)/emergency-team/index').default,
  '(app)/transport/index': require('@/app/(app)/transport/index').default,
  '(app)/transport/requests/index': require('@/app/(app)/transport/requests/index').default,
  '(app)/transport/inbox': require('@/app/(app)/transport/inbox').default,
  '(app)/transport/create': require('@/app/(app)/transport/create').default,
  '(app)/transport/equipment': require('@/app/(app)/transport/equipment').default,
  '(app)/transport/modes': require('@/app/(app)/transport/modes').default,
  '(app)/transport/requests/[requestId]/index': require('@/app/(app)/transport/requests/[requestId]/index').default,
  '(app)/transport/requests/[requestId]/assignment': require('@/app/(app)/transport/requests/[requestId]/assignment').default,
  '(app)/transport/requests/[requestId]/equipment': require('@/app/(app)/transport/requests/[requestId]/equipment').default,
  '(app)/transport/requests/[requestId]/destination': require('@/app/(app)/transport/requests/[requestId]/destination').default,
  '(app)/transport/requests/[requestId]/history': require('@/app/(app)/transport/requests/[requestId]/history').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { coordA: COORD_A, workerA1: WORKER_A1 } = IT_ACTORS;
const OUTSIDER: ServiceActor = { name: 'cleaner-it', codes: { [IT.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
  backend.setActor(actor);
  const hospitalId = IT.h1;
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

const transportCalls = (b: ServicesBackend) => b.calls.filter((c) => c.path.includes('/internal-transport'));
const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));

describe('denied Internal Transport screens and deep links start zero protected requests', () => {
  const id = IT.patient1;
  it.each([
    '/transport',
    '/transport/requests',
    '/transport/inbox',
    '/transport/create',
    '/transport/equipment',
    '/transport/modes',
    `/transport/requests/${id}`,
    `/transport/requests/${id}/assignment`,
    `/transport/requests/${id}/equipment`,
    `/transport/requests/${id}/destination`,
    `/transport/requests/${id}/history`,
  ])('a member without transport codes navigating to %s is denied', async (url) => {
    const backend = createServicesBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(transportCalls(backend)).toEqual([]);
  });

  it.each([
    ['a worker opening creation (no create code)', WORKER_A1, '/transport/create'],
    ['a worker opening the assignment screen (no assign code)', WORKER_A1, `/transport/requests/${id}/assignment`],
    ['a coordinator opening a malformed request id', COORD_A, '/transport/requests/not-a-uuid'],
  ])('%s is denied without a request', async (_, actor, url) => {
    const backend = createServicesBackend({ actor });
    await openInApp({ actor, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(transportCalls(backend)).toEqual([]);
  });
});

describe('workspace entry, lists and states', () => {
  it('the home chooser opens the Internal Transport workspace with only the permitted screens', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    await openInApp({ actor: COORD_A, url: '/', backend });
    await fireEvent.press(await screen.findByTestId('workspace-transport'));
    expect(await screen.findByTestId('screen-it-home')).toBeTruthy();
    expect(screen.getByTestId('it-link-requests')).toBeTruthy();
    expect(screen.getByTestId('it-link-equipment')).toBeTruthy();
    // The coordinator holds no create code and no response code.
    expect(screen.queryByTestId('it-link-create')).toBeNull();
    expect(screen.queryByTestId('it-link-inbox')).toBeNull();
    expect(transportCalls(backend)).toEqual([]);
  });

  it('the request list renders the server rows with the phase as text', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const a = await createRequest(backend, temporaryDraft());
    const b = await createRequest(backend, permanentDraft());
    await openInApp({ actor: COORD_A, url: '/transport/requests', backend });
    const rowA = await screen.findByTestId(`it-request-${a}`);
    expect(screen.getByTestId(`it-request-${b}`)).toBeTruthy();
    expect(screen.getAllByText('Requested').length).toBeGreaterThan(0);
    expect(rowA).toBeTruthy();
    const listCall = transportCalls(backend).find((c) => c.path.endsWith('/requests'))!;
    expect(listCall.query.get('view')).toBe('ALL');
    expect(listCall.query.get('limit')).toBe('20');
  });

  it('an empty inbox says so', async () => {
    const backend = createServicesBackend({ actor: WORKER_A1 });
    await openInApp({ actor: WORKER_A1, url: '/transport/inbox', backend });
    expect(await screen.findByTestId('it-inbox-empty')).toBeTruthy();
    expect(screen.getByText('No task')).toBeTruthy();
    expect(transportCalls(backend).find((c) => c.path.endsWith('/requests'))!.query.get('view')).toBe('ASSIGNED');
  });

  it('a request read shows loading, then an error with retry, then the request', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    const isRead = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/requests/${id}`);
    const release = backend.hold(isRead);
    backend.fault(isRead, () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' }, meta: { requestId: IT.patient2 } } }));
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}`, backend });
    expect(await screen.findByTestId('it-request-loading')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('it-request-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('it-request-header')).toBeTruthy();
  });
});

describe('commands', () => {
  it('a consequential completion asks for confirmation, sends once and re-reads the request', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'HANDED_OVER');
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}`, backend });
    await fireEvent.press(await screen.findByTestId('it-cmd-complete'));
    expect(await screen.findByTestId('it-request-actions-dialog')).toBeTruthy();
    expect(postsTo(backend, '/complete')).toEqual([]);
    await fireEvent.press(screen.getByTestId('it-request-actions-dialog-confirm'));
    await waitFor(() => expect(postsTo(backend, '/complete')).toHaveLength(1));
    expect(postsTo(backend, '/complete')[0].body).toEqual({ version: (await readRequest(backend, id)).version - 1 });
    await waitFor(() => expect(screen.getAllByText('Completed').length).toBeGreaterThan(0));
    expect((await readRequest(backend, id)).phase).toBe('COMPLETED');
  });

  it('completion obligations are shown as reported and the completion is not available; no cancellation after pickup', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, permanentDraft());
    await drive(backend, id, 'HANDED_OVER');
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}`, backend });
    expect(await screen.findByTestId('it-complete-blockers')).toBeTruthy();
    expect(screen.getByText(/care transfer of this permanent transport is not applied/)).toBeTruthy();
    const complete = screen.getByTestId('it-cmd-complete');
    expect(complete.props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByTestId('it-cancel-after-pickup')).toBeTruthy();
    expect(screen.queryByTestId('it-cmd-cancel')).toBeNull();
    expect(screen.getByTestId('it-request-rules-handoverNotPlacement')).toBeTruthy();
    await fireEvent.press(complete);
    expect(screen.queryByTestId('it-request-actions-dialog-confirm')).toBeNull();
    expect(postsTo(backend, '/complete')).toEqual([]);
  });
});
