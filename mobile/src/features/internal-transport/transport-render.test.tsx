/**
 * P16.08-A rendered flows of the Internal Transport screens that the UI
 * suite (transport-ui.test.tsx) leaves unrendered:
 *   - the creation form (explicit kind / purpose / mode, hospital-local moment sent as an instant);
 *   - assignment and the worker's response;
 *   - equipment from the canonical registry (reserve, confirmed release);
 *   - the destination (facts, evaluation, exclusive bed reservation, reschedule);
 *   - the movement steps (pickup, start, arrival, handover submission);
 *   - the receiver's confirmation and the Care-authorized transfer;
 *   - escalation and its resolution from the history;
 *   - the return leg, the cancellation, and the catalog screens.
 *
 * End to end through expo-router with the real root navigator, the real
 * session controller, the real `useHospitalApi` wrapper, the REAL typed
 * client and the real screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/transport-flow.ts). Synthetic identifiers
 * only; not a real backend, not a physical device.
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { ESCALATED_EVENT } from '@/features/internal-transport/transport-contracts';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { collectAllPages } from '@/services/pagination/collect-pages';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createServicesBackend, IT, IT_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';
import { createRequest, drive, permanentDraft, readRequest, step, temporaryDraft, transportApiAs } from '@/test-utils/transport-flow';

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

const { clinicianA: CLIN_A, clinicianB: CLIN_B, coordA: COORD_A, workerA1: WORKER_A1, admin: ADMIN } = IT_ACTORS;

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

const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));
const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
/** Presses a consequential command, checks nothing was sent before the confirmation, then confirms. */
async function pressConfirmed(backend: ServicesBackend, testID: string, runner: string, suffix: string) {
  await press(testID);
  expect(await screen.findByTestId(`${runner}-dialog`)).toBeTruthy();
  expect(postsTo(backend, suffix)).toEqual([]);
  await press(`${runner}-dialog-confirm`);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(1));
}

describe('creation', () => {
  it('needs explicit kind, purpose and mode; offers only active modes; sends the hospital-local moment as an instant and opens the request', async () => {
    const backend = createServicesBackend({ actor: CLIN_A });
    await openInApp({ actor: CLIN_A, url: '/transport/create', backend });
    expect(await screen.findByTestId('it-create-form')).toBeTruthy();
    expect(screen.getByTestId('it-create-incomplete')).toBeTruthy();
    expect(screen.queryByTestId('it-create-submit')).toBeNull();
    // Inactive modes are not offered; nothing is pre-selected.
    expect(screen.getByTestId(`it-create-mode-${IT.modeWheel}`)).toBeTruthy();
    expect(screen.queryByTestId(`it-create-mode-${IT.modeStretcher}`)).toBeNull();
    expect(screen.queryByTestId('it-create-purpose')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('it-create-patient'), 'not-a-uuid');
    expect(await screen.findByText('Enter a valid identifier.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('it-create-patient'), IT.patient1);
    await fireEvent.changeText(screen.getByTestId('it-create-encounter'), IT.enc1);
    await fireEvent.changeText(screen.getByTestId('it-create-location'), IT.loc1);
    await fireEvent.changeText(screen.getByTestId('it-create-room'), IT.roomExam);
    await press('it-create-kind-PERMANENT');
    // The published pairing: a permanent transport is a Care relocation only.
    expect(screen.getByTestId('it-create-purpose-CARE_RELOCATION')).toBeTruthy();
    expect(screen.queryByTestId('it-create-purpose-EXAMINATION')).toBeNull();
    await press('it-create-kind-TEMPORARY');
    await press('it-create-purpose-EXAMINATION');
    await press(`it-create-mode-${IT.modeWheel}`);
    await fireEvent.changeText(screen.getByTestId('it-create-moment-date'), '2027-05-10');
    await fireEvent.changeText(screen.getByTestId('it-create-moment-time'), '09:30');

    await press('it-create-submit');
    await waitFor(() => expect(postsTo(backend, '/internal-transport/requests')).toHaveLength(1));
    const body = postsTo(backend, '/internal-transport/requests')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ patientId: IT.patient1, encounterId: IT.enc1, expectedLocationId: IT.loc1, destinationRoomId: IT.roomExam, destinationBedId: null, modeId: IT.modeWheel, kind: 'TEMPORARY', purpose: 'EXAMINATION' });
    // 09:30 in Europe/Berlin (summer time) is 07:30 UTC.
    expect(Date.parse(body.requestedAt as string)).toBe(Date.UTC(2027, 4, 10, 7, 30));
    expect(await screen.findByTestId('it-request-header')).toBeTruthy();
  });
});

