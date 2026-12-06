/**
 * P16.05 Nurse workspace scenarios, rendered end to end through expo-router
 * with the real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper and the REAL typed client.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts), the nursing / workflow backend
 * (src/test-utils/nursing-backend.ts) and, for the coordination scenario,
 * the patient backend (src/test-utils/patient-backend.ts). Responses are
 * synthetic and contract-shaped. Doctor actions are SIMULATED in the mock
 * because no Doctor Management contract is published (MOB-CARE-09..13
 * BLOCKED). None of this is evidence of integration with a real backend.
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import type { Locale } from '@/localization/locales';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { createApiClient } from '@/services/api/client/api-client';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createNursingBackend, NUR, NURSE_CODES, NURSING_API_BASE, type NursingBackend } from '@/test-utils/nursing-backend';
import { createPatientBackend, PAT, PATIENT_FULL_CODES } from '@/test-utils/patient-backend';
import { createMockAuth, createMockIdentity, SYN } from '@/test-utils/session-doubles';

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
  '(app)/patient/assistance': require('@/app/(app)/patient/assistance').default,
  '(app)/patient/requests/index': require('@/app/(app)/patient/requests/index').default,
  '(app)/patient/requests/[requestId]': require('@/app/(app)/patient/requests/[requestId]').default,
  '(app)/nursing/index': require('@/app/(app)/nursing/index').default,
  '(app)/nursing/history': require('@/app/(app)/nursing/history').default,
  '(app)/nursing/tasks/index': require('@/app/(app)/nursing/tasks/index').default,
  '(app)/nursing/tasks/[taskId]': require('@/app/(app)/nursing/tasks/[taskId]').default,
  '(app)/nursing/patients/index': require('@/app/(app)/nursing/patients/index').default,
  '(app)/nursing/patients/[patientId]': require('@/app/(app)/nursing/patients/[patientId]').default,
  '(app)/nursing/reviews/[reviewId]': require('@/app/(app)/nursing/reviews/[reviewId]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Options = {
  backend?: NursingBackend;
  codes?: readonly string[];
  codesH2?: readonly string[];
  hospitals?: 1 | 2;
  initialUrl?: string;
  locale?: Locale;
  fetchOverride?: typeof globalThis.fetch;
};

async function renderNursingApp({ backend = createNursingBackend(), codes = NURSE_CODES, codesH2, hospitals = 1, initialUrl = '/nursing', locale = 'en', fetchOverride }: Options = {}) {
  const memberships =
    hospitals === 1
      ? [{ hospitalId: SYN.h1, membershipId: SYN.m1 }]
      : [
          { hospitalId: SYN.h1, membershipId: SYN.m1 },
          { hospitalId: SYN.h2, membershipId: SYN.m2 },
        ];
  const identity = createMockIdentity({ memberships, permissions: { [SYN.h1]: codes, [SYN.h2]: codesH2 ?? codes } });
  const api = fetchOverride
    ? createApiClient({ baseUrl: NURSING_API_BASE, getAccessToken: async () => 'synthetic-token', fetch: fetchOverride })
    : backend.client();
  const controller = new SessionController({ auth: createMockAuth(), identity, api });
  const prefs = createMemoryBackend();
  function Root() {
    return (
      <AppProviders store={createPreferenceStore(prefs)} initialTheme="light" initialLocale={locale}>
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
  if (hospitals === 2) await fireEvent.press(await screen.findByTestId(`select-hospital-${SYN.h1}`));
  return { app, backend, controller, prefs };
}

/** The P16.02 buttons ignore a repeated press within 600 ms; timers are fake here, so the clock is advanced. */
async function afterPressCooldown() {
  await act(async () => {
    jest.advanceTimersByTime(650);
  });
}

