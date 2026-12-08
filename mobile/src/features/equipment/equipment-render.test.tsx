/**
 * P16.08-B rendered flows of every Equipment and Maintenance form and
 * command screen, through expo-router with the real root navigator, the
 * real session controller, the REAL typed client and the real screens
 * (same harness as equipment-ui.test.tsx).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/equipment-flow.ts). Synthetic identifiers
 * only.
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
import { allItems, assetStep, createCorrective, driveMaintenance, equipmentApiAs, ok, readAsset, readMaintenance } from '@/test-utils/equipment-flow';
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

const { hospitalAdmin: HOSP, deptAdminA: ADMIN_A, techA1: TECH_A1, techA2: TECH_A2 } = EQ_ACTORS;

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

const postsTo = (b: ServicesBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));
const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
const type = async (testID: string, text: string) => fireEvent.changeText(await screen.findByTestId(testID), text);
/** Presses a consequential command, checks nothing was sent before the confirmation, then confirms. */
async function pressConfirmed(backend: ServicesBackend, testID: string, runner: string, suffix: string) {
  await press(testID);
  expect(await screen.findByTestId(`${runner}-dialog`)).toBeTruthy();
  expect(postsTo(backend, suffix)).toEqual([]);
  await press(`${runner}-dialog-confirm`);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(1));
}
/** Presses a non-consequential command (no dialog) and waits for its single send. */
async function pressSent(backend: ServicesBackend, testID: string, suffix: string) {
  await press(testID);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(1));
}

describe('registration and catalog', () => {
  it('registration needs an explicit category and a valid code, sends exactly the published body and opens the asset as not usable', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: '/equipment/register', backend });
    expect(await screen.findByTestId('eq-register-form')).toBeTruthy();
    expect(screen.getByTestId('eq-register-incomplete')).toBeTruthy();
    expect(screen.queryByTestId('eq-register-submit')).toBeNull();
    // The inactive category is not offered.
    expect(screen.queryByTestId(`eq-register-category-${EQ.catEmergency}`)).toBeNull();
    await type('eq-register-code', 'bad code');
    expect(await screen.findByText('Use capital letters, digits and _ . : -')).toBeTruthy();
    await type('eq-register-code', 'GEN-300');
    await type('eq-register-name', 'Synthetic pump 300');
    await type('eq-register-model', 'SM-3');
    await type('eq-register-steward', EQ.deptA);
    await press(`eq-register-category-${EQ.catGeneral}`);
    expect(screen.getByTestId('eq-register-rules-registeredNotServiceable')).toBeTruthy();
    await pressSent(backend, 'eq-register-submit', '/equipment/assets');
    expect(postsTo(backend, '/equipment/assets')[0].body).toEqual({ categoryId: EQ.catGeneral, assetCode: 'GEN-300', displayName: 'Synthetic pump 300', model: 'SM-3', stewardDepartmentId: EQ.deptA });
    expect(await screen.findByTestId('eq-asset-header')).toBeTruthy();
    expect(screen.getAllByText('Condition unknown').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not usable').length).toBeGreaterThan(0);
  });

  it('the hospital administrator publishes a checklist revision (confirmed) and configures a category', async () => {
    const backend = createServicesBackend({ actor: HOSP });
    await openInApp({ actor: HOSP, url: '/equipment/catalog', backend });
    await press(`eq-category-${EQ.catGeneral}`);
    expect(await screen.findByTestId('eq-checklist-card')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-publish-checklist')).toBeNull();
    await type('eq-publish-code', 'POWER_TEST');
    await type('eq-publish-label', 'Power-on self test');
    await press('eq-publish-mandatory');
    await press('eq-publish-add');
    expect(await screen.findByTestId('eq-publish-item-POWER_TEST')).toBeTruthy();
    expect(screen.getByTestId('eq-publish-rules-revisionInvalidatesReleases')).toBeTruthy();
    await pressConfirmed(backend, 'eq-cmd-publish-checklist', 'eq-publish-actions', '/checklist-revisions');
    expect(postsTo(backend, '/checklist-revisions')[0].body).toEqual({ version: 1, items: [{ code: 'POWER_TEST', label: 'Power-on self test', mandatory: true }] });
    await waitFor(() => expect(screen.getByText('Checklist, revision 2')).toBeTruthy());
    // Configure a new category.
    await press('eq-configure-code-RADIOLOGY_EQUIPMENT');
    expect(screen.getByText('Creates a new category.')).toBeTruthy();
    await type('eq-configure-name', 'Radiology equipment');
    expect(screen.queryByTestId('eq-cmd-configure-category')).toBeNull();
    await press('eq-configure-active-true');
    await pressSent(backend, 'eq-cmd-configure-category', '/equipment/categories');
    expect(postsTo(backend, '/equipment/categories')[0].body).toEqual({ version: 0, code: 'RADIOLOGY_EQUIPMENT', name: 'Radiology equipment', active: true });
    expect(ok(await equipmentApiAs(backend, HOSP).categories()).some((c) => c.code === 'RADIOLOGY_EQUIPMENT')).toBe(true);
  });
});

