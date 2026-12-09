/**
 * P16.08-D rendered flows of every Radiology form and command screen,
 * through expo-router with the real root navigator, the real session
 * controller, the REAL typed client and the real screens (same harness as
 * radiology-ui.test.tsx).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/radiology-flow.ts). Synthetic identifiers,
 * accessions and narratives only; no image, viewer, link or finding.
 *
 * Each flow checks: nothing is pre-selected (no autonomous decision), the
 * exact published body is sent once, consequential acts ask first, and the
 * authoritative state is re-read and shown afterwards.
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
import { ok, radiologyApiAs, radOrderTo, readOrder, type RadFlow } from '@/test-utils/radiology-flow';
import { createServicesBackend, IT, RAD, RAD_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';
import { createRequest, temporaryDraft } from '@/test-utils/transport-flow';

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
  '(app)/radiology/index': require('@/app/(app)/radiology/index').default,
  '(app)/radiology/catalog': require('@/app/(app)/radiology/catalog').default,
  '(app)/radiology/create': require('@/app/(app)/radiology/create').default,
  '(app)/radiology/catalog-admin': require('@/app/(app)/radiology/catalog-admin').default,
  '(app)/radiology/revisions/[revisionId]': require('@/app/(app)/radiology/revisions/[revisionId]').default,
  '(app)/radiology/orders/[orderId]/index': require('@/app/(app)/radiology/orders/[orderId]/index').default,
  '(app)/radiology/orders/[orderId]/history': require('@/app/(app)/radiology/orders/[orderId]/history').default,
  '(app)/radiology/orders/[orderId]/releases': require('@/app/(app)/radiology/orders/[orderId]/releases').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/index': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/index').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/schedule': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/schedule').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/report': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/report').default,
  '(app)/radiology/orders/[orderId]/items/[itemId]/schedules/[scheduleId]': require('@/app/(app)/radiology/orders/[orderId]/items/[itemId]/schedules/[scheduleId]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { doctorA: DOCTOR, operatorA: OP_A, radiologistA: RAD_A, radiologistB: RAD_B, admin: ADMIN, itClinician: IT_CARE } = RAD_ACTORS;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
  backend.setActor(actor);
  const hospitalId = RAD.h1;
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
  await act(async () => {
    router.push(url as Parameters<typeof router.push>[0]);
  });
  return { app, controller };
}

const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.includes('/hospitals/radiology') && c.path.endsWith(suffix));
const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
const type = async (testID: string, text: string) => fireEvent.changeText(await screen.findByTestId(testID), text);
/** Presses a consequential command, checks nothing was sent before the confirmation, then confirms. */
async function pressConfirmed(backend: ServicesBackend, testID: string, runner: string, suffix: string) {
  const before = postsTo(backend, suffix).length;
  await press(testID);
  expect(await screen.findByTestId(`${runner}-dialog`)).toBeTruthy();
  expect(postsTo(backend, suffix)).toHaveLength(before);
  await press(`${runner}-dialog-confirm`);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(before + 1));
}
/** Presses a non-consequential command (no dialog) and waits for its single send. */
async function pressSent(backend: ServicesBackend, testID: string, suffix: string) {
  const before = postsTo(backend, suffix).length;
  await press(testID);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(before + 1));
}
const lastBody = (b: ServicesBackend, suffix: string) => postsTo(b, suffix).slice(-1)[0].body;
const backendFor = (actor: ServiceActor) => {
  const b = createServicesBackend({ actor });
  b.radiology.commissionModalities();
  return b;
};
/** The order version as last written (read as `actor`, who then remains the backend actor). */
async function versionOf(b: ServicesBackend, flow: RadFlow, actor: ServiceActor) {
  const v = (await readOrder(b, flow.orderId, actor)).version;
  b.setActor(actor);
  return v;
}
const itemUrl = (f: RadFlow, tail = '') => `/radiology/orders/${f.orderId}/items/${f.itemId}${tail}`;
const scheduleUrl = (f: RadFlow) => itemUrl(f, `/schedules/${f.scheduleId}`);