describe('assignment and response', () => {
  it('the coordinator picks a worker and confirms; the assignment history lists the offer', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    const { version } = await readRequest(backend, id);
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}`, backend });
    await press('it-request-link-assignment');
    expect(await screen.findByTestId('it-assignment-current')).toBeTruthy();
    await press(`it-worker-${IT.workerA1}`);
    await pressConfirmed(backend, 'it-cmd-assign', 'it-assignment-actions', '/assignments');
    expect(postsTo(backend, '/assignments')[0].body).toEqual({ version, workerStaffId: IT.workerA1, replace: false });
    const offer = (await readRequest(backend, id)).assignmentId!;
    expect(await screen.findByTestId(`it-assignment-${offer}`)).toBeTruthy();
  });

  it('the offered worker accepts without a dialog', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const accepted = await createRequest(backend, temporaryDraft());
    await drive(backend, accepted, 'REQUESTED', undefined, { accepted: false });
    await openInApp({ actor: WORKER_A1, url: `/transport/requests/${accepted}`, backend });
    await press('it-cmd-accept');
    await waitFor(() => expect(postsTo(backend, '/response')).toHaveLength(1));
    expect(postsTo(backend, '/response')[0].body).toMatchObject({ decision: 'ACCEPT' });
    await waitFor(async () => expect((await readRequest(backend, accepted)).assignmentStatus).toBe('ACCEPTED'));
  });

  it('a decline is confirmed and returns the task to PENDING', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'REQUESTED', undefined, { accepted: false });
    await openInApp({ actor: WORKER_A1, url: `/transport/requests/${id}`, backend });
    await pressConfirmed(backend, 'it-cmd-decline', 'it-request-actions', '/response');
    expect(postsTo(backend, '/response')[0].body).toMatchObject({ decision: 'DECLINE' });
    await waitFor(async () => expect((await readRequest(backend, id)).taskStatus).toBe('PENDING'));
  });
});

describe('equipment from the canonical registry', () => {
  it('reserves an asset of the mode’s kind; the release is confirmed; unavailable assets are shown as such', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    const { version } = await readRequest(backend, id);
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}/equipment`, backend });
    expect(await screen.findByTestId('it-equipment-need')).toBeTruthy();
    expect(screen.getByTestId('it-equipment-own-reservation')).toBeTruthy();
    expect(await screen.findByTestId(`it-equipment-${IT.wheelRestricted}`)).toBeTruthy();
    expect(screen.getAllByText('Not operational').length).toBeGreaterThan(0);
    await press(`it-equipment-${IT.wheel1}`);
    await press('it-cmd-reserve-equipment');
    await waitFor(() => expect(postsTo(backend, '/equipment-reservations')).toHaveLength(1));
    expect(postsTo(backend, '/equipment-reservations')[0].body).toEqual({ version, equipmentId: IT.wheel1 });
    await pressConfirmed(backend, 'it-cmd-release-equipment', 'it-equipment-actions', '/equipment-releases');
    expect(backend.served.filter((s) => s.op === 'releaseInternalTransportEquipment').map((s) => s.status)).toEqual([200]);
  });

  it('the catalog screens show the canonical assets and the modes with their state as text', async () => {
    const backend = createServicesBackend({ actor: ADMIN });
    await openInApp({ actor: ADMIN, url: '/transport/equipment', backend });
    expect(await screen.findByTestId(`it-equipment-${IT.wheel1}`)).toBeTruthy();
    expect(screen.getByTestId('it-equipment-canonical')).toBeTruthy();
    await act(async () => {
      router.push('/transport/modes');
    });
    expect(await screen.findByTestId(`it-mode-${IT.modeStretcher}`)).toBeTruthy();
    expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
  });
});