const TASK_URL = `/nursing/tasks/${NUR.task1}`;
const nonNursing = (b: NursingBackend) => b.calls.filter((c) => !/\/(nursing|workflow|encounters)\//.test(`${c.path}/`));

/** The task card's own status (the assignment row shows a status of its own). */
async function taskStatusShown(label: string) {
  await waitFor(() => expect(within(screen.getByTestId('nursing-task-card')).getByText(label)).toBeTruthy());
}

async function press(testID: string) {
  await afterPressCooldown();
  await fireEvent.press(await screen.findByTestId(testID));
}

async function confirmDialog(runner = 'nursing-task-actions') {
  await afterPressCooldown();
  await fireEvent.press(await screen.findByTestId(`${runner}-dialog-confirm`));
}

// ---------------------------------------------------------------------------------------------

describe('A. professional workspace presentation and F-01 (MOB-CARE-01/03/17)', () => {
  it('a nurse sees the Nursing workspace in the chooser and it opens the implemented Nurse home', async () => {
    const { app } = await renderNursingApp({ initialUrl: '/' });
    await fireEvent.press(await screen.findByTestId('workspace-nursing'));
    expect(await screen.findByTestId('screen-nursing-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/nursing');
  });

  it('a /workspace/nursing link redirects to the implemented Nurse stack', async () => {
    const { app } = await renderNursingApp({ initialUrl: '/workspace/nursing' });
    expect(await screen.findByTestId('screen-nursing-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/nursing');
  });

  it('a member with several workspaces can return from the Nurse home to the workspace chooser', async () => {
    const { app } = await renderNursingApp({ codes: [...PATIENT_FULL_CODES, ...NURSE_CODES] });
    await fireEvent.press(await screen.findByTestId('workspace-home'));
    expect(await screen.findByTestId('workspace-patient')).toBeTruthy();
    expect(app.getPathname()).toBe('/');
  });

  it.each(['/nursing', TASK_URL, '/nursing/patients', `/nursing/reviews/${NUR.req1}`])('a patient-only identity is denied %s and no nursing request is started', async (url) => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, codes: PATIENT_FULL_CODES, initialUrl: url });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls.filter((c) => !c.path.startsWith('/api/v1/hospitals/patients/me'))).toEqual([]);
  });

  it('administrative permissions never open clinical nursing screens', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, codes: ['organization.hospital.manage', 'identity.role.assign', 'staff.record.manage', 'audit.clinical.read'], initialUrl: '/nursing' });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls).toEqual([]);
  });

  it('a multi-context member (patient and nurse) is offered both workspaces', async () => {
    await renderNursingApp({ codes: [...PATIENT_FULL_CODES, ...NURSE_CODES], initialUrl: '/' });
    expect(await screen.findByTestId('workspace-patient')).toBeTruthy();
    expect(screen.getByTestId('workspace-nursing')).toBeTruthy();
    expect(screen.getByTestId('workspace-workflow')).toBeTruthy();
  });

  it('without the workflow task code there is no task inbox entry', async () => {
    const codes = NURSE_CODES.filter((c) => !c.startsWith('workflow.task.read'));
    await renderNursingApp({ codes, initialUrl: '/nursing' });
    expect(await screen.findByTestId('nursing-context-card')).toBeTruthy();
    expect(screen.queryByTestId('nursing-link-tasks')).toBeNull();
  });

  it('without the workflow task code the inbox deep link is denied and starts no workflow request', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, codes: NURSE_CODES.filter((c) => !c.startsWith('workflow.task.read')), initialUrl: '/nursing/tasks' });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls.some((c) => c.path.includes('/workflow/'))).toBe(false);
  });

  it('an unknown permission code grants nothing', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, codes: ['nursing.everything.future'], initialUrl: '/nursing' });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls).toEqual([]);
  });
});

describe('B. nursing context, assignments and patients (MOB-CARE-04/05)', () => {
  it('shows own context, current assignments and department references without invented names', async () => {
    const { backend } = await renderNursingApp();
    expect(await screen.findByText('Staff code NUR-0001')).toBeTruthy();
    expect(screen.getByText('Nurse')).toBeTruthy();
    expect(await screen.findByText(`Assistance request ${NUR.req1.slice(-8).toUpperCase()}`)).toBeTruthy();
    expect(await screen.findByText(`Department ${NUR.dept1.slice(-8).toUpperCase()}`)).toBeTruthy();
    // Hospital time zone is not published (P07): instants are shown in UTC and labelled, never in the device zone.
    expect(screen.getByText(/Task: Assigned · assigned 6 Dec 2026, 08:05 UTC/)).toBeTruthy();
    const assignments = backend.calls.find((c) => c.path.endsWith('/nursing/assignments'))!;
    expect(assignments.query.get('scope')).toBe('current');
    expect(assignments.query.get('limit')).toBe('20');
    for (const c of backend.calls) expect(c.headers['X-Hospital-Id']).toBe(SYN.h1);
  });

  it('assigned patients use bounded cursor pagination; encounters use the server status filter', async () => {
    const backend = createNursingBackend({ patients: 25 });
    await renderNursingApp({ backend, initialUrl: '/nursing/patients' });
    expect(await screen.findByText('Record SYN-0001')).toBeTruthy();
    expect(screen.queryByText('Record SYN-0025')).toBeNull();
    await fireEvent.press(await screen.findByTestId('nursing-patients-more'));
    expect(await screen.findByText('Record SYN-0025')).toBeTruthy();
    const pages = backend.calls.filter((c) => c.path.endsWith('/nursing/patients'));
    expect(pages.map((c) => c.query.get('cursor'))).toEqual([null, 'c20']);
    await press(`nursing-patient-${NUR.patient1}`);
    expect(await screen.findByText('Inpatient · ENC-0001')).toBeTruthy();
    expect(screen.getByText('Outpatient · ENC-0002')).toBeTruthy();
    await press('nursing-encounters-filter-ACTIVE');
    await waitFor(() => expect(screen.queryByText('Outpatient · ENC-0002')).toBeNull());
    const filtered = backend.calls.filter((c) => c.path.endsWith('/encounters')).pop()!;
    expect(filtered.query.get('status')).toBe('ACTIVE');
  });

  it('the assignment history uses scope=history', async () => {
    const backend = createNursingBackend();
    backend.state.assignments[0].assignmentStatus = 'FINISHED';
    await renderNursingApp({ backend, initialUrl: '/nursing/history' });
    expect(await screen.findByText('Finished')).toBeTruthy();
    expect(backend.calls.find((c) => c.path.endsWith('/nursing/assignments'))!.query.get('scope')).toBe('history');
  });

  it('a missing nursing staff record is a notice, not an error', async () => {
    const backend = createNursingBackend();
    backend.fault((r) => r.path.endsWith('/nursing/me'), () => ({ status: 404, body: { error: { code: 'RESOURCE_NOT_FOUND' } } }));
    await renderNursingApp({ backend });
    expect(await screen.findByTestId('nursing-context-missing')).toBeTruthy();
  });
});