describe('order creation and catalog administration', () => {
  it('creation needs four identifiers, an explicit priority and an explicit type; it sends exactly the published body once and opens the order', async () => {
    const backend = backendFor(DOCTOR);
    await openInApp({ actor: DOCTOR, url: '/radiology/create', backend });
    expect(await screen.findByTestId('rad-create-form')).toBeTruthy();
    expect(screen.getByTestId('rad-create-incomplete')).toBeTruthy();
    await type('rad-create-patientId', RAD.patient1);
    await type('rad-create-encounterId', 'not-an-id');
    expect(await screen.findByText('Enter a valid UUID identifier.')).toBeTruthy();
    await type('rad-create-encounterId', RAD.encounter1);
    await type('rad-create-sourceDepartmentId', RAD.wardA);
    await type('rad-create-departmentId', RAD.radDept);
    // The catalog of the typed department is listed; no type and no priority is pre-selected.
    expect(await screen.findByTestId(`rad-create-type-${RAD.typeA}`)).toBeTruthy();
    await press(`rad-create-type-${RAD.typeA}`);
    expect(screen.queryByTestId('rad-cmd-create-order')).toBeNull();
    expect(screen.getByTestId('rad-create-incomplete')).toBeTruthy();
    await press('rad-create-priority-HIGH');
    await pressSent(backend, 'rad-cmd-create-order', '/radiology/orders');
    expect(lastBody(backend, '/radiology/orders')).toEqual({ patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA, departmentId: RAD.radDept, typeIds: [RAD.typeA], priority: 'HIGH' });
    expect(await screen.findByTestId('rad-order-header')).toBeTruthy();
    expect(await screen.findByTestId(/^rad-item-/)).toBeTruthy();
  });

  it('the administrator configures a new type at version 0 and publishes its first revision after confirming', async () => {
    const backend = backendFor(ADMIN);
    await openInApp({ actor: ADMIN, url: '/radiology/catalog-admin', backend });
    await type('rad-admin-department', RAD.radDept);
    expect(await screen.findByTestId('rad-configure-form')).toBeTruthy();
    expect(screen.getByTestId('rad-configure-version-zero')).toBeTruthy();
    await type('rad-configure-code', 'syn_render_d');
    // `active` is explicit: nothing is sent while it is unanswered.
    expect(screen.queryByTestId('rad-cmd-configure')).toBeNull();
    await press('rad-configure-active-yes');
    await pressSent(backend, 'rad-cmd-configure', `/departments/${RAD.radDept}/catalog`);
    expect(lastBody(backend, `/departments/${RAD.radDept}/catalog`)).toEqual({ version: 0, code: 'SYN_RENDER_D', active: true });
    expect(await screen.findByTestId('rad-publish-form')).toBeTruthy();
    expect(screen.getByTestId('rad-publish-new-type')).toBeTruthy();
    expect(screen.getByTestId('rad-publish-incomplete')).toBeTruthy();
    await type('rad-publish-label', 'Synthetic rendered examination');
    await press('rad-publish-modality-CT');
    await type('rad-publish-duration', '0');
    expect(await screen.findByText('A whole number from 1 to 86400.')).toBeTruthy();
    await type('rad-publish-duration', '1200');
    await press('rad-publish-category-RADIOLOGY_EQUIPMENT');
    await press('rad-publish-capability-IMAGING_SUPPORT');
    await type('rad-publish-specialization', RAD.specialization);
    await press('rad-publish-study-yes');
    await type('rad-publish-req-code', 'syn_step_r');
    await type('rad-publish-req-label', 'Synthetic rendered step');
    await press('rad-publish-req-required-yes');
    await type('rad-publish-req-validity', '45');
    await press('rad-publish-req-add');
    expect(await screen.findByTestId('rad-publish-requirement-SYN_STEP_R')).toBeTruthy();
    await pressConfirmed(backend, 'rad-cmd-publish', 'rad-publish-actions', '/revisions');
    const typeId = String(postsTo(backend, '/revisions')[0].path.split('/').slice(-2)[0]);
    expect(typeId).toMatch(UUID);
    expect(lastBody(backend, '/revisions')).toEqual({
      version: 0,
      label: 'Synthetic rendered examination',
      modality: 'CT',
      durationSeconds: 1200,
      equipmentCategory: 'RADIOLOGY_EQUIPMENT',
      equipmentCapability: 'IMAGING_SUPPORT',
      specializationId: RAD.specialization,
      requiresStudy: true,
      requirements: [{ code: 'SYN_STEP_R', label: 'Synthetic rendered step', required: true, validityMinutes: 45 }],
    });
    // The catalog is re-read: the published type is listed at version 1.
    expect(await screen.findByTestId(`rad-admin-row-${typeId}`)).toBeTruthy();
    expect(screen.getByTestId(`rad-admin-version-${typeId}`)).toBeTruthy();
  });

  it('a listed type is deactivated only after confirming, with its exact version and code', async () => {
    const backend = backendFor(ADMIN);
    const typeB = (await radiologyApiAs(backend, ADMIN).catalogPage(RAD.radDept)({ cursor: null, limit: 20 })).items.find((c) => c.typeId === RAD.typeB)!;
    await openInApp({ actor: ADMIN, url: '/radiology/catalog-admin', backend });
    await type('rad-admin-department', RAD.radDept);
    await pressConfirmed(backend, `rad-cmd-deactivate-${RAD.typeB}`, `rad-admin-actions-${RAD.typeB}`, `/departments/${RAD.radDept}/catalog`);
    expect(lastBody(backend, `/departments/${RAD.radDept}/catalog`)).toEqual({ version: typeB.version, code: typeB.code, active: false });
    // An inactive type is no longer listed (the catalog lists active types only).
    await waitFor(() => expect(screen.queryByTestId(`rad-admin-row-${RAD.typeB}`)).toBeNull());
    expect(await screen.findByTestId(`rad-admin-row-${RAD.typeA}`)).toBeTruthy();
  });

  it('the catalog lists the active types of a typed department only; a type opens its immutable revision with its requirements', async () => {
    const backend = backendFor(DOCTOR);
    await openInApp({ actor: DOCTOR, url: '/radiology/catalog', backend });
    expect(await screen.findByTestId('rad-catalog-no-discovery')).toBeTruthy();
    // Nothing is read before a valid department identifier is typed.
    await type('rad-catalog-department', 'not-an-id');
    expect(await screen.findByText('Enter a valid UUID identifier.')).toBeTruthy();
    expect(backend.calls.filter((c) => c.path.endsWith('/catalog'))).toEqual([]);
    await type('rad-catalog-department', RAD.radDept);
    expect(await screen.findByTestId(`rad-catalog-${RAD.typeA}`)).toBeTruthy();
    expect(screen.getByTestId(`rad-catalog-${RAD.typeB}`)).toBeTruthy();
    expect(screen.queryByTestId(`rad-catalog-${RAD.typeRetired}`)).toBeNull();
    await press(`rad-catalog-${RAD.typeA}`);
    expect(await screen.findByTestId('rad-revision-card')).toBeTruthy();
    expect(screen.getByTestId('rad-revision-card-requirements')).toBeTruthy();
    expect(screen.getByText('Synthetic projection examination A', { exact: false })).toBeTruthy();
    expect(backend.calls.some((c) => c.method === 'GET' && c.path.endsWith(`/catalog/revisions/${RAD.revA}`))).toBe(true);
  });

  it('a revision without requirements says so; an unknown revision is not found', async () => {
    const backend = backendFor(DOCTOR);
    await openInApp({ actor: DOCTOR, url: `/radiology/revisions/${RAD.revB}`, backend });
    expect(await screen.findByTestId('rad-revision-card-no-requirements')).toBeTruthy();
    await act(async () => {
      router.push(`/radiology/revisions/${RAD.patient2}` as Parameters<typeof router.push>[0]);
    });
    expect(await screen.findByTestId('rad-revision-not-found')).toBeTruthy();
  });
});