describe('destination', () => {
  it('shows the facts as returned, evaluates, reserves the bed exclusively (confirmed) and shows it as a reservation', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, permanentDraft());
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}/destination`, backend });
    expect(await screen.findByTestId('it-destination-card')).toBeTruthy();
    expect(screen.getByTestId('it-destination-occupancy-rule')).toBeTruthy();
    expect(await screen.findByTestId('it-reservation-none')).toBeTruthy();
    await press('it-cmd-evaluate');
    await waitFor(() => expect(postsTo(backend, '/destination/evaluations')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Not evaluated')).toBeNull());
    await pressConfirmed(backend, 'it-cmd-reserve-destination', 'it-destination-actions', '/destination/reservation');
    expect(postsTo(backend, '/destination/reservation')[0].body).toMatchObject({ planId: (await readRequest(backend, id)).planId });
    expect(await screen.findByTestId('it-reservation-card')).toBeTruthy();
  });

  it('reschedule takes a new room and bed and is confirmed; the history shows the new effective plan', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, permanentDraft());
    const { version } = await readRequest(backend, id);
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}/destination`, backend });
    expect(await screen.findByTestId('it-reschedule')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('it-reschedule-room'), 'x');
    expect(await screen.findByText('Enter a valid identifier.')).toBeTruthy();
    expect(screen.queryByTestId('it-cmd-reschedule')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('it-reschedule-room'), IT.roomB1);
    await fireEvent.changeText(screen.getByTestId('it-reschedule-bed'), IT.bedB2);
    await pressConfirmed(backend, 'it-cmd-reschedule', 'it-reschedule-actions', '/reschedule');
    expect(postsTo(backend, '/reschedule')[0].body).toEqual({ version, destinationRoomId: IT.roomB1, destinationBedId: IT.bedB2, requestedAt: null });
    const after = await readRequest(backend, id);
    expect(after.planRevision).toBe(2);
    await act(async () => {
      router.push(`/transport/requests/${id}/history`);
    });
    expect(await screen.findByTestId(`it-plan-${after.planId}`)).toBeTruthy();
    expect(screen.getAllByText('Current').length).toBe(1);
  });
});

describe('movement steps', () => {
  it('the source clinician confirms the pickup (with a dialog)', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'REQUESTED');
    const planId = (await readRequest(backend, id)).planId;
    await openInApp({ actor: CLIN_A, url: `/transport/requests/${id}`, backend });
    await pressConfirmed(backend, 'it-cmd-pickup', 'it-request-actions', '/pickup');
    expect(postsTo(backend, '/pickup')[0].body).toMatchObject({ planId });
    await waitFor(() => expect(screen.getAllByText('Pickup confirmed').length).toBeGreaterThan(0));
  });

  it('the accepted worker starts, records the arrival and nominates the receiver explicitly', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'PICKUP_CONFIRMED');
    await openInApp({ actor: WORKER_A1, url: `/transport/requests/${id}`, backend });
    await press('it-cmd-start');
    await waitFor(() => expect(postsTo(backend, '/start')).toHaveLength(1));
    await press('it-cmd-arrival');
    await waitFor(() => expect(postsTo(backend, '/arrival')).toHaveLength(1));
    expect(postsTo(backend, '/arrival')[0].body).toMatchObject({ roomId: IT.roomExam });
    expect(await screen.findByTestId('it-handover-receiver')).toBeTruthy();
    expect(screen.queryByTestId('it-cmd-submit-handover')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('it-handover-receiver'), IT.clinicianB);
    await press('it-cmd-submit-handover');
    await waitFor(() => expect(postsTo(backend, '/handover/submission')).toHaveLength(1));
    expect(postsTo(backend, '/handover/submission')[0].body).toMatchObject({ receivingStaffId: IT.clinicianB });
    await waitFor(async () => expect((await readRequest(backend, id)).phase).toBe('HANDOVER_PENDING'));
  });

  it('the nominee confirms the handover; the placement changes only with the confirmed Care transfer', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, permanentDraft());
    await drive(backend, id, 'HANDOVER_PENDING');
    await openInApp({ actor: CLIN_B, url: `/transport/requests/${id}`, backend });
    await pressConfirmed(backend, 'it-cmd-confirm-handover', 'it-request-actions', '/handover/confirmation');
    expect(await screen.findByTestId('it-request-rules-handoverNotPlacement')).toBeTruthy();
    // Read as the same actor: the synthetic backend serves the app and this check with one current actor.
    expect((await readRequest(backend, id, CLIN_B)).appliedLocationId).toBeNull();
    await pressConfirmed(backend, 'it-cmd-care-transfer', 'it-request-actions', '/care-transfer');
    expect(postsTo(backend, '/care-transfer')[0].body).toMatchObject({ expectedLocationId: IT.loc2 });
    await waitFor(async () => expect((await readRequest(backend, id)).appliedLocationId).not.toBeNull());
  });
});