describe('asset commands, reservations, inspection and restoration', () => {
  it('a defect report needs an explicit severity and description and is sent without a dialog', async () => {
    const backend = createServicesBackend({ actor: TECH_A1 });
    const { version } = await readAsset(backend, EQ.monitor1, TECH_A1);
    await openInApp({ actor: TECH_A1, url: `/equipment/assets/${EQ.monitor1}`, backend });
    expect(await screen.findByTestId('eq-defect-form')).toBeTruthy();
    await type('eq-defect-description', 'Synthetic cracked housing');
    expect(screen.queryByTestId('eq-cmd-report-defect')).toBeNull();
    await press('eq-defect-severity-URGENT');
    await pressSent(backend, 'eq-cmd-report-defect', '/defects');
    expect(postsTo(backend, '/defects')[0].body).toEqual({ version, severity: 'URGENT', description: 'Synthetic cracked housing' });
    await waitFor(() => expect(screen.getAllByText('Defect reported').length).toBeGreaterThan(0));
    // The technician holds no restriction, custody or restoration code.
    expect(screen.queryByTestId('eq-restrict-reason')).toBeNull();
    expect(screen.queryByTestId('eq-cmd-retire')).toBeNull();
  });

  it('an OPERATIONS hold is shown held (not in use); only the caller’s own hold is released, with confirmation', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.monitor1}/reservations`, backend });
    expect(await screen.findByTestId('eq-reservations-empty')).toBeTruthy();
    // The administrator is offered operations only (no inspection code).
    expect(screen.queryByTestId('eq-cmd-reserve-inspection')).toBeNull();
    await pressSent(backend, 'eq-cmd-reserve-operations', '/reservations');
    expect(postsTo(backend, '/reservations')[0].body).toMatchObject({ purpose: 'OPERATIONS' });
    expect(await screen.findByText('Held (not in use)')).toBeTruthy();
    const hold = (await equipmentApiAs(backend, ADMIN_A).reservationsPage(EQ.monitor1)({ cursor: null, limit: 20 })).items[0].reservationId;
    await press(`eq-reservation-${hold}`);
    await pressConfirmed(backend, 'eq-cmd-release', 'eq-reservations-actions', '/release');
    await waitFor(() => expect(screen.getAllByText('Released').length).toBeGreaterThan(0));
    expect((await readAsset(backend, EQ.monitor1)).reserved).toBe(false);
  });

  it('inspection under the caller’s hold: every outcome is an explicit choice; the result is recorded, not a release', async () => {
    const backend = createServicesBackend({ actor: TECH_A1 });
    const hold = await assetStep(backend, TECH_A1, EQ.newAsset, (a) => ({ kind: 'reserve', assetId: a.assetId, version: a.version, purpose: 'INSPECTION' }));
    const { version } = await readAsset(backend, EQ.newAsset, TECH_A1);
    await openInApp({ actor: TECH_A1, url: `/equipment/assets/${EQ.newAsset}/inspection`, backend });
    expect(await screen.findByTestId('eq-inspection-form')).toBeTruthy();
    expect(screen.getByTestId('eq-inspection-select-hold')).toBeTruthy();
    await press(`eq-reservation-${hold}`);
    await press('eq-inspection-item-FRAME_INTACT-PASS');
    await press('eq-inspection-item-SAFETY_CHECK-PASS');
    await pressSent(backend, 'eq-cmd-record-inspection', '/inspections');
    const revision = (await readAsset(backend, EQ.newAsset, TECH_A1)).checklistRevisionId;
    expect(postsTo(backend, '/inspections')[0].body).toEqual({ version, reservationId: hold, revisionId: revision, results: { FRAME_INTACT: 'PASS', SAFETY_CHECK: 'PASS' } });
    expect((await readAsset(backend, EQ.newAsset, TECH_A1)).technicalCondition).toBe('UNKNOWN');
  });

  it('the authorized return to service is a separate, confirmed act on a passed inspection', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const hold = await assetStep(backend, TECH_A1, EQ.newAsset, (a) => ({ kind: 'reserve', assetId: a.assetId, version: a.version, purpose: 'INSPECTION' }));
    const inspectionId = await assetStep(backend, TECH_A1, EQ.newAsset, (a) => ({ kind: 'recordInspection', assetId: a.assetId, version: a.version, reservationId: hold, revisionId: a.checklistRevisionId!, results: allItems('PASS') }));
    await assetStep(backend, TECH_A1, EQ.newAsset, (a) => ({ kind: 'release', assetId: a.assetId, version: a.version, reservationId: hold }));
    const { version } = await readAsset(backend, EQ.newAsset);
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.newAsset}/history`, backend });
    expect(await screen.findByTestId('eq-history-events')).toBeTruthy();
    await press('eq-history-kind-inspection');
    expect(await screen.findByTestId('eq-restore-rules-restoreOtherPerson')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-restore')).toBeNull();
    await press(`eq-inspection-${inspectionId}`);
    await pressConfirmed(backend, 'eq-cmd-restore', 'eq-restore-actions', '/return-to-service');
    expect(postsTo(backend, '/return-to-service')[0].body).toEqual({ version, inspectionId });
    // The re-read asset is eligible: restoration is no longer offered.
    await waitFor(() => expect(screen.queryByTestId('eq-restore-rules')).toBeNull());
    expect((await readAsset(backend, EQ.newAsset)).eligible).toBe(true);
  });
});