describe('C. task inbox and detail (MOB-CARE-06)', () => {
  it('lists own tasks with operational priority and sends the status filter to the server', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, initialUrl: '/nursing/tasks' });
    expect(await screen.findByText('Task PATIENT_ASSISTANCE')).toBeTruthy();
    expect(screen.getByText(/Normal priority · updated/)).toBeTruthy();
    expect(screen.getByText('Priority is an operational workflow setting, not a clinical triage level.')).toBeTruthy();
    await press('nursing-tasks-filter-IN_PROGRESS');
    await waitFor(() => expect(screen.queryByText('Task PATIENT_ASSISTANCE')).toBeNull());
    expect(backend.calls.filter((c) => c.path.endsWith('/workflow/tasks')).pop()!.query.get('status')).toBe('IN_PROGRESS');
  });

  it('the detail shows the authoritative task, the patient’s own words and no clinical inference', async () => {
    await renderNursingApp({ initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-task-card')).toBeTruthy();
    expect(screen.getByText('Assigned')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy(); // version
    expect(await screen.findByText('Synthetic: needs help to sit up')).toBeTruthy();
    expect(screen.getByText('Written by the patient. It is not a clinical assessment or a triage level.')).toBeTruthy();
  });

  it('a malformed task id at launch is not resumed; opened in-app it is "not available"; no request either way', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, initialUrl: '/nursing/tasks/not-a-uuid' });
    expect(await screen.findByTestId('screen-workspace-home')).toBeTruthy();
    await act(async () => {
      router.push('/nursing/tasks/not-a-uuid');
    });
    expect(await screen.findByTestId('nursing-task-invalid')).toBeTruthy();
    expect(backend.calls.some((c) => c.path.includes('not-a-uuid'))).toBe(false);
  });

  it('a task that is not the nurse’s own is "not available", never guessed', async () => {
    await renderNursingApp({ initialUrl: `/nursing/tasks/${NUR.req1}` });
    expect(await screen.findByTestId('nursing-task-not-found')).toBeTruthy();
  });

  it('a malformed response body is never shown', async () => {
    const backend = createNursingBackend();
    backend.fault((r) => r.path.endsWith(`/workflow/tasks/${NUR.task1}`), () => ({ status: 200, body: { data: { taskId: NUR.task1, status: 'COMPLETED' }, meta: { requestId: SYN.user } } }));
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-task-error')).toBeTruthy();
    expect(screen.queryByText('Completed')).toBeNull();
  });
});

