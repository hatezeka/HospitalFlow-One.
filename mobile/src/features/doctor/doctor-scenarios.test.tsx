/**
 * P16.05 Doctor workspace scenarios (MOB-CARE-02/03/09..18), rendered end to
 * end through expo-router with the real root navigator, the real session
 * controller, the real `useHospitalApi` wrapper and the REAL typed client
 * generated from the verified P11 package (bae1b57).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts), the nursing / workflow / doctor backend
 * (src/test-utils/nursing-backend.ts, contract-shaped P08 rules) and, for the
 * coordination scenario, the patient backend (src/test-utils/patient-backend.ts).
 * "Fixture" steps change the synthetic backend directly (via its HTTP router,
 * without the app) to stand for another actor. None of this is evidence of
 * integration with a real backend: it is synthetic coordination evidence.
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
import { createNursingBackend, DOCTOR_CODES, NUR, NURSE_CODES, NURSING_API_BASE, type NursingBackend } from '@/test-utils/nursing-backend';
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
  '(app)/doctor/index': require('@/app/(app)/doctor/index').default,
  '(app)/doctor/reviews/index': require('@/app/(app)/doctor/reviews/index').default,
  '(app)/doctor/reviews/history': require('@/app/(app)/doctor/reviews/history').default,
  '(app)/doctor/reviews/[reviewId]/index': require('@/app/(app)/doctor/reviews/[reviewId]/index').default,
  '(app)/doctor/reviews/[reviewId]/responses': require('@/app/(app)/doctor/reviews/[reviewId]/responses').default,
  '(app)/doctor/patients/index': require('@/app/(app)/doctor/patients/index').default,
  '(app)/doctor/patients/[patientId]': require('@/app/(app)/doctor/patients/[patientId]').default,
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

async function renderDoctorApp({ backend = createNursingBackend(), codes = DOCTOR_CODES, codesH2, hospitals = 1, initialUrl = '/doctor', locale = 'en', fetchOverride }: Options = {}) {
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

async function afterPressCooldown() {
  await act(async () => {
    jest.advanceTimersByTime(650);
  });
}
async function press(testID: string) {
  await afterPressCooldown();
  await fireEvent.press(await screen.findByTestId(testID));
}
async function confirmDialog(runner = 'doctor-review-actions') {
  await afterPressCooldown();
  await fireEvent.press(await screen.findByTestId(`${runner}-dialog-confirm`));
}

// ---------------------------------------------------------------- fixtures (another actor, via the synthetic router)

const H = '/api/v1/hospitals';
let fixtureKey = 0;
type Data = Record<string, string>;
function post(b: NursingBackend, path: string, body: Record<string, unknown>): Data {
  const r = b.route({ method: 'POST', path: `${H}${path}`, query: new URLSearchParams(), headers: { 'Idempotency-Key': `fixture-${++fixtureKey}` }, body });
  if (r === 'network' || r.status >= 300) throw new Error(`fixture ${path} refused: ${JSON.stringify(r)}`);
  return (r.body as { data: Data }).data;
}
const doctorTaskVersion = (b: NursingBackend, reviewId: string) => b.task(b.state.reviews.get(reviewId)!.doctorTaskId).version;
/** The DOCTOR acting outside the screen under test (e.g. on another device). */
function doctorStep(b: NursingBackend, reviewId: string, op: string, extra: Record<string, unknown> = {}) {
  return post(b, `/doctors/reviews/${reviewId}/${op}`, { version: doctorTaskVersion(b, reviewId), ...extra });
}
/** The responsible NURSE acting on the effective response (fixture). */
function nurseStep(b: NursingBackend, reviewId: string, op: 'acknowledge' | 'clarify', extra: Record<string, unknown> = {}) {
  const r = b.state.reviews.get(reviewId)!;
  const eff = r.responses[r.responses.length - 1];
  return post(b, `/nursing/responses/${eff.responseId}/${op}`, { version: b.task(r.nursingTaskId).version, ...extra });
}
/** A doctor review requested by the nurse for NUR.physician (the signed-in doctor), at the given doctor stage. */
function reviewFor(b: NursingBackend, stage: 'offered' | 'accepted' | 'inProgress' = 'offered') {
  const t = b.task();
  t.status = 'IN_PROGRESS';
  b.state.assignments[0].assignmentStatus = 'ACCEPTED';
  const { reviewId } = post(b, `/nursing/tasks/${NUR.task1}/doctor-review`, {
    version: t.version,
    destinationDepartmentId: NUR.dept1,
    reason: 'ASSISTANCE',
    doctorStaffId: NUR.physician,
  });
  if (stage !== 'offered') doctorStep(b, reviewId, 'accept');
  if (stage === 'inProgress') doctorStep(b, reviewId, 'start');
  return reviewId;
}
const reviewUrl = (id: string) => `/doctor/reviews/${id}`;
const doctorCalls = (b: NursingBackend) => b.calls.filter((c) => c.path.startsWith(`${H}/doctors/`));
const nonDoctor = (b: NursingBackend) => b.calls.filter((c) => !c.path.startsWith(`${H}/doctors/`));
const body = (c: { body: unknown }) => c.body as Record<string, unknown>;

