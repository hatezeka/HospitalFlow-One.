/**
 * P16.07-E rendered flows of the Emergency Team screens that the P16.07-D UI
 * suite left largely unrendered: workspace home and queue, offer response,
 * alerts (receipt vs acknowledgement), the human arrival observation,
 * history and messages, team assignment and replacement, room reservation
 * (never availability, no implicit substitution), preparation evidence,
 * specialist requests, backend readiness and release, availability and
 * personnel, and the write-only configuration.
 *
 * End to end through expo-router with the real root navigator, the real
 * session controller, the real `useHospitalApi` wrapper, the REAL typed
 * client and the real screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts). Fixtures are set up through the same
 * typed client (src/test-utils/emergency-team-flow.ts). Synthetic
 * identifiers only; not a real backend, not a physical device.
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
import { ok } from '@/test-utils/emergency-mission-flow';
import { crewStep, declareAvailable, offeredIncoming, submitHandover, teamStep, TEAM_ACTORS } from '@/test-utils/emergency-team-flow';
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
  '(app)/emergency-team/index': require('@/app/(app)/emergency-team/index').default,
  '(app)/emergency-team/cases/index': require('@/app/(app)/emergency-team/cases/index').default,
  '(app)/emergency-team/handovers': require('@/app/(app)/emergency-team/handovers').default,
  '(app)/emergency-team/personnel': require('@/app/(app)/emergency-team/personnel').default,
  '(app)/emergency-team/configuration': require('@/app/(app)/emergency-team/configuration').default,
  '(app)/emergency-team/cases/[incomingId]/index': require('@/app/(app)/emergency-team/cases/[incomingId]/index').default,
  '(app)/emergency-team/cases/[incomingId]/alerts': require('@/app/(app)/emergency-team/cases/[incomingId]/alerts').default,
  '(app)/emergency-team/cases/[incomingId]/tracking': require('@/app/(app)/emergency-team/cases/[incomingId]/tracking').default,
  '(app)/emergency-team/cases/[incomingId]/history': require('@/app/(app)/emergency-team/cases/[incomingId]/history').default,
  '(app)/emergency-team/cases/[incomingId]/messages': require('@/app/(app)/emergency-team/cases/[incomingId]/messages').default,
  '(app)/emergency-team/cases/[incomingId]/team': require('@/app/(app)/emergency-team/cases/[incomingId]/team').default,
  '(app)/emergency-team/cases/[incomingId]/room': require('@/app/(app)/emergency-team/cases/[incomingId]/room').default,
  '(app)/emergency-team/cases/[incomingId]/preparations': require('@/app/(app)/emergency-team/cases/[incomingId]/preparations').default,
  '(app)/emergency-team/cases/[incomingId]/specialists': require('@/app/(app)/emergency-team/cases/[incomingId]/specialists').default,
  '(app)/emergency-team/cases/[incomingId]/handover': require('@/app/(app)/emergency-team/cases/[incomingId]/handover').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { doctor: DOCTOR, doctor2: DOCTOR2, nurse: NURSE, nurse2: NURSE2, coordinator: COORD, admin: ADMIN } = TEAM_ACTORS;
/**
 * The coordinator's resource read is the only published discovery of preparation ids (open question,
 * EMERGENCY_TEAM_LIFECYCLE.md); a nurse who also holds that code records the evidence assigned to them.
 */
const PREP_NURSE: EmActor = { name: 'coordinating-nurse', codes: { [EM.receiving]: [...new Set([...EM_CODES.teamCoordinator, ...EM_CODES.receivingNurse])] }, staffId: EM.rnurse };