describe('item review, operator offer, response and reporter', () => {
  it('radiology accepts, offers the operator, the offered operator accepts with the returned identifier, and the reporter is named', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'CREATED');
    await openInApp({ actor: OP_A, url: itemUrl(flow), backend });
    expect(await screen.findByTestId('rad-item-header')).toBeTruthy();
    // A rejection needs an explicit reason: only the acceptance is offered until one is chosen.
    expect(screen.queryByTestId('rad-cmd-review-reject')).toBeNull();
    await pressSent(backend, 'rad-cmd-review-accept', '/review');
    expect(lastBody(backend, '/review')).toEqual({ version: 1, accept: true });
    await type('rad-assign-operator-staff', RAD.operatorA);
    await pressSent(backend, 'rad-cmd-assign-operator', '/assignments');
    expect(lastBody(backend, '/assignments')).toEqual({ version: 2, staffId: RAD.operatorA, replaceActive: false });
    // The contract returns the assignment identifier only to the assigner: it is shown (and survives the
    // re-read that follows the offer), never guessed.
    expect(await screen.findByTestId('rad-item-offered-assignment')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('rad-item-header')).toBeTruthy());
    const message = String(screen.getByText(/The assignment was offered with identifier/).props.children);
    const assignmentId = message.match(UUID)![0];
    expect(message).toBe(`The assignment was offered with identifier ${assignmentId}. The operator needs this identifier to respond.`);
    await type('rad-respond-assignment', assignmentId);
    await pressSent(backend, 'rad-cmd-respond-accept', '/response');
    expect(postsTo(backend, '/response')[0].path).toContain(`/items/${flow.itemId}/assignments/${assignmentId}/response`);
    expect(lastBody(backend, '/response')).toEqual({ version: 3, accept: true });
    await type('rad-assign-reporter-staff', RAD.radiologistA);
    await pressSent(backend, 'rad-cmd-assign-reporter', '/reporter');
    expect(lastBody(backend, '/reporter')).toEqual({ version: 4, staffId: RAD.radiologistA });
    expect((await readOrder(backend, flow.orderId)).version).toBe(5);
  });

  it('a review rejection needs an explicit reason and asks first', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'CREATED');
    await openInApp({ actor: OP_A, url: itemUrl(flow), backend });
    await press('rad-review-reason-ORDERING_REVIEW');
    await pressConfirmed(backend, 'rad-cmd-review-reject', 'rad-item-actions', '/review');
    expect(lastBody(backend, '/review')).toEqual({ version: 1, accept: false, reason: 'ORDERING_REVIEW' });
    expect(await screen.findByTestId('rad-item-no-commands')).toBeTruthy();
  });

  it('Care cancels an unstarted item with an explicit reason after confirming', async () => {
    const backend = backendFor(DOCTOR);
    const flow = await radOrderTo(backend, 'CREATED');
    await openInApp({ actor: DOCTOR, url: itemUrl(flow), backend });
    expect(await screen.findByTestId('rad-item-header')).toBeTruthy();
    expect(screen.queryByTestId('rad-cmd-cancel-item')).toBeNull();
    await press('rad-cancel-reason-DUPLICATE_REQUEST');
    await pressConfirmed(backend, 'rad-cmd-cancel-item', 'rad-item-actions', '/cancellation');
    expect(lastBody(backend, '/cancellation')).toEqual({ version: 1, reason: 'DUPLICATE_REQUEST' });
    expect(await screen.findByTestId('rad-item-no-commands')).toBeTruthy();
  });
});