describe('D. nursing task lifecycle (MOB-CARE-07/16)', () => {
  it('accept → start → complete: each step sends the current version with its own key; "completed" only after the server', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await press('nursing-action-accept');
    expect(await screen.findByTestId('nursing-task-last')).toBeTruthy();
    await taskStatusShown('Accepted');
    await press('nursing-action-start');
    await taskStatusShown('In progress');
    await press('nursing-action-complete');
    // Consequential: nothing is sent before the explicit confirmation.
    expect(backend.posts('/workflow/tasks/' + NUR.task1 + '/complete')).toHaveLength(0);
    expect(screen.queryByText('Completed')).toBeNull();
    await confirmDialog();
    expect(await screen.findByText('Completion recorded')).toBeTruthy();
    await taskStatusShown('Completed');
    const posts = backend.posts();
    expect(posts.map((p) => [p.path.replace('/api/v1/hospitals', ''), (p.body as { version: number }).version])).toEqual([
      [`/workflow/assignments/${NUR.asg1}/accept`, 4],
      [`/workflow/requests/${NUR.req1}/tasks/${NUR.task1}/start`, 5],
      [`/workflow/tasks/${NUR.task1}/complete`, 6],
    ]);
    const keys = posts.map((p) => p.headers['Idempotency-Key']);
    expect(new Set(keys).size).toBe(3);
    for (const k of keys) expect(k).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('declining needs a confirmation; cancelling sends nothing', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await press('nursing-action-reject');
    expect(await screen.findByText('Decline this assignment?')).toBeTruthy();
    await press('nursing-task-actions-dialog-cancel');
    expect(backend.posts()).toHaveLength(0);
    await press('nursing-action-reject');
    await confirmDialog();
    expect(await screen.findByText('Assignment declined')).toBeTruthy();
    expect(backend.posts()).toHaveLength(1);
  });

  it('repeated presses while a step is in flight send one request', async () => {
    const backend = createNursingBackend();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const original = backend.fetch.getMockImplementation()!;
    backend.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method === 'POST') await gate;
      return original(url, init);
    });
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    const sent = () => backend.fetch.mock.calls.filter(([, init]) => init.method === 'POST').length;
    await press('nursing-action-accept');
    await press('nursing-action-accept');
    await press('nursing-action-reject');
    expect(sent()).toBe(1);
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await taskStatusShown('Accepted');
    expect(backend.posts()).toHaveLength(1);
  });

  it('a version conflict changes nothing, keeps the screen honest and asks for a refresh', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await screen.findByTestId('nursing-action-accept');
    // Another actor changes the task after the nurse loaded it.
    backend.task().version = 9;
    await press('nursing-action-accept');
    expect(await screen.findByTestId('nursing-task-actions-conflict')).toBeTruthy();
    expect(screen.queryByText('Accepted')).toBeNull();
    expect(backend.posts()).toHaveLength(1);
    await press('nursing-task-actions-refresh');
    expect(await screen.findByText('9')).toBeTruthy();
    // The refreshed version is a new logical action with a new key.
    await press('nursing-action-accept');
    await taskStatusShown('Accepted');
    const [first, second] = backend.posts();
    expect((second.body as { version: number }).version).toBe(9);
    expect(second.headers['Idempotency-Key']).not.toBe(first.headers['Idempotency-Key']);
  });

  it('an unknown outcome is never retried automatically; re-sending reuses the same key and applies once', async () => {
    const backend = createNursingBackend();
    backend.fault(
      (r) => r.method === 'POST',
      (r) => {
        backend.route(r); // the server applied it, but the answer was lost
        return 'network';
      },
    );
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await press('nursing-action-accept');
    expect(await screen.findByTestId('nursing-task-actions-unknown')).toBeTruthy();
    expect(screen.queryByText('Assignment accepted')).toBeNull();
    // Locked: no other step can start a new logical action.
    expect(screen.getByTestId('nursing-action-reject')).toBeDisabled();
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(backend.posts()).toHaveLength(1);
    await press('nursing-task-actions-resend');
    expect(await screen.findByText('Assignment accepted')).toBeTruthy();
    const [a, b] = backend.posts();
    expect(b.headers['Idempotency-Key']).toBe(a.headers['Idempotency-Key']);
    expect(b.body).toEqual(a.body);
    expect(backend.task().version).toBe(5); // applied exactly once
  });

  it('after an unknown outcome, a refresh that shows the step applied releases the lock', async () => {
    const backend = createNursingBackend();
    backend.fault(
      (r) => r.method === 'POST',
      (r) => {
        backend.route(r);
        return { status: 503, body: { error: { code: 'SERVICE_UNAVAILABLE', retryable: true } } };
      },
    );
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await press('nursing-action-accept');
    expect(await screen.findByTestId('nursing-task-actions-unknown')).toBeTruthy();
    await press('nursing-task-actions-refresh');
    await taskStatusShown('Accepted');
    expect(await screen.findByTestId('nursing-action-start')).not.toBeDisabled();
  });

  it('a task requiring verification is submitted, never completed by the nurse', async () => {
    const backend = createNursingBackend({ task: { status: 'IN_PROGRESS', requiresVerification: true } });
    backend.state.assignments[0].assignmentStatus = 'ACCEPTED';
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-action-submit')).toBeTruthy();
    expect(screen.queryByTestId('nursing-action-complete')).toBeNull();
    await press('nursing-action-submit');
    await confirmDialog();
    expect(await screen.findByTestId('nursing-task-awaiting-verification')).toBeTruthy();
    expect(screen.queryByText('Completed')).toBeNull();
  });

  it('a definite refusal is reported and leaves the task unchanged', async () => {
    const backend = createNursingBackend();
    backend.fault((r) => r.method === 'POST', () => ({ status: 403, body: { error: { code: 'PERMISSION_DENIED' } } }));
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await press('nursing-action-accept');
    expect(await screen.findByTestId('nursing-task-actions-failed')).toBeTruthy();
    expect(screen.getByText('Assigned')).toBeTruthy();
    await press('nursing-task-actions-dismiss');
    expect(screen.queryByTestId('nursing-task-actions-failed')).toBeNull();
  });

  it('an idempotency conflict is reported as a conflict, never as success', async () => {
    const backend = createNursingBackend();
    backend.fault((r) => r.method === 'POST', () => ({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } }));
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await press('nursing-action-accept');
    expect(await screen.findByTestId('nursing-task-actions-conflict')).toBeTruthy();
    expect(screen.queryByText('Assignment accepted')).toBeNull();
  });

  it('completion is refused by the server while a doctor review is unresolved', async () => {
    const backend = createNursingBackend({ task: { status: 'IN_PROGRESS' } });
    backend.state.assignments[0].assignmentStatus = 'ACCEPTED';
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    await screen.findByTestId('nursing-action-complete');
    backend.state.reviews.set('5e000000-0000-4000-8000-00000000f999', {
      reviewId: '5e000000-0000-4000-8000-00000000f999',
      requestId: NUR.req1,
      encounterId: NUR.enc1,
      nursingTaskId: NUR.task1,
      doctorTaskId: NUR.task1,
      doctorTaskStatus: 'ASSIGNED',
      reviewStatus: 'OPEN',
      responses: [],
      followUp: null,
    });
    await press('nursing-action-complete');
    await confirmDialog();
    expect(await screen.findByTestId('nursing-task-actions-dialog-status')).toBeTruthy();
    expect(screen.queryByText('Completion recorded')).toBeNull();
    expect(backend.task().status).toBe('IN_PROGRESS');
  });
});

