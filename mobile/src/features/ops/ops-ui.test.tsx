/**
 * P16.06 / P16.06.01 rendered UI scenarios (M, I, K, E, O), end to end
 * through expo-router with the real root navigator, the real session
 * controller (including the INT-01 metadata load), the real `useHospitalApi`
 * wrapper and the REAL typed client.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Appointment / Cleaning backend
 * (src/test-utils/ops-backend.ts). Synthetic evidence only; not a real
 * backend, not a physical device.
 *
 * Screens that need a query parameter (perspective) are opened by in-app
 * navigation once the session is ready. A launch-time deep link with a query
 * string is never resumed (route-targets.ts, isResumablePath); that design
 * decision is asserted explicitly below.
 */
import { router } from 'expo-router';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createOpsBackend, OPS, OPS_CODES, type Actor, type OpsBackend } from '@/test-utils/ops-backend';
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
  '(app)/account': require('@/app/(app)/account').default,
  '(app)/workspace/[area]': require('@/app/(app)/workspace/[area]').default,
  '(app)/patient/index': require('@/app/(app)/patient/index').default,
  '(app)/appointments/index': require('@/app/(app)/appointments/index').default,
  '(app)/appointments/book': require('@/app/(app)/appointments/book').default,
  '(app)/appointments/mine': require('@/app/(app)/appointments/mine').default,
  '(app)/appointments/[appointmentId]': require('@/app/(app)/appointments/[appointmentId]').default,
  '(app)/cleaning/index': require('@/app/(app)/cleaning/index').default,
  '(app)/cleaning/tasks/index': require('@/app/(app)/cleaning/tasks/index').default,
  '(app)/cleaning/tasks/[taskId]': require('@/app/(app)/cleaning/tasks/[taskId]').default,
  '(app)/cleaning/checklists/index': require('@/app/(app)/cleaning/checklists/index').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Options = { actor: Actor; initialUrl: string; metadata?: 'ok' | 'none' | 'invalid'; backend?: OpsBackend };