describe('scheduling on the canonical reservation', () => {
  it('the room and the hospital wall time are explicit; a listed candidate is chosen explicitly; the schedule opens afterwards', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'REPORTER');
    const version = await versionOf(backend, flow, OP_A);
    await openInApp({ actor: OP_A, url: itemUrl(flow, '/schedule'), backend });
    expect(await screen.findByTestId('rad-schedule-fields')).toBeTruthy();
    expect(screen.getByTestId('rad-schedule-incomplete')).toBeTruthy();
    await type('rad-schedule-room', RAD.room1);
    await type('rad-schedule-start-date', '2027-05-10');
    await type('rad-schedule-start-time', '10:00');
    // The candidates are a projection; none is pre-selected.
    expect(await screen.findByTestId(`rad-candidate-${RAD.modality1}`)).toBeTruthy();
    expect(screen.queryByTestId('rad-cmd-schedule')).toBeNull();
    await press(`rad-candidate-${RAD.modality1}`);
    await pressSent(backend, 'rad-cmd-schedule', `/items/${flow.itemId}/schedules`);
    const body = lastBody(backend, `/items/${flow.itemId}/schedules`) as { version: number; assetId: string; roomId: string; startsAt: string };
    expect(body).toMatchObject({ version, assetId: RAD.modality1, roomId: RAD.room1 });
    expect(Object.keys(body).sort()).toEqual(['assetId', 'roomId', 'startsAt', 'version']);
    // 10:00 in Europe/Berlin (summer time) is 08:00 UTC.
    expect(Date.parse(body.startsAt)).toBe(Date.UTC(2027, 4, 10, 8, 0));
    expect(await screen.findByTestId('rad-schedule-card')).toBeTruthy();
  });

  it('a reschedule names the previous schedule, asks first and opens the replacement', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'SCHEDULED');
    const version = await versionOf(backend, flow, OP_A);
    await openInApp({ actor: OP_A, url: itemUrl(flow, '/schedule'), backend });
    expect(await screen.findByTestId('rad-schedule-fields')).toBeTruthy();
    await type('rad-schedule-room', RAD.room1);
    await type('rad-schedule-start-date', '2027-05-10');
    await type('rad-schedule-start-time', '12:00');
    await press(`rad-candidate-${RAD.modality1}`);
    await pressConfirmed(backend, 'rad-cmd-reschedule', 'rad-schedule-actions', '/rescheduling');
    const body = lastBody(backend, '/rescheduling') as { startsAt: string };
    expect(body).toMatchObject({ version, assetId: RAD.modality1, roomId: RAD.room1, previousScheduleId: flow.scheduleId });
    expect(Date.parse(body.startsAt)).toBe(Date.UTC(2027, 4, 10, 10, 0));
    expect(await screen.findByTestId('rad-schedule-card')).toBeTruthy();
  });

  it('an unstarted schedule is cancelled only after confirming', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'SCHEDULED');
    const version = await versionOf(backend, flow, OP_A);
    await openInApp({ actor: OP_A, url: scheduleUrl(flow), backend });
    await pressConfirmed(backend, 'rad-cmd-cancel-schedule', 'rad-schedule-actions', '/disposition');
    expect(lastBody(backend, '/disposition')).toEqual({ version, missed: false });
    await waitFor(() => expect(screen.queryByTestId('rad-cmd-cancel-schedule')).toBeNull());
    expect(await screen.findByTestId('rad-schedule-card')).toBeTruthy();
  });
});

