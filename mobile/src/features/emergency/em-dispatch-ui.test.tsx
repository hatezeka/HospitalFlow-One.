/**
 * P16.07-C rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real dispatch
 * screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts). Fixtures are set up through the same
 * typed client (src/test-utils/emergency-dispatch-flow.ts). Synthetic
 * identifiers and coordinates only.
 *
 * Case and mission screens are never resumed from a launch deep link; they
 * are opened by in-app navigation once the session is ready.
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
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend } from '@/test-utils/emergency-backend';
import { assignMission, caseVersion, dispatchApiAs, DISPATCH_ACTORS, linkMission, registerCase } from '@/test-utils/emergency-dispatch-flow';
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

const { dispatcher: DISPATCHER, supervisor: SUPERVISOR, doctor: DOCTOR, crewComms: CREW } = DISPATCH_ACTORS;
const OUTSIDER: EmActor = { name: 'cleaner-c', codes: { [EM.h1]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };
/** Every emergency.* code of the dispatcher, no ambulance code: the cross-domain screens are denied. */
const EMERGENCY_ONLY: EmActor = { name: 'emergency-only-ui', codes: { [EM.h1]: EM_CODES.dispatcher.filter((c) => c.startsWith('emergency.')) } };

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

const dispatchCalls = (b: EmergencyBackend) => b.calls.filter((c) => c.path.includes('/emergency-dispatch') || c.path.includes('/ambulances'));
const checked = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.checked === true;