async function renderOpsApp({ actor, initialUrl, metadata = 'ok', backend = createOpsBackend({ actor }) }: Options) {
  const identity = createMockIdentity({
    memberships: [{ hospitalId: OPS.h1, membershipId: OPS.m1 }],
    permissions: { [OPS.h1]: actor.codes[OPS.h1] ?? [] },
    overrides:
      metadata === 'none'
        ? {}
        : {
            getContextMetadata: async (hospitalId: string): Promise<ApiResult<HospitalContextMetadataResponse>> =>
              okResult({ hospital: { hospitalId, name: 'Synthetic General Hospital', timeZone: metadata === 'ok' ? 'Europe/Berlin' : 'Mars/Olympus' } }),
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

/** Starts at the home screen, waits for the ready session, then navigates in the app (query string kept). */
async function openInApp(options: Omit<Options, 'initialUrl'> & { url: string }) {
  const { url, ...rest } = options;
  const rendered = await renderOpsApp({ ...rest, initialUrl: '/' });
  await waitFor(() => expect(rendered.controller.getState().status).toBe('ready'));
  await act(async () => {
    router.push(url as Parameters<typeof router.push>[0]);
  });
  return rendered;
}

const cleaningCalls = (b: OpsBackend) => b.calls.filter((c) => c.path.includes('/cleaning'));
const appointmentCalls = (b: OpsBackend) => b.calls.filter((c) => c.path.includes('/appointments'));
const PATIENT: Actor = { name: 'patient', codes: { [OPS.h1]: OPS_CODES.patient }, patientId: OPS.patient1 };
const SUPERVISOR: Actor = { name: 'supervisor', codes: { [OPS.h1]: OPS_CODES.supervisor }, supervisorDepartments: [OPS.dept1], staffId: OPS.supervisorStaff };

describe('M. denied screens and deep links start zero protected requests', () => {
  it('a patient is denied /cleaning/checklists opened as a launch deep link', async () => {
    const backend = createOpsBackend({ actor: PATIENT });
    await renderOpsApp({ actor: PATIENT, initialUrl: '/cleaning/checklists', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(cleaningCalls(backend)).toEqual([]);
  });

  it.each(['/cleaning/tasks?perspective=supervisor', '/cleaning/checklists', `/cleaning/tasks/${OPS.loc1}?perspective=worker`])('a patient navigating to %s is denied', async (url) => {
    const backend = createOpsBackend({ actor: PATIENT });
    await openInApp({ actor: PATIENT, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(cleaningCalls(backend)).toEqual([]);
  });

  it('an unknown perspective in an appointment link is denied without a request', async () => {
    const backend = createOpsBackend({ actor: PATIENT });
    await openInApp({ actor: PATIENT, url: `/appointments/${OPS.patient1}?perspective=reception`, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(appointmentCalls(backend)).toEqual([]);
  });

  it.each(['/cleaning/tasks?perspective=supervisor', `/cleaning/tasks/${OPS.loc1}?perspective=worker`, `/appointments/${OPS.patient1}?perspective=reception`])(
    'a launch deep link with a query string (%s) is not resumed and starts no protected request',
    async (url) => {
      const backend = createOpsBackend({ actor: PATIENT });
      const { app, controller } = await renderOpsApp({ actor: PATIENT, initialUrl: url, backend });
      await waitFor(() => expect(controller.getState().status).toBe('ready'));
      await waitFor(() => expect(app.getPathname()).not.toBe(url.split('?')[0]));
      expect(screen.queryByTestId('cleaning-tasks')).toBeNull();
      expect(cleaningCalls(backend)).toEqual([]);
      expect(appointmentCalls(backend).filter((c) => c.path.includes(OPS.patient1))).toEqual([]);
    },
  );
});

describe('I. supervisor without a cleaning-worker record (SD-P16.06-02)', () => {
  it('chooses the only authorized department automatically and lists department tasks; no worker context is read', async () => {
    const backend = createOpsBackend({ actor: SUPERVISOR });
    await openInApp({ actor: SUPERVISOR, url: '/cleaning/tasks?perspective=supervisor', backend });
    expect(await screen.findByTestId('cleaning-tasks')).toBeTruthy();
    expect(backend.calls.some((c) => c.path.endsWith('/cleaning/supervisors/me/departments'))).toBe(true);
    expect(backend.calls.some((c) => c.path.endsWith('/cleaning/workers/me'))).toBe(false);
  });

  it('the checklist catalogue is not offered from supervisor context', async () => {
    await renderOpsApp({ actor: SUPERVISOR, initialUrl: '/cleaning' });
    expect(await screen.findByTestId('cleaning-link-supervisor')).toBeTruthy();
    expect(screen.queryByTestId('cleaning-link-checklists')).toBeNull();
  });
});

describe('K. priority action needs all three permissions (SD-P16.06-01)', () => {
  async function openTask(codes: readonly string[]) {
    const actor = { ...SUPERVISOR, codes: { [OPS.h1]: codes } };
    const backend = createOpsBackend({ actor: SUPERVISOR });
    backend.route({ method: 'POST', path: '/api/v1/hospitals/cleaning/requests/operational', query: new URLSearchParams(), headers: { 'X-Hospital-Id': OPS.h1, 'Idempotency-Key': 'fixture-1' }, body: { locationId: OPS.loc1, categoryId: OPS.catRoom } });
    backend.setActor(actor);
    const taskId = [...backend.state.tasks.keys()][0];
    await openInApp({ actor, url: `/cleaning/tasks/${taskId}?perspective=supervisor`, backend });
    expect(await screen.findByTestId('cleaning-task-card')).toBeTruthy();
  }

  it('offers priority with all three codes', async () => {
    await openTask(OPS_CODES.supervisor);
    expect(await screen.findByTestId('cleaning-priority')).toBeTruthy();
  });

  it('hides priority with two of three codes and says which code is missing', async () => {
    await openTask(OPS_CODES.supervisor.filter((c) => c !== 'workflow.task.priority.manage'));
    expect(await screen.findByTestId('cleaning-priority-unavailable')).toHaveTextContent(/workflow\.task\.priority\.manage/);
    expect(screen.queryByTestId('cleaning-priority')).toBeNull();
  });
});

describe('E. authoritative hospital time zone (MOB-OPS-04)', () => {
  it('booking waits for the hospital zone: without metadata it explains and requests no availability', async () => {
    const backend = createOpsBackend({ actor: PATIENT });
    await renderOpsApp({ actor: PATIENT, initialUrl: '/appointments/book', metadata: 'none', backend });
    expect(await screen.findByTestId('appointment-book-zone-unavailable')).toBeTruthy();
    expect(appointmentCalls(backend)).toEqual([]);
  });

  it('an invalid published zone is refused and never replaced by the device zone', async () => {
    await renderOpsApp({ actor: PATIENT, initialUrl: '/appointments/book', metadata: 'invalid' });
    expect(await screen.findByTestId('appointment-book-zone-unavailable')).toBeTruthy();
  });

  it('with the authoritative zone the booking form loads the authorized departments and states the zone', async () => {
    await renderOpsApp({ actor: PATIENT, initialUrl: '/appointments/book' });
    expect(await screen.findByTestId('appointment-booking-self')).toBeTruthy();
    expect(await screen.findByTestId('appointment-booking-zone')).toHaveTextContent(/Europe\/Berlin/);
    expect(screen.getByTestId('workspace-header-hospital')).toHaveTextContent(/Synthetic General Hospital/);
  });
});

describe('O. existing workspaces keep working next to the new ones', () => {
  it('a patient with appointment codes keeps the patient home and gets a navigable Appointments entry', async () => {
    const actor: Actor = { ...PATIENT, codes: { [OPS.h1]: ['patient.contact.manage.self', 'encounter.history.read.self', 'workflow.request.read.self', 'workflow.request.create', ...OPS_CODES.patient] } };
    await renderOpsApp({ actor, initialUrl: '/' });
    expect(await screen.findByTestId('workspace-patient')).toBeTruthy();
    expect(screen.getByTestId('workspace-appointments')).toBeTruthy();
    expect(screen.getByTestId('workspace-cleaning')).toBeTruthy();
  });
});