describe('preparation, clearance, arrival and transport', () => {
  it('Care records preparation evidence for an explicitly chosen requirement and readiness', async () => {
    const backend = backendFor(DOCTOR);
    const flow = await radOrderTo(backend, 'SCHEDULED');
    const version = await versionOf(backend, flow, DOCTOR);
    await openInApp({ actor: DOCTOR, url: scheduleUrl(flow), backend });
    expect(await screen.findByTestId('rad-preparation-form')).toBeTruthy();
    await press(`rad-preparation-requirement-${RAD.reqFasting}`);
    expect(screen.queryByTestId('rad-cmd-preparation')).toBeNull();
    await press('rad-preparation-ready-yes');
    await pressSent(backend, 'rad-cmd-preparation', '/preparation');
    expect(lastBody(backend, '/preparation')).toEqual({ version, requirementId: RAD.reqFasting, ready: true });
    expect(await screen.findByTestId(`rad-requirement-${RAD.reqFasting}`)).toBeTruthy();
  });

  it('the radiologist records the clearance decision after confirming', async () => {
    const backend = backendFor(RAD_A);
    const flow = await radOrderTo(backend, 'PREPARED');
    const version = await versionOf(backend, flow, RAD_A);
    await openInApp({ actor: RAD_A, url: scheduleUrl(flow), backend });
    expect(await screen.findByTestId('rad-preparation')).toBeTruthy();
    expect(screen.queryByTestId('rad-cmd-clearance')).toBeNull();
    await press('rad-clearance-approved-yes');
    await pressConfirmed(backend, 'rad-cmd-clearance', 'rad-preparation-actions', '/clearance');
    expect(lastBody(backend, '/clearance')).toEqual({ version, approved: true });
  });

  it('radiology confirms the arrival with the order patient, encounter and the scheduled room after confirming', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'CLEARED');
    const version = await versionOf(backend, flow, OP_A);
    await openInApp({ actor: OP_A, url: scheduleUrl(flow), backend });
    await pressConfirmed(backend, 'rad-cmd-arrival', 'rad-preparation-actions', '/arrival');
    expect(lastBody(backend, '/arrival')).toEqual({ version, patientId: RAD.patient1, encounterId: RAD.encounter1, roomId: RAD.room1 });
    await waitFor(() => expect(screen.queryByTestId('rad-cmd-arrival')).toBeNull());
  });

  it('Care links an Internal Transport request as the outbound leg; the link is shown as returned', async () => {
    const backend = backendFor(IT_CARE);
    const flow = await radOrderTo(backend, 'CLEARED', { context: { actor: IT_CARE, patientId: IT.patient1, encounterId: IT.enc1, sourceDepartmentId: IT.deptA } });
    const outbound = await createRequest(backend, temporaryDraft({ destinationRoomId: RAD.room1, modeId: IT.modeWalk }));
    const version = await versionOf(backend, flow, IT_CARE);
    await openInApp({ actor: IT_CARE, url: scheduleUrl(flow), backend });
    expect(await screen.findByTestId('rad-link-form')).toBeTruthy();
    expect(screen.getByTestId('rad-transport-none')).toBeTruthy();
    await type('rad-link-request', outbound);
    // The leg is explicit.
    expect(screen.queryByTestId('rad-cmd-link')).toBeNull();
    await press('rad-link-leg-OUTBOUND');
    await pressSent(backend, 'rad-cmd-link', '/transport-links');
    expect(lastBody(backend, '/transport-links')).toEqual({ version, transportRequestId: outbound, leg: 'OUTBOUND' });
    expect(await screen.findByTestId('rad-link-OUTBOUND')).toBeTruthy();
    expect(screen.queryByTestId('rad-link-stale-OUTBOUND')).toBeNull();
  });
});

