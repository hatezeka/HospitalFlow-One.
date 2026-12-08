/**
 * P16.07-B rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real mission
 * screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts); the receiving acceptance is MOCK
 * backend state. Mission fixtures are set up through the same typed client
 * (src/test-utils/emergency-mission-flow.ts). Synthetic identifiers and
 * coordinates only; no device location is ever read.
 *
 * Mission detail screens are never resumed from a launch deep link; they are
 * opened by in-app navigation once the session is ready.
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend } from '@/test-utils/emergency-backend';
import { driveMission, flowKey, missionApiAs, MISSION_ACTORS, ok, readyMissionShift } from '@/test-utils/emergency-mission-flow';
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
  '(app)/ambulance/index': require('@/app/(app)/ambulance/index').default,
  '(app)/ambulance/missions/index': require('@/app/(app)/ambulance/missions/index').default,
  '(app)/ambulance/missions/create': require('@/app/(app)/ambulance/missions/create').default,
  '(app)/ambulance/missions/[missionId]/index': require('@/app/(app)/ambulance/missions/[missionId]/index').default,
  '(app)/ambulance/missions/[missionId]/location': require('@/app/(app)/ambulance/missions/[missionId]/location').default,
  '(app)/ambulance/missions/[missionId]/transport': require('@/app/(app)/ambulance/missions/[missionId]/transport').default,
  '(app)/ambulance/missions/[missionId]/patient': require('@/app/(app)/ambulance/missions/[missionId]/patient').default,
  '(app)/ambulance/missions/[missionId]/handover': require('@/app/(app)/ambulance/missions/[missionId]/handover').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { lead: LEAD, driver: DRIVER, dispatcher: DISPATCHER } = MISSION_ACTORS;
const OUTSIDER: EmActor = { name: 'cleaner', codes: { [EM.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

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

const ambulanceCalls = (b: EmergencyBackend) => b.calls.filter((c) => c.path.includes('/ambulances'));

/** A backend with a ready shift (AMB-01, DRV-01 + CLN-01 lead) and a mission driven up to `until`. */
async function missionAt(until: Parameters<typeof driveMission>[2]) {
  const backend = createEmergencyBackend({ actor: DISPATCHER });
  const { shiftId } = await readyMissionShift(backend);
  const missionId = await driveMission(backend, shiftId, until);
  return { backend, missionId };
}