describe('denied dispatch screens and deep links start zero protected requests', () => {
  const caseId = EM.vehicle1;
  it.each(['/dispatch', '/dispatch/cases', '/dispatch/cases/register', '/dispatch/ambulances', `/dispatch/cases/${caseId}`, `/dispatch/cases/${caseId}/history`, `/dispatch/cases/${caseId}/missions/${EM.vehicle2}/sharing`])(
    'a member without dispatch codes navigating to %s is denied',
    async (url) => {
      const backend = createEmergencyBackend({ actor: OUTSIDER });
      await openInApp({ actor: OUTSIDER, url, backend });
      expect(await screen.findByTestId('access-denied')).toBeTruthy();
      expect(dispatchCalls(backend)).toEqual([]);
    },
  );

  it.each([`/dispatch/cases/${caseId}/missions/${EM.vehicle2}`, `/dispatch/cases/${caseId}/missions/${EM.vehicle2}/messages`])('emergency codes without the ambulance domain are denied %s without a request', async (url) => {
    const backend = createEmergencyBackend({ actor: EMERGENCY_ONLY });
    await openInApp({ actor: EMERGENCY_ONLY, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(dispatchCalls(backend)).toEqual([]);
  });

  it.each(['/dispatch/cases/not-a-uuid', `/dispatch/cases/${caseId}/missions/not-a-uuid/sharing`])('a malformed identifier (%s) is denied without a request', async (url) => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    await openInApp({ actor: DISPATCHER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(dispatchCalls(backend)).toEqual([]);
  });

  it('the emergency doctor (no registration code) is denied registration but reads the case', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    await openInApp({ actor: DOCTOR, url: '/dispatch/cases/register', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(dispatchCalls(backend)).toEqual([]);
  });
});

describe('registration and the case queue', () => {
  it('the dispatcher registers a report with unknown identity and lands on the case', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    await openInApp({ actor: DISPATCHER, url: '/dispatch/cases/register', backend });
    expect(await screen.findByTestId('dispatch-register-identity')).toHaveTextContent(/unknown/);
    // No priority is pre-selected.
    for (const p of ['LOW', 'NORMAL', 'HIGH', 'URGENT']) expect(checked(`dispatch-register-priority-${p}`)).toBe(false);
    await fireEvent.changeText(screen.getByTestId('dispatch-register-reference'), 'case-ui1');
    await fireEvent.press(await screen.findByTestId('dispatch-register-submit'));
    expect(await screen.findByTestId('dispatch-case-card')).toHaveTextContent(/CASE-UI1/);
    const sent = backend.calls.find((c) => c.method === 'POST' && c.path.endsWith('/emergency-dispatch/cases'))!;
    expect(sent.body).toEqual({ reference: 'CASE-UI1', patientIdentity: 'UNKNOWN' });
    expect(screen.getByTestId('dispatch-case-card')).toHaveTextContent(/Reported/);
  });

  it('the queue lists open cases by default with status and operational priority as text', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const id = await registerCase(backend, 'CASE-UI2');
    ok(await dispatchApiAs(backend, DISPATCHER).run({ kind: 'coordinate', caseId: id, version: await caseVersion(backend, id), priority: 'URGENT', classifierStaffId: null }, flowKey()));
    await openInApp({ actor: DISPATCHER, url: '/dispatch/cases', backend });
    const row = await screen.findByTestId('dispatch-case-CASE-UI2');
    expect(row).toHaveTextContent(/Operational priority: Urgent/);
    expect(row).toHaveTextContent(/Coordinating/);
    expect(checked('dispatch-cases-state-OPEN')).toBe(true);
  });
});

describe('classification: a human attestation, never an autonomous suggestion', () => {
  it('the designated doctor chooses explicitly (nothing pre-selected), confirms, and the attestation is shown with its time', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const id = await registerCase(backend, 'CASE-UI3');
    ok(await dispatchApiAs(backend, DISPATCHER).run({ kind: 'coordinate', caseId: id, version: await caseVersion(backend, id), priority: 'HIGH', classifierStaffId: EM.edoctor }, flowKey()));
    await openInApp({ actor: DOCTOR, url: `/dispatch/cases/${id}`, backend });
    expect(await screen.findByTestId('dispatch-classification-no-suggestion')).toHaveTextContent(/suggests, computes and pre-selects no clinical value: no triage, no severity, no treatment/);
    expect(screen.getByTestId('dispatch-attestation-designated-only')).toBeTruthy();
    expect(checked('dispatch-attestation-UNKNOWN')).toBe(false);
    expect(checked('dispatch-attestation-HUMAN_ASSESSMENT_RECORDED')).toBe(false);
    // Nothing can be sent before an explicit choice.
    expect(screen.queryByTestId('dispatch-attestation-submit')).toBeNull();
    // The doctor reads no linked missions (no ambulance code): nothing is requested for them.
    expect(screen.getByTestId('dispatch-linked-no-permission')).toBeTruthy();
    expect(backend.calls.some((c) => c.path.endsWith('/missions'))).toBe(false);
    await fireEvent.press(screen.getByTestId('dispatch-attestation-HUMAN_ASSESSMENT_RECORDED'));
    await fireEvent.press(await screen.findByTestId('dispatch-attestation-submit'));
    expect(backend.calls.some((c) => c.path.endsWith('/classifications'))).toBe(false);
    await fireEvent.press(await screen.findByTestId('dispatch-attestation-actions-dialog-confirm'));
    expect(await screen.findByTestId('dispatch-classification-card')).toHaveTextContent(/Human assessment recorded/);
    expect(screen.getByTestId('dispatch-classification-author')).toHaveTextContent(/author is not published/);
    const sent = backend.calls.find((c) => c.path.endsWith('/classifications'))!;
    expect(sent.body).toEqual({ version: 2, attestation: 'HUMAN_ASSESSMENT_RECORDED' });
    // The form for the next revision again starts without a choice.
    await waitFor(() => expect(checked('dispatch-attestation-HUMAN_ASSESSMENT_RECORDED')).toBe(false));
  });

  it('without a designation the attestation is not offered', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const id = await registerCase(backend, 'CASE-UI4');
    await openInApp({ actor: DOCTOR, url: `/dispatch/cases/${id}`, backend });
    expect(await screen.findByTestId('dispatch-classification-no-designation')).toBeTruthy();
    expect(screen.queryByTestId('dispatch-attestation')).toBeNull();
  });
});