describe('preventive schedule and new maintenance', () => {
  it('a schedule is configured (confirmed) and an occurrence generated for a date in the hospital zone', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.monitor1}/schedule`, backend });
    expect(await screen.findByTestId('eq-schedule-none')).toBeTruthy();
    await type('eq-schedule-department', EQ.deptA);
    await type('eq-schedule-start', '2027-05-01');
    await type('eq-schedule-end', '2027-08-01');
    await type('eq-schedule-interval', '7');
    expect(screen.queryByTestId('eq-cmd-configure-schedule')).toBeNull();
    await press('eq-schedule-active-true');
    await pressConfirmed(backend, 'eq-cmd-configure-schedule', 'eq-schedule-actions', '/preventive-schedule');
    expect(postsTo(backend, '/preventive-schedule')[0].body).toEqual({ version: 0, departmentId: EQ.deptA, active: true, startDate: '2027-05-01', endDate: '2027-08-01', intervalDays: 7 });
    expect(await screen.findByTestId('eq-schedule-card')).toBeTruthy();
    expect(screen.getAllByText(/Europe\/Berlin/).length).toBeGreaterThan(0);
    await type('eq-generate-due', '2027-05-08');
    await pressSent(backend, 'eq-cmd-generate', '/occurrences');
    expect(postsTo(backend, '/occurrences')[0].body).toEqual({ version: 0, dueDate: '2027-05-08' });
    expect(await screen.findByText(/2027-05-08/)).toBeTruthy();
  });

  it('a corrective request needs an explicit kind and an open defect; it opens the new request', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const { version } = await readAsset(backend, EQ.analyzer1);
    await openInApp({ actor: ADMIN_A, url: `/equipment/assets/${EQ.analyzer1}/new-maintenance`, backend });
    expect(await screen.findByTestId('eq-new-maintenance-form')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-create-maintenance')).toBeNull();
    await press('eq-new-maintenance-kind-CORRECTIVE');
    expect(screen.queryByTestId('eq-cmd-create-maintenance')).toBeNull();
    await press(`eq-defect-${EQ.defect1}`);
    await pressSent(backend, 'eq-cmd-create-maintenance', '/equipment/maintenance');
    expect(postsTo(backend, '/equipment/maintenance')[0].body).toEqual({ version, assetId: EQ.analyzer1, departmentId: EQ.deptA, kind: 'CORRECTIVE', defectId: EQ.defect1 });
    expect(await screen.findByTestId('eq-request-header')).toBeTruthy();
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);
  });
});

describe('maintenance lifecycle', () => {
  it('assignment: the administrator picks a technician of the department and confirms', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await openInApp({ actor: ADMIN_A, url: `/equipment/maintenance/${req}`, backend });
    await press('eq-request-link-assignment');
    expect(await screen.findByTestId(`eq-worker-${EQ.techA1}`)).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-assign')).toBeNull();
    await press(`eq-worker-${EQ.techA1}`);
    await pressConfirmed(backend, 'eq-cmd-assign', 'eq-assignment-actions', '/assignments');
    expect(postsTo(backend, '/assignments')[0].body).toEqual({ version: 0, staffId: EQ.techA1, replaceActive: false });
    expect(await screen.findByTestId('eq-assignment-replaces')).toBeTruthy();
  });

  it('the offered technician accepts without a dialog, then starts with confirmation and records work', async () => {
    const backend = createServicesBackend({ actor: TECH_A1 });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await driveMaintenance(backend, req, 'ASSIGNED');
    await openInApp({ actor: TECH_A1, url: `/equipment/maintenance/${req}`, backend });
    await pressSent(backend, 'eq-cmd-accept', '/response');
    expect(postsTo(backend, '/response')[0].body).toEqual({ version: 1, accept: true });
    expect(await screen.findByTestId('eq-request-rules-startNeedsRestriction')).toBeTruthy();
    await pressConfirmed(backend, 'eq-cmd-start', 'eq-request-actions', '/start');
    expect(postsTo(backend, '/start')[0].body).toEqual({ version: 2 });
    expect(await screen.findByTestId('eq-request-rules-submitNeedsInspection')).toBeTruthy();
    expect(screen.getByTestId('eq-request-link-inspection')).toBeTruthy();
    await type('eq-work-description', 'Synthetic part replaced');
    await pressSent(backend, 'eq-cmd-record-work', '/work-records');
    expect(postsTo(backend, '/work-records')[0].body).toEqual({ version: 3, description: 'Synthetic part replaced' });
    expect((await readMaintenance(backend, req, TECH_A1)).taskStatus).toBe('IN_PROGRESS');
  });

  it('the technician submits (confirmed); the submitter is not offered verification; another technician approves', async () => {
    const backend = createServicesBackend({ actor: TECH_A1 });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await driveMaintenance(backend, req, 'WORKED');
    const m = await readMaintenance(backend, req, TECH_A1);
    await openInApp({ actor: TECH_A1, url: `/equipment/maintenance/${req}`, backend });
    await pressConfirmed(backend, 'eq-cmd-submit', 'eq-request-actions', '/submissions');
    expect(postsTo(backend, '/submissions')[0].body).toEqual({ version: m.version, inspectionId: m.inspectionId });
    expect(await screen.findByTestId('eq-request-own-verification')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-approve')).toBeNull();
  });

  it('verification: a rejection needs an explicit reason; approval is confirmed and says it is not a return to service', async () => {
    const backend = createServicesBackend({ actor: TECH_A2 });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await driveMaintenance(backend, req, 'PENDING_VERIFICATION');
    const m = await readMaintenance(backend, req, TECH_A2);
    await openInApp({ actor: TECH_A2, url: `/equipment/maintenance/${req}`, backend });
    expect(await screen.findByTestId('eq-cmd-approve')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-reject')).toBeNull();
    expect(screen.getByTestId('eq-request-rules-approveNotRestoration')).toBeTruthy();
    await press('eq-reject-reason-INCOMPLETE_WORK');
    expect(await screen.findByTestId('eq-cmd-reject')).toBeTruthy();
    await pressConfirmed(backend, 'eq-cmd-approve', 'eq-request-actions', '/verification');
    expect(postsTo(backend, '/verification')[0].body).toEqual({ version: m.version, decision: 'APPROVE' });
    await waitFor(() => expect(screen.getAllByText('Verified').length).toBeGreaterThan(0));
    expect((await readAsset(backend, EQ.analyzer1)).eligible).toBe(false);
  });

  it('completion is confirmed, keeps the asset not usable, and the history lists work and verification', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await driveMaintenance(backend, req, 'VERIFIED');
    const m = await readMaintenance(backend, req);
    await openInApp({ actor: ADMIN_A, url: `/equipment/maintenance/${req}`, backend });
    expect(await screen.findByTestId('eq-request-rules-completeNotRestoration')).toBeTruthy();
    await pressConfirmed(backend, 'eq-cmd-complete', 'eq-request-actions', '/finish');
    expect(postsTo(backend, '/finish')[0].body).toEqual({ version: m.version, cancel: false });
    expect(await screen.findByTestId('eq-request-rules-completedStillNeedsRestoration')).toBeTruthy();
    expect((await readAsset(backend, EQ.analyzer1)).eligible).toBe(false);
    await press('eq-request-link-history');
    expect(await screen.findByTestId('eq-request-history-work')).toBeTruthy();
    expect(await screen.findByText('Work · attempt 1')).toBeTruthy();
    await press('eq-request-history-kind-verification');
    expect(await screen.findByText('Approved')).toBeTruthy();
  });

  it('priority is an explicit choice; cancellation before the start is confirmed', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const req = await assetStep(backend, ADMIN_A, EQ.monitor1, (a) => ({ kind: 'createMaintenance', assetId: a.assetId, version: a.version, departmentId: EQ.deptA, maintenanceKind: 'INSPECTION', defectId: null }));
    await openInApp({ actor: ADMIN_A, url: `/equipment/maintenance/${req}`, backend });
    expect(await screen.findByTestId('eq-priority')).toBeTruthy();
    expect(screen.queryByTestId('eq-cmd-set-priority')).toBeNull();
    await press('eq-priority-URGENT');
    await pressSent(backend, 'eq-cmd-set-priority', '/priority');
    expect(postsTo(backend, '/priority')[0].body).toEqual({ version: 0, priority: 'URGENT' });
    // The re-read header shows the new priority next to the chip.
    await waitFor(() => expect(screen.getAllByText('Urgent').length).toBeGreaterThan(1));
    expect((await readMaintenance(backend, req)).priority).toBe('URGENT');
    await pressConfirmed(backend, 'eq-cmd-cancel', 'eq-request-actions', '/finish');
    expect(postsTo(backend, '/finish')[0].body).toEqual({ version: 1, cancel: true });
    await waitFor(() => expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0));
  });

  it('plans: a window in the hospital zone is planned, then confirmed from the returned phase', async () => {
    const backend = createServicesBackend({ actor: ADMIN_A });
    const req = await createCorrective(backend, EQ.analyzer1, EQ.defect1);
    await openInApp({ actor: ADMIN_A, url: `/equipment/maintenance/${req}/plans`, backend });
    expect(await screen.findByTestId('eq-plan-form')).toBeTruthy();
    expect(screen.getByTestId('eq-plan-incomplete')).toBeTruthy();
    await type('eq-plan-start-date', '2027-05-10');
    await type('eq-plan-start-time', '12:00');
    await type('eq-plan-end-date', '2027-05-10');
    await type('eq-plan-end-time', '13:00');
    await pressSent(backend, 'eq-cmd-plan', '/plans');
    const body = postsTo(backend, '/plans')[0].body as { version: number; startsAt: string; endsAt: string };
    expect(body.version).toBe(0);
    // 12:00 in Europe/Berlin (summer time) is 10:00 UTC.
    expect(Date.parse(body.startsAt)).toBe(Date.UTC(2027, 4, 10, 10, 0));
    expect(Date.parse(body.endsAt)).toBe(Date.UTC(2027, 4, 10, 11, 0));
    expect(await screen.findByText('Planned')).toBeTruthy();
    const plan = (await equipmentApiAs(backend, ADMIN_A).reservationsPage(EQ.analyzer1)({ cursor: null, limit: 20 })).items[0].reservationId;
    await press(`eq-reservation-${plan}`);
    expect(await screen.findByTestId('eq-cmd-plan-cancel')).toBeTruthy();
    await pressSent(backend, 'eq-cmd-plan-confirm', '/decision');
    expect(postsTo(backend, '/decision')[0].body).toEqual({ version: 1, decision: 'CONFIRM' });
    expect(await screen.findByText('Confirmed')).toBeTruthy();
  });
});