describe('E. escalation and doctor review request (MOB-CARE-08)', () => {
  const inProgress = () => {
    const backend = createNursingBackend({ task: { status: 'IN_PROGRESS' } });
    backend.state.assignments[0].assignmentStatus = 'ACCEPTED';
    return backend;
  };

  it('escalation needs a reason and a published destination before it can be sent', async () => {
    const backend = inProgress();
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-action-escalate')).toBeDisabled();
    await press('nursing-escalation-reason-SUPERVISOR');
    await press(`nursing-escalation-destination-${NUR.dept2}`);
    await press('nursing-action-escalate');
    await confirmDialog();
    expect(await screen.findByText('Escalation recorded')).toBeTruthy();
    const post = backend.posts(`/workflow/tasks/${NUR.task1}/escalations`)[0];
    expect(post.body).toEqual({ version: 4, destinationDepartmentId: NUR.dept2, reason: 'SUPERVISOR' });
    await waitFor(() => expect(within(screen.getByTestId('nursing-escalations')).getByText('Supervisor needed')).toBeTruthy());
  });

  it('a doctor review names a physician of the encounter care team, a destination and a reason, and links to the new review', async () => {
    const backend = inProgress();
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-action-requestReview')).toBeDisabled();
    const ref = NUR.physician.slice(-8).toUpperCase();
    expect(await screen.findByText(`Physician ${ref}`)).toBeTruthy();
    // The nurse's own care-team row is never offered as a doctor.
    expect(screen.queryByText(`Physician ${NUR.staff.slice(-8).toUpperCase()}`)).toBeNull();
    await press(`nursing-review-doctor-${NUR.physician}`);
    await press('nursing-review-reason-ASSISTANCE');
    await press(`nursing-review-destination-${NUR.dept1}`);
    await press('nursing-action-requestReview');
    await confirmDialog();
    expect(await screen.findByText('Doctor review requested')).toBeTruthy();
    const post = backend.posts(`/nursing/tasks/${NUR.task1}/doctor-review`)[0];
    expect(post.body).toEqual({ version: 4, destinationDepartmentId: NUR.dept1, reason: 'ASSISTANCE', doctorStaffId: NUR.physician });
    await press('nursing-open-new-review');
    expect(await screen.findByTestId('nursing-stage-awaitingResponse')).toBeTruthy();
  });

  it('without a physician on the care team a doctor review cannot be requested', async () => {
    const backend = createNursingBackend({ task: { status: 'IN_PROGRESS' }, physicians: 0 });
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-review-no-physician')).toBeTruthy();
    expect(screen.getByTestId('nursing-action-requestReview')).toBeDisabled();
  });

  it('a doctor review is not offered before the nurse has started the task', async () => {
    const backend = createNursingBackend({ task: { status: 'ACCEPTED' } });
    await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByTestId('nursing-action-start')).toBeTruthy();
    expect(screen.queryByTestId('nursing-review-form')).toBeNull();
    expect(backend.calls.some((c) => c.path.includes('/care-team'))).toBe(false);
  });
});