describe('mission monitoring: the ETA is an estimate, never a guarantee', () => {
  it('shows the crew estimate with source and uncertainty, the position as reported, and "not a guarantee"', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const missionId = await driveMission(backend, shiftId, 'TRANSPORTING');
    const caseId = await registerCase(backend, 'CASE-UI5');
    await linkMission(backend, caseId, missionId);
    const lead = missionApiAs(backend, MISSION_ACTORS.lead);
    const tr = ok(await lead.transport(missionId));
    ok(
      await lead.run(
        { kind: 'setEstimate', missionId, version: tr.version, destinationSelectionId: tr.destination!.destinationSelectionId, arrivalEstimate: new Date(backend.now() + 15 * 60_000).toISOString(), uncertaintySeconds: 300 },
        flowKey(),
      ),
    );
    await openInApp({ actor: DISPATCHER, url: `/dispatch/cases/${caseId}/missions/${missionId}`, backend });
    expect(await screen.findByTestId('dispatch-eta-current')).toHaveTextContent(/Crew estimate/);
    expect(screen.getByTestId('dispatch-eta-current')).toHaveTextContent(/± 5 min/);
    expect(screen.getByTestId('dispatch-eta-not-guarantee')).toHaveTextContent(/never a guarantee/);
    expect(screen.getByTestId('dispatch-arrival-rule')).toBeTruthy();
    expect(await screen.findByTestId('dispatch-position-card-missing')).toBeTruthy();
    expect(screen.getByTestId('dispatch-position-no-arrival')).toHaveTextContent(/never confirm arrival/);
    expect(screen.getByTestId('dispatch-mission-responsibilities-custody')).toHaveTextContent(/In ambulance custody/);
    // Monitoring reads only: no command was sent.
    expect(backend.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

describe('dispatch commands need confirmation; refusals are shown as returned', () => {
  it('cancellation after departure: confirmed, refused by the native lifecycle, shown, never resubmitted', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const caseId = await registerCase(backend, 'CASE-UI6');
    const missionId = await assignMission(backend, caseId, shiftId);
    const lead = missionApiAs(backend, MISSION_ACTORS.lead);
    ok(await lead.run({ kind: 'accept', missionId, version: ok(await lead.mission(missionId)).version }, flowKey()));
    ok(await lead.run({ kind: 'depart', missionId, version: ok(await lead.mission(missionId)).version }, flowKey()));
    await openInApp({ actor: DISPATCHER, url: `/dispatch/cases/${caseId}/missions/${missionId}`, backend });
    expect(await screen.findByTestId('dispatch-cancel-native')).toBeTruthy();
    expect(checked('dispatch-cancel-reason-DISPATCH_WITHDRAWN')).toBe(false);
    await fireEvent.press(screen.getByTestId('dispatch-cancel-reason-DISPATCH_WITHDRAWN'));
    await fireEvent.press(await screen.findByTestId('dispatch-mission-cmd-cancel'));
    const cancelPath = (c: { path: string; method: string }) => c.method === 'POST' && c.path.endsWith('/cancel');
    expect(backend.calls.some(cancelPath)).toBe(false);
    await fireEvent.press(await screen.findByTestId('dispatch-mission-actions-dialog-confirm'));
    await waitFor(() => expect(backend.calls.filter(cancelPath)).toHaveLength(1));
    // The refusal is shown as returned (the shared runner's conflict / failure feedback), with a refresh.
    await waitFor(() => expect(screen.queryByTestId('dispatch-mission-actions-conflict') ?? screen.queryByTestId('dispatch-mission-actions-failed')).toBeTruthy());
    expect(backend.calls.filter(cancelPath)).toHaveLength(1);
    expect(backend.state.missions.get(missionId)!.status).toBe('EN_ROUTE_TO_SCENE');
  });

  it('P16.08 (DSP:69): an open support request blocks the cancellation; the blocker and the unresolved list are shown, no cancel is offered', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const caseId = await registerCase(backend, 'CASE-UI6B');
    const missionId = await assignMission(backend, caseId, shiftId);
    const lead = missionApiAs(backend, MISSION_ACTORS.lead);
    ok(await lead.run({ kind: 'accept', missionId, version: ok(await lead.mission(missionId)).version }, flowKey()));
    ok(await lead.run({ kind: 'requestSupport', missionId, version: ok(await lead.mission(missionId)).version, support: 'AMBULANCE' }, flowKey()));
    await openInApp({ actor: DISPATCHER, url: `/dispatch/cases/${caseId}/missions/${missionId}`, backend });
    expect(await screen.findByTestId('dispatch-cancel-blocked-support')).toHaveTextContent(/open support requests: 1/);
    expect(screen.getByTestId('dispatch-cancel-unresolved')).toBeTruthy();
    expect(screen.queryByTestId('dispatch-mission-cmd-cancel')).toBeNull();
    expect(backend.calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(backend.state.missions.get(missionId)!.status).toBe('ACCEPTED');
  });

  it('closure is not offered while obligations remain; the supervisor sees them listed', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const caseId = await registerCase(backend, 'CASE-UI7');
    const missionId = await assignMission(backend, caseId, shiftId);
    await openInApp({ actor: SUPERVISOR, url: `/dispatch/cases/${caseId}`, backend });
    expect(await screen.findByTestId(`dispatch-closure-obligation-${missionId}`)).toHaveTextContent(/mission is open.*vehicle still allocated/);
    expect(screen.getByTestId('dispatch-closure-separate')).toHaveTextContent(/Transport completion is not case closure/);
    expect(screen.queryByTestId('dispatch-close-outcome')).toBeNull();
  });

  it('without obligations the supervisor chooses an outcome (none pre-selected) and confirms', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const caseId = await registerCase(backend, 'CASE-UI8');
    await openInApp({ actor: SUPERVISOR, url: `/dispatch/cases/${caseId}`, backend });
    expect(await screen.findByTestId('dispatch-close-outcome')).toBeTruthy();
    for (const o of ['COORDINATION_FINISHED', 'REFERRED_EXTERNALLY', 'REPORT_WITHDRAWN']) expect(checked(`dispatch-close-outcome-${o}`)).toBe(false);
    await fireEvent.press(screen.getByTestId('dispatch-close-outcome-REPORT_WITHDRAWN'));
    await fireEvent.press(await screen.findByTestId('dispatch-close-submit'));
    await fireEvent.press(await screen.findByTestId('dispatch-close-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.cases.get(caseId)!.status).toBe('CANCELLED'));
    expect(await screen.findByTestId('dispatch-case-card')).toHaveTextContent(/Withdrawn/);
  });
});

describe('sharing and messages', () => {
  it('the grant scope is shown; the offer is confirmed and reaches the receiving side', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const missionId = await driveMission(backend, shiftId, 'TRANSPORTING');
    const caseId = await registerCase(backend, 'CASE-UI9');
    await linkMission(backend, caseId, missionId);
    await openInApp({ actor: DISPATCHER, url: `/dispatch/cases/${caseId}/missions/${missionId}/sharing`, backend });
    expect(await screen.findByTestId('dispatch-grant-none')).toBeTruthy();
    expect(screen.getByTestId('dispatch-sharing-diversion')).toHaveTextContent(/Revoke the exact grant/);
    await fireEvent.press(await screen.findByTestId('dispatch-sharing-cmd-offer'));
    await fireEvent.press(await screen.findByTestId('dispatch-sharing-actions-dialog-confirm'));
    expect(await screen.findByTestId('dispatch-grant-card')).toHaveTextContent(/EMERGENCY_COORDINATION_V1 \(emergency coordination only\)/);
    expect(screen.getByTestId('dispatch-grant-card')).toHaveTextContent(/Offered/);
    expect(backend.sharing.offersFor(EM.receiving)).toHaveLength(1);
  });

  it('the crew acknowledges a dispatcher message on the CREW side', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const caseId = await registerCase(backend, 'CASE-UI10');
    const missionId = await assignMission(backend, caseId, shiftId);
    const d = dispatchApiAs(backend, DISPATCHER);
    const messageId = ok(await d.run({ kind: 'send', caseId, missionId, version: ok(await d.mission(caseId, missionId)).version, context: 'DISPATCH', message: 'CONTACT_REQUESTED' }, flowKey())).id;
    await openInApp({ actor: CREW, url: `/dispatch/cases/${caseId}/missions/${missionId}/messages`, backend });
    expect(await screen.findByTestId('dispatch-messages-acting')).toHaveTextContent(/Acting as: Crew/);
    expect(await screen.findByTestId(`dispatch-message-row-${messageId}`)).toHaveTextContent(/Contact requested/);
    expect(screen.getByTestId(`dispatch-message-row-${messageId}`)).toHaveTextContent(/Not acknowledged/);
    await fireEvent.press(await screen.findByTestId(`dispatch-message-ack-${messageId}-submit`));
    await waitFor(() => expect(backend.state.messages.get(messageId)!.acknowledgedAt).not.toBeNull());
    expect(await screen.findByText(/Acknowledged at/)).toBeTruthy();
    // No message kind is pre-selected for the reply.
    expect(checked('dispatch-send-kind-CONTACT_REQUESTED')).toBe(false);
  });
});