async function openInApp({ actor, url, backend }: { actor: EmActor; url: string; backend: EmergencyBackend }) {
  backend.setActor(actor);
  const identity = createMockIdentity({
    memberships: [{ hospitalId: EM.receiving, membershipId: EM.m1 }],
    permissions: { [EM.receiving]: actor.codes[EM.receiving] ?? [] },
    overrides: {
      getContextMetadata: async (id: string): Promise<ApiResult<HospitalContextMetadataResponse>> => okResult({ hospital: { hospitalId: id, name: 'Synthetic Receiving Hospital', timeZone: 'Europe/Berlin' } }),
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

const teamPosts = (b: EmergencyBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.includes('/emergency-team') && c.path.endsWith(suffix));
const checked = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.checked === true;

async function choose(selectTestID: string, value: string) {
  await fireEvent.press(await screen.findByTestId(selectTestID));
  await fireEvent.press(await screen.findByTestId(`${selectTestID}-options-${value}`));
}

/** Opens a case screen from the queue (in-app navigation), then a linked screen. */
async function openCase(actor: EmActor, backend: EmergencyBackend, incomingId: string, link?: string) {
  await openInApp({ actor, url: '/emergency-team/cases', backend });
  await fireEvent.press(await screen.findByTestId(`team-case-${incomingId}`));
  expect(await screen.findByTestId('team-case-header')).toBeTruthy();
  if (link) await fireEvent.press(await screen.findByTestId(`team-case-link-${link}`));
}

/** An acknowledged incoming case with the given people available. */
async function acknowledged(available: readonly EmActor[] = [DOCTOR, NURSE, COORD]) {
  const backend = createEmergencyBackend({ actor: DOCTOR });
  const incoming = await offeredIncoming(backend, { acknowledge: true });
  await declareAvailable(backend, available);
  return { backend, ...incoming };
}

// ---------------------------------------------------------------- home and queue

describe('workspace home and incoming queue', () => {
  it('the doctor gets the queue and handovers; the links open the queue; an empty queue says so', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    await openInApp({ actor: DOCTOR, url: '/emergency-team', backend });
    expect(await screen.findByTestId('team-perspectives')).toBeTruthy();
    expect(screen.getByTestId('team-link-cases')).toBeTruthy();
    expect(screen.getByTestId('team-link-handovers')).toBeTruthy();
    expect(screen.getByTestId('team-link-personnel')).toBeTruthy();
    expect(screen.queryByTestId('team-link-configuration')).toBeNull();
    expect(screen.getByTestId('team-home-boundaries')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-link-cases'));
    expect(await screen.findByTestId('team-cases-empty')).toBeTruthy();
  });

  it('the unit administrator sees configuration only and is told there is no case access', async () => {
    const backend = createEmergencyBackend({ actor: ADMIN });
    await openInApp({ actor: ADMIN, url: '/emergency-team', backend });
    expect(await screen.findByTestId('team-link-configuration')).toBeTruthy();
    expect(screen.getByTestId('team-home-no-cases')).toBeTruthy();
    expect(screen.queryByTestId('team-link-cases')).toBeNull();
  });

  it('an offered case is acknowledged in one press; the decline needs a confirmation and its rule is shown', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId } = await offeredIncoming(backend);
    await openCase(DOCTOR, backend, incomingId);
    expect(screen.getByTestId('team-case-decline-rule')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-case-cmd-acknowledge'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.acknowledgedAt).not.toBeNull());
    await waitFor(() => expect(screen.queryByTestId('team-case-cmd-acknowledge')).toBeNull());
    // Once acknowledged, only the (confirmed) decline remains.
    await fireEvent.press(await screen.findByTestId('team-case-cmd-decline'));
    expect(teamPosts(backend, '/offer-response').length + teamPosts(backend, '/response').length).toBe(1);
    expect(await screen.findByTestId('team-case-actions-dialog')).toBeTruthy();
  });

  it('declining an offer is sent only after confirmation', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId } = await offeredIncoming(backend);
    await openCase(DOCTOR, backend, incomingId);
    await fireEvent.press(screen.getByTestId('team-case-cmd-decline'));
    expect(backend.state.incoming.get(incomingId)!.declinedAt).toBeNull();
    const before = backend.calls.filter((c) => c.method === 'POST').length;
    await fireEvent.press(await screen.findByTestId('team-case-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.declinedAt).not.toBeNull());
    expect(backend.calls.filter((c) => c.method === 'POST').length).toBe(before + 1);
  });
});

// ---------------------------------------------------------------- alerts, arrival, history, messages

describe('alerts, arrival observation, history and messages', () => {
  it('an alert is first received (system), then acknowledged by a person; the two are separate acts', async () => {
    const { backend, incomingId, missionId, destinationId } = await acknowledged();
    await crewStep(backend, missionId, (v) => ({ kind: 'prearrival', missionId, version: v, destinationSelectionId: destinationId, declaration: 'PRE_ARRIVAL' }));
    await openCase(NURSE, backend, incomingId, 'alerts');
    const reportId = [...backend.state.prearrivals.values()][0].reportId;
    expect(await screen.findByTestId(`team-alert-cmd-receive-${reportId}`)).toBeTruthy();
    expect(screen.queryByTestId(`team-alert-cmd-acknowledge-${reportId}`)).toBeNull();
    expect(screen.getByTestId('team-alerts-rule')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`team-alert-cmd-receive-${reportId}`));
    expect(await screen.findByTestId(`team-alert-cmd-acknowledge-${reportId}`)).toBeTruthy();
    const alert = () => backend.state.incoming.get(incomingId)!.alerts.get(reportId)!;
    expect(alert().receivedAt).not.toBeNull();
    expect(alert().acknowledgedAt).toBeNull();
    await fireEvent.press(screen.getByTestId(`team-alert-cmd-acknowledge-${reportId}`));
    await waitFor(() => expect(alert().acknowledgedAt).not.toBeNull());
    await waitFor(() => expect(screen.queryByTestId(`team-alert-cmd-acknowledge-${reportId}`)).toBeNull());
  });

  it('without a pre-arrival report the alerts screen shows its empty state', async () => {
    const { backend, incomingId } = await acknowledged();
    await openCase(NURSE, backend, incomingId, 'alerts');
    expect(await screen.findByTestId('team-alerts-empty')).toBeTruthy();
  });

  it('the arrival observation has nothing pre-selected; a discrepancy is recorded after confirmation and is not acceptance', async () => {
    const { backend, incomingId, missionId } = await acknowledged();
    await openCase(NURSE, backend, incomingId, 'tracking');
    expect(await screen.findByTestId('team-arrival-latest')).toHaveTextContent(/No observation/i);
    expect(checked('team-arrival-choice-OBSERVED')).toBe(false);
    expect(checked('team-arrival-choice-DISCREPANCY')).toBe(false);
    expect(screen.queryByTestId('team-arrival-cmd')).toBeNull();
    expect(screen.getByTestId('team-tracking-no-arrival')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-arrival-choice-DISCREPANCY'));
    await fireEvent.press(await screen.findByTestId('team-arrival-cmd'));
    expect(teamPosts(backend, '/arrival')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('team-arrival-actions-dialog-confirm'));
    await waitFor(() => expect(screen.getByTestId('team-arrival-latest')).toHaveTextContent(/discrepancy/i));
    expect(backend.state.missions.get(missionId)!.custody).toBe('IN_AMBULANCE_CUSTODY');
  });

  it('the history lists the recorded events of the case', async () => {
    const { backend, incomingId } = await acknowledged();
    await openCase(DOCTOR, backend, incomingId, 'history');
    const first = backend.state.incoming.get(incomingId)!.history[0];
    expect(await screen.findByTestId(`team-history-${first.eventId}`)).toBeTruthy();
  });

  it('messages: a structured message is sent to the crew, and a crew message addressed to the receiving side is acknowledged once', async () => {
    const { backend, incomingId } = await acknowledged();
    const crewMessage = backend.receivingInbox.fromCrew(incomingId, 'STATUS_REQUESTED');
    await openCase(DOCTOR, backend, incomingId, 'messages');
    expect(await screen.findByTestId(`team-message-${crewMessage}`)).toBeTruthy();
    expect(screen.getByTestId('team-message-scope')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId(`team-message-ack-${crewMessage}`));
    await waitFor(() => expect(backend.state.messages.get(crewMessage)!.acknowledgedAt).not.toBeNull());
    await waitFor(() => expect(screen.queryByTestId(`team-message-ack-${crewMessage}`)).toBeNull());
    await fireEvent.press(screen.getByTestId('team-message-kind-COORDINATION_UPDATE'));
    await fireEvent.press(await screen.findByTestId('team-message-send'));
    await waitFor(() => expect([...backend.state.messages.values()].some((m) => m.origin === 'RECEIVING' && m.kind === 'COORDINATION_UPDATE')).toBe(true));
    const sent = [...backend.state.messages.values()].find((m) => m.origin === 'RECEIVING')!;
    expect(sent.audience).toBe('CREW');
    expect(await screen.findByTestId(`team-message-${sent.messageId}`)).toBeTruthy();
  });
});

// ---------------------------------------------------------------- team, room, preparations, specialists

describe('team assignment, acknowledgement and explicit replacement', () => {
  it('the coordinator assigns a team; members acknowledge individually; a replacement needs a confirmation', async () => {
    const { backend, incomingId } = await acknowledged([DOCTOR, NURSE, COORD, DOCTOR2, NURSE2]);
    await openCase(COORD, backend, incomingId, 'team');
    expect(await screen.findByTestId('team-assignment-none')).toBeTruthy();
    expect(screen.getByTestId('team-assignment-eligibility')).toBeTruthy();
    expect(screen.queryByTestId('team-assignment-cmd-assign')).toBeNull();
    await choose('team-assignment-team', EM.teamA);
    await fireEvent.press(await screen.findByTestId('team-assignment-cmd-assign'));
    expect(await screen.findByTestId('team-members')).toBeTruthy();
    const first = backend.state.incoming.get(incomingId)!.assignments[0];
    expect(first.teamId).toBe(EM.teamA);
    expect(await screen.findByTestId(`team-assignment-${first.assignmentId}`)).toBeTruthy();

    // The coordinator is a member of TEAM-A: the individual acknowledgement is offered to them.
    await fireEvent.press(await screen.findByTestId('team-assignment-cmd-acknowledge'));
    await waitFor(() => expect(teamPosts(backend, '/team-acknowledgements')).toHaveLength(1));
    // The individual acknowledgement is shown on the member row the server returns.
    await waitFor(() => expect(screen.getByTestId('team-members-list')).toHaveTextContent(/Acknowledged/));

    await choose('team-assignment-team', EM.teamB);
    await fireEvent.press(await screen.findByTestId('team-assignment-cmd-assign'));
    expect(backend.state.incoming.get(incomingId)!.assignments).toHaveLength(1);
    await fireEvent.press(await screen.findByTestId('team-assignment-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.assignments).toHaveLength(2));
    expect(backend.state.incoming.get(incomingId)!.assignments[0].releasedAt).not.toBeNull();
  });
});

describe('room reservation is not availability and never substituted implicitly', () => {
  it('occupied rooms are named, never offered; reserving and replacing are confirmed; the room stays unoccupied', async () => {
    const { backend, incomingId } = await acknowledged();
    await openCase(COORD, backend, incomingId, 'room');
    expect(await screen.findByTestId('team-room-not-occupancy')).toBeTruthy();
    expect(await screen.findByTestId(`team-room-unavailable-${EM.roomOccupied}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-room-room'));
    expect(screen.queryByTestId(`team-room-room-options-${EM.roomOccupied}`)).toBeNull();
    await fireEvent.press(await screen.findByTestId(`team-room-room-options-${EM.room1}`));
    await fireEvent.press(await screen.findByTestId('team-room-cmd'));
    expect(teamPosts(backend, '/room')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('team-room-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.reservations).toHaveLength(1));
    const first = backend.state.incoming.get(incomingId)!.reservations[0];
    expect(await screen.findByTestId(`team-reservation-${first.reservationId}`)).toBeTruthy();
    // Reservation ≠ occupancy or availability.
    expect(backend.state.rooms.get(EM.room1)!.occupied).toBe(false);

    // The reserved room is now listed as unavailable; a different room REPLACES it explicitly.
    expect(await screen.findByTestId(`team-room-unavailable-${EM.room1}`)).toBeTruthy();
    await choose('team-room-room', EM.room2);
    await fireEvent.press(await screen.findByTestId('team-room-cmd'));
    expect(backend.state.incoming.get(incomingId)!.reservations).toHaveLength(1);
    await fireEvent.press(await screen.findByTestId('team-room-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.reservations).toHaveLength(2));
    const [old, current] = backend.state.incoming.get(incomingId)!.reservations;
    expect(old.releasedAt).not.toBeNull();
    expect(current).toMatchObject({ roomId: EM.room2, releasedAt: null });
  });

  it('a nurse without the reservation code is offered no room command', async () => {
    const { backend, incomingId } = await acknowledged();
    await openCase(NURSE, backend, incomingId, 'room');
    expect(await screen.findByTestId('team-room-no-commands')).toBeTruthy();
    expect(screen.queryByTestId('team-room-room')).toBeNull();
  });
});

describe('preparation evidence is a human statement', () => {
  it('without a current reservation the room evidence is refused and shown as a conflict, never resubmitted', async () => {
    const { backend, incomingId } = await acknowledged();
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })));
    await openCase(PREP_NURSE, backend, incomingId, 'preparations');
    await choose('team-prep-staff-ROOM-READY', EM.rnurse);
    await fireEvent.press(await screen.findByTestId('team-prep-cmd-assign-ROOM-READY'));
    await fireEvent.press(await screen.findByTestId('team-prep-result-ROOM-READY-PASS'));
    await fireEvent.press(await screen.findByTestId('team-prep-cmd-record-ROOM-READY'));
    await fireEvent.press(await screen.findByTestId('team-prep-actions-ROOM-READY-dialog-confirm'));
    expect(await screen.findByTestId('team-prep-actions-ROOM-READY-conflict')).toBeTruthy();
    expect(teamPosts(backend, '/evidence')).toHaveLength(1);
    expect(backend.state.incoming.get(incomingId)!.preparations[0].result).toBeNull();
    await fireEvent.press(screen.getByTestId('team-prep-actions-ROOM-READY-refresh'));
    expect(await screen.findByTestId('team-prep-result-ROOM-READY')).toBeTruthy();
    expect(teamPosts(backend, '/evidence')).toHaveLength(1);
  });

  it('a mandatory preparation is assigned to a team member, who records the result; no result is pre-selected', async () => {
    const { backend, incomingId } = await acknowledged();
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })));
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room1, replacing: null })));
    await openCase(PREP_NURSE, backend, incomingId, 'preparations');
    expect(await screen.findByTestId('team-prep-rule')).toBeTruthy();
    expect(await screen.findByTestId('team-prep-row-ROOM-READY')).toHaveTextContent(/Mandatory/i);
    expect(screen.getByTestId('team-prep-row-WARMER')).toHaveTextContent(/Optional/i);
    await choose('team-prep-staff-ROOM-READY', EM.rnurse);
    await fireEvent.press(await screen.findByTestId('team-prep-cmd-assign-ROOM-READY'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.preparations).toHaveLength(1));
    expect(await screen.findByTestId('team-prep-result-ROOM-READY')).toBeTruthy();
    for (const r of ['PASS', 'FAILED', 'UNAVAILABLE']) expect(checked(`team-prep-result-ROOM-READY-${r}`)).toBe(false);
    expect(screen.queryByTestId('team-prep-cmd-record-ROOM-READY')).toBeNull();
    await fireEvent.press(screen.getByTestId('team-prep-result-ROOM-READY-UNAVAILABLE'));
    await fireEvent.press(await screen.findByTestId('team-prep-cmd-record-ROOM-READY'));
    await fireEvent.press(await screen.findByTestId('team-prep-actions-ROOM-READY-dialog-confirm'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.preparations[0].result).toBe('UNAVAILABLE'));
    await waitFor(() => expect(screen.getByTestId('team-prep-row-ROOM-READY')).toHaveTextContent(/Unavailable/i));
    // Readiness is evaluated by the backend only: an unavailable mandatory preparation is not ready.
    expect(backend.state.incoming.get(incomingId)!.ready).toBe(false);
  });
});

describe('specialist requests', () => {
  it('requests a specialization, assigns a specialist by identifier and cancels after confirmation', async () => {
    const { backend, incomingId } = await acknowledged();
    await openCase(COORD, backend, incomingId, 'specialists');
    expect(await screen.findByTestId('team-specialist-requests-empty')).toBeTruthy();
    await choose('team-specialization', EM.specCardio);
    await fireEvent.press(await screen.findByTestId('team-specialist-cmd-request'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.specialists).toHaveLength(1));
    const requestId = backend.state.incoming.get(incomingId)!.specialists[0].requestId;
    expect(await screen.findByTestId(`team-specialist-row-${requestId}`)).toHaveTextContent(/CARDIOLOGY/);
    await fireEvent.changeText(await screen.findByTestId(`team-specialist-staff-${requestId}`), 'not-an-id');
    expect(screen.queryByTestId(`team-specialist-cmd-assign-${requestId}`)).toBeNull();
    await fireEvent.changeText(screen.getByTestId(`team-specialist-staff-${requestId}`), EM.rspecialist);
    await fireEvent.press(await screen.findByTestId(`team-specialist-cmd-assign-${requestId}`));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.specialists[0].status).toBe('ASSIGNED'));
    await fireEvent.press(await screen.findByTestId(`team-specialist-cmd-cancel-${requestId}`));
    expect(backend.state.incoming.get(incomingId)!.specialists[0].status).toBe('ASSIGNED');
    await fireEvent.press(await screen.findByTestId(`team-specialist-actions-${requestId}-dialog-confirm`));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.specialists[0].status).toBe('CANCELLED'));
  });
});

describe('backend readiness and release on the case screen', () => {
  it('readiness is the backend evaluation (refused while incomplete); release has nothing pre-selected and is confirmed', async () => {
    const { backend, incomingId } = await acknowledged();
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })));
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room1, replacing: null })));
    await openCase(COORD, backend, incomingId);
    await fireEvent.press(await screen.findByTestId('team-case-cmd-readiness'));
    await fireEvent.press(await screen.findByTestId('team-case-actions-dialog-confirm'));
    // Incomplete (no acknowledgements, no preparation evidence): the backend refuses; the app re-reads, never resubmits.
    expect(await screen.findByTestId('team-case-actions-conflict')).toBeTruthy();
    expect(backend.state.incoming.get(incomingId)!.ready).toBe(false);
    expect(teamPosts(backend, '/readiness')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('team-case-actions-refresh'));
    await waitFor(() => expect(screen.queryByTestId('team-case-actions-conflict')).toBeNull());
    expect(teamPosts(backend, '/readiness')).toHaveLength(1);

    for (const r of ['TEAM', 'ROOM', 'BOTH']) expect(checked(`team-case-release-${r}`)).toBe(false);
    expect(screen.queryByTestId('team-case-cmd-release')).toBeNull();
    await fireEvent.press(screen.getByTestId('team-case-release-ROOM'));
    await fireEvent.press(await screen.findByTestId('team-case-cmd-release'));
    expect(backend.state.incoming.get(incomingId)!.reservations[0].releasedAt).toBeNull();
    await fireEvent.press(await screen.findByTestId('team-case-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.incoming.get(incomingId)!.reservations[0].releasedAt).not.toBeNull());
    expect(backend.state.incoming.get(incomingId)!.assignments[0].releasedAt).toBeNull();
  });
});

// ---------------------------------------------------------------- personnel, handovers, configuration

describe('availability, personnel and my handovers', () => {
  it('a doctor declares a fixed-expiry availability (expiry fixed when chosen) without access to the personnel list', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    // The device clock is aligned with the synthetic server clock (the expiry must lie in the server's future).
    const now = jest.spyOn(Date, 'now').mockImplementation(() => backend.now());
    await openInApp({ actor: DOCTOR, url: '/emergency-team/personnel', backend });
    expect(await screen.findByTestId('team-personnel-no-list')).toBeTruthy();
    expect(screen.queryByTestId('team-availability-cmd')).toBeNull();
    await fireEvent.press(screen.getByTestId('team-availability-choice-2'));
    expect(await screen.findByTestId('team-availability-expiry')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('team-availability-cmd'));
    try {
      await waitFor(() => expect(backend.state.availability.get(EM.rdoctor)).toBeDefined());
      const until = Date.parse(backend.state.availability.get(EM.rdoctor)!);
      // About two hours ahead of the moment it was chosen, never open-ended.
      expect(until - backend.now()).toBeGreaterThan(3_600_000);
      expect(until - backend.now()).toBeLessThanOrEqual(2 * 3_600_000);
    } finally {
      now.mockRestore();
    }
  });

  it('the coordinator sees the personnel list with availability and assignment', async () => {
    const backend = createEmergencyBackend({ actor: COORD });
    await declareAvailable(backend, [DOCTOR, NURSE]);
    await openInApp({ actor: COORD, url: '/emergency-team/personnel', backend });
    expect(await screen.findByTestId(`team-personnel-${EM.rdoctor}`)).toBeTruthy();
    expect(screen.getByTestId(`team-personnel-${EM.rnurse}`)).toBeTruthy();
  });

  it('a doctor of the assigned team lists the submitted handover and opens it; before the assignment the list is empty', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const incoming = await offeredIncoming(backend, { acknowledge: true });
    await submitHandover(backend, incoming);
    const { incomingId } = incoming;
    await openInApp({ actor: DOCTOR, url: '/emergency-team/handovers', backend });
    expect(await screen.findByTestId('team-handovers-empty')).toBeTruthy();
    await declareAvailable(backend, [DOCTOR, NURSE, COORD]);
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })));
    // P16.08 INT-22 (EHT:45): the queue lists the handover to an assigned member who CONFIRMED the assignment.
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })));
    backend.setActor(DOCTOR);
    await act(async () => {
      router.push('/emergency-team');
    });
    await fireEvent.press(await screen.findByTestId('team-link-handovers'));
    await fireEvent.press(await screen.findByTestId(`team-handover-${incoming.incomingId}`));
    expect(await screen.findByTestId('screen-team-handover')).toBeTruthy();
  });
});

describe('write-only configuration (unit administrator)', () => {
  it('nothing is pre-selected; each configuration is confirmed before it is sent', async () => {
    const backend = createEmergencyBackend({ actor: ADMIN });
    await openInApp({ actor: ADMIN, url: '/emergency-team/configuration', backend });
    expect(await screen.findByTestId('team-config-write-only')).toBeTruthy();
    for (const id of ['team-config-unit-specialist-yes', 'team-config-unit-specialist-no', 'team-config-preparation-mandatory-yes', 'team-config-member-action-ADD']) expect(checked(id)).toBe(false);

    await fireEvent.changeText(screen.getByTestId('team-config-team-code'), 'team-c');
    await fireEvent.press(await screen.findByTestId('team-config-team-actions-cmd'));
    expect(teamPosts(backend, '/teams')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('team-config-team-actions-dialog-confirm'));
    await waitFor(() => expect([...backend.state.receivingTeams.values()].some((x) => x.code === 'TEAM-C')).toBe(true));

    await fireEvent.changeText(screen.getByTestId('team-config-unit-department'), EM.deptEd);
    expect(screen.queryByTestId('team-config-unit-actions-cmd')).toBeNull();
    await fireEvent.press(screen.getByTestId('team-config-unit-room-type-EMERGENCY_TREATMENT'));
    await fireEvent.press(screen.getByTestId('team-config-unit-specialist-no'));
    await fireEvent.press(await screen.findByTestId('team-config-unit-actions-cmd'));
    await fireEvent.press(await screen.findByTestId('team-config-unit-actions-dialog-confirm'));
    await waitFor(() => expect(teamPosts(backend, '/unit')).toHaveLength(1));
    expect(teamPosts(backend, '/unit')[0].body).toEqual({ departmentId: EM.deptEd, roomType: 'EMERGENCY_TREATMENT', specialistRequired: false });

    await fireEvent.changeText(screen.getByTestId('team-config-member-team'), EM.teamB);
    await fireEvent.changeText(screen.getByTestId('team-config-member-staff'), EM.rnurse);
    await fireEvent.press(screen.getByTestId('team-config-member-action-ADD'));
    await fireEvent.press(await screen.findByTestId('team-config-member-duty-NURSE'));
    await fireEvent.press(screen.getByTestId('team-config-member-required-no'));
    await fireEvent.press(await screen.findByTestId('team-config-member-actions-cmd'));
    await fireEvent.press(await screen.findByTestId('team-config-member-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.receivingTeams.get(EM.teamB)!.members.get(EM.rnurse)).toEqual({ duty: 'NURSE', required: false }));

    await fireEvent.changeText(screen.getByTestId('team-config-preparation-code'), 'suction');
    await fireEvent.press(screen.getByTestId('team-config-preparation-kind-EQUIPMENT'));
    await fireEvent.press(screen.getByTestId('team-config-preparation-mandatory-yes'));
    await fireEvent.press(await screen.findByTestId('team-config-preparation-actions-cmd'));
    await fireEvent.press(await screen.findByTestId('team-config-preparation-actions-dialog-confirm'));
    await waitFor(() => expect([...backend.state.preparationDefinitions.values()].some((d) => d.code === 'SUCTION' && d.kind === 'EQUIPMENT' && d.mandatory)).toBe(true));
  });
});