async function stage(name: string) {
  expect(await screen.findByTestId(`doctor-stage-${name}`)).toBeTruthy();
}

// ---------------------------------------------------------------------------------------------

describe('A. Doctor workspace access, F-01 and F-02 (MOB-CARE-03/09/17)', () => {
  it('a doctor sees the Doctor workspace in the chooser and it opens the Doctor home', async () => {
    const { app } = await renderDoctorApp({ codes: [...PATIENT_FULL_CODES, ...DOCTOR_CODES], initialUrl: '/' });
    await fireEvent.press(await screen.findByTestId('workspace-doctor'));
    expect(await screen.findByTestId('screen-doctor-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/doctor');
  });

  it('a /workspace/doctor link redirects to the implemented Doctor stack', async () => {
    const { app } = await renderDoctorApp({ initialUrl: '/workspace/doctor' });
    expect(await screen.findByTestId('screen-doctor-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/doctor');
  });

  it.each(['/doctor', '/doctor/reviews', `/doctor/reviews/${NUR.req1}`, '/doctor/patients', `/doctor/patients/${NUR.patient1}`])(
    'a patient-only identity is denied %s and no doctor request is started',
    async (url) => {
      const backend = createNursingBackend();
      await renderDoctorApp({ backend, codes: PATIENT_FULL_CODES, initialUrl: url });
      expect(await screen.findByTestId('access-denied')).toBeTruthy();
      expect(doctorCalls(backend)).toEqual([]);
    },
  );

  it('F-02: a nurse (with encounter.read.assigned) is not offered the Doctor workspace and its deep link is denied', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, codes: NURSE_CODES, initialUrl: '/' });
    expect(await screen.findByTestId('workspace-nursing')).toBeTruthy();
    expect(screen.queryByTestId('workspace-doctor')).toBeNull();
    await act(async () => {
      router.push('/doctor');
    });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(doctorCalls(backend)).toEqual([]);
  });

  it('F-02: a doctor is not offered the Nursing workspace', async () => {
    await renderDoctorApp({ codes: DOCTOR_CODES, initialUrl: '/' });
    expect(await screen.findByTestId('workspace-doctor')).toBeTruthy();
    expect(screen.queryByTestId('workspace-nursing')).toBeNull();
  });

  it('a multi-context member (patient, nurse and doctor) is offered every workspace and can return to the chooser', async () => {
    const { app } = await renderDoctorApp({ codes: [...PATIENT_FULL_CODES, ...NURSE_CODES, ...DOCTOR_CODES], initialUrl: '/' });
    expect(await screen.findByTestId('workspace-patient')).toBeTruthy();
    expect(screen.getByTestId('workspace-nursing')).toBeTruthy();
    expect(screen.getByTestId('workspace-doctor')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('workspace-doctor'));
    await press('workspace-home');
    expect(await screen.findByTestId('workspace-patient')).toBeTruthy();
    expect(app.getPathname()).toBe('/');
  });

  it('administrative or unknown permission codes never open doctor screens', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, codes: ['organization.hospital.manage', 'audit.clinical.read', 'doctor.everything.future'], initialUrl: '/doctor' });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls).toEqual([]);
  });

  it('without the history code there is no history link and its deep link is denied without a request', async () => {
    const backend = createNursingBackend();
    const codes = DOCTOR_CODES.filter((c) => c !== 'clinical.coordination.history.read');
    await renderDoctorApp({ backend, codes });
    expect(await screen.findByTestId('doctor-context-card')).toBeTruthy();
    expect(screen.getByTestId('doctor-link-inbox')).toBeTruthy();
    expect(screen.queryByTestId('doctor-link-history')).toBeNull();
    await act(async () => {
      router.push('/doctor/reviews/history');
    });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls.some((c) => c.path.endsWith('/reviews/history'))).toBe(false);
  });

  it('without the amend code a clarification after a response is not offered (it is an amendment)', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    await renderDoctorApp({ backend, codes: DOCTOR_CODES.filter((c) => c !== 'doctor.response.amend'), initialUrl: reviewUrl(id) });
    await stage('awaitingAcknowledgement');
    expect(screen.queryByTestId('doctor-action-amend')).toBeNull();
    expect(screen.queryByTestId('doctor-action-clarify')).toBeNull();
    expect(screen.getByTestId('doctor-review-no-actions')).toBeTruthy();
  });
});

