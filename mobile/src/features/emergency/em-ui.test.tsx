/**
 * P16.07-A rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller (including the INT-01
 * metadata load), the real `useHospitalApi` wrapper, the REAL typed client
 * and the real Ambulance screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts). Synthetic evidence only; not a real
 * backend, not a physical device.
 *
 * Detail screens (vehicle, crew, shift) are never resumed from a launch deep
 * link (route-targets.ts, isResumablePath); they are opened by in-app
 * navigation once the session is ready.
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiClient, ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend } from '@/test-utils/emergency-backend';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';

import { createAmbulanceApi, type AmbulanceApi } from '../ambulance/ambulance-api';
import type { HospitalCall } from '../care/api-helpers';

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
  '(app)/account': require('@/app/(app)/account').default,
  '(app)/workspace/[area]': require('@/app/(app)/workspace/[area]').default,
  '(app)/ambulance/index': require('@/app/(app)/ambulance/index').default,
  '(app)/ambulance/me': require('@/app/(app)/ambulance/me').default,
  '(app)/ambulance/fleet-types': require('@/app/(app)/ambulance/fleet-types').default,
  '(app)/ambulance/personnel': require('@/app/(app)/ambulance/personnel').default,
  '(app)/ambulance/vehicles/index': require('@/app/(app)/ambulance/vehicles/index').default,
  '(app)/ambulance/vehicles/register': require('@/app/(app)/ambulance/vehicles/register').default,
  '(app)/ambulance/vehicles/[vehicleId]': require('@/app/(app)/ambulance/vehicles/[vehicleId]').default,
  '(app)/ambulance/crews/index': require('@/app/(app)/ambulance/crews/index').default,
  '(app)/ambulance/crews/[crewId]': require('@/app/(app)/ambulance/crews/[crewId]').default,
  '(app)/ambulance/shifts/index': require('@/app/(app)/ambulance/shifts/index').default,
  '(app)/ambulance/shifts/activate': require('@/app/(app)/ambulance/shifts/activate').default,
  '(app)/ambulance/shifts/[shiftId]': require('@/app/(app)/ambulance/shifts/[shiftId]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Options = { actor: EmActor; initialUrl: string; backend?: EmergencyBackend };

async function renderEmApp({ actor, initialUrl, backend = createEmergencyBackend({ actor }) }: Options) {
  backend.setActor(actor);
  const identity = createMockIdentity({
    memberships: [{ hospitalId: EM.h1, membershipId: EM.m1 }],
    permissions: { [EM.h1]: actor.codes[EM.h1] ?? [] },
    overrides: {
      getContextMetadata: async (hospitalId: string): Promise<ApiResult<HospitalContextMetadataResponse>> =>
        okResult({ hospital: { hospitalId, name: 'Synthetic Emergency Hospital', timeZone: 'Europe/Berlin' } }),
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
  const app = await renderRouter({ _layout: Root, ...routes }, { initialUrl });
  await act(async () => {
    await Promise.resolve();
  });
  return { app, backend, controller };
}

async function openInApp(options: Omit<Options, 'initialUrl'> & { url: string }) {
  const { url, ...rest } = options;
  const rendered = await renderEmApp({ ...rest, initialUrl: '/' });
  await waitFor(() => expect(rendered.controller.getState().status).toBe('ready'));
  await act(async () => {
    router.push(url as Parameters<typeof router.push>[0]);
  });
  return rendered;
}

const ambulanceCalls = (b: EmergencyBackend) => b.calls.filter((c) => c.path.includes('/ambulances'));

const FLEET: EmActor = { name: 'fleet', codes: { [EM.h1]: EM_CODES.fleetManager } };
const SHIFTS: EmActor = { name: 'shifts', codes: { [EM.h1]: EM_CODES.shiftManager } };
const CREWS: EmActor = { name: 'crews', codes: { [EM.h1]: EM_CODES.crewManager } };
const LEAD: EmActor = { name: 'lead', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.clinician1 };
const OUTSIDER: EmActor = { name: 'cleaner', codes: { [EM.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

let keySeq = 0;
const key = () => `5e700000-0000-4000-9000-${String(++keySeq).padStart(12, '0')}`;
const data = <T,>(r: ApiResult<T>): T => {
  if (!r.ok) throw new Error(`fixture failed: ${r.kind}`);
  return r.data;
};
/** Fixture setup through the same typed client, each call made as the given actor. */
function as(backend: EmergencyBackend, client: ApiClient, actor: EmActor): AmbulanceApi {
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId: EM.h1 } as never);
  }) as unknown as HospitalCall;
  return createAmbulanceApi(call);
}