describe('execution and study metadata', () => {
  it('the operator starts and completes after confirming each; the study metadata is registered without an image or link', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'ARRIVED');
    const version = await versionOf(backend, flow, OP_A);
    const advance = Date.parse(flow.startsAt) + 1000 - backend.now();
    if (advance > 0) backend.advance(advance);
    await openInApp({ actor: OP_A, url: scheduleUrl(flow), backend });
    await pressConfirmed(backend, 'rad-cmd-start', 'rad-schedule-actions', '/start');
    expect(lastBody(backend, '/start')).toEqual({ version });
    await pressConfirmed(backend, 'rad-cmd-complete', 'rad-schedule-actions', '/outcome');
    expect(lastBody(backend, '/outcome')).toEqual({ version: version + 1, interrupted: false });
    expect(await screen.findByTestId('rad-study-form')).toBeTruthy();
    expect(screen.getByTestId('rad-study-incomplete')).toBeTruthy();
    await type('rad-study-sourceSystem', 'syn_source');
    await type('rad-study-accession', 'syn-rad-r01');
    // An external source needs its external identifier (the published LOCAL rule).
    expect(screen.queryByTestId('rad-cmd-register-study')).toBeNull();
    await type('rad-study-externalId', 'syn-rad-r01');
    await pressSent(backend, 'rad-cmd-register-study', '/studies');
    expect(lastBody(backend, '/studies')).toEqual({ version: version + 2, patientId: RAD.patient1, encounterId: RAD.encounter1, sourceSystem: 'SYN_SOURCE', accession: 'SYN-RAD-R01', externalId: 'syn-rad-r01' });
    expect(await screen.findByText(/SYN-RAD-R01/)).toBeTruthy();
  });
});