describe('B. doctor context, assigned patients and encounters (MOB-CARE-09/10)', () => {
  it('shows own staff code, role, department reference and published specialization name only', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend });
    expect(await screen.findByText('Staff code DOC-0001')).toBeTruthy();
    expect(within(screen.getByTestId('doctor-context-card')).getByText('Doctor')).toBeTruthy();
    expect(await screen.findByText('Synthetic internal medicine')).toBeTruthy();
    expect(screen.getByText(/Code INTMED · since 5 Jan 2026, 07:00 UTC/)).toBeTruthy();
    expect(await screen.findByTestId('doctor-department-5e000000-0000-4000-8000-00000000d311')).toBeTruthy();
    expect(nonDoctor(backend)).toEqual([]);
  });

  it('a missing doctor staff record is a notice, not an error', async () => {
    const backend = createNursingBackend();
    backend.state.doctorSelf.present = false;
    await renderDoctorApp({ backend });
    expect(await screen.findByTestId('doctor-context-missing')).toBeTruthy();
  });

  it('lists only patients assigned to the doctor; the exact record code and identity filters go to the server', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, initialUrl: '/doctor/patients' });
    expect(await screen.findByTestId(`doctor-patient-${NUR.patient1}`)).toBeTruthy();
    expect(screen.queryByTestId(`doctor-patient-${NUR.patient2}`)).toBeNull();
    // A malformed code is never sent.
    await fireEvent.changeText(await screen.findByTestId('doctor-patients-search'), 'syn 1');
    await press('doctor-patients-search-submit');
    expect(await screen.findByTestId('doctor-patients-search-invalid')).toBeTruthy();
    expect(backend.calls.some((c) => c.query.has('recordCode'))).toBe(false);
    await fireEvent.changeText(await screen.findByTestId('doctor-patients-search'), 'SYN-0001');
    await press('doctor-patients-search-submit');
    await waitFor(() => expect(backend.calls.some((c) => c.query.get('recordCode') === 'SYN-0001')).toBe(true));
    expect(screen.queryByTestId('doctor-patients-search-invalid')).toBeNull();
    await press('doctor-patients-identity-TEMPORARY');
    await waitFor(() => expect(backend.calls.some((c) => c.query.get('identityStatus') === 'TEMPORARY' && c.query.get('recordCode') === 'SYN-0001')).toBe(true));
    expect(await screen.findByTestId('doctor-patients-empty')).toBeTruthy();
    expect(backend.calls.every((c) => c.path.startsWith(`${H}/doctors/`))).toBe(true);
  });

  it('encounters of an assigned patient use the server status and type filters', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, initialUrl: '/doctor/patients' });
    await press(`doctor-patient-${NUR.patient1}`);
    expect(await screen.findByTestId(`doctor-encounter-${NUR.enc1}`)).toBeTruthy();
    expect(screen.getByText('Record SYN-0001')).toBeTruthy();
    await press('doctor-encounters-status-ACTIVE');
    await press('doctor-encounters-type-INPATIENT');
    await waitFor(() => expect(backend.calls.some((c) => c.query.get('status') === 'ACTIVE' && c.query.get('type') === 'INPATIENT')).toBe(true));
    expect(await screen.findByTestId(`doctor-encounter-${NUR.enc1}`)).toBeTruthy();
    expect(screen.queryByTestId(`doctor-encounter-${NUR.enc2}`)).toBeNull();
  });

  it('an unassigned patient is "not available" (masked), never guessed', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, initialUrl: `/doctor/patients/${NUR.patient2}` });
    expect(await screen.findByTestId('doctor-encounters-error')).toBeTruthy();
    expect(screen.queryByTestId(`doctor-encounter-${NUR.enc1}`)).toBeNull();
  });

  it('a malformed patient or review id is "not available" and sends no request', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, initialUrl: '/doctor' });
    await screen.findByTestId('doctor-context-card');
    const before = backend.calls.length;
    await act(async () => {
      router.push({ pathname: '/doctor/patients/[patientId]', params: { patientId: 'not-a-uuid', recordCode: '<b>x</b>' } });
    });
    expect(await screen.findByTestId('doctor-encounters-invalid')).toBeTruthy();
    expect(screen.queryByText('<b>x</b>')).toBeNull();
    await act(async () => {
      router.push({ pathname: '/doctor/reviews/[reviewId]', params: { reviewId: '../../account' } });
    });
    expect(await screen.findByTestId('doctor-review-invalid')).toBeTruthy();
    await act(async () => {
      router.push({ pathname: '/doctor/reviews/[reviewId]/responses', params: { reviewId: 'x' } });
    });
    expect(await screen.findByTestId('doctor-responses-invalid')).toBeTruthy();
    expect(backend.calls.slice(before)).toEqual([]);
  });
});

