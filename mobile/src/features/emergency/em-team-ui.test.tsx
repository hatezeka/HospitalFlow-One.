/**
 * P16.07-D rendered UI scenarios, end to end through expo-router with the
 * real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper, the REAL typed client and the real Emergency
 * Team screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts). Fixtures are set up through the same
 * typed client (src/test-utils/emergency-team-flow.ts). Synthetic
 * identifiers only.
 *
 * Rendered guarantees:
 *   - an acceptance prepared on a version that was superseded meanwhile is
 *     refused ON SCREEN after the re-read: no acceptance request is sent and
 *     nothing is resubmitted;
 *   - an arrival observation is not acceptance (custody stays with the crew);
 *   - denied or malformed deep links start zero Emergency Team requests;
 *   - no clinical value is pre-selected or suggested (review, arrival);
 *   - R: the existing ambulance and dispatch workspaces still open next to
 *     the new Emergency Team workspace.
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
import { dispatchApiAs, DISPATCH_ACTORS } from '@/test-utils/emergency-dispatch-flow';
import { flowKey, missionApiAs, MISSION_ACTORS, ok } from '@/test-utils/emergency-mission-flow';
import { confirmAssignment, offeredIncoming, reviewCurrent, submitHandover, teamApiAs, teamStep, TEAM_ACTORS } from '@/test-utils/emergency-team-flow';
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
  '(app)/dispatch/index': require('@/app/(app)/dispatch/index').default,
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

const { doctor: DOCTOR, doctor2: DOCTOR2, nurse: NURSE } = TEAM_ACTORS;
const { lead: LEAD } = MISSION_ACTORS;
const OUTSIDER: EmActor = { name: 'cleaner-r', codes: { [EM.receiving]: ['cleaning.task.read.assigned', 'cleaning.task.accept'] } };

async function openInApp({ actor, url, backend, hospitalId = EM.receiving }: { actor: EmActor; url: string; backend: EmergencyBackend; hospitalId?: string }) {
  backend.setActor(actor);
  const identity = createMockIdentity({
    memberships: [{ hospitalId, membershipId: EM.m1 }],
    permissions: { [hospitalId]: actor.codes[hospitalId] ?? [] },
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
  if (url !== '/')
    await act(async () => {
      router.push(url as Parameters<typeof router.push>[0]);
    });
  return { app, controller };
}

const teamCalls = (b: EmergencyBackend) => b.calls.filter((c) => c.path.includes('/emergency-team'));
const acceptanceCalls = (b: EmergencyBackend) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/handover/acceptance'));
const checked = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.checked === true;

/** An offered and acknowledged incoming case whose crew arrived and submitted the handover. */
async function submitted(backend: EmergencyBackend) {
  const incoming = await offeredIncoming(backend, { acknowledge: true });
  await submitHandover(backend, incoming);
  return incoming;
}
const observeArrival = (backend: EmergencyBackend, incomingId: string) =>
  teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' }));