describe('report versions, verification, release and correction', () => {
  const NARRATIVE_TYPED = '  Synthetic rendered narrative,\nline two — kept exactly.  ';

  it('the assigned author records the narrative exactly as typed with the chosen study, then submits it', async () => {
    const backend = backendFor(RAD_A);
    const flow = await radOrderTo(backend, 'STUDY');
    const version = await versionOf(backend, flow, RAD_A);
    await openInApp({ actor: RAD_A, url: itemUrl(flow, '/report'), backend });
    expect(await screen.findByTestId('rad-entry-form')).toBeTruthy();
    expect(screen.getByTestId('rad-report-none')).toBeTruthy();
    await type('rad-entry-narrative', '   ');
    expect(screen.queryByTestId('rad-cmd-record')).toBeNull();
    await type('rad-entry-narrative', NARRATIVE_TYPED);
    await press(`rad-entry-study-${flow.studyId}`);
    await pressSent(backend, 'rad-cmd-record', `/items/${flow.itemId}/report-versions`);
    expect(lastBody(backend, `/items/${flow.itemId}/report-versions`)).toEqual({ version, studyId: flow.studyId, narrative: NARRATIVE_TYPED });
    backend.setActor(RAD_A);
    const [recorded] = ok(await radiologyApiAs(backend, RAD_A).allVersions(flow.itemId)).versions;
    expect(recorded.narrative).toBe(NARRATIVE_TYPED);
    await pressSent(backend, `rad-cmd-submit-${recorded.versionId}`, '/submission');
    expect(lastBody(backend, '/submission')).toEqual({ version: version + 1 });
    await waitFor(() => expect(screen.queryByTestId(`rad-cmd-submit-${recorded.versionId}`)).toBeNull());
  });

  it('another radiologist approves after confirming, then releases with an explicit importance after confirming', async () => {
    const backend = backendFor(RAD_B);
    const flow = await radOrderTo(backend, 'SUBMITTED');
    const version = await versionOf(backend, flow, RAD_B);
    const vid = flow.versionId!;
    await openInApp({ actor: RAD_B, url: itemUrl(flow, '/report'), backend });
    expect(await screen.findByTestId(`rad-version-${vid}`)).toBeTruthy();
    expect(screen.queryByTestId(`rad-cmd-reject-${vid}`)).toBeNull();
    await pressConfirmed(backend, `rad-cmd-approve-${vid}`, `rad-version-actions-${vid}`, '/verification');
    expect(lastBody(backend, '/verification')).toEqual({ version, approve: true });
    expect(await screen.findByTestId(`rad-release-form-${vid}`)).toBeTruthy();
    expect(screen.queryByTestId(`rad-cmd-release-${vid}`)).toBeNull();
    await press(`rad-release-important-${vid}-no`);
    await pressConfirmed(backend, `rad-cmd-release-${vid}`, `rad-version-actions-${vid}`, '/release');
    expect(lastBody(backend, '/release')).toEqual({ version: version + 1, important: false });
    await waitFor(() => expect(screen.queryByTestId(`rad-release-form-${vid}`)).toBeNull());
  });

  it('a verification rejection needs an explicit reason and asks first', async () => {
    const backend = backendFor(RAD_B);
    const flow = await radOrderTo(backend, 'SUBMITTED');
    const version = await versionOf(backend, flow, RAD_B);
    const vid = flow.versionId!;
    await openInApp({ actor: RAD_B, url: itemUrl(flow, '/report'), backend });
    await press(`rad-verify-reason-${vid}-EVIDENCE_REVIEW`);
    await pressConfirmed(backend, `rad-cmd-reject-${vid}`, `rad-version-actions-${vid}`, '/verification');
    expect(lastBody(backend, '/verification')).toEqual({ version, approve: false, reason: 'EVIDENCE_REVIEW' });
    await waitFor(() => expect(screen.queryByTestId(`rad-cmd-approve-${vid}`)).toBeNull());
  });

  it('a correction names the effective release and an explicit reason, and asks first', async () => {
    const backend = backendFor(RAD_A);
    const flow = await radOrderTo(backend, 'RELEASED');
    const version = await versionOf(backend, flow, RAD_A);
    await openInApp({ actor: RAD_A, url: itemUrl(flow, '/report'), backend });
    expect(await screen.findByTestId('rad-entry-form')).toBeTruthy();
    expect(screen.queryByTestId('rad-cmd-record')).toBeNull();
    await type('rad-entry-narrative', 'Synthetic corrected narrative R.');
    await press(`rad-entry-study-${flow.studyId}`);
    expect(screen.queryByTestId('rad-cmd-correct')).toBeNull();
    await press('rad-correct-reason-DOCUMENTATION_CORRECTION');
    await pressConfirmed(backend, 'rad-cmd-correct', 'rad-entry-actions', '/corrections');
    expect(lastBody(backend, '/corrections')).toEqual({ version, studyId: flow.studyId, narrative: 'Synthetic corrected narrative R.', priorReleaseId: flow.releaseId, reason: 'DOCUMENTATION_CORRECTION' });
    await waitFor(() => expect(screen.queryByTestId('rad-entry-form')).toBeNull());
  });
});

