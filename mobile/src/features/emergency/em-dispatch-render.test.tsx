/**
 * P16.07-E rendered flows of the Emergency Dispatch screens that the
 * P16.07-C UI suite left unrendered: workspace home, the available-ambulance
 * snapshot, assignment from the snapshot, linking an existing mission,
 * incident locations (source-attributed text, no map) and the minimized
 * history.
 *
 * End to end through expo-router with the real root navigator, the real
 * session controller, the real `useHospitalApi` wrapper, the REAL typed
 * client and the real screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts). Fixtures are set up through the same
 * typed client (emergency-dispatch-flow.ts, emergency-mission-flow.ts).
 * Synthetic identifiers and coordinates only.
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
import { createEmergencyBackend, EM, type EmActor, type EmergencyBackend } from '@/test-utils/emergency-backend';
import { DISPATCH_ACTORS, registerCase } from '@/test-utils/emergency-dispatch-flow';
import { driveMission, readyMissionShift } from '@/test-utils/emergency-mission-flow';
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
  '(app)/dispatch/index': require('@/app/(app)/dispatch/index').default,
  '(app)/dispatch/ambulances': require('@/app/(app)/dispatch/ambulances').default,
  '(app)/dispatch/cases/index': require('@/app/(app)/dispatch/cases/index').default,
  '(app)/dispatch/cases/register': require('@/app/(app)/dispatch/cases/register').default,
  '(app)/dispatch/cases/[caseId]/index': require('@/app/(app)/dispatch/cases/[caseId]/index').default,
  '(app)/dispatch/cases/[caseId]/locations': require('@/app/(app)/dispatch/cases/[caseId]/locations').default,
  '(app)/dispatch/cases/[caseId]/history': require('@/app/(app)/dispatch/cases/[caseId]/history').default,
  '(app)/dispatch/cases/[caseId]/missions/[missionId]/index': require('@/app/(app)/dispatch/cases/[caseId]/missions/[missionId]/index').default,
  '(app)/dispatch/cases/[caseId]/missions/[missionId]/sharing': require('@/app/(app)/dispatch/cases/[caseId]/missions/[missionId]/sharing').default,
  '(app)/dispatch/cases/[caseId]/missions/[missionId]/messages': require('@/app/(app)/dispatch/cases/[caseId]/missions/[missionId]/messages').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { dispatcher: DISPATCHER, supervisor: SUPERVISOR } = DISPATCH_ACTORS;

async function openInApp({ actor, url, backend }: { actor: EmActor; url: string; backend: EmergencyBackend }) {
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
  const app = await renderRouter({ _layout: Root, ...routes }, { initialUrl: '/' });
  await act(async () => {
    await Promise.resolve();
  });
  await waitFor(() => expect(controller.getState().status).toBe('ready'));
  backend.calls.length = 0;
  await act(async () => {
    router.push(url as Parameters<typeof router.push>[0]);
  });
  return { app, controller };
}

const posts = (b: EmergencyBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.includes('/emergency-dispatch') && c.path.endsWith(suffix));
const checked = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.checked === true;

async function choose(selectTestID: string, value: string) {
  await fireEvent.press(await screen.findByTestId(selectTestID));
  await fireEvent.press(await screen.findByTestId(`${selectTestID}-options-${value}`));
}

async function openCase(backend: EmergencyBackend, reference: string, actor: EmActor = DISPATCHER) {
  await openInApp({ actor, url: '/dispatch/cases', backend });
  await fireEvent.press(await screen.findByTestId(`dispatch-case-${reference}`));
  expect(await screen.findByTestId('dispatch-case-card')).toBeTruthy();
}

describe('dispatch home and the available-ambulance snapshot', () => {
  it('the dispatcher gets queue, registration and snapshot; the snapshot shows only server-eligible shifts and can be re-read', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    await openInApp({ actor: DISPATCHER, url: '/dispatch', backend });
    expect(await screen.findByTestId('dispatch-perspectives')).toBeTruthy();
    expect(screen.getByTestId('dispatch-link-cases')).toBeTruthy();
    expect(screen.getByTestId('dispatch-link-register')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('dispatch-link-ambulances'));
    // No shift was activated: nothing is offered (vehicle existence is not readiness).
    expect(await screen.findByTestId('dispatch-ambulances-empty')).toBeTruthy();
    backend.setActor({ name: 'fixture', codes: {} });
    await readyMissionShift(backend);
    backend.setActor(DISPATCHER);
    await fireEvent.press(screen.getByTestId('dispatch-ambulances-reread'));
    expect(await screen.findByTestId('dispatch-ambulances-AMB-01')).toBeTruthy();
    expect(screen.queryByTestId('dispatch-ambulances-AMB-02')).toBeNull();
  });

  it('the closing supervisor gets the queue only (no registration, no snapshot)', async () => {
    const backend = createEmergencyBackend({ actor: SUPERVISOR });
    await openInApp({ actor: SUPERVISOR, url: '/dispatch', backend });
    expect(await screen.findByTestId('dispatch-link-cases')).toBeTruthy();
    expect(screen.queryByTestId('dispatch-link-register')).toBeNull();
    expect(screen.queryByTestId('dispatch-link-ambulances')).toBeNull();
  });
});

describe('assignment from the snapshot and linking an existing mission', () => {
  it('assigns a mission to the shift picked from the snapshot, after confirmation; the linked mission is listed', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const caseId = await registerCase(backend, 'CASE-ASG');
    await openCase(backend, 'CASE-ASG');
    expect(await screen.findByTestId('dispatch-linked-none')).toBeTruthy();
    await choose('dispatch-assign-shift', shiftId);
    await fireEvent.changeText(screen.getByTestId('dispatch-assign-reference'), 'ems-r1');
    await fireEvent.press(await screen.findByTestId('dispatch-assign-submit'));
    expect(posts(backend, '/missions')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('dispatch-assign-actions-dialog-confirm'));
    await waitFor(() => expect([...backend.state.links.values()].some((l) => l.caseId === caseId)).toBe(true));
    const missionId = [...backend.state.links.values()].find((l) => l.caseId === caseId)!.missionId;
    expect(backend.state.missions.get(missionId)).toMatchObject({ reference: 'EMS-R1', origin: 'DISPATCH' });
    expect(await screen.findByTestId(`dispatch-linked-${missionId}`)).toBeTruthy();
  });

  it('links an existing standalone mission chosen by the dispatcher, after confirmation', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const missionId = await driveMission(backend, shiftId, 'ACCEPTED', { reference: 'MSN-LNK' });
    const caseId = await registerCase(backend, 'CASE-LNK');
    await openCase(backend, 'CASE-LNK');
    await choose('dispatch-link-mission', missionId);
    await fireEvent.press(await screen.findByTestId('dispatch-link-submit'));
    expect(backend.state.links.size).toBe(0);
    await fireEvent.press(await screen.findByTestId('dispatch-link-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.links.get(missionId)?.caseId).toBe(caseId));
    expect(await screen.findByTestId(`dispatch-linked-${missionId}`)).toBeTruthy();
    // Once linked, it is no longer offered for linking.
    await fireEvent.press(await screen.findByTestId('dispatch-link-mission'));
    expect(screen.queryByTestId(`dispatch-link-mission-options-${missionId}`)).toBeNull();
  });
});

describe('incident locations are attributed text, never a map', () => {
  it('no source is pre-selected; invalid input is refused locally; a reported location becomes a new revision', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const caseId = await registerCase(backend, 'CASE-LOC');
    await openCase(backend, 'CASE-LOC');
    await fireEvent.press(await screen.findByTestId('dispatch-case-link-locations'));
    expect(await screen.findByTestId('dispatch-location-form')).toBeTruthy();
    for (const s of ['UNKNOWN', 'REPORT', 'DISPATCH_VERIFICATION']) expect(checked(`dispatch-location-source-${s}`)).toBe(false);
    expect(screen.queryByTestId('dispatch-location-submit')).toBeNull();
    await fireEvent.press(screen.getByTestId('dispatch-location-source-REPORT'));
    await fireEvent.changeText(await screen.findByTestId('dispatch-location-latitude'), '91.5');
    await fireEvent.changeText(screen.getByTestId('dispatch-location-longitude'), '19.8');
    expect(await screen.findByTestId('dispatch-location-invalid')).toBeTruthy();
    expect(screen.queryByTestId('dispatch-location-submit')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('dispatch-location-latitude'), '41.3275');
    await fireEvent.changeText(screen.getByTestId('dispatch-location-accuracy'), '25');
    await fireEvent.changeText(screen.getByTestId('dispatch-location-description'), 'Synthetic test location');
    await fireEvent.press(await screen.findByTestId('dispatch-location-submit'));
    await waitFor(() => expect(posts(backend, '/locations')).toHaveLength(1));
    expect(posts(backend, '/locations')[0].body).toEqual({ version: 1, source: 'REPORT', latitude: 41.3275, longitude: 19.8, accuracyMeters: 25, description: 'Synthetic test location' });
    const revision = backend.state.cases.get(caseId)!.locations.at(-1)!;
    expect(await screen.findByTestId(`dispatch-location-${revision.revision}`)).toHaveTextContent(/41\.3275/);

    // UNKNOWN carries no coordinates at all.
    await fireEvent.press(await screen.findByTestId('dispatch-location-source-UNKNOWN'));
    expect(screen.queryByTestId('dispatch-location-latitude')).toBeNull();
    await fireEvent.press(await screen.findByTestId('dispatch-location-submit'));
    await waitFor(() => expect(posts(backend, '/locations')).toHaveLength(2));
    expect(posts(backend, '/locations')[1].body).toEqual({ version: 2, source: 'UNKNOWN' });
  });

  it('the minimized history lists the case events', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const caseId = await registerCase(backend, 'CASE-HIS');
    await openCase(backend, 'CASE-HIS');
    await fireEvent.press(await screen.findByTestId('dispatch-case-link-history'));
    const first = backend.state.cases.get(caseId)!.history[0];
    expect(await screen.findByTestId(`dispatch-event-${first.eventId}`)).toBeTruthy();
  });
});