describe('denied mission screens and deep links start zero protected requests', () => {
  it.each(['/ambulance/missions', '/ambulance/missions/create', `/ambulance/missions/${EM.vehicle1}`, `/ambulance/missions/${EM.vehicle1}/handover`])('a member without ambulance codes navigating to %s is denied', async (url) => {
    const backend = createEmergencyBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });

  it.each([`/ambulance/missions/${EM.vehicle1}/handover`, `/ambulance/missions/${EM.vehicle1}/patient`, '/ambulance/missions/create'])('a driver is denied %s (clinical, handover and dispatch screens) without a request', async (url) => {
    const backend = createEmergencyBackend({ actor: DRIVER });
    await openInApp({ actor: DRIVER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });

  it('a malformed mission identifier is denied without a request', async () => {
    const backend = createEmergencyBackend({ actor: LEAD });
    await openInApp({ actor: LEAD, url: '/ambulance/missions/not-a-uuid/transport', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(ambulanceCalls(backend)).toEqual([]);
  });
});

describe('mission detail: crew-lead acceptance and distinct responsibilities', () => {
  it('the lead accepts only after the confirmation; the responsibilities are listed as separate facts', async () => {
    const { backend, missionId } = await missionAt('ASSIGNED');
    await openInApp({ actor: LEAD, url: `/ambulance/missions/${missionId}`, backend });
    expect(await screen.findByTestId('ambulance-mission-card')).toBeTruthy();
    expect(await screen.findByTestId('mission-responsibilities-custody')).toHaveTextContent(/No patient/);
    expect(screen.getByTestId('mission-responsibilities-custody')).toHaveTextContent(/Not transferred/);
    expect(screen.getByTestId('mission-responsibilities-boundaries')).toHaveTextContent(/A position never confirms arrival\. Arrival is not the handover\. Pickup is custody, not clinical transfer\./);
    await fireEvent.press(await screen.findByTestId('ambulance-mission-cmd-accept'));
    expect(backend.calls.some((c) => c.path.endsWith('/accept'))).toBe(false);
    await fireEvent.press(await screen.findByTestId('ambulance-mission-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.missions.get(missionId)!.status).toBe('ACCEPTED'));
    const accept = backend.calls.find((c) => c.path.endsWith('/accept'))!;
    expect(accept.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(accept.body).toEqual({ version: 1 });
  });

  it('the driver is not offered acceptance and is told it is the lead\'s act', async () => {
    const { backend, missionId } = await missionAt('ASSIGNED');
    await openInApp({ actor: DRIVER, url: `/ambulance/missions/${missionId}`, backend });
    expect(await screen.findByTestId('ambulance-mission-lead-only')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-mission-cmd-accept')).toBeNull();
    expect(backend.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('a submitted handover does not offer completion before the receiving acceptance', async () => {
    const { backend, missionId } = await missionAt('HANDOVER_PENDING');
    await openInApp({ actor: LEAD, url: `/ambulance/missions/${missionId}`, backend });
    expect(await screen.findByTestId('ambulance-mission-completion-blocked')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-mission-cmd-complete')).toBeNull();
    expect(screen.getByTestId('mission-responsibilities-custody')).toHaveTextContent(/In ambulance custody/);
  });
});

describe('P16.08 — lead-only crew acts and the support blocker on screen (ATH:28–41, FCM:50, DSP:69)', () => {
  /** CLN-02 as a NON-lead clinician of the same crew, with every crew code. */
  const MEMBER: EmActor = { name: 'ui-non-lead-clinician', codes: { [EM.h1]: EM_CODES.missionCrew }, staffId: EM.clinician2 };
  async function memberMissionAt(until: Parameters<typeof driveMission>[2]) {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend, { clinicianId: EM.clinician2 });
    return { backend, missionId: await driveMission(backend, shiftId, until) };
  }

  it('a non-lead clinician is told that the destination and pre-arrival are the lead’s acts; nothing is sent', async () => {
    const { backend, missionId } = await memberMissionAt('PICKED_UP');
    await openInApp({ actor: MEMBER, url: `/ambulance/missions/${missionId}/transport`, backend });
    expect(await screen.findByTestId('ambulance-destination-lead-only')).toHaveTextContent(/acts of the crew lead/);
    expect(backend.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('a non-lead clinician is told that the handover is the lead’s act; prepare is not offered', async () => {
    const { backend, missionId } = await memberMissionAt('AT_HOSPITAL');
    await openInApp({ actor: MEMBER, url: `/ambulance/missions/${missionId}/handover`, backend });
    expect(await screen.findByTestId('ambulance-handover-lead-only')).toHaveTextContent(/acts of the crew lead/);
    expect(screen.queryByTestId('ambulance-handover-no-actions')).toBeNull();
    expect(backend.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('an open support request blocks the dispatcher’s cancellation: the blocker and the unresolved list are shown, no cancel is offered', async () => {
    const { backend, missionId } = await missionAt('ACCEPTED');
    const lead = missionApiAs(backend, LEAD);
    ok(await lead.run({ kind: 'requestSupport', missionId, version: ok(await lead.mission(missionId)).version, support: 'AMBULANCE' }, flowKey()));
    await openInApp({ actor: DISPATCHER, url: `/ambulance/missions/${missionId}`, backend });
    expect(await screen.findByTestId('mission-cancel-blocked-support')).toHaveTextContent(/support request is open/);
    expect(screen.getByTestId('mission-cancel-unresolved')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-mission-cmd-cancel')).toBeNull();
    expect(backend.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });
});

describe('location: missing and stale positions come from the backend', () => {
  it('shows "no position" for a mission without reports', async () => {
    const { backend, missionId } = await missionAt('EN_ROUTE_TO_SCENE');
    await openInApp({ actor: LEAD, url: `/ambulance/missions/${missionId}/location`, backend });
    expect(await screen.findByTestId('ambulance-position-card-missing')).toBeTruthy();
    expect(screen.getByTestId('ambulance-location-no-arrival')).toHaveTextContent(/never confirm arrival/);
  });

  it('shows a stale report as stale, with measurement and receipt times and accuracy (no map, no distance)', async () => {
    const { backend, missionId } = await missionAt('EN_ROUTE_TO_SCENE');
    const measuredAt = new Date(backend.now() - 5_000).toISOString();
    ok(await missionApiAs(backend, DRIVER).run({ kind: 'publishPosition', missionId, latitude: 10.5, longitude: 20.25, accuracyMeters: 12, measuredAt }, flowKey()));
    backend.advance(10 * 60_000);
    await openInApp({ actor: LEAD, url: `/ambulance/missions/${missionId}/location`, backend });
    expect(await screen.findByTestId('ambulance-position-card-stale')).toHaveTextContent(/10\.50000, 20\.25000/);
    expect(screen.getByTestId('ambulance-position-card-stale-hint')).toBeTruthy();
    expect(screen.getByTestId('ambulance-position-card-stale')).toHaveTextContent(/± 12 m/);
    // The trajectory window is sent exactly as the contract query (from / to / limit).
    await waitFor(() => expect(backend.calls.some((c) => c.path.endsWith('/trajectory'))).toBe(true));
    for (const c of backend.calls.filter((x) => x.path.endsWith('/trajectory'))) expect([...c.query.keys()].sort()).toEqual(['from', 'limit', 'to']);
    expect(backend.state.missions.get(missionId)!.status).toBe('EN_ROUTE_TO_SCENE');
  });
});

describe('transport: the ETA is an estimate, never a guarantee', () => {
  it('shows the estimate with its source and the explicit "not a guarantee"; it turns stale from the backend', async () => {
    const { backend, missionId } = await missionAt('TRANSPORTING');
    const api = missionApiAs(backend, LEAD);
    const tr = ok(await api.transport(missionId));
    ok(
      await api.run(
        { kind: 'setEstimate', missionId, version: tr.version, destinationSelectionId: tr.destination!.destinationSelectionId, arrivalEstimate: new Date(backend.now() + 15 * 60_000).toISOString(), uncertaintySeconds: 300 },
        flowKey(),
      ),
    );
    backend.advance(30 * 60_000);
    await openInApp({ actor: LEAD, url: `/ambulance/missions/${missionId}/transport`, backend });
    expect(await screen.findByTestId('ambulance-eta-stale')).toHaveTextContent(/Crew estimate/);
    expect(screen.getByTestId('ambulance-eta-stale')).toHaveTextContent(/± 5 min/);
    expect(screen.getByTestId('ambulance-eta-stale-hint')).toBeTruthy();
    expect(screen.getByTestId('ambulance-eta-not-guarantee')).toHaveTextContent(/never a guarantee/);
    expect(screen.getByTestId('ambulance-destination-arrival-rule')).toBeTruthy();
  });
});

describe('handover: a submission on a stale version is refused and never resubmitted', () => {
  it('the reviewed record was superseded: the conflict is shown and no submission is sent', async () => {
    const { backend, missionId } = await missionAt('AT_HOSPITAL');
    const api = missionApiAs(backend, LEAD);
    ok(await api.run({ kind: 'prepareHandover', missionId, version: ok(await api.mission(missionId)).version }, flowKey()));
    await openInApp({ actor: LEAD, url: `/ambulance/missions/${missionId}/handover`, backend });
    expect(await screen.findByTestId('ambulance-handover-card')).toHaveTextContent(/Prepared/);
    expect(screen.getByTestId('ambulance-handover-boundary')).toHaveTextContent(/does not transfer clinical responsibility/);
    const submit = await screen.findByTestId('ambulance-handover-submit');
    // Meanwhile the record is prepared again (another crew device): the reviewed one is superseded.
    ok(await api.run({ kind: 'prepareHandover', missionId, version: ok(await api.mission(missionId)).version }, flowKey()));
    await fireEvent.press(submit);
    await fireEvent.press(await screen.findByTestId('ambulance-handover-actions-dialog-confirm'));
    expect(await screen.findByTestId('ambulance-handover-actions-conflict')).toBeTruthy();
    const submitPath = OPERATIONS.submitAmbulanceTransportHandover.path.replace('{missionId}', missionId);
    expect(backend.calls.filter((c) => c.method === 'POST' && c.path === submitPath)).toEqual([]);
    expect(backend.state.missions.get(missionId)!.handover!.submittedAt).toBeNull();
    // Refreshing reads the current record; nothing was resubmitted automatically.
    await fireEvent.press(screen.getByTestId('ambulance-handover-actions-refresh'));
    expect(await screen.findByTestId('ambulance-handover-submit')).toBeTruthy();
    expect(backend.calls.filter((c) => c.method === 'POST' && c.path === submitPath)).toEqual([]);
  });
});