describe('F. effective response, acknowledgement and follow-up (MOB-CARE-14)', () => {
  async function withReview() {
    const backend = createNursingBackend({ task: { status: 'IN_PROGRESS' } });
    backend.state.assignments[0].assignmentStatus = 'ACCEPTED';
    backend.route({
      method: 'POST',
      path: `/api/v1/hospitals/nursing/tasks/${NUR.task1}/doctor-review`,
      query: new URLSearchParams(),
      headers: { 'Idempotency-Key': '5e000000-0000-4000-8000-0000000000aa' },
      body: { version: 4, destinationDepartmentId: NUR.dept1, reason: 'ASSISTANCE', doctorStaffId: NUR.physician },
    });
    const review = backend.onlyReview();
    backend.doctor.accept(review.reviewId);
    return { backend, reviewId: review.reviewId };
  }

  it('before the doctor responds there is nothing to acknowledge; reading never acknowledges', async () => {
    const { backend, reviewId } = await withReview();
    await renderNursingApp({ backend, initialUrl: `/nursing/reviews/${reviewId}` });
    expect(await screen.findByTestId('nursing-stage-awaitingResponse')).toBeTruthy();
    expect(screen.queryByTestId('nursing-action-acknowledge')).toBeNull();
    backend.doctor.respond(reviewId, 'REVIEW_COMPLETED');
    await press('nursing-review-refresh');
    expect(await screen.findByTestId('nursing-stage-acknowledgementRequired')).toBeTruthy();
    expect(backend.posts().length).toBe(0);
  });

  it('a clarification is answered, then only the doctor’s NEW version can be acknowledged — by its exact id', async () => {
    const { backend, reviewId } = await withReview();
    const first = backend.doctor.respond(reviewId, 'ADDITIONAL_INFORMATION_REQUIRED');
    await renderNursingApp({ backend, initialUrl: `/nursing/reviews/${reviewId}` });
    expect(await screen.findByTestId('nursing-stage-clarificationRequired')).toBeTruthy();
    expect(screen.queryByTestId('nursing-action-acknowledge')).toBeNull();
    expect(screen.getByTestId('nursing-action-clarify')).toBeDisabled();
    await press('nursing-clarify-answer-NO_CHANGE_REPORTED');
    await press('nursing-action-clarify');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-awaitingAmendment')).toBeTruthy();
    expect(backend.posts(`/nursing/responses/${first}/clarify`)[0].body).toEqual({ version: 5, answer: 'NO_CHANGE_REPORTED' });
    expect(screen.queryByTestId('nursing-action-acknowledge')).toBeNull();
    const second = backend.doctor.respond(reviewId, 'REVIEW_COMPLETED');
    await press('nursing-review-refresh');
    expect(await screen.findByText('Response version 2')).toBeTruthy();
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByText('Response acknowledged')).toBeTruthy();
    expect(backend.posts(`/nursing/responses/${second}/acknowledge`)).toHaveLength(1);
    expect(backend.posts(`/nursing/responses/${first}/acknowledge`)).toHaveLength(0);
  });

  it('an amendment between reading and acknowledging is refused; the newer version needs its own acknowledgement', async () => {
    const { backend, reviewId } = await withReview();
    const first = backend.doctor.respond(reviewId, 'REVIEW_COMPLETED');
    await renderNursingApp({ backend, initialUrl: `/nursing/reviews/${reviewId}` });
    expect(await screen.findByTestId('nursing-action-acknowledge')).toBeTruthy();
    const second = backend.doctor.respond(reviewId, 'NURSING_FOLLOW_UP_REQUIRED');
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-review-actions-conflict')).toBeTruthy();
    expect(screen.queryByText('Response acknowledged')).toBeNull();
    await press('nursing-review-actions-refresh');
    expect(await screen.findByText('Response version 2')).toBeTruthy();
    expect(screen.getByText('Not yet')).toBeTruthy();
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByText('Response acknowledged')).toBeTruthy();
    expect(backend.posts(`/nursing/responses/${first}/acknowledge`)).toHaveLength(1);
    expect(backend.posts(`/nursing/responses/${second}/acknowledge`)).toHaveLength(1);
  });

  it('a mandatory follow-up blocks resolution; "resolved" appears only after the server says so', async () => {
    const { backend, reviewId } = await withReview();
    backend.doctor.respond(reviewId, 'NURSING_FOLLOW_UP_REQUIRED');
    await renderNursingApp({ backend, initialUrl: `/nursing/reviews/${reviewId}` });
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-awaitingDoctorCompletion')).toBeTruthy();
    backend.doctor.complete(reviewId);
    await press('nursing-review-refresh');
    expect(await screen.findByTestId('nursing-stage-followUpPending')).toBeTruthy();
    expect(screen.getByTestId('nursing-follow-up')).toBeTruthy();
    expect(screen.queryByTestId('nursing-action-resolve')).toBeNull();
    backend.finishTask(backend.onlyReview().followUp!);
    await press('nursing-review-refresh');
    expect(await screen.findByTestId('nursing-stage-readyToResolve')).toBeTruthy();
    expect(screen.queryByText('The review is resolved.')).toBeNull();
    await press('nursing-action-resolve');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-resolved')).toBeTruthy();
    expect(backend.onlyReview().reviewStatus).toBe('RESOLVED');
  });

  it('shows no diagnosis, treatment or recommendation: the outcome is structured only', async () => {
    const { backend, reviewId } = await withReview();
    backend.doctor.respond(reviewId, 'REVIEW_COMPLETED');
    await renderNursingApp({ backend, initialUrl: `/nursing/reviews/${reviewId}` });
    expect(await screen.findByText('Review completed')).toBeTruthy();
    expect(screen.getByText(/Diagnoses, orders and treatments are not part of this exchange/)).toBeTruthy();
  });

  it('an unknown review state is presented as unknown, never as resolved', async () => {
    const { backend, reviewId } = await withReview();
    backend.onlyReview().reviewStatus = 'ARCHIVED';
    await renderNursingApp({ backend, initialUrl: `/nursing/reviews/${reviewId}` });
    expect(await screen.findByTestId('nursing-stage-unknown')).toBeTruthy();
    expect(screen.queryByText('Resolved')).toBeNull();
  });
});