describe('escalation, cancellation and return', () => {
  it('the worker reports with an explicitly chosen reason', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'IN_TRANSIT');
    await openInApp({ actor: WORKER_A1, url: `/transport/requests/${id}`, backend });
    expect(await screen.findByTestId('it-escalation-reason')).toBeTruthy();
    expect(screen.queryByTestId('it-cmd-escalate')).toBeNull();
    await press('it-escalation-reason-BLOCKED');
    await press('it-cmd-escalate');
    await waitFor(() => expect(postsTo(backend, '/escalations')).toHaveLength(1));
    expect(postsTo(backend, '/escalations')[0].body).toMatchObject({ reason: 'BLOCKED' });
    await waitFor(async () => expect((await readRequest(backend, id)).openEscalations).toBe(1));
  });

  it('the coordinator resolves the escalation chosen from the history (confirmed)', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'IN_TRANSIT');
    await step(backend, WORKER_A1, id, (r) => ({ kind: 'escalate', requestId: id, version: r.version, reason: 'ASSISTANCE' }));
    const events = await collectAllPages(transportApiAs(backend, COORD_A).eventsPage(id), { getKey: (e) => e.eventId, signal: new AbortController().signal });
    const escalated = events.items.find((e) => e.eventType === ESCALATED_EVENT)!;
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}/history`, backend });
    expect(await screen.findByTestId('it-history-resolve-rule')).toBeTruthy();
    await press(`it-event-${escalated.eventId}`);
    await pressConfirmed(backend, 'it-cmd-resolve', 'it-history-actions', '/resolution');
    await waitFor(async () => expect((await readRequest(backend, id)).openEscalations).toBe(0));
  });

  it('the coordinator cancels a requested transport after confirming', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await openInApp({ actor: COORD_A, url: `/transport/requests/${id}`, backend });
    await pressConfirmed(backend, 'it-cmd-cancel', 'it-request-actions', '/cancel');
    await waitFor(() => expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0));
  });

  it('the receiver of a completed temporary outbound creates the return with an explicit mode', async () => {
    const backend = createServicesBackend({ actor: COORD_A });
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'COMPLETED');
    expect((await readRequest(backend, id)).awaitingReturn).toBe(true);
    await openInApp({ actor: CLIN_B, url: `/transport/requests/${id}`, backend });
    expect(await screen.findByTestId('it-return-rule')).toBeTruthy();
    expect(screen.queryByTestId('it-cmd-create-return')).toBeNull();
    await press(`it-return-mode-${IT.modeWheel}`);
    await press('it-cmd-create-return');
    await waitFor(() => expect(postsTo(backend, '/return')).toHaveLength(1));
    expect(postsTo(backend, '/return')[0].body).toMatchObject({ modeId: IT.modeWheel, requestedAt: null });
    expect(backend.served.filter((s) => s.op === 'createInternalTransportReturn').map((s) => s.status)).toEqual([201]);
  });
});