describe('order closure', () => {
  it('radiology closes an order whose items are settled, after confirming; nothing is offered afterwards', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'RELEASED');
    const version = await versionOf(backend, flow, OP_A);
    await openInApp({ actor: OP_A, url: `/radiology/orders/${flow.orderId}`, backend });
    expect(await screen.findByTestId('rad-order-header')).toBeTruthy();
    await pressConfirmed(backend, 'rad-cmd-close', 'rad-order-actions', '/completion');
    expect(lastBody(backend, '/completion')).toEqual({ version });
    expect(await screen.findByTestId('rad-order-no-commands')).toBeTruthy();
  });

  it('P16.08 INT-49 (MOB-RAD-27): a closure refused because items are unresolved reads as a business-state refusal, not as a concurrent change', async () => {
    const backend = backendFor(OP_A);
    const flow = await radOrderTo(backend, 'CREATED');
    const version = await versionOf(backend, flow, OP_A);
    await openInApp({ actor: OP_A, url: `/radiology/orders/${flow.orderId}`, backend });
    expect(await screen.findByTestId('rad-order-header')).toBeTruthy();
    await pressConfirmed(backend, 'rad-cmd-close', 'rad-order-actions', '/completion');
    // The server answers 409 BUSINESS_STATE_CONFLICT (unresolved item); the runner names it as such.
    expect(await screen.findByTestId('rad-order-actions-conflict-businessState')).toBeTruthy();
    expect(screen.getAllByText('Not allowed in the current state').length).toBeGreaterThan(0);
    expect(screen.queryByText('Changed by someone else')).toBeNull();
    expect(screen.queryByText('Data has changed – refresh')).toBeNull();
    expect(postsTo(backend, '/completion')).toHaveLength(1);
    expect(await versionOf(backend, flow, OP_A)).toBe(version);
  });
});