describe('C. review inbox, lifecycle and responses (MOB-CARE-11/12/13/16)', () => {
  it('inbox → detail → accept → start: each step sends the doctor task version with its own key; no private description', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    await renderDoctorApp({ backend, initialUrl: '/doctor/reviews' });
    const row = backend.state.reviews.get(id)!.doctorAssignment!.assignmentId;
    expect(await screen.findByTestId(`doctor-inbox-${row}`)).toBeTruthy();
    await press(`doctor-inbox-${row}`);
    await stage('offered');
    expect(screen.queryByText('Synthetic: needs help to sit up')).toBeNull();
    expect(screen.queryByTestId('doctor-outcome')).toBeNull();
    const v0 = doctorTaskVersion(backend, id);
    await press('doctor-action-accept');
    await stage('accepted');
    expect(screen.getByText('Review accepted')).toBeTruthy();
    await press('doctor-action-start');
    await stage('respond');
    const [accept, start] = backend.posts();
    expect(accept.path).toBe(`${H}/doctors/reviews/${id}/accept`);
    expect(body(accept)).toEqual({ version: v0 });
    expect(body(start)).toEqual({ version: v0 + 1 });
    expect(start.headers['Idempotency-Key']).not.toBe(accept.headers['Idempotency-Key']);
    // The doctor never reads the nurse's private assistance description.
    expect(backend.calls.some((c) => c.path.includes('/assistance'))).toBe(false);
    expect(nonDoctor(backend)).toEqual([]);
  });

  it('a response needs an explicitly chosen outcome and a confirmation; cancelling sends nothing', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('respond');
    expect(screen.getByTestId('doctor-action-submit')).toBeDisabled();
    await press('doctor-outcome-NURSING_FOLLOW_UP_REQUIRED');
    expect(screen.getByTestId('doctor-action-submit')).not.toBeDisabled();
    await press('doctor-action-submit');
    expect(await screen.findByText('Send this response?')).toBeTruthy();
    await press('doctor-review-actions-dialog-cancel');
    expect(backend.posts()).toHaveLength(0);
    await press('doctor-action-submit');
    await confirmDialog();
    await stage('awaitingAcknowledgement');
    expect(screen.getByText('Response sent')).toBeTruthy();
    expect(within(screen.getByTestId('doctor-response-card')).getByText('Nursing follow-up needed')).toBeTruthy();
    expect(body(backend.posts()[0])).toEqual({ version: doctorTaskVersion(backend, id) - 1, outcome: 'NURSING_FOLLOW_UP_REQUIRED' });
    // Completion is not offered before the nurse acknowledges the final version.
    expect(screen.queryByTestId('doctor-action-complete')).toBeNull();
  });

  it('clarification → nurse answer → amendment of the exact effective version → acknowledgement → completion', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await press('doctor-action-clarify');
    await confirmDialog();
    await stage('awaitingClarification');
    expect(body(backend.posts()[0])).toEqual({ version: expect.any(Number) }); // no effective version yet: none named
    // While the clarification is unanswered, no amendment or completion is offered.
    expect(screen.queryByTestId('doctor-action-amend')).toBeNull();
    expect(screen.queryByTestId('doctor-action-complete')).toBeNull();
    nurseStep(backend, id, 'clarify', { answer: 'INFORMATION_PROVIDED' }); // fixture: the nurse answers
    await press('doctor-review-refresh');
    await stage('clarificationAnswered');
    expect(screen.getByText(/The nurse provided the information/)).toBeTruthy();
    const first = backend.state.reviews.get(id)!.responses[0].responseId;
    await press('doctor-outcome-REVIEW_COMPLETED');
    await press('doctor-action-amend');
    await confirmDialog();
    await stage('awaitingAcknowledgement');
    const amend = backend.posts()[1];
    expect(amend.path).toBe(`${H}/doctors/reviews/${id}/responses/${first}/amend`);
    expect(body(amend).outcome).toBe('REVIEW_COMPLETED');
    expect(screen.getByText('Response version 2')).toBeTruthy();
    nurseStep(backend, id, 'acknowledge'); // fixture: the nurse acknowledges version 2
    await press('doctor-review-refresh');
    await stage('readyToComplete');
    await press('doctor-action-complete');
    await confirmDialog();
    await stage('completed');
    expect(screen.getByText('Completion recorded')).toBeTruthy();
    expect(backend.state.reviews.get(id)!.doctorAssignment!.status).toBe('FINISHED');
  });

  it('a further clarification after a response names the effective version it replaces', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    const { responseId } = doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await press('doctor-action-clarify');
    await confirmDialog();
    await stage('awaitingClarification');
    expect(body(backend.posts()[0]).effectiveResponseId).toBe(responseId);
  });

  it('an amendment made elsewhere after the screen was read is refused; nothing is shown as sent; refresh shows the newer version', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('awaitingAcknowledgement');
    const first = backend.state.reviews.get(id)!.responses[0].responseId;
    doctorStep(backend, id, `responses/${first}/amend`, { outcome: 'NURSING_FOLLOW_UP_REQUIRED' }); // fixture: another device
    await press('doctor-outcome-REVIEW_COMPLETED');
    await press('doctor-action-amend');
    await confirmDialog();
    expect(await screen.findByTestId('doctor-review-actions-conflict')).toBeTruthy();
    expect(screen.queryByText('New version sent')).toBeNull();
    expect(backend.state.reviews.get(id)!.responses).toHaveLength(2);
    await press('doctor-review-actions-refresh');
    expect(await screen.findByText('Response version 2')).toBeTruthy();
  });

  it('premature completion: never offered before acknowledgement; a stale "ready" screen is refused after an amendment; the server refuses it directly too', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    const { responseId } = doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    nurseStep(backend, id, 'acknowledge');
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('readyToComplete');
    doctorStep(backend, id, `responses/${responseId}/amend`, { outcome: 'REVIEW_COMPLETED' }); // fixture: version 2, not yet acknowledged
    await press('doctor-action-complete');
    await confirmDialog();
    expect(await screen.findByTestId('doctor-review-actions-conflict')).toBeTruthy();
    expect(screen.queryByText('Completion recorded')).toBeNull();
    expect(backend.task(backend.state.reviews.get(id)!.doctorTaskId).status).toBe('IN_PROGRESS');
    await press('doctor-review-actions-refresh');
    await stage('awaitingAcknowledgement');
    expect(screen.queryByTestId('doctor-action-complete')).toBeNull();
    // Contract level (synthetic server, same rules): completion with the CURRENT version before acknowledgement is a business conflict.
    const refused = backend.route({ method: 'POST', path: `${H}/doctors/reviews/${id}/complete`, query: new URLSearchParams(), headers: { 'Idempotency-Key': 'k-premature' }, body: { version: doctorTaskVersion(backend, id) } });
    expect(refused).toMatchObject({ status: 409, body: { error: { code: 'BUSINESS_STATE_CONFLICT' } } });
  });

  it('a mandatory follow-up is shown after acknowledgement and blocks any further amendment', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    doctorStep(backend, id, 'responses', { outcome: 'NURSING_FOLLOW_UP_REQUIRED' });
    nurseStep(backend, id, 'acknowledge');
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('readyToComplete');
    expect(await screen.findByTestId('doctor-follow-up')).toBeTruthy();
    expect(screen.queryByTestId('doctor-action-amend')).toBeNull();
    expect(screen.queryByTestId('doctor-outcome')).toBeNull();
    expect(screen.getByTestId('doctor-action-complete')).toBeTruthy();
  });

  it('without a follow-up an acknowledged version may still be amended; the new version needs a new acknowledgement', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    nurseStep(backend, id, 'acknowledge');
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('readyToComplete');
    await press('doctor-outcome-NURSING_FOLLOW_UP_REQUIRED');
    await press('doctor-action-amend');
    await confirmDialog();
    await stage('awaitingAcknowledgement');
    expect(within(screen.getByTestId('doctor-response-card')).getByText('Not yet')).toBeTruthy();
  });

  it('repeated presses while a step is in flight send one request', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const original = backend.fetch.getMockImplementation()!;
    backend.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method === 'POST') await gate;
      return original(url, init);
    });
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await press('doctor-action-accept');
    await press('doctor-action-accept');
    expect(backend.fetch.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1);
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await stage('accepted');
    expect(backend.posts()).toHaveLength(1);
  });

  it('an unknown outcome is never retried automatically; re-sending reuses the same key and applies once', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    backend.fault(
      (r) => r.method === 'POST',
      (r) => {
        backend.route(r); // applied, answer lost
        return 'network';
      },
    );
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await press('doctor-outcome-REVIEW_COMPLETED');
    await press('doctor-action-submit');
    await confirmDialog();
    expect(await screen.findByTestId('doctor-review-actions-unknown')).toBeTruthy();
    expect(screen.queryByText('Response sent')).toBeNull();
    expect(screen.getByTestId('doctor-action-clarify')).toBeDisabled();
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(backend.posts()).toHaveLength(1);
    await press('doctor-review-actions-resend');
    expect(await screen.findByText('Response sent')).toBeTruthy();
    const [a, b] = backend.posts();
    expect(b.headers['Idempotency-Key']).toBe(a.headers['Idempotency-Key']);
    expect(b.body).toEqual(a.body);
    expect(backend.state.reviews.get(id)!.responses).toHaveLength(1); // applied exactly once
  });

  it('a version conflict on accept changes nothing and the refreshed version is a new logical action', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('offered');
    backend.task(backend.state.reviews.get(id)!.doctorTaskId).version += 3; // another actor
    await press('doctor-action-accept');
    expect(await screen.findByTestId('doctor-review-actions-conflict')).toBeTruthy();
    await press('doctor-review-actions-refresh');
    await waitFor(() => expect(screen.getByText(String(doctorTaskVersion(backend, id)))).toBeTruthy());
    await press('doctor-action-accept');
    await stage('accepted');
    const [first, second] = backend.posts();
    expect(second.headers['Idempotency-Key']).not.toBe(first.headers['Idempotency-Key']);
    expect(body(second).version).toBe(body(first).version as number + 3);
  });

  it('response versions list every version with its effective flag; reading them is not an acknowledgement', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    const { responseId } = doctorStep(backend, id, 'clarifications', {});
    nurseStep(backend, id, 'clarify', { answer: 'NO_CHANGE_REPORTED' });
    const second = doctorStep(backend, id, `responses/${responseId}/amend`, { outcome: 'REVIEW_COMPLETED' }).responseId;
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await press('doctor-review-responses');
    expect(await screen.findByText('Version 2 (current)')).toBeTruthy();
    expect(screen.getByText('Version 1')).toBeTruthy();
    expect(within(screen.getByTestId(`doctor-response-${second}`)).getByText('Review completed')).toBeTruthy();
    expect(backend.state.reviews.get(id)!.responses.every((r) => r.acknowledgedAt === null)).toBe(true);
    expect(backend.posts()).toEqual([]);
  });

  it('response versions of a review that is only offered are "not available"', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    await renderDoctorApp({ backend, initialUrl: `${reviewUrl(id)}/responses` });
    expect(await screen.findByTestId('doctor-responses-error')).toBeTruthy();
  });

  it('a finished review appears in the history, not the inbox', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    nurseStep(backend, id, 'acknowledge');
    doctorStep(backend, id, 'complete');
    const row = backend.state.reviews.get(id)!.doctorAssignment!.assignmentId;
    await renderDoctorApp({ backend, initialUrl: '/doctor/reviews/history' });
    expect(await screen.findByTestId(`doctor-history-${row}`)).toBeTruthy();
    await act(async () => {
      router.push('/doctor/reviews');
    });
    expect(await screen.findByTestId('doctor-inbox-empty')).toBeTruthy();
  });

  it('another doctor’s review is "not available" (masked)', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    backend.state.reviews.get(id)!.doctorAssignment!.staffId = NUR.physician2;
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    expect(await screen.findByTestId('doctor-review-not-found')).toBeTruthy();
    expect(screen.queryByTestId('doctor-action-accept')).toBeNull();
  });

  it('revoked Care masks the review detail', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    backend.state.doctorSelf.careRevoked = true;
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    expect(await screen.findByTestId('doctor-review-not-found')).toBeTruthy();
  });

  it('a malformed review body is never shown', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    backend.fault(
      (r) => r.method === 'GET' && r.path.endsWith(`/doctors/reviews/${id}`),
      () => ({ status: 200, body: { data: { reviewId: id, taskVersion: -1 }, meta: { requestId: SYN.user } } }),
    );
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    expect(await screen.findByTestId('doctor-review-error')).toBeTruthy();
    expect(screen.queryByTestId('doctor-review-view')).toBeNull();
    expect(screen.queryByTestId('doctor-review-actions')).toBeNull();
  });

  it('an unknown lifecycle token is presented as unknown and offers no action', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    backend.task(backend.state.reviews.get(id)!.doctorTaskId).status = 'FUTURE_STATE';
    await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('unknown');
    expect(screen.queryByTestId('doctor-review-actions')).toBeNull();
    expect(within(screen.getByTestId('doctor-review-card')).getByText('Unknown value')).toBeTruthy();
  });
});

