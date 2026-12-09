/**
 * P16.08-C rendered flows of every Laboratory form and command screen,
 * through expo-router with the real root navigator, the real session
 * controller, the REAL typed client and the real screens (same harness as
 * laboratory-ui.test.tsx).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Fixtures are set up through the same
 * typed client (src/test-utils/laboratory-flow.ts). Synthetic identifiers,
 * accessions and values only.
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
import { collectAllPages } from '@/services/pagination/collect-pages';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { equipmentApiAs, readAsset } from '@/test-utils/equipment-flow';
import { createLabOrder, labKey, laboratoryApiAs, labOrderTo, ok, readItem, readOrder } from '@/test-utils/laboratory-flow';
import { createServicesBackend, EQ_ACTORS, IT, LAB, LAB_ACTORS, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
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
  '(app)/laboratory/index': require('@/app/(app)/laboratory/index').default,
  '(app)/laboratory/catalog': require('@/app/(app)/laboratory/catalog').default,
  '(app)/laboratory/create': require('@/app/(app)/laboratory/create').default,
  '(app)/laboratory/orders/[orderId]/index': require('@/app/(app)/laboratory/orders/[orderId]/index').default,
  '(app)/laboratory/orders/[orderId]/history': require('@/app/(app)/laboratory/orders/[orderId]/history').default,
  '(app)/laboratory/orders/[orderId]/releases': require('@/app/(app)/laboratory/orders/[orderId]/releases').default,
  '(app)/laboratory/orders/[orderId]/register-specimen': require('@/app/(app)/laboratory/orders/[orderId]/register-specimen').default,
  '(app)/laboratory/orders/[orderId]/specimens/[specimenId]': require('@/app/(app)/laboratory/orders/[orderId]/specimens/[specimenId]').default,
  '(app)/laboratory/orders/[orderId]/items/[itemId]/index': require('@/app/(app)/laboratory/orders/[orderId]/items/[itemId]/index').default,
  '(app)/laboratory/orders/[orderId]/items/[itemId]/processing': require('@/app/(app)/laboratory/orders/[orderId]/items/[itemId]/processing').default,
  '(app)/laboratory/orders/[orderId]/items/[itemId]/results': require('@/app/(app)/laboratory/orders/[orderId]/items/[itemId]/results').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const { doctorA: DOCTOR, nurseA: NURSE, techA: TECH, techB: TECH_B, specialist: SPEC } = LAB_ACTORS;

async function openInApp({ actor, url, backend }: { actor: ServiceActor; url: string; backend: ServicesBackend }) {
  backend.setActor(actor);
  const hospitalId = LAB.h1;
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
const runsOf = async (b: ServicesBackend, itemId: string, actor: ServiceActor) =>
  (await collectAllPages(laboratoryApiAs(b, actor).processingPage(itemId), { getKey: (r) => r.processingId, signal: new AbortController().signal })).items;
const itemUrl = (orderId: string, itemId: string, tail = '') => `/laboratory/orders/${orderId}/items/${itemId}${tail}`;

describe('order creation, items and review', () => {
  it('creation needs four identifiers and an explicit test; it sends exactly the published body once and opens the order', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    await openInApp({ actor: DOCTOR, url: '/laboratory/create', backend });
    expect(await screen.findByTestId('lab-create-form')).toBeTruthy();
    expect(screen.getByTestId('lab-create-incomplete')).toBeTruthy();
    await type('lab-create-patientId', LAB.patient1);
    await type('lab-create-encounterId', 'not-an-id');
    expect(await screen.findByText('Enter a complete identifier.')).toBeTruthy();
    await type('lab-create-encounterId', LAB.encounter1);
    await type('lab-create-sourceDepartmentId', LAB.wardA);
    await type('lab-create-departmentId', LAB.labDept);
    // The catalog of the typed department is listed; no test is pre-selected.
    expect(await screen.findByTestId(`lab-create-test-${LAB.testA}`)).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-create-order')).toBeNull();
    expect(screen.getByTestId('lab-create-incomplete')).toBeTruthy();
    await press(`lab-create-test-${LAB.testA}`);
    await pressSent(backend, 'lab-cmd-create-order', '/laboratory/orders');
    expect(postsTo(backend, '/laboratory/orders')[0].body).toEqual({ patientId: LAB.patient1, encounterId: LAB.encounter1, sourceDepartmentId: LAB.wardA, departmentId: LAB.labDept, testIds: [LAB.testA] });
    expect(await screen.findByTestId('lab-order-header')).toBeTruthy();
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0);
  });

  it('Care adds an explicitly chosen test before the review (no dialog); the laboratory then reviews', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const orderId = await createLabOrder(backend, [LAB.testA]);
    const { version } = await readOrder(backend, orderId, DOCTOR);
    await openInApp({ actor: DOCTOR, url: `/laboratory/orders/${orderId}`, backend });
    expect(await screen.findByTestId('lab-order-header')).toBeTruthy();
    expect(await screen.findByTestId(`lab-add-item-${LAB.testD}`)).toBeTruthy();
    // Nothing is pre-selected; Care is not offered the review.
    expect(screen.queryByTestId('lab-cmd-add-item')).toBeNull();
    expect(screen.queryByTestId('lab-cmd-review')).toBeNull();
    await press(`lab-add-item-${LAB.testD}`);
    await pressSent(backend, 'lab-cmd-add-item', `/orders/${orderId}/items`);
    expect(postsTo(backend, `/orders/${orderId}/items`)[0].body).toEqual({ version, testId: LAB.testD });
    const items = ok(await laboratoryApiAs(backend, DOCTOR).items(orderId));
    expect(items).toHaveLength(2);
    expect(await screen.findByTestId(`lab-item-${items[1].itemId}`)).toBeTruthy();
  });

  it('the laboratory review is sent without a dialog with the version last read', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const orderId = await createLabOrder(backend, [LAB.testA]);
    const { version } = await readOrder(backend, orderId, TECH);
    await openInApp({ actor: TECH, url: `/laboratory/orders/${orderId}`, backend });
    expect(await screen.findByTestId('lab-order-header')).toBeTruthy();
    // The laboratory never adds items (no order.create).
    expect(screen.queryByTestId('lab-add-item-form')).toBeNull();
    await pressSent(backend, 'lab-cmd-review', '/review');
    expect(postsTo(backend, '/review')[0].body).toEqual({ version });
    await waitFor(() => expect(screen.queryByTestId('lab-cmd-review')).toBeNull());
    expect((await readOrder(backend, orderId, TECH)).reviewedAt).not.toBeNull();
  });

  it('completion of a resolved order is confirmed and shows the order completed', async () => {
    const backend = createServicesBackend({ actor: TECH });
    // Not required: a pending required acknowledgement blocks completion (scenarios A/B).
    const flow = await labOrderTo(backend, 'RELEASED', { acknowledgementRequired: false });
    const { version } = await readOrder(backend, flow.orderId, TECH);
    await openInApp({ actor: TECH, url: `/laboratory/orders/${flow.orderId}`, backend });
    expect(await screen.findByTestId('lab-order-header')).toBeTruthy();
    await pressConfirmed(backend, 'lab-cmd-complete', 'lab-order-actions', '/completion');
    expect(postsTo(backend, '/completion')[0].body).toEqual({ version });
    expect(await screen.findByTestId('lab-order-no-commands')).toBeTruthy();
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0);
  });

  it('P16.08 INT-49 (MOB-LAB-23): completion refused while a required acknowledgement is pending reads as a business-state refusal, not as a concurrent change', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'RELEASED', { acknowledgementRequired: true });
    const before = await readOrder(backend, flow.orderId, TECH);
    expect(before.pendingRequiredAcknowledgements).toBe(1);
    await openInApp({ actor: TECH, url: `/laboratory/orders/${flow.orderId}`, backend });
    expect(await screen.findByTestId('lab-order-header')).toBeTruthy();
    await pressConfirmed(backend, 'lab-cmd-complete', 'lab-order-actions', '/completion');
    // The server answers 409 BUSINESS_STATE_CONFLICT (S § A/B); the runner names it as such.
    expect(await screen.findByTestId('lab-order-actions-conflict-businessState')).toBeTruthy();
    expect(screen.getAllByText('Not allowed in the current state').length).toBeGreaterThan(0);
    expect(screen.queryByText('Changed by someone else')).toBeNull();
    expect(screen.queryByText('Data has changed – refresh')).toBeNull();
    expect(postsTo(backend, '/completion')).toHaveLength(1);
    // Nothing changed: the order is still open at the same version; nothing is re-sent by itself.
    const after = await readOrder(backend, flow.orderId, TECH);
    expect([after.status, after.version]).toEqual([before.status, before.version]);
  });
});

describe('specimen registration and custody', () => {
  it('registration needs an explicit type, item and a valid accession (upper-cased) and opens the specimen', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    const flow = await labOrderTo(backend, 'REVIEWED');
    const { version } = await readOrder(backend, flow.orderId, NURSE);
    await openInApp({ actor: NURSE, url: `/laboratory/orders/${flow.orderId}/register-specimen`, backend });
    expect(await screen.findByTestId('lab-register-form')).toBeTruthy();
    expect(screen.getByTestId('lab-register-incomplete')).toBeTruthy();
    await press(`lab-register-type-${LAB.testA}`);
    await press(`lab-register-item-${flow.itemId}`);
    await type('lab-register-accession', 'syn acc');
    expect(screen.queryByTestId('lab-cmd-register')).toBeNull();
    await type('lab-register-accession', 'syn-acc-r01');
    await pressSent(backend, 'lab-cmd-register', '/specimens');
    expect(postsTo(backend, '/specimens')[0].body).toEqual({ version, patientId: LAB.patient1, encounterId: LAB.encounter1, typeRevisionId: LAB.typeMain, accession: 'SYN-ACC-R01', itemIds: [flow.itemId] });
    expect(await screen.findByTestId('lab-specimen-header')).toBeTruthy();
    expect(screen.getAllByText('SYN-ACC-R01').length).toBeGreaterThan(0);
  });

  it('collection, handover and transfer are sent without a dialog; the optional accession and instant are omitted when not given', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    const flow = await labOrderTo(backend, 'REGISTERED');
    await openInApp({ actor: NURSE, url: `/laboratory/orders/${flow.orderId}/specimens/${flow.specimenId}`, backend });
    expect(await screen.findByTestId('lab-specimen-header')).toBeTruthy();
    const v1 = (await readOrder(backend, flow.orderId, NURSE)).version;
    await pressSent(backend, 'lab-cmd-collect', '/collection');
    expect(postsTo(backend, '/collection')[0].body).toEqual({ version: v1 });
    expect(await screen.findByTestId('lab-cmd-handover')).toBeTruthy();
    const v2 = (await readOrder(backend, flow.orderId, NURSE)).version;
    await type('lab-specimen-accession', flow.accession.toLowerCase());
    await pressSent(backend, 'lab-cmd-handover', '/handover');
    expect(postsTo(backend, '/handover')[0].body).toEqual({ version: v2, accession: flow.accession });
    expect(await screen.findByTestId('lab-cmd-transfer')).toBeTruthy();
    const v3 = (await readOrder(backend, flow.orderId, NURSE)).version;
    await pressSent(backend, 'lab-cmd-transfer', '/transfer');
    expect(postsTo(backend, '/transfer')[0].body).toEqual({ version: v3 });
    // Care has no receipt: nothing further is offered.
    expect(await screen.findByTestId('lab-specimen-no-commands')).toBeTruthy();
    expect(await screen.findByTestId('lab-custody-list')).toBeTruthy();
    expect(screen.getAllByText('In transit').length).toBeGreaterThan(0);
  });

  it('receipt requires the exact accession; the decision has no default; a rejection needs a reason and asks first', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'IN_TRANSIT');
    await openInApp({ actor: TECH, url: `/laboratory/orders/${flow.orderId}/specimens/${flow.specimenId}`, backend });
    expect(await screen.findByTestId('lab-specimen-header')).toBeTruthy();
    expect(screen.getByTestId('lab-specimen-incomplete')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-receive')).toBeNull();
    const v1 = (await readOrder(backend, flow.orderId, TECH)).version;
    await type('lab-specimen-accession', flow.accession);
    await pressSent(backend, 'lab-cmd-receive', '/receipt');
    expect(postsTo(backend, '/receipt')[0].body).toEqual({ version: v1, accession: flow.accession });
    expect(await screen.findByTestId('lab-evaluate-decision')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-evaluate')).toBeNull();
    await press('lab-evaluate-decision-REJECTED');
    expect(screen.queryByTestId('lab-cmd-evaluate')).toBeNull();
    await press('lab-evaluate-reason-TYPE_MISMATCH');
    const v2 = (await readOrder(backend, flow.orderId, TECH)).version;
    await pressConfirmed(backend, 'lab-cmd-evaluate', 'lab-specimen-actions', '/evaluation');
    expect(postsTo(backend, '/evaluation')[0].body).toEqual({ version: v2, decision: 'REJECTED', reason: 'TYPE_MISMATCH' });
    expect(await screen.findByTestId('lab-specimen-no-commands')).toBeTruthy();
    expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0);
  });

  it('an acceptance is confirmed and carries no reason', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'RECEIVED');
    const { version } = await readOrder(backend, flow.orderId, TECH);
    await openInApp({ actor: TECH, url: `/laboratory/orders/${flow.orderId}/specimens/${flow.specimenId}`, backend });
    await press('lab-evaluate-decision-ACCEPTED');
    await pressConfirmed(backend, 'lab-cmd-evaluate', 'lab-specimen-actions', '/evaluation');
    expect(postsTo(backend, '/evaluation')[0].body).toEqual({ version, decision: 'ACCEPTED' });
  });

  it('Care replaces a rejected specimen with a new accession, with confirmation', async () => {
    const backend = createServicesBackend({ actor: NURSE });
    const flow = await labOrderTo(backend, 'RECEIVED');
    ok(
      await laboratoryApiAs(backend, TECH).send(
        { kind: 'evaluate', orderId: flow.orderId, version: (await readOrder(backend, flow.orderId)).version, specimenId: flow.specimenId!, accession: null, occurredAt: null, decision: 'REJECTED', reason: 'DOCUMENTATION_MISSING' },
        labKey(),
      ),
      'reject',
    );
    const { version } = await readOrder(backend, flow.orderId, NURSE);
    await openInApp({ actor: NURSE, url: `/laboratory/orders/${flow.orderId}/specimens/${flow.specimenId}`, backend });
    expect(await screen.findByTestId('lab-specimen-header')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-replace')).toBeNull();
    await type('lab-specimen-accession', 'syn-acc-new1');
    await pressConfirmed(backend, 'lab-cmd-replace', 'lab-specimen-actions', '/replacement');
    expect(postsTo(backend, '/replacement')[0].body).toEqual({ version, accession: 'SYN-ACC-NEW1' });
    expect((await readItem(backend, flow.orderId, flow.itemId)).specimenId).not.toBe(flow.specimenId);
  });
});

describe('item: assignment, dependency and cancellation', () => {
  it('the assignment needs an explicit technician; the offered technician accepts without a dialog', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'ACCEPTED');
    const v1 = (await readOrder(backend, flow.orderId, TECH)).version;
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId), backend });
    expect(await screen.findByTestId('lab-item-header')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-assign')).toBeNull();
    await type('lab-assign-staff', LAB.techB);
    await pressSent(backend, 'lab-cmd-assign', '/assignments');
    expect(postsTo(backend, '/assignments')[0].body).toEqual({ version: v1, staffId: LAB.techB, replaceActive: false });
    expect(await screen.findAllByText('Offered to a technician')).toBeTruthy();

    const item = await readItem(backend, flow.orderId, flow.itemId, TECH_B);
    const v2 = (await readOrder(backend, flow.orderId, TECH_B)).version;
    await openInApp({ actor: TECH_B, url: itemUrl(flow.orderId, flow.itemId), backend });
    expect(await screen.findByTestId('lab-cmd-respond-decline')).toBeTruthy();
    await pressSent(backend, 'lab-cmd-respond-accept', '/response');
    expect(postsTo(backend, '/response')[0].body).toEqual({ version: v2, accept: true });
    expect(postsTo(backend, '/response')[0].path).toContain(`/assignments/${item.assignmentId}/response`);
    await waitFor(() => expect(screen.queryByTestId('lab-cmd-respond-accept')).toBeNull());
  });

  it('a decline asks first and returns the item to the queue', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'ASSIGNED');
    const { version } = await readOrder(backend, flow.orderId, TECH);
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId), backend });
    await pressConfirmed(backend, 'lab-cmd-respond-decline', 'lab-item-actions', '/response');
    expect(postsTo(backend, '/response')[0].body).toEqual({ version, accept: false });
    expect((await readItem(backend, flow.orderId, flow.itemId)).taskStatus).toBe('PENDING');
  });

  it('a dependency needs an explicit predecessor and rule (no dialog)', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const orderId = await createLabOrder(backend, [LAB.testA, LAB.testD]);
    const [a, d] = ok(await laboratoryApiAs(backend, TECH).items(orderId));
    const { version } = await readOrder(backend, orderId, TECH);
    await openInApp({ actor: TECH, url: itemUrl(orderId, d.itemId), backend });
    expect(await screen.findByTestId('lab-dependency-form')).toBeTruthy();
    await press(`lab-dependency-predecessor-${a.itemId}`);
    expect(screen.queryByTestId('lab-cmd-dependency')).toBeNull();
    await press('lab-dependency-rule-FINISH_TO_START');
    await pressSent(backend, 'lab-cmd-dependency', '/dependencies');
    expect(postsTo(backend, '/dependencies')[0].body).toEqual({ version, predecessorId: a.itemId, rule: 'FINISH_TO_START' });
  });

  it('Care cancels an item only with an explicit reason and a confirmation', async () => {
    const backend = createServicesBackend({ actor: DOCTOR });
    const orderId = await createLabOrder(backend, [LAB.testA, LAB.testD]);
    const [, d] = ok(await laboratoryApiAs(backend, DOCTOR).items(orderId));
    const { version } = await readOrder(backend, orderId, DOCTOR);
    await openInApp({ actor: DOCTOR, url: itemUrl(orderId, d.itemId), backend });
    expect(await screen.findByTestId('lab-cancel-reason')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-cancel-item')).toBeNull();
    // Care never assigns.
    expect(screen.queryByTestId('lab-assign-form')).toBeNull();
    await press('lab-cancel-reason-DUPLICATE_REQUEST');
    await pressConfirmed(backend, 'lab-cmd-cancel-item', 'lab-item-actions', '/cancellation');
    expect(postsTo(backend, '/cancellation')[0].body).toEqual({ version, reason: 'DUPLICATE_REQUEST' });
    expect(await screen.findByTestId('lab-item-no-commands')).toBeTruthy();
  });
});

describe('processing runs', () => {
  it('preparation with a typed analyzer, start without a dialog, finish with confirmation', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'TASK_ACCEPTED', { testId: LAB.testB });
    const v1 = (await readOrder(backend, flow.orderId, TECH)).version;
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId, '/processing'), backend });
    expect(await screen.findByTestId('lab-prepare-form')).toBeTruthy();
    await type('lab-prepare-asset', 'not-an-id');
    expect(screen.queryByTestId('lab-cmd-prepare')).toBeNull();
    await type('lab-prepare-asset', LAB.analyzer1);
    await pressSent(backend, 'lab-cmd-prepare', `/items/${flow.itemId}/processing`);
    expect(postsTo(backend, `/items/${flow.itemId}/processing`)[0].body).toEqual({ version: v1, specimenId: flow.specimenId, assetId: LAB.analyzer1 });
    const [run] = await runsOf(backend, flow.itemId, TECH);
    expect(await screen.findByTestId(`lab-run-${run.processingId}`)).toBeTruthy();
    const v2 = (await readOrder(backend, flow.orderId, TECH)).version;
    await pressSent(backend, `lab-cmd-start-${run.processingId}`, '/start');
    expect(postsTo(backend, '/start')[0].body).toEqual({ version: v2 });
    expect(await screen.findByTestId(`lab-cmd-finish-${run.processingId}`)).toBeTruthy();
    const v3 = (await readOrder(backend, flow.orderId, TECH)).version;
    await pressConfirmed(backend, `lab-cmd-finish-${run.processingId}`, `lab-run-actions-${run.processingId}`, '/finish');
    expect(postsTo(backend, '/finish')[0].body).toEqual({ version: v3 });
    await waitFor(() => expect(screen.queryByTestId(`lab-run-actions-${run.processingId}`)).toBeNull());
  });

  it('a prepared run is cancelled with confirmation', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'PREPARED');
    const { version } = await readOrder(backend, flow.orderId, TECH);
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId, '/processing'), backend });
    await pressConfirmed(backend, `lab-cmd-cancelPreparation-${flow.processingId}`, `lab-run-actions-${flow.processingId}`, '/cancellation');
    expect(postsTo(backend, '/cancellation')[0].body).toEqual({ version });
    expect(postsTo(backend, '/cancellation')[0].path).toContain(`/processing/${flow.processingId}/`);
  });

  it('after an Equipment restriction the run shows that an interruption is required; finish is not offered; the interruption is confirmed', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'RUNNING', { testId: LAB.testB });
    const a = await readAsset(backend, LAB.analyzer1, EQ_ACTORS.hospitalAdmin);
    ok(await equipmentApiAs(backend, EQ_ACTORS.hospitalAdmin).send({ kind: 'restrict', assetId: LAB.analyzer1, version: a.version, reason: 'SAFETY_CONCERN' }, labKey()), 'restrict');
    const { version } = await readOrder(backend, flow.orderId, TECH);
    const pid = flow.processingId!;
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId, '/processing'), backend });
    expect(await screen.findByTestId(`lab-run-interruption-${pid}`)).toBeTruthy();
    expect(screen.queryByTestId(`lab-cmd-finish-${pid}`)).toBeNull();
    await pressConfirmed(backend, `lab-cmd-interrupt-${pid}`, `lab-run-actions-${pid}`, '/interruption');
    expect(postsTo(backend, '/interruption')[0].body).toEqual({ version });
    // No disposition after an interruption is published: the screen says so.
    expect(await screen.findByTestId(`lab-run-no-disposition-${pid}`)).toBeTruthy();
  });
});

describe('results: record, verify, release and correct', () => {
  it('a value typed with a comma is sent as exact canonical text with its configured unit; nothing is chosen for the coded component', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'FINISHED');
    const { version } = await readOrder(backend, flow.orderId, TECH);
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    expect(await screen.findByTestId('lab-entry-form')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-record')).toBeNull();
    await type('lab-entry-VALUE_A', '12,5,1');
    expect(await screen.findByTestId('lab-entry-VALUE_A-error')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-record')).toBeNull();
    await type('lab-entry-VALUE_A', '12,50');
    await press('lab-entry-CODE_A-CHOICE_1');
    await pressSent(backend, 'lab-cmd-record', '/results');
    expect(postsTo(backend, '/results')[0].body).toEqual({ version, values: { VALUE_A: { value: '12.5', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } } });
    expect(await screen.findAllByText('Draft')).toBeTruthy();
  });

  it('submission without a dialog; a verification rejection needs an explicit reason and asks first', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'RECORDED');
    const vid = flow.versionId!;
    const v1 = (await readOrder(backend, flow.orderId, TECH)).version;
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    await pressSent(backend, `lab-cmd-submit-${vid}`, '/submission');
    expect(postsTo(backend, '/submission')[0].body).toEqual({ version: v1 });

    const v2 = (await readOrder(backend, flow.orderId, SPEC)).version;
    await openInApp({ actor: SPEC, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    expect(await screen.findByTestId(`lab-cmd-approve-${vid}`)).toBeTruthy();
    expect(screen.queryByTestId(`lab-cmd-reject-${vid}`)).toBeNull();
    await press(`lab-verify-reason-${vid}-VALUE_REVIEW`);
    await pressConfirmed(backend, `lab-cmd-reject-${vid}`, `lab-version-actions-${vid}`, '/verification');
    expect(postsTo(backend, '/verification')[0].body).toEqual({ version: v2, approve: false, reason: 'VALUE_REVIEW' });
  });

  it('approval is confirmed', async () => {
    const backend = createServicesBackend({ actor: SPEC });
    const flow = await labOrderTo(backend, 'SUBMITTED');
    const { version } = await readOrder(backend, flow.orderId, SPEC);
    await openInApp({ actor: SPEC, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    await pressConfirmed(backend, `lab-cmd-approve-${flow.versionId}`, `lab-version-actions-${flow.versionId}`, '/verification');
    expect(postsTo(backend, '/verification')[0].body).toEqual({ version, approve: true });
  });

  it('the release needs explicit "important" and policy choices; an unspecified policy omits the key', async () => {
    const backend = createServicesBackend({ actor: SPEC });
    const flow = await labOrderTo(backend, 'VERIFIED');
    const vid = flow.versionId!;
    const { version } = await readOrder(backend, flow.orderId, SPEC);
    await openInApp({ actor: SPEC, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    expect(await screen.findByTestId(`lab-release-form-${vid}`)).toBeTruthy();
    expect(screen.queryByTestId(`lab-cmd-release-${vid}`)).toBeNull();
    await press(`lab-release-important-${vid}-no`);
    expect(screen.queryByTestId(`lab-cmd-release-${vid}`)).toBeNull();
    await press(`lab-release-policy-${vid}-unspecified`);
    await pressConfirmed(backend, `lab-cmd-release-${vid}`, `lab-version-actions-${vid}`, '/release');
    expect(postsTo(backend, '/release')[0].body).toEqual({ version, important: false });
    expect(postsTo(backend, '/release')[0].body).not.toHaveProperty('acknowledgementRequired');
    await waitFor(() => expect(screen.queryByTestId(`lab-release-form-${vid}`)).toBeNull());
  });

  it('a declared policy is sent as chosen (important, acknowledgement required)', async () => {
    const backend = createServicesBackend({ actor: SPEC });
    const flow = await labOrderTo(backend, 'VERIFIED');
    const vid = flow.versionId!;
    const { version } = await readOrder(backend, flow.orderId, SPEC);
    await openInApp({ actor: SPEC, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    await press(`lab-release-important-${vid}-yes`);
    await press(`lab-release-policy-${vid}-required`);
    await pressConfirmed(backend, `lab-cmd-release-${vid}`, `lab-version-actions-${vid}`, '/release');
    expect(postsTo(backend, '/release')[0].body).toEqual({ version, important: true, acknowledgementRequired: true });
  });

  it('a correction targets the effective release, needs an explicit reason and asks first', async () => {
    const backend = createServicesBackend({ actor: TECH });
    const flow = await labOrderTo(backend, 'RELEASED');
    const { version } = await readOrder(backend, flow.orderId, TECH);
    await openInApp({ actor: TECH, url: itemUrl(flow.orderId, flow.itemId, '/results'), backend });
    expect(await screen.findByTestId('lab-correct-reason')).toBeTruthy();
    expect(screen.queryByTestId('lab-cmd-record')).toBeNull();
    await type('lab-entry-VALUE_A', '13');
    await press('lab-entry-CODE_A-CHOICE_1');
    expect(screen.queryByTestId('lab-cmd-correct')).toBeNull();
    await press('lab-correct-reason-VALUE_CORRECTION');
    await pressConfirmed(backend, 'lab-cmd-correct', 'lab-entry-actions', '/corrections');
    expect(postsTo(backend, '/corrections')[0].body).toEqual({
      version,
      values: { VALUE_A: { value: '13', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } },
      priorReleaseId: flow.releaseId,
      reason: 'VALUE_CORRECTION',
    });
  });
});