describe('denied Emergency Team screens and deep links start zero protected requests', () => {
  const id = EM.vehicle1;
  it.each([
    '/emergency-team',
    '/emergency-team/cases',
    '/emergency-team/handovers',
    '/emergency-team/personnel',
    '/emergency-team/configuration',
    `/emergency-team/cases/${id}`,
    `/emergency-team/cases/${id}/tracking`,
    `/emergency-team/cases/${id}/room`,
    `/emergency-team/cases/${id}/handover`,
  ])('a member without receiving codes navigating to %s is denied', async (url) => {
    const backend = createEmergencyBackend({ actor: OUTSIDER });
    await openInApp({ actor: OUTSIDER, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(teamCalls(backend)).toEqual([]);
  });

  it.each(['/emergency-team/cases/not-a-uuid', '/emergency-team/cases/not-a-uuid/handover'])('a malformed identifier (%s) is denied without a request', async (url) => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    await openInApp({ actor: DOCTOR, url, backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(teamCalls(backend)).toEqual([]);
  });

  it('a nurse (no configuration code) is denied the configuration screen without a request', async () => {
    const backend = createEmergencyBackend({ actor: NURSE });
    await openInApp({ actor: NURSE, url: '/emergency-team/configuration', backend });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(teamCalls(backend)).toEqual([]);
  });
});

describe('acceptance is exact-version: a superseded version is refused on screen, never sent', () => {
  it('the doctor sees version 1 offered; meanwhile a NEW revision arrives; the confirmed acceptance is refused after the re-read', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId, missionId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    // P16.08 INT-22 (EHT:53): the reviewing and accepting doctors are assigned, confirmed members.
    await confirmAssignment(backend, incomingId, [DOCTOR, DOCTOR2]);
    ok(await reviewCurrent(backend, incomingId));
    await openInApp({ actor: DOCTOR, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    expect(await screen.findByTestId('team-accept-exact-version')).toHaveTextContent(/Version 1 will be accepted/);
    expect(screen.getByTestId('team-accept-atomic')).toBeTruthy();

    // Off screen: another doctor asks a clarification, the crew answers with a NEW revision (v2).
    const e = ok(await teamApiAs(backend, DOCTOR2).evidence(incomingId));
    ok(await teamApiAs(backend, DOCTOR2).run({ kind: 'review', incomingId, version: e.version, handoverVersion: 1, decision: { action: 'CLARIFICATION_REQUIRED', reason: 'INFORMATION_INCOMPLETE' } }, flowKey()));
    const lead = missionApiAs(backend, LEAD);
    const h = ok(await lead.handover(missionId)).handover!;
    ok(await lead.run({ kind: 'clarifyHandover', missionId, handoverVersion: 1, incomingVersion: h.receivingRevision!.incomingVersion, answer: 'UNABLE_TO_CLARIFY' }, flowKey()));
    backend.setActor(DOCTOR);

    // The doctor's screen still shows v1: the acceptance needs confirmation, then the API re-reads and refuses.
    await fireEvent.press(await screen.findByTestId('team-handover-cmd-accept'));
    expect(acceptanceCalls(backend)).toEqual([]);
    await fireEvent.press(await screen.findByTestId('team-handover-actions-dialog-confirm'));
    expect(await screen.findByTestId('team-handover-actions-conflict')).toBeTruthy();
    expect(acceptanceCalls(backend)).toEqual([]);
    // Responsibility did not move.
    expect(ok(await missionApiAs(backend, LEAD).transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
    backend.setActor(DOCTOR);
    // The refresh re-reads: v2 is not reviewed, so the acceptance is not offered at all.
    await fireEvent.press(await screen.findByTestId('team-handover-actions-refresh'));
    expect(await screen.findByTestId('team-accept-blocker-notReviewed')).toBeTruthy();
    expect(screen.queryByTestId('team-handover-cmd-accept')).toBeNull();
    expect(acceptanceCalls(backend)).toEqual([]);
  });

  it('BOTH acceptance codes are needed: without the responsibility-transfer code the acceptance is not offered', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    // P16.08 INT-22 (EHT:53): the reviewing and accepting doctors are assigned, confirmed members.
    await confirmAssignment(backend, incomingId);
    ok(await reviewCurrent(backend, incomingId));
    await openInApp({ actor: TEAM_ACTORS.reviewOnly, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    expect(await screen.findByTestId('team-accept-blocker-permission')).toBeTruthy();
    expect(screen.queryByTestId('team-handover-cmd-accept')).toBeNull();
    expect(acceptanceCalls(backend)).toEqual([]);
  });
});

describe('P16.08 — acceptance rule and ended offers on screen (EHT:59, EHT:92, ETR:137)', () => {
  it('the rule is stated; another doctor’s latest review makes the server refuse, and the screen re-reads at once', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId, missionId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    // P16.08 INT-22 (EHT:53): DOCTOR2 authors a review only as a confirmed member of the same team.
    await confirmAssignment(backend, incomingId, [DOCTOR, DOCTOR2]);
    ok(await reviewCurrent(backend, incomingId, DOCTOR2));
    await openInApp({ actor: DOCTOR, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    expect(await screen.findByTestId('team-accept-own-review-rule')).toHaveTextContent(/confirmed member of the current team assignment/);
    await fireEvent.press(await screen.findByTestId('team-handover-cmd-accept'));
    await fireEvent.press(await screen.findByTestId('team-handover-actions-dialog-confirm'));
    await waitFor(() => expect(acceptanceCalls(backend)).toHaveLength(1));
    const sent = backend.calls.indexOf(acceptanceCalls(backend)[0]);
    // The refusal re-reads the evidence (no resubmission); responsibility did not move.
    await waitFor(() => expect(backend.calls.slice(sent + 1).some((c) => c.method === 'GET' && c.path.endsWith('/handover/evidence'))).toBe(true));
    expect(acceptanceCalls(backend)).toHaveLength(1);
    expect(ok(await missionApiAs(backend, LEAD).transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
  });

  it('after the accepted transfer the receipt and the history are shown, not "not submitted" (EHT:47; browser W50d)', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId, missionId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    await confirmAssignment(backend, incomingId, [DOCTOR]);
    ok(await reviewCurrent(backend, incomingId, DOCTOR));
    await openInApp({ actor: DOCTOR, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    await fireEvent.press(await screen.findByTestId('team-handover-cmd-accept'));
    await fireEvent.press(await screen.findByTestId('team-handover-actions-dialog-confirm'));
    // The server establishes the transfer; the active evidence read then answers 404 (EHT:47).
    expect(await screen.findByTestId('team-transfer-card')).toHaveTextContent(/Transferred/);
    expect(acceptanceCalls(backend)).toHaveLength(1);
    expect(ok(await missionApiAs(backend, LEAD).transport(missionId)).custody).toBe('TRANSFERRED');
    expect(screen.getByTestId('team-evidence-closed')).toHaveTextContent(/closed with the transfer/);
    expect(screen.queryByTestId('team-evidence-not-found')).toBeNull();
    expect(screen.queryByTestId('team-evidence-card')).toBeNull();
    // Nothing more to decide: no review form and no command after the transfer.
    expect(screen.queryByTestId('team-review-form')).toBeNull();
    expect(screen.queryByTestId('team-handover-cmd-accept')).toBeNull();
    expect(screen.queryByTestId('team-handover-cmd-review')).toBeNull();
    // The accepting doctor's own history stays readable (INT-22 archive rule).
    await waitFor(() => expect(backend.calls.some((c) => c.method === 'GET' && c.path.endsWith('/handover/reviews'))).toBe(true));
    expect(backend.calls.filter((c) => c.method === 'GET' && /\/handover\/(reviews|revisions)$/.test(c.path) && backend.calls.indexOf(c) > backend.calls.indexOf(acceptanceCalls(backend)[0])).length).toBeGreaterThan(0);
  });

  it('after a revocation the case and its tracking show the not-found state', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId, caseId, missionId, grantId } = await offeredIncoming(backend, { acknowledge: true });
    ok(await teamApiAs(backend, DOCTOR).case(incomingId));
    const d = dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher);
    ok(await d.run({ kind: 'revoke', caseId, missionId, grantId, version: ok(await d.grant(caseId, missionId)).grant!.version }, flowKey()));
    await openInApp({ actor: DOCTOR, url: `/emergency-team/cases/${incomingId}`, backend });
    expect(await screen.findByTestId('team-case-not-found')).toBeTruthy();
    expect(screen.queryByTestId('team-case-header')).toBeNull();
    await act(async () => {
      router.push(`/emergency-team/cases/${incomingId}/tracking` as Parameters<typeof router.push>[0]);
    });
    expect(await screen.findByTestId('team-tracking-not-active')).toBeTruthy();
    expect(backend.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

describe('arrival observation is a human statement, not acceptance', () => {
  it('the nurse chooses explicitly (nothing pre-selected), confirms; custody stays with the crew and acceptance is still not offered', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId, missionId } = await submitted(backend);
    await openInApp({ actor: NURSE, url: `/emergency-team/cases/${incomingId}/tracking`, backend });
    expect(await screen.findByTestId('team-arrival-not-acceptance')).toHaveTextContent(/not acceptance/);
    expect(screen.getByTestId('team-tracking-no-arrival')).toHaveTextContent(/never confirms the arrival/);
    expect(checked('team-arrival-choice-OBSERVED')).toBe(false);
    expect(checked('team-arrival-choice-DISCREPANCY')).toBe(false);
    expect(screen.queryByTestId('team-arrival-cmd')).toBeNull();
    await fireEvent.press(screen.getByTestId('team-arrival-choice-OBSERVED'));
    await fireEvent.press(await screen.findByTestId('team-arrival-cmd'));
    const arrivalPosts = () => backend.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/arrivals'));
    expect(arrivalPosts()).toEqual([]);
    await fireEvent.press(await screen.findByTestId('team-arrival-actions-dialog-confirm'));
    await waitFor(() => expect(arrivalPosts()).toHaveLength(1));
    expect(arrivalPosts()[0].body).toMatchObject({ observation: 'OBSERVED' });
    expect(await screen.findByTestId('team-arrival-latest')).toHaveTextContent(/Arrival observed/);
    // An observation is not acceptance: nothing was accepted and custody did not move.
    expect(acceptanceCalls(backend)).toEqual([]);
    expect(ok(await missionApiAs(backend, LEAD).transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
  });

  it('after the observation the doctor still has to review: the acceptance shows the "not reviewed" blocker', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    // P16.08 INT-22 (EHT:53): the reviewing and accepting doctors are assigned, confirmed members.
    await confirmAssignment(backend, incomingId);
    await openInApp({ actor: DOCTOR, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    expect(await screen.findByTestId('team-accept-blocker-notReviewed')).toBeTruthy();
    expect(screen.queryByTestId('team-handover-cmd-accept')).toBeNull();
  });
});

describe('no autonomous clinical decision: nothing is pre-selected or suggested', () => {
  it('the review form starts without a decision; a review is not acceptance; a reason is chosen explicitly', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    // P16.08 INT-22 (EHT:53): the reviewing and accepting doctors are assigned, confirmed members.
    await confirmAssignment(backend, incomingId);
    await openInApp({ actor: DOCTOR, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    expect(await screen.findByTestId('team-review-form')).toBeTruthy();
    for (const a of ['REVIEWED', 'CLARIFICATION_REQUIRED', 'DEFERRED']) expect(checked(`team-review-action-${a}`)).toBe(false);
    expect(screen.queryByTestId('team-handover-cmd-review')).toBeNull();
    expect(screen.getByTestId('team-review-not-acceptance')).toHaveTextContent(/not acceptance/);
    // A clarification needs an explicitly chosen reason; none is pre-selected.
    await fireEvent.press(screen.getByTestId('team-review-action-CLARIFICATION_REQUIRED'));
    for (const r of ['INFORMATION_INCOMPLETE', 'EVIDENCE_INCONSISTENT', 'RECIPIENT_UNAVAILABLE']) expect(checked(`team-review-reason-${r}`)).toBe(false);
    expect(screen.queryByTestId('team-handover-cmd-review')).toBeNull();
    // Choosing REVIEWED sends the plain review after confirmation; nothing is accepted.
    await fireEvent.press(screen.getByTestId('team-review-action-REVIEWED'));
    await fireEvent.press(await screen.findByTestId('team-handover-cmd-review'));
    await fireEvent.press(await screen.findByTestId('team-handover-actions-dialog-confirm'));
    await waitFor(() => expect(backend.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/handover/reviews'))).toHaveLength(1));
    expect(backend.calls.find((c) => c.method === 'POST' && c.path.endsWith('/handover/reviews'))!.body).toEqual({ version: expect.any(Number), handoverVersion: 1, action: 'REVIEWED' });
    expect(acceptanceCalls(backend)).toEqual([]);
  });
});

describe('P16.08 INT-22 — a department doctor who is not a confirmed member sees no handover evidence', () => {
  it('the evidence read is refused: the error state, no review form, no command and nothing sent', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const { incomingId } = await submitted(backend);
    ok(await observeArrival(backend, incomingId));
    await confirmAssignment(backend, incomingId);
    // DOCTOR2: same department and both doctor codes, but not on the assigned team.
    await openInApp({ actor: DOCTOR2, url: `/emergency-team/cases/${incomingId}/handover`, backend });
    expect(await screen.findByTestId('team-evidence-error')).toBeTruthy();
    expect(screen.queryByTestId('team-evidence-card')).toBeNull();
    expect(screen.queryByTestId('team-review-form')).toBeNull();
    expect(screen.queryByTestId('team-handover-cmd-review')).toBeNull();
    expect(screen.queryByTestId('team-handover-cmd-accept')).toBeNull();
    expect(backend.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

describe('R — existing workspaces still open next to the Emergency Team workspace', () => {
  it('a member with ambulance, dispatch and receiving codes sees all three and each one opens', async () => {
    const ALL: EmActor = { name: 'multi-role-r', codes: { [EM.h1]: [...new Set([...EM_CODES.dispatcher, ...EM_CODES.receivingDoctor])] } };
    const backend = createEmergencyBackend({ actor: ALL });
    await openInApp({ actor: ALL, url: '/', backend, hospitalId: EM.h1 });
    expect(await screen.findByTestId('workspace-ambulances')).toBeTruthy();
    expect(screen.getByTestId('workspace-dispatch')).toBeTruthy();
    expect(screen.getByTestId('workspace-emergencyTeam')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('workspace-emergencyTeam'));
    expect(await screen.findByTestId('screen-team-home')).toBeTruthy();
    expect(screen.getByTestId('team-link-cases')).toBeTruthy();
    await act(async () => {
      router.push('/dispatch');
    });
    expect(await screen.findByTestId('screen-dispatch-home')).toBeTruthy();
    await act(async () => {
      router.push('/ambulance');
    });
    expect(await screen.findByTestId('screen-ambulance-home')).toBeTruthy();
    expect(screen.queryByTestId('access-denied')).toBeNull();
  });
});