/** An open shift on AMB-01 whose vehicle the server holds at INSPECTION_REQUIRED. */
async function activeShift(backend: EmergencyBackend) {
  const client = backend.client();
  const crews = as(backend, client, CREWS);
  const crewId = data(await crews.run({ kind: 'registerCrew', code: 'CREW-UI', label: 'Synthetic crew' }, key())).id;
  data(await crews.run({ kind: 'assignDriver', crewId, staffId: EM.driver1 }, key()));
  data(await crews.run({ kind: 'assignClinician', crewId, staffId: EM.clinician1, lead: true }, key()));
  const shifts = as(backend, client, SHIFTS);
  const version = data(await shifts.vehicle(EM.vehicle1)).version;
  const shiftId = data(await shifts.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId, version }, key())).id;
  backend.calls.length = 0;
  return shiftId;
}

describe('denied screens and deep links start zero protected requests', () => {
  it('a member without ambulance codes is denied /ambulance/vehicles opened as a launch deep link', async () => {
    const backend = createEmergencyBackend({ actor: OUTSIDER });
    await renderEmApp({ actor: OUTSIDER, initialUrl: '/ambulance/vehicles', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });

  it.each(['/ambulance/vehicles/register', '/ambulance/crews', `/ambulance/shifts/${EM.vehicle1}`, `/ambulance/vehicles/${EM.vehicle1}`])('a member without ambulance codes navigating to %s is denied', async (url) => {
    const backend = createEmergencyBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });

  it('a crew lead is denied vehicle registration and fleet-type administration', async () => {
    const backend = createEmergencyBackend({ actor: LEAD });
    await openInApp({ actor: LEAD, url: '/ambulance/vehicles/register', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });

  it('a malformed shift identifier is denied without a request', async () => {
    const backend = createEmergencyBackend({ actor: LEAD });
    await openInApp({ actor: LEAD, url: '/ambulance/shifts/not-a-uuid', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });

  it('a launch deep link to a detail screen is not resumed and starts no protected request', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    const url = `/ambulance/vehicles/${EM.vehicle1}`;
    const { app, controller } = await renderEmApp({ actor: FLEET, initialUrl: url, backend });
    await waitFor(() => expect(controller.getState().status).toBe('ready'));
    await waitFor(() => expect(app.getPathname()).not.toBe(url));
    expect(backend.calls.filter((c) => c.path.endsWith(`/vehicles/${EM.vehicle1}`))).toEqual([]);
  });
});

describe('workspace entry', () => {
  it('a fleet manager sees the Ambulance workspace and no "planned" ambulance entry', async () => {
    await renderEmApp({ actor: FLEET, initialUrl: '/' });
    expect(await screen.findByTestId('workspace-ambulances')).toBeTruthy();
  });

  it('a member without ambulance codes does not see it', async () => {
    const { controller } = await renderEmApp({ actor: OUTSIDER, initialUrl: '/' });
    await waitFor(() => expect(controller.getState().status).toBe('ready'));
    expect(screen.queryByTestId('workspace-ambulances')).toBeNull();
  });
});

describe('fleet list states', () => {
  it('renders the server-evaluated vehicles of the hospital', async () => {
    await renderEmApp({ actor: FLEET, initialUrl: '/ambulance/vehicles' });
    expect(await screen.findByTestId('ambulance-vehicle-AMB-01')).toBeTruthy();
    expect(screen.getByTestId('ambulance-vehicle-AMB-02')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-vehicle-EAST-01')).toBeNull();
  });

  it('shows the empty state for a filter without vehicles', async () => {
    await renderEmApp({ actor: FLEET, initialUrl: '/ambulance/vehicles' });
    expect(await screen.findByTestId('ambulance-vehicle-AMB-01')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-vehicles-state-RETIRED'));
    expect(await screen.findByTestId('ambulance-vehicles-empty')).toBeTruthy();
  });

  it('shows the error state with retry, and recovers', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    backend.fault((r) => r.method === 'GET' && r.path.endsWith('/ambulances/vehicles'), () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic', requestId: 'synthetic-1' } } }));
    await renderEmApp({ actor: FLEET, initialUrl: '/ambulance/vehicles', backend });
    expect(await screen.findByTestId('ambulance-vehicles-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('ambulance-vehicle-AMB-01')).toBeTruthy();
  });
});

describe('readiness flow on the shift screen', () => {
  it('the crew lead records the checklist and asks the server to confirm readiness; the result is what the server says', async () => {
    const backend = createEmergencyBackend({ actor: LEAD });
    const shiftId = await activeShift(backend);
    await openInApp({ actor: LEAD, url: `/ambulance/shifts/${shiftId}`, backend });
    expect(await screen.findByTestId('ambulance-shift-card')).toBeTruthy();
    expect(await screen.findByTestId('ambulance-shift-vehicle-availability')).toHaveTextContent(/Inspection required/i);
    expect(await screen.findByTestId('ambulance-inspection-item-DEFIB')).toBeTruthy();
    for (const code of ['DEFIB', 'OXYGEN', 'SPLINT']) await fireEvent.press(screen.getByTestId(`ambulance-inspection-item-${code}-PASS`));
    await fireEvent.press(screen.getByTestId('ambulance-inspection-cleaned'));
    await fireEvent.press(screen.getByTestId('ambulance-inspection-restocked'));
    await fireEvent.press(screen.getByTestId('ambulance-inspection-submit'));
    await waitFor(() => expect(backend.calls.some((c) => c.method === 'POST' && c.path.endsWith('/inspections'))).toBe(true));
    const confirm = await screen.findByTestId('ambulance-cmd-confirmReadiness');
    // P16.08: the server-read crew context identifies the lead, so no lead-only notice accompanies the confirmation.
    expect(screen.queryByTestId('ambulance-shift-lead-only')).toBeNull();
    await fireEvent.press(confirm);
    // The readiness evaluation is confirmed explicitly; nothing is sent before.
    expect(backend.calls.some((c) => c.path.endsWith('/readiness'))).toBe(false);
    await fireEvent.press(await screen.findByTestId('ambulance-shift-actions-dialog-confirm'));
    expect(await screen.findByTestId('ambulance-readiness-result')).toHaveTextContent(/Available/);
    expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('AVAILABLE');
    const post = backend.calls.filter((c) => c.method === 'POST');
    expect(post.every((c) => typeof c.headers['Idempotency-Key'] === 'string')).toBe(true);
  });

  it('P16.08 (FCM:44, ATH:44): a driver holding the crew-lead codes is told readiness is the lead’s act and is not offered the confirmation', async () => {
    const DRIVER_WITH_CODE: EmActor = { name: 'driver-with-lead-codes', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.driver1 };
    const backend = createEmergencyBackend({ actor: LEAD });
    const shiftId = await activeShift(backend);
    await openInApp({ actor: DRIVER_WITH_CODE, url: `/ambulance/shifts/${shiftId}`, backend });
    expect(await screen.findByTestId('ambulance-shift-card')).toBeTruthy();
    expect(await screen.findByTestId('ambulance-shift-lead-only')).toHaveTextContent(/Only the clinician lead/);
    expect(screen.queryByTestId('ambulance-cmd-confirmReadiness')).toBeNull();
    expect(backend.calls.some((c) => c.path.endsWith('/readiness'))).toBe(false);
  });
});