describe('G. privacy and hospital isolation (MOB-CARE-17)', () => {
  it('switching hospital discards nursing data and uses the new hospital context only', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, hospitals: 2 });
    expect(await screen.findByText('Staff code NUR-0001')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('open-account'));
    await fireEvent.press(await screen.findByTestId('switch-hospital'));
    expect(await screen.findByTestId('screen-select-hospital')).toBeTruthy();
    expect(screen.queryByText('Staff code NUR-0001')).toBeNull();
    const before = backend.calls.length;
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h2}`));
    await fireEvent.press(await screen.findByTestId('workspace-nursing'));
    expect(await screen.findByText('Staff code NUR-0001')).toBeTruthy();
    for (const c of backend.calls.slice(before)) expect(c.headers['X-Hospital-Id']).toBe(SYN.h2);
  });

  it('a late answer from the previous hospital is never shown', async () => {
    const backend = createNursingBackend();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const original = backend.fetch.getMockImplementation()!;
    backend.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      if ((init.headers as Record<string, string>)['X-Hospital-Id'] === SYN.h1 && new URL(url).pathname.endsWith('/nursing/me')) await gate;
      return original(url, init);
    });
    backend.fault(
      (r) => r.headers['X-Hospital-Id'] === SYN.h2 && r.path.endsWith('/nursing/me'),
      () => ({ status: 200, body: { data: { staffId: NUR.staff, staffCode: 'NUR-H2', roles: ['HEAD_NURSE'] }, meta: { requestId: SYN.user } } }),
      false,
    );
    const { controller } = await renderNursingApp({ backend, hospitals: 2 });
    expect(await screen.findByTestId('nursing-context-loading')).toBeTruthy();
    await act(async () => {
      await controller.chooseAnotherHospital();
    });
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await fireEvent.press(await screen.findByTestId(`select-hospital-${SYN.h2}`));
    await fireEvent.press(await screen.findByTestId('workspace-nursing'));
    expect(await screen.findByText('Staff code NUR-H2')).toBeTruthy();
    expect(screen.queryByText('Staff code NUR-0001')).toBeNull();
  });

  it('losing the nursing permission in the other hospital denies the workspace there', async () => {
    const backend = createNursingBackend();
    await renderNursingApp({ backend, hospitals: 2, codesH2: PATIENT_FULL_CODES });
    expect(await screen.findByText('Staff code NUR-0001')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('open-account'));
    await fireEvent.press(await screen.findByTestId('switch-hospital'));
    const before = backend.calls.length;
    await fireEvent.press(await screen.findByTestId(`select-hospital-${SYN.h2}`));
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(screen.queryByTestId('workspace-nursing')).toBeNull();
    expect(backend.calls.slice(before).some((c) => c.path.includes('/nursing/'))).toBe(false);
  });

  it('sign-out removes every nursing screen and value; nothing is persisted', async () => {
    const backend = createNursingBackend();
    const { prefs, controller } = await renderNursingApp({ backend, initialUrl: TASK_URL });
    expect(await screen.findByText('Synthetic: needs help to sit up')).toBeTruthy();
    const stored = JSON.stringify(prefs.snapshot());
    for (const secret of ['NUR-0001', 'Synthetic: needs help', NUR.task1, NUR.req1, 'synthetic-token']) expect(stored).not.toContain(secret);
    await act(async () => {
      await controller.signOut();
    });
    expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
    expect(screen.queryByText('Synthetic: needs help to sit up')).toBeNull();
    expect(screen.queryByTestId('screen-nursing-task')).toBeNull();
  });

  it('a forged nursing deep link that is not a resumable shape is not replayed', () => {
    const { isResumablePath } = jest.requireActual('@/navigation/route-targets') as typeof import('@/navigation/route-targets');
    expect(isResumablePath(TASK_URL)).toBe(true);
    expect(isResumablePath(`/nursing/reviews/${NUR.req1}`)).toBe(true);
    expect(isResumablePath('/nursing/tasks/../../account')).toBe(false);
    expect(isResumablePath(`/nursing/patients/${NUR.patient1}?recordCode=SYN-0001`)).toBe(false);
    expect(isResumablePath('/nursing/unknown')).toBe(false);
  });
});

describe('H. localization and accessibility (MOB-CARE-18)', () => {
  it('Albanian: centralised strings and a deterministic 24-hour date with an explicit UTC label', async () => {
    await renderNursingApp({ locale: 'sq' });
    expect(await screen.findByText('Kodi i stafit NUR-0001')).toBeTruthy();
    expect(screen.getByText('Infermier/e')).toBeTruthy();
    expect(await screen.findByText(/Detyra: E caktuar · caktuar 6 dhjetor 2026, 08:05 UTC/)).toBeTruthy();
    expect(screen.queryByText(/p\.d\.|m\.d\./)).toBeNull();
  });

  it('every action has an accessible name; status is spelled out, not only coloured', async () => {
    await renderNursingApp({ initialUrl: TASK_URL });
    const accept = await screen.findByTestId('nursing-action-accept');
    expect(accept.props.accessibilityLabel ?? within(accept).getByText('Accept assignment')).toBeTruthy();
    expect(screen.getByText('Assigned')).toBeTruthy();
    expect(screen.getByText('Normal priority')).toBeTruthy();
  });
});

describe('I. Patient → Nurse → Doctor → Patient coordination (MOB-CARE-15, synthetic)', () => {
  it('runs the 12 stages: nurse stages through the app, doctor stages SIMULATED (no published doctor contract)', async () => {
    const patient = createPatientBackend({ requests: [] });
    const nursing = createNursingBackend({ task: { status: 'ASSIGNED' } });
    // One fake network: patient self-service paths go to the patient mock, everything else to the nursing mock.
    const fetch = jest.fn((url: string, init: RequestInit) =>
      new URL(url).pathname.startsWith('/api/v1/hospitals/patients/me') ? patient.fetch(url, init) : nursing.fetch(url, init),
    ) as unknown as typeof globalThis.fetch;
    const stages: string[] = [];
    // 1. Patient creates an assistance request (app, patient workspace).
    await renderNursingApp({ codes: [...PATIENT_FULL_CODES, ...NURSE_CODES], initialUrl: '/patient/assistance', fetchOverride: fetch });
    await press('patient-assistance-send');
    expect(await screen.findByTestId('patient-assistance-confirmed')).toBeTruthy();
    const requestId = patient.state.requests[0].requestId;
    stages.push('1 patient request created (app)');
    // 2. Assignment by an authorized manager: outside the mobile scope — the mock links the request to the nursing task.
    nursing.task().requestId = requestId;
    nursing.state.assignments[0].requestId = requestId;
    nursing.state.assistance.set(requestId, null);
    stages.push('2 task offered to the nurse (backend fixture)');
    // 3–5. Nurse sees the assignment, accepts and starts (app; same signed-in multi-context member).
    await act(async () => {
      router.push({ pathname: '/nursing/tasks/[taskId]', params: { taskId: NUR.task1 } });
    });
    expect(await screen.findByTestId('nursing-assistance-no-description')).toBeTruthy();
    stages.push('3 nurse sees the assignment (app)');
    await press('nursing-action-accept');
    await taskStatusShown('Accepted');
    stages.push('4 nurse accepts (app)');
    await press('nursing-action-start');
    await taskStatusShown('In progress');
    stages.push('5 nurse starts (app)');
    // 6. Nurse requests a doctor review (app).
    await press(`nursing-review-doctor-${NUR.physician}`);
    await press('nursing-review-reason-ASSISTANCE');
    await press(`nursing-review-destination-${NUR.dept1}`);
    await press('nursing-action-requestReview');
    await confirmDialog();
    expect(await screen.findByText('Doctor review requested')).toBeTruthy();
    const reviewId = nursing.onlyReview().reviewId;
    stages.push('6 doctor review requested (app)');
    // 7–8. Doctor accepts and asks for information: SIMULATED (P08 contract unavailable).
    nursing.doctor.accept(reviewId);
    nursing.doctor.respond(reviewId, 'ADDITIONAL_INFORMATION_REQUIRED');
    stages.push('7 doctor accepts (SIMULATED)', '8 doctor requests clarification (SIMULATED)');
    // 9. Nurse answers the clarification (app).
    await press('nursing-open-new-review');
    await press('nursing-clarify-answer-INFORMATION_PROVIDED');
    await press('nursing-action-clarify');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-awaitingAmendment')).toBeTruthy();
    stages.push('9 nurse clarifies (app)');
    // 10. Doctor amends with a final outcome: SIMULATED.
    nursing.doctor.respond(reviewId, 'REVIEW_COMPLETED');
    stages.push('10 doctor amends the response (SIMULATED)');
    // 11. Nurse acknowledges the exact effective version; doctor completes (SIMULATED); nurse resolves (app).
    await press('nursing-review-refresh');
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-awaitingDoctorCompletion')).toBeTruthy();
    nursing.doctor.complete(reviewId);
    await press('nursing-review-refresh');
    await press('nursing-action-resolve');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-resolved')).toBeTruthy();
    stages.push('11 nurse acknowledges exact version and resolves (app)');
    // 12. Nurse completes the task (app); the patient reads the server-reported status (app).
    await press('nursing-review-task');
    await press('nursing-action-complete');
    await confirmDialog();
    await taskStatusShown('Completed');
    patient.state.requests[0].status = 'COMPLETED'; // request closure by the authorized manager: backend fixture
    await act(async () => {
      router.push({ pathname: '/patient/requests/[requestId]', params: { requestId } });
    });
    expect(await screen.findByTestId('patient-progress-view')).toBeTruthy();
    expect(within(screen.getByTestId('patient-progress-card')).getByText('Completed')).toBeTruthy();
    stages.push('12 nurse completes; patient sees the server status (app)');
    expect(stages).toHaveLength(12);
    // Every nurse command carried a key and a version; no POST lacked either.
    for (const p of nursing.posts()) {
      expect(p.headers['Idempotency-Key']).toBeTruthy();
      expect(typeof (p.body as { version: unknown }).version).toBe('number');
    }
    expect(nonNursing(nursing)).toEqual([]);
    expect(patient.calls.every((c) => c.path.startsWith('/api/v1/hospitals/patients/me'))).toBe(true);
    expect(patient.state.requests[0].encounterId).toBe(PAT.encA);
  });
});
