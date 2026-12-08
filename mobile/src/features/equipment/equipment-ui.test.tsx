/**
 * P16.08-B rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real Equipment
 * and Maintenance screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/equipment-flow.ts). Synthetic identifiers
 * only.
 *
 * Rendered guarantees:
 *   - denied or malformed deep links start zero Equipment requests;
 *   - the workspace opens from the home chooser with only permitted screens;
 *   - the registry shows lifecycle, technical condition and usability as
 *     separate texts; a restricted or unknown asset is shown "Not usable";
 *   - empty, error (with retry) and loading states are shown;
 *   - a consequential command asks for confirmation; nothing is sent before
 *     it; it is sent once; a stale version is refused locally (no send);
 *   - restricted equipment offers no override; completed work is shown as
 *     still needing restoration.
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
import { createCorrective, driveMaintenance, readAsset, reportDefect } from '@/test-utils/equipment-flow';
import { createServicesBackend, EQ, EQ_ACTORS, IT, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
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
  '(app)/equipment/index': require('@/app/(app)/equipment/index').default,
  '(app)/equipment/assets/index': require('@/app/(app)/equipment/assets/index').default,
  '(app)/equipment/register': require('@/app/(app)/equipment/register').default,
  '(app)/equipment/catalog': require('@/app/(app)/equipment/catalog').default,
  '(app)/equipment/maintenance/index': require('@/app/(app)/equipment/maintenance/index').default,
  '(app)/equipment/assets/[assetId]/index': require('@/app/(app)/equipment/assets/[assetId]/index').default,
  '(app)/equipment/assets/[assetId]/reservations': require('@/app/(app)/equipment/assets/[assetId]/reservations').default,
  '(app)/equipment/assets/[assetId]/history': require('@/app/(app)/equipment/assets/[assetId]/history').default,
  '(app)/equipment/assets/[assetId]/inspection': require('@/app/(app)/equipment/assets/[assetId]/inspection').default,
  '(app)/equipment/assets/[assetId]/schedule': require('@/app/(app)/equipment/assets/[assetId]/schedule').default,
  '(app)/equipment/assets/[assetId]/new-maintenance': require('@/app/(app)/equipment/assets/[assetId]/new-maintenance').default,
  '(app)/equipment/maintenance/[requestId]/index': require('@/app/(app)/equipment/maintenance/[requestId]/index').default,
  '(app)/equipment/maintenance/[requestId]/assignment': require('@/app/(app)/equipment/maintenance/[requestId]/assignment').default,
  '(app)/equipment/maintenance/[requestId]/plans': require('@/app/(app)/equipment/maintenance/[requestId]/plans').default,
  '(app)/equipment/maintenance/[requestId]/history': require('@/app/(app)/equipment/maintenance/[requestId]/history').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { deptAdminA: ADMIN_A, techA1: TECH_A1, reporterA: REPORTER } = EQ_ACTORS;
const OUTSIDER: ServiceActor = { name: 'cleaner-eq', codes: { [EQ.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
  backend.setActor(actor);
  const hospitalId = EQ.h1;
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

const equipmentCalls = (b: ServicesBackend) => b.calls.filter((c) => c.path.includes('/hospitals/equipment'));
const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));

describe('denied Equipment screens and deep links start zero protected requests', () => {
  const a = EQ.monitor1;
  const r = EQ.defect1;
  it.each([
    '/equipment',
    '/equipment/assets',
    '/equipment/register',
    '/equipment/catalog',
    '/equipment/maintenance',
    `/equipment/assets/${a}`,
    `/equipment/assets/${a}/reservations`,
    `/equipment/assets/${a}/history`,
    `/equipment/assets/${a}/inspection`,
    `/equipment/assets/${a}/schedule`,
    `/equipment/assets/${a}/new-maintenance`,
    `/equipment/maintenance/${r}`,
    `/equipment/maintenance/${r}/assignment`,
    `/equipment/maintenance/${r}/plans`,
    `/equipment/maintenance/${r}/history`,
  ])('a member without equipment codes navigating to %s is denied', async (url) => {
    const backend = createServicesBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(equipmentCalls(backend)).toEqual([]);
  });

  it.each([
    ['a technician opening registration (no register code)', TECH_A1, '/equipment/register'],
    ['a technician opening a preventive schedule (no schedule code)', TECH_A1, `/equipment/assets/${a}/schedule`],
    ['a technician opening assignment (no assign code)', TECH_A1, `/equipment/maintenance/${r}/assignment`],
    ['a department administrator opening inspection recording (no inspection code)', ADMIN_A, `/equipment/assets/${a}/inspection`],
    ['a reporter opening the registry (no read code)', REPORTER, '/equipment/assets'],
    ['a reporter opening an asset (no read code)', REPORTER, `/equipment/assets/${a}`],
    ['an administrator opening a malformed asset id', ADMIN_A, '/equipment/assets/not-a-uuid'],
    ['an administrator opening a malformed request id', ADMIN_A, '/equipment/maintenance/not-a-uuid/plans'],
  ])('%s is denied without a request', async (_, actor, url) => {
    const backend = createServicesBackend({ actor });
    await openInApp({ actor, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(equipmentCalls(backend)).toEqual([]);
  });
});

describe('workspace entry, lists and states', () => {
  it('the home chooser opens the Equipment workspace with only the permitted screens', async () => {
    const backend = createServicesBackend({ actor: TECH_A1 });
    await openInApp({ actor: TECH_A1, url: '/', backend });
    await fireEvent.press(await screen.findByTestId('workspace-equipment'));
    expect(await screen.findByTestId('screen-eq-home')).toBeTruthy();
    expect(screen.getByTestId('eq-link-assets')).toBeTruthy();
    expect(screen.getByTestId('eq-link-catalog')).toBeTruthy();
    expect(screen.getByTestId('eq-link-maintenance')).toBeTruthy();
    // The technician holds no registration code.
    expect(screen.queryByTestId('eq-link-register')).toBeNull();
    expect(screen.queryByTestId('eq-home-reporter-only')).toBeNull();
    expect(equipmentCalls(backend)).toEqual([]);
  });

  it('a reporter-only member enters the home, which explains that reporting needs an asset reader', async () => {
    const backend = createServicesBackend({ actor: REPORTER });
    await openInApp({ actor: REPORTER, url: '/equipment', backend });
    expect(await screen.findByTestId('eq-home-reporter-only')).toBeTruthy();
    expect(screen.queryByTestId('eq-link-assets')).toBeNull();
    expect(equipmentCalls(backend)).toEqual([]);
  });

  it('the registry renders the server rows with lifecycle, condition and usability as separate texts', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: '/equipment/assets', backend });
    expect(await screen.findByTestId(`eq-asset-${EQ.monitor1}`)).toBeTruthy();
    expect(screen.getByTestId(`eq-asset-${EQ.analyzer1}`)).toBeTruthy();
    expect(screen.getByTestId(`eq-asset-${EQ.newAsset}`)).toBeTruthy();
    // Another department's asset and the unstewarded transport references are outside this administrator's scope.
    expect(screen.queryByTestId(`eq-asset-${EQ.deptBAsset}`)).toBeNull();
    expect(screen.queryByTestId(`eq-asset-${EQ.wheel1}`)).toBeNull();
    expect(screen.getAllByText('Usable and free')).toHaveLength(1);
    expect(screen.getAllByText('Not usable')).toHaveLength(2);
    expect(screen.getByText(/Condition unknown/)).toBeTruthy();
    expect(screen.getByText(/Defect reported/)).toBeTruthy();
    const listCall = equipmentCalls(backend).find((c) => c.path.endsWith('/equipment/assets'))!;
    expect(listCall.query.get('limit')).toBe('20');
    expect(listCall.query.get('onlyAvailable')).toBeNull();
    // Only-available filter: sent explicitly; the server decides.
    await fireEvent.press(screen.getByTestId('eq-assets-only-available'));
    await waitFor(() => expect(equipmentCalls(backend).some((c) => c.path.endsWith('/equipment/assets') && c.query.get('onlyAvailable') === 'true')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId(`eq-asset-${EQ.newAsset}`)).toBeNull());
    expect(screen.getByTestId(`eq-asset-${EQ.monitor1}`)).toBeTruthy();
  });

  it('an empty maintenance list says so', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: '/equipment/maintenance', backend });
    expect(await screen.findByTestId('eq-maintenance-empty')).toBeTruthy();
  });

  it('an asset read shows loading, then an error with retry, then the asset', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const isRead = (c: { method: string; path: string }) => c.method === 'GET' && c.path.endsWith(`/assets/${EQ.monitor1}`);
    const release = backend.hold(isRead);
    backend.fault(isRead, () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' }, meta: { requestId: EQ.defect1 } } }));
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.monitor1}`, backend });
    expect(await screen.findByTestId('eq-asset-loading')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('eq-asset-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('eq-asset-header')).toBeTruthy();
  });

  it('an asset outside the caller’s scope is shown as not found', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.deptBAsset}`, backend });
    expect(await screen.findByTestId('eq-asset-not-found')).toBeTruthy();
  });
});

describe('commands and boundaries', () => {
  it('a restriction asks for confirmation, sends once, and the asset is then shown not usable with no override', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const { version } = await readAsset(backend, EQ.monitor1);
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.monitor1}`, backend });
    expect(await screen.findByTestId('eq-asset-header')).toBeTruthy();
    expect(screen.getByText('Usable and free')).toBeTruthy();
    // No reason is pre-selected: the restriction is not offered until one is chosen.
    expect(screen.queryByTestId('eq-cmd-restrict')).toBeNull();
    await fireEvent.press(screen.getByTestId('eq-restrict-reason-SAFETY_CONCERN'));
    await fireEvent.press(await screen.findByTestId('eq-cmd-restrict'));
    expect(await screen.findByTestId('eq-asset-actions-dialog')).toBeTruthy();
    expect(postsTo(backend, '/restrictions')).toEqual([]);
    await fireEvent.press(screen.getByTestId('eq-asset-actions-dialog-confirm'));
    await waitFor(() => expect(postsTo(backend, '/restrictions')).toHaveLength(1));
    expect(postsTo(backend, '/restrictions')[0].body).toEqual({ version, reason: 'SAFETY_CONCERN' });
    await waitFor(() => expect(screen.getAllByText('Out of service').length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByText('Not usable').length).toBeGreaterThan(0));
    expect(screen.getByTestId('eq-asset-rules-noOverride')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-activate')).toBeNull();
    expect((await readAsset(backend, EQ.monitor1)).technicalCondition).toBe('OUT_OF_SERVICE');
  });

  it('a consequential command on a version changed meanwhile is refused locally after the re-read; nothing is sent', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.monitor1}`, backend });
    expect(await screen.findByTestId('eq-asset-header')).toBeTruthy();
    // Another person reports a defect meanwhile (the version moves on).
    await reportDefect(backend, EQ.monitor1, TECH_A1);
    backend.setActor(ADMIN_A);
    await fireEvent.press(screen.getByTestId('eq-cmd-retire'));
    await fireEvent.press(await screen.findByTestId('eq-asset-actions-dialog-confirm'));
    expect(await screen.findByTestId('eq-asset-actions-conflict')).toBeTruthy();
    expect(postsTo(backend, '/retire')).toEqual([]);
    expect((await readAsset(backend, EQ.monitor1)).lifecycle).toBe('ACTIVE');
  });

  it('completed maintenance is shown as still needing the authorized return to service', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await driveMaintenance(backend, req, 'COMPLETED');
    await openInApp({ actor: ADMIN_A, url: `/equipment/maintenance/${req}`, backend });
    expect(await screen.findByTestId('eq-request-header')).toBeTruthy();
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0);
    expect(screen.getByTestId('eq-request-rules-completedStillNeedsRestoration')).toBeTruthy();
    expect(screen.getByTestId('eq-request-no-commands')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('eq-request-link-asset'));
    expect(await screen.findByTestId('eq-asset-header')).toBeTruthy();
    expect(screen.getAllByText('Repair verified (not yet in service)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not usable').length).toBeGreaterThan(0);
  });
});