describe('D. isolation, revocation and privacy (MOB-CARE-17/18)', () => {
  it('switching hospital discards doctor data and uses the new hospital context only', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, hospitals: 2 });
    expect(await screen.findByText('Staff code DOC-0001')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('open-account'));
    await fireEvent.press(await screen.findByTestId('switch-hospital'));
    expect(await screen.findByTestId('screen-select-hospital')).toBeTruthy();
    expect(screen.queryByText('Staff code DOC-0001')).toBeNull();
    const before = backend.calls.length;
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h2}`));
    await fireEvent.press(await screen.findByTestId('workspace-doctor'));
    expect(await screen.findByText('Staff code DOC-0001')).toBeTruthy();
    for (const c of backend.calls.slice(before)) expect(c.headers['X-Hospital-Id']).toBe(SYN.h2);
  });

  it('a late doctor answer from the previous hospital is never shown', async () => {
    const backend = createNursingBackend();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const original = backend.fetch.getMockImplementation()!;
    backend.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      if ((init.headers as Record<string, string>)['X-Hospital-Id'] === SYN.h1 && new URL(url).pathname.endsWith('/doctors/me')) await gate;
      return original(url, init);
    });
    backend.fault(
      (r) => r.headers['X-Hospital-Id'] === SYN.h2 && r.path.endsWith('/doctors/me'),
      () => ({ status: 200, body: { data: { staffId: NUR.physician, staffCode: 'DOC-H2', role: 'DOCTOR' }, meta: { requestId: SYN.user } } }),
      false,
    );
    const { controller } = await renderDoctorApp({ backend, hospitals: 2 });
    expect(await screen.findByTestId('doctor-context-loading')).toBeTruthy();
    await act(async () => {
      await controller.chooseAnotherHospital();
    });
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await fireEvent.press(await screen.findByTestId(`select-hospital-${SYN.h2}`));
    await fireEvent.press(await screen.findByTestId('workspace-doctor'));
    expect(await screen.findByText('Staff code DOC-H2')).toBeTruthy();
    expect(screen.queryByText('Staff code DOC-0001')).toBeNull();
  });

  it('losing the doctor permissions in the other hospital denies the workspace there and sends no doctor request', async () => {
    const backend = createNursingBackend();
    await renderDoctorApp({ backend, hospitals: 2, codesH2: PATIENT_FULL_CODES });
    expect(await screen.findByText('Staff code DOC-0001')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('open-account'));
    await fireEvent.press(await screen.findByTestId('switch-hospital'));
    const before = backend.calls.length;
    await fireEvent.press(await screen.findByTestId(`select-hospital-${SYN.h2}`));
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(screen.queryByTestId('workspace-doctor')).toBeNull();
    expect(backend.calls.slice(before).some((c) => c.path.includes('/doctors/'))).toBe(false);
  });

  it('sign-out removes every doctor screen and value; nothing clinical is persisted', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend, 'inProgress');
    doctorStep(backend, id, 'responses', { outcome: 'REVIEW_COMPLETED' });
    const { prefs, controller } = await renderDoctorApp({ backend, initialUrl: reviewUrl(id) });
    await stage('awaitingAcknowledgement');
    const stored = JSON.stringify(prefs.snapshot());
    for (const secret of ['DOC-0001', id, NUR.req1, backend.state.reviews.get(id)!.responses[0].responseId, 'REVIEW_COMPLETED', 'synthetic-token']) expect(stored).not.toContain(secret);
    await act(async () => {
      await controller.signOut();
    });
    expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
    expect(screen.queryByTestId('screen-doctor-review')).toBeNull();
    expect(screen.queryByText('Staff code DOC-0001')).toBeNull();
  });

  it('doctor deep links: only fixed screens and single UUID segments are resumable', () => {
    const { isResumablePath } = jest.requireActual('@/navigation/route-targets') as typeof import('@/navigation/route-targets');
    expect(isResumablePath('/doctor')).toBe(true);
    expect(isResumablePath('/doctor/reviews')).toBe(true);
    expect(isResumablePath('/doctor/reviews/history')).toBe(true);
    expect(isResumablePath(`/doctor/reviews/${NUR.req1}`)).toBe(true);
    expect(isResumablePath(`/doctor/reviews/${NUR.req1}/responses`)).toBe(true);
    expect(isResumablePath(`/doctor/patients/${NUR.patient1}`)).toBe(true);
    expect(isResumablePath('/doctor/reviews/../../account')).toBe(false);
    expect(isResumablePath(`/doctor/patients/${NUR.patient1}?recordCode=SYN-0001`)).toBe(false);
    expect(isResumablePath('/doctor/unknown')).toBe(false);
  });

  it('Albanian: centralised strings and a deterministic 24-hour date with an explicit UTC label', async () => {
    const backend = createNursingBackend();
    const id = reviewFor(backend);
    await renderDoctorApp({ backend, locale: 'sq', initialUrl: reviewUrl(id) });
    await stage('offered');
    expect(screen.getByText('Ky rishikim ju është ofruar. Pranojeni për ta marrë përsipër.')).toBeTruthy();
    expect(screen.getByText('Prano rishikimin')).toBeTruthy();
    await act(async () => {
      router.push('/doctor');
    });
    expect(await screen.findByText('Kodi i stafit DOC-0001')).toBeTruthy();
    expect(await screen.findByText(/Kodi INTMED · që nga 5 janar 2026, 07:00 UTC/)).toBeTruthy();
  });
});

describe('E. Patient → Nurse → Doctor → Patient coordination through the app (MOB-CARE-15, synthetic)', () => {
  it('runs the 13 conceptual steps on the P07/P08 lifecycles; every patient, nurse and doctor step is app-driven', async () => {
    const patient = createPatientBackend({ requests: [] });
    const nursing = createNursingBackend({ task: { status: 'ASSIGNED' } });
    const fetch = jest.fn((url: string, init: RequestInit) =>
      new URL(url).pathname.startsWith('/api/v1/hospitals/patients/me') ? patient.fetch(url, init) : nursing.fetch(url, init),
    ) as unknown as typeof globalThis.fetch;
    const steps: string[] = [];
    const go = async (pathname: string, params?: Record<string, string>) => {
      await act(async () => {
        router.push(params ? ({ pathname, params } as never) : (pathname as never));
      });
    };
    // A synthetic member holding patient, nurse and doctor permissions in ONE hospital, to drive every role through one app.
    await renderDoctorApp({ codes: [...PATIENT_FULL_CODES, ...NURSE_CODES, ...DOCTOR_CODES], initialUrl: '/patient/assistance', fetchOverride: fetch });

    // 1. Patient request (app).
    await press('patient-assistance-send');
    expect(await screen.findByTestId('patient-assistance-confirmed')).toBeTruthy();
    const requestId = patient.state.requests[0].requestId;
    steps.push('1 patient creates an assistance request (app)');
    // 2. Nursing assignment by an authorized manager: outside the mobile scope (backend fixture).
    nursing.task().requestId = requestId;
    nursing.state.assignments[0].requestId = requestId;
    nursing.state.assistance.set(requestId, null);
    steps.push('2 nursing task offered to the nurse (backend fixture: manager)');
    // 3. Nurse accepts and starts (app).
    await go('/nursing/tasks/[taskId]', { taskId: NUR.task1 });
    await press('nursing-action-accept');
    await press('nursing-action-start');
    await waitFor(() => expect(within(screen.getByTestId('nursing-task-card')).getByText('In progress')).toBeTruthy());
    steps.push('3 nurse accepts and starts the nursing task (app)');
    // 4. Nurse requests a doctor review (app).
    await press(`nursing-review-doctor-${NUR.physician}`);
    await press('nursing-review-reason-ASSISTANCE');
    await press(`nursing-review-destination-${NUR.dept1}`);
    await press('nursing-action-requestReview');
    await confirmDialog('nursing-task-actions');
    expect(await screen.findByText('Doctor review requested')).toBeTruthy();
    const reviewId = nursing.onlyReview().reviewId;
    steps.push('4 nurse requests a doctor review (app)');
    // 5. Doctor accepts and starts (app, Doctor workspace).
    await go('/doctor/reviews/[reviewId]', { reviewId });
    await stage('offered');
    await press('doctor-action-accept');
    await stage('accepted');
    await press('doctor-action-start');
    await stage('respond');
    steps.push('5 doctor accepts and starts the review (app)');
    // 6. Doctor requests clarification (app).
    await press('doctor-action-clarify');
    await confirmDialog();
    await stage('awaitingClarification');
    steps.push('6 doctor requests a structured clarification (app)');
    // 7. Nurse answers (app).
    await go('/nursing/reviews/[reviewId]', { reviewId });
    await press('nursing-clarify-answer-INFORMATION_PROVIDED');
    await press('nursing-action-clarify');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-awaitingAmendment')).toBeTruthy();
    steps.push('7 nurse answers the clarification (app)');
    // 8. Doctor amends the effective version with a final outcome requiring follow-up (app).
    await go('/doctor/reviews/[reviewId]', { reviewId });
    await stage('clarificationAnswered');
    await press('doctor-outcome-REVIEW_COMPLETED');
    await press('doctor-action-amend');
    await confirmDialog();
    await stage('awaitingAcknowledgement');
    steps.push('8 doctor amends the response (app)');
    // 9. The nurse screen, opened before a further amendment, acknowledges an OBSOLETE version: refused (app).
    await go('/nursing/reviews/[reviewId]', { reviewId });
    expect(await screen.findByTestId('nursing-stage-acknowledgementRequired')).toBeTruthy();
    const v2 = nursing.onlyReview().responses[1].responseId;
    doctorStep(nursing, reviewId, `responses/${v2}/amend`, { outcome: 'NURSING_FOLLOW_UP_REQUIRED' }); // the doctor amends again (fixture: second device)
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-review-actions-conflict')).toBeTruthy();
    expect(nursing.onlyReview().responses[1].acknowledgedAt).toBeNull();
    steps.push('9 obsolete acknowledgement refused by the server (app)');
    // 10. Nurse refreshes and acknowledges the exact effective version (app); the follow-up is created.
    await press('nursing-review-actions-refresh');
    await press('nursing-action-acknowledge');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-follow-up')).toBeTruthy();
    const followUpId = nursing.onlyReview().followUp!;
    steps.push('10 nurse acknowledges the exact effective version; mandatory follow-up created (app)');
    // 11. Follow-up cannot start before the doctor completes (FINISH_TO_START); doctor completes (app).
    await go('/nursing/tasks/[taskId]', { taskId: followUpId });
    await press('nursing-action-accept');
    await press('nursing-action-start');
    expect(await screen.findByTestId('nursing-task-actions-conflict')).toBeTruthy();
    expect(nursing.task(followUpId).status).toBe('ACCEPTED');
    await go('/doctor/reviews/[reviewId]', { reviewId });
    await stage('readyToComplete');
    expect(screen.queryByTestId('doctor-action-amend')).toBeNull();
    await press('doctor-action-complete');
    await confirmDialog();
    await stage('completed');
    steps.push('11 follow-up start refused until the doctor completes; doctor completes after acknowledgement (app)');
    // 12. Nurse completes the follow-up, resolves the review and completes the nursing task (app).
    await go('/nursing/tasks/[taskId]', { taskId: followUpId }); // a fresh read of the follow-up
    await press('nursing-action-start');
    await press('nursing-action-complete');
    await confirmDialog('nursing-task-actions');
    await waitFor(() => expect(nursing.task(followUpId).status).toBe('COMPLETED'));
    await go('/nursing/reviews/[reviewId]', { reviewId });
    await press('nursing-action-resolve');
    await confirmDialog('nursing-review-actions');
    expect(await screen.findByTestId('nursing-stage-resolved')).toBeTruthy();
    await press('nursing-review-task');
    await press('nursing-action-complete');
    await confirmDialog('nursing-task-actions');
    await waitFor(() => expect(nursing.task().status).toBe('COMPLETED'));
    steps.push('12 nurse finishes the follow-up, resolves the review and completes the nursing task (app)');
    // 13. Request closure by an authorized manager (outside mobile: fixture); the patient reads the server status (app).
    expect(within(screen.getByTestId('nursing-task-card')).queryByText('Completed')).toBeTruthy();
    patient.state.requests[0].status = 'COMPLETED';
    await go('/patient/requests/[requestId]', { requestId });
    expect(await screen.findByTestId('patient-progress-view')).toBeTruthy();
    expect(within(screen.getByTestId('patient-progress-card')).getByText('Completed')).toBeTruthy();
    steps.push('13 manager closes the request (fixture); patient sees the server-reported progress (app)');

    expect(steps).toHaveLength(13);
    // Every command carried a key and a version; the doctor commands used the DOCTOR task version and the expected effective id.
    for (const p of nursing.posts()) {
      expect(p.headers['Idempotency-Key']).toBeTruthy();
      expect(typeof body(p).version).toBe('number');
    }
    const doctorPosts = nursing.posts().filter((p) => p.path.includes('/doctors/'));
    expect(doctorPosts.map((p) => p.path.split(`/doctors/reviews/${reviewId}/`)[1])).toEqual(['accept', 'start', 'clarifications', `responses/${nursing.onlyReview().responses[0].responseId}/amend`, 'complete']);
    expect(new Set(nursing.posts().map((p) => p.headers['Idempotency-Key'])).size).toBe(nursing.posts().length);
    expect(nursing.onlyReview().responses.map((r) => r.outcome)).toEqual(['ADDITIONAL_INFORMATION_REQUIRED', 'REVIEW_COMPLETED', 'NURSING_FOLLOW_UP_REQUIRED']);
    expect(patient.calls.every((c) => c.path.startsWith('/api/v1/hospitals/patients/me'))).toBe(true);
    expect(patient.state.requests[0].encounterId).toBe(PAT.encA);
  });
});
