/**
 * P16.04 functional scenarios A–H, rendered end to end through expo-router
 * with the real root navigator, the real session controller, the real
 * `useHospitalApi` wrapper and the REAL typed client (`createApiClient`).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the patient backend behind a fake
 * `fetch` (src/test-utils/patient-backend.ts). Responses are synthetic and
 * contract-shaped; this is NOT evidence of integration with a real backend.
 * Scenario I (reserved hosts) is configuration-level: src/config/reserved-host.test.ts.
 */
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createPatientBackend, PAT, PATIENT_FULL_CODES, type PatientBackend } from '@/test-utils/patient-backend';
import { createMockAuth, createMockIdentity, NURSING_CODES, SYN } from '@/test-utils/session-doubles';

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
  '(app)/patient/profile': require('@/app/(app)/patient/profile').default,
  '(app)/patient/assistance': require('@/app/(app)/patient/assistance').default,
  '(app)/patient/history': require('@/app/(app)/patient/history').default,
  '(app)/patient/requests/index': require('@/app/(app)/patient/requests/index').default,
  '(app)/patient/requests/[requestId]': require('@/app/(app)/patient/requests/[requestId]').default,
  '(app)/patient/encounter/[encounterId]': require('@/app/(app)/patient/encounter/[encounterId]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Options = {
  backend?: PatientBackend;
  codes?: readonly string[];
  codesH2?: readonly string[];
  hospitals?: 1 | 2;
  initialUrl?: string;
};

/** Patient codes that unlock no professional workspace (see finding F-01). */
const PATIENT_ONLY_CODES = ['identity.membership.read.self', 'patient.contact.manage.self', 'encounter.history.read.self'] as const;

async function renderPatientApp({ backend = createPatientBackend(), codes = PATIENT_FULL_CODES, codesH2, hospitals = 1, initialUrl = '/patient' }: Options = {}) {
  const memberships =
    hospitals === 1
      ? [{ hospitalId: SYN.h1, membershipId: SYN.m1 }]
      : [
          { hospitalId: SYN.h1, membershipId: SYN.m1 },
          { hospitalId: SYN.h2, membershipId: SYN.m2 },
        ];
  const identity = createMockIdentity({ memberships, permissions: { [SYN.h1]: codes, [SYN.h2]: codesH2 ?? codes } });
  const controller = new SessionController({ auth: createMockAuth(), identity, api: backend.client() });
  const prefs = createMemoryBackend();
  function Root() {
    return (
      <AppProviders store={createPreferenceStore(prefs)} initialTheme="light" initialLocale="en">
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
  if (hospitals === 2) {
    await fireEvent.press(await screen.findByTestId(`select-hospital-${SYN.h1}`));
  }
  return { app, backend, controller, prefs };
}

/**
 * The P16.02 buttons ignore a repeated press within their cooldown (600 ms,
 * measured with Date.now); a person pressing again waits longer. Timers are
 * fake in this environment, so the clock is advanced instead of sleeping.
 */
async function afterPressCooldown() {
  await act(async () => {
    jest.advanceTimersByTime(650);
  });
}

const get = (b: PatientBackend, suffix: string) => b.callsTo('GET', suffix);

describe('A. patient home', () => {
  it('shows the dashboard built from the published operations', async () => {
    const { backend } = await renderPatientApp();
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(await screen.findByText('Record SYN-0001')).toBeTruthy();
    expect(screen.getByText('Verified')).toBeTruthy();
    expect(await screen.findByTestId('patient-encounter-current')).toBeTruthy();
    expect(screen.getByText('Inpatient')).toBeTruthy();
    expect(screen.getByTestId('patient-request-help')).toBeTruthy();
    // Location: identifiers only, an absent bed is "not assigned", never a name.
    const location = await screen.findByTestId('patient-location-details');
    expect(within(location).getByText('Ref. 000000D1')).toBeTruthy(); // unit
    expect(within(location).getByText('Ref. 000000D2')).toBeTruthy(); // room
    expect(within(location).getByText('Not assigned')).toBeTruthy();
    expect(screen.getByText('Unit, room and bed names are not published yet; only references are shown.')).toBeTruthy();
    // Care team: duty and start only.
    expect(await screen.findByText('Nurse')).toBeTruthy();
    expect(screen.getByText('Physician')).toBeTruthy();
    // Open requests only (status=OPEN, limit 5).
    expect(await screen.findByTestId(`patient-open-request-${PAT.req1}`)).toBeTruthy();
    expect(screen.queryByTestId(`patient-open-request-${PAT.req2}`)).toBeNull();
    const open = get(backend, '/requests');
    expect(open[0].query.get('status')).toBe('OPEN');
    expect(open[0].query.get('limit')).toBe('5');
    // Every call is a /patients/me* operation with the verified hospital context; the patient id is never sent.
    for (const c of backend.calls) {
      expect(c.path.startsWith('/api/v1/hospitals/patients/me')).toBe(true);
      expect(c.headers['X-Hospital-Id']).toBe(SYN.h1);
      expect(c.headers.Authorization).toBe('Bearer synthetic-token');
      expect(c.path).not.toContain(PAT.patient);
    }
  });

  it('a member whose only workspace is the patient one lands directly on the dashboard', async () => {
    const { app, backend } = await renderPatientApp({ codes: PATIENT_ONLY_CODES, initialUrl: '/' });
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/patient');
    expect(screen.queryByTestId('workspace-list')).toBeNull();
    // One dashboard instance: the profile is read once.
    expect(get(backend, '')).toHaveLength(1);
  });

  it('F-01 resolved (P16.05): the full patient code set no longer unlocks the professional Workflow workspace', async () => {
    const { app } = await renderPatientApp({ initialUrl: '/' });
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/patient');
    expect(screen.queryByTestId('workspace-list')).toBeNull();
    expect(screen.queryByTestId('workspace-workflow')).toBeNull();
  });

  it('F-01 resolved (P16.05): a deep link to the Workflow workspace is denied for a patient and starts no workflow request', async () => {
    const { backend } = await renderPatientApp({ initialUrl: '/workspace/workflow' });
    expect(await screen.findByTestId('screen-workspace-denied')).toBeTruthy();
    expect(backend.calls.filter((c) => !c.path.startsWith('/api/v1/hospitals/patients/me'))).toEqual([]);
  });

  it('opens the patient stack from the workspace chooser for members with more workspaces', async () => {
    const { app } = await renderPatientApp({ codes: [...PATIENT_FULL_CODES, ...NURSING_CODES], initialUrl: '/' });
    await fireEvent.press(await screen.findByTestId('workspace-patient'));
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/patient');
  });

  it('"back to my home" returns to the patient dashboard, not the workspace chooser', async () => {
    const { app } = await renderPatientApp({ initialUrl: '/patient/history' });
    await fireEvent.press(await screen.findByTestId('patient-history-home'));
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/patient');
  });

  it('a /workspace/patient link redirects to the implemented patient stack', async () => {
    const { app } = await renderPatientApp({ codes: [...PATIENT_FULL_CODES, ...NURSING_CODES], initialUrl: '/workspace/patient' });
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/patient');
  });
});

describe('B. no encounter and no patient relationship', () => {
  it('without a current encounter: an empty state, no help action and no location or care-team request', async () => {
    const { backend } = await renderPatientApp({ backend: createPatientBackend({ encounters: [] }) });
    expect(await screen.findByTestId('patient-no-encounter')).toBeTruthy();
    expect(screen.queryByTestId('patient-request-help')).toBeNull();
    expect(backend.calls.some((c) => /location|care-team/.test(c.path))).toBe(false);
  });

  it('without a verified patient record: a notice and no further patient request', async () => {
    const { backend } = await renderPatientApp({ backend: createPatientBackend({ linked: false }) });
    expect(await screen.findByTestId('patient-relationship-missing')).toBeTruthy();
    expect(backend.calls.map((c) => c.path)).toEqual(['/api/v1/hospitals/patients/me']);
  });

  it('several current encounters: none is chosen silently; each opens its own detail', async () => {
    const backend = createPatientBackend({
      encounters: [
        { encounterId: PAT.encA, type: 'INPATIENT', status: 'ACTIVE', openedAt: '2026-11-30T08:15:00Z' },
        { encounterId: PAT.encB, type: 'OUTPATIENT', status: 'REGISTERED', openedAt: '2026-12-01T08:15:00Z' },
      ],
    });
    const { app } = await renderPatientApp({ backend });
    expect(await screen.findByTestId('patient-multiple-encounters')).toBeTruthy();
    expect(get(backend, `/encounters/${PAT.encA}/location`)).toHaveLength(0);
    await fireEvent.press(screen.getByTestId(`patient-encounter-${PAT.encB}-open`));
    expect(await screen.findByTestId('patient-encounter-detail')).toBeTruthy();
    expect(app.getPathname()).toBe(`/patient/encounter/${PAT.encB}`);
    await waitFor(() => expect(get(backend, `/encounters/${PAT.encB}/location`)).toHaveLength(1));
  });

  it('an encounter id that is not current is "not available", never guessed', async () => {
    await renderPatientApp({ initialUrl: `/patient/encounter/${PAT.encOld}` });
    expect(await screen.findByTestId('patient-encounter-unavailable')).toBeTruthy();
  });

  it('no current location is its own state, not an error', async () => {
    await renderPatientApp({ backend: createPatientBackend({ withLocation: false }) });
    expect(await screen.findByTestId('patient-location-none')).toBeTruthy();
  });
});

describe('C. contact details', () => {
  async function openEditor(backend = createPatientBackend()) {
    const r = await renderPatientApp({ backend, initialUrl: '/patient/profile' });
    expect(await screen.findByTestId('screen-patient-profile')).toBeTruthy();
    expect(screen.getByText('synthetic.user@hf1.invalid')).toBeTruthy(); // sign-in identity, read-only
    expect(screen.getByText('You provide these details; the hospital has not verified them.')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('patient-contact-edit'));
    return r;
  }

  it('sends only changed fields with expectedVersion; an emptied field is sent as null', async () => {
    const { backend } = await openEditor();
    await fireEvent.changeText(screen.getByTestId('patient-contact-telephone'), '+355600000099');
    await fireEvent.changeText(screen.getByTestId('patient-contact-email'), '');
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(await screen.findByTestId('patient-contact-saved')).toBeTruthy();
    expect(backend.callsTo('PATCH', '/contact').map((c) => c.body)).toEqual([{ expectedVersion: 3, telephone: '+355600000099', email: null }]);
    expect(await screen.findByText('+355600000099')).toBeTruthy();
    expect(backend.state.contact).toEqual({ telephone: '+355600000099', email: null, version: 4 });
  });

  it('an unchanged field is omitted (absent ≠ null)', async () => {
    const { backend } = await openEditor();
    await fireEvent.changeText(screen.getByTestId('patient-contact-email'), 'new.synthetic@hf1.invalid');
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    await screen.findByTestId('patient-contact-saved');
    expect(backend.callsTo('PATCH', '/contact')[0].body).toEqual({ expectedVersion: 3, email: 'new.synthetic@hf1.invalid' });
  });

  it('invalid values and "no change" never reach the server', async () => {
    const { backend } = await openEditor();
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(screen.getByTestId('patient-contact-nochange')).toBeTruthy();
    await afterPressCooldown();
    await fireEvent.changeText(screen.getByTestId('patient-contact-telephone'), '0600 000');
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(screen.getByText('Enter the number with + and the country code, digits only.')).toBeTruthy();
    expect(backend.callsTo('PATCH', '/contact')).toHaveLength(0);
  });

  it('a version conflict keeps the draft, shows the stored values and needs a new save', async () => {
    const backend = createPatientBackend();
    await openEditor(backend);
    backend.state.contact = { ...backend.state.contact, telephone: '+355600000077', version: 4 }; // changed elsewhere
    await fireEvent.changeText(screen.getByTestId('patient-contact-telephone'), '+355600000099');
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(await screen.findByTestId('patient-contact-conflict')).toBeTruthy();
    expect(screen.getByTestId('patient-contact-telephone').props.value).toBe('+355600000099');
    await waitFor(() => expect(get(backend, '/contact').length).toBeGreaterThanOrEqual(2));
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(await screen.findByTestId('patient-contact-saved')).toBeTruthy();
    expect(backend.callsTo('PATCH', '/contact').map((c) => (c.body as { expectedVersion: number }).expectedVersion)).toEqual([3, 4]);
  });

  it('an unknown outcome locks saving until the stored value is verified', async () => {
    const backend = createPatientBackend();
    await openEditor(backend);
    backend.fault((r) => r.method === 'PATCH', () => ({ status: 503, body: { error: { code: 'TRANSACTION_OUTCOME_UNKNOWN' } } }));
    await fireEvent.changeText(screen.getByTestId('patient-contact-telephone'), '+355600000099');
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(await screen.findByTestId('patient-contact-feedback-verify')).toBeTruthy();
    expect(screen.getByTestId('patient-contact-save').props.accessibilityState?.disabled).toBe(true);
    expect(backend.callsTo('PATCH', '/contact')).toHaveLength(1); // no automatic retry
  });
});

describe('D. assistance request', () => {
  async function openForm(backend = createPatientBackend()) {
    const r = await renderPatientApp({ backend });
    await fireEvent.press(await screen.findByTestId('patient-request-help'));
    expect(await screen.findByTestId('patient-assistance-form')).toBeTruthy();
    return r;
  }

  it('one submission sends one Idempotency-Key and never claims the request was accepted', async () => {
    const { backend } = await openForm();
    expect(screen.getByText('This is not an emergency call. In an emergency use the bedside call button or tell the staff immediately.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('patient-assistance-description'), 'Synthetic: please bring a blanket');
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    expect(await screen.findByTestId('patient-assistance-confirmed')).toBeTruthy();
    expect(screen.getByText('Being recorded does not mean someone has taken it on yet. Follow its progress below.')).toBeTruthy();
    expect(screen.queryByText(/accepted by|nurse is coming|on the way/i)).toBeNull();
    const posts = backend.callsTo('POST', '/requests');
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ encounterId: PAT.encA, description: 'Synthetic: please bring a blanket' });
    expect(posts[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    await fireEvent.press(screen.getByTestId('patient-assistance-progress'));
    expect(await screen.findByTestId('patient-progress-view')).toBeTruthy();
  });

  it('an empty description is omitted; an over-long one is rejected locally', async () => {
    const { backend } = await openForm();
    await fireEvent.changeText(screen.getByTestId('patient-assistance-description'), 'x'.repeat(501));
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    expect(backend.callsTo('POST', '/requests')).toHaveLength(0);
    await afterPressCooldown();
    await fireEvent.changeText(screen.getByTestId('patient-assistance-description'), '   ');
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    await screen.findByTestId('patient-assistance-confirmed');
    expect(backend.callsTo('POST', '/requests')[0].body).toEqual({ encounterId: PAT.encA });
  });

  it('an uncertain outcome is never retried automatically; the explicit re-send reuses the key and creates nothing twice', async () => {
    const backend = createPatientBackend();
    await openForm(backend);
    // The server applies the first attempt but the answer is lost.
    backend.fault(
      (r) => r.method === 'POST',
      (r) => {
        backend.route(r);
        return 'network';
      },
    );
    const before = backend.state.requests.length;
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    expect(await screen.findByTestId('patient-assistance-unknown')).toBeTruthy();
    expect(screen.queryByTestId('patient-assistance-send')).toBeNull();
    expect(backend.callsTo('POST', '/requests')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('patient-assistance-resend'));
    expect(await screen.findByTestId('patient-assistance-confirmed')).toBeTruthy();
    const posts = backend.callsTo('POST', '/requests');
    expect(posts).toHaveLength(2);
    expect(posts[1].headers['Idempotency-Key']).toBe(posts[0].headers['Idempotency-Key']);
    expect(posts[1].body).toEqual(posts[0].body);
    expect(backend.state.requests.length).toBe(before + 1);
  });

  it('with several current encounters the patient must choose one', async () => {
    const backend = createPatientBackend({
      encounters: [
        { encounterId: PAT.encA, type: 'INPATIENT', status: 'ACTIVE', openedAt: '2026-11-30T08:15:00Z' },
        { encounterId: PAT.encB, type: 'OUTPATIENT', status: 'REGISTERED', openedAt: '2026-12-01T08:15:00Z' },
      ],
    });
    await openForm(backend);
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    expect(screen.getByText('Choose the visit.')).toBeTruthy();
    expect(backend.callsTo('POST', '/requests')).toHaveLength(0);
  });

  it('a new request after confirmation uses a new key', async () => {
    const { backend } = await openForm();
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    await fireEvent.press(await screen.findByTestId('patient-assistance-another'));
    await fireEvent.changeText(await screen.findByTestId('patient-assistance-description'), 'Synthetic: second');
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    await screen.findByTestId('patient-assistance-confirmed');
    const keys = backend.callsTo('POST', '/requests').map((c) => c.headers['Idempotency-Key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe('E. request progress', () => {
  it('shows server counters only, no estimate', async () => {
    await renderPatientApp({ initialUrl: `/patient/requests/${PAT.req1}` });
    expect(await screen.findByTestId('patient-progress-view')).toBeTruthy();
    expect(within(screen.getByTestId('patient-progress-tasks')).getByText('1')).toBeTruthy();
    expect(screen.getByText('Synthetic: need water')).toBeTruthy();
    expect(screen.getByText('No estimated time is given. Refresh for the latest status.')).toBeTruthy();
    expect(screen.queryByText(/minutes|ETA|%/)).toBeNull();
  });

  it('an unknown status is shown as unknown, never as completed', async () => {
    const backend = createPatientBackend();
    backend.state.requests[0].status = 'ON_HOLD_FUTURE';
    await renderPatientApp({ backend, initialUrl: `/patient/requests/${PAT.req1}` });
    expect(await screen.findByText('Unknown status')).toBeTruthy();
    expect(screen.queryByText('Completed')).toBeNull();
  });

  it('falls back to the basic request view when progress is not available', async () => {
    const backend = createPatientBackend();
    backend.state.progressAvailable = false;
    await renderPatientApp({ backend, initialUrl: `/patient/requests/${PAT.req1}` });
    expect(await screen.findByTestId('patient-request-basic')).toBeTruthy();
    expect(get(backend, `/requests/${PAT.req1}`)).toHaveLength(1);
  });

  it('a request that is not the patient’s own is "not available"', async () => {
    await renderPatientApp({ initialUrl: '/patient/requests/5e000000-0000-4000-8000-0000000000ff' });
    expect(await screen.findByTestId('patient-progress-unavailable')).toBeTruthy();
  });

  it('a malformed request id at launch is not resumed and makes no request', async () => {
    const { backend, app } = await renderPatientApp({ initialUrl: '/patient/requests/not-a-uuid' });
    // Not resumed: the patient-only member lands on the dashboard instead.
    expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/patient');
    expect(backend.calls.some((c) => c.path.includes('not-a-uuid'))).toBe(false);
  });
});

describe('F. history and requests with cursor pagination', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({
    encounterId: `5e000000-0000-4000-8000-0000000b${String(i).padStart(4, '0')}`,
    type: 'OUTPATIENT',
    status: 'COMPLETED',
    openedAt: '2026-10-01T09:00:00Z',
    activationRecordedAt: null,
    closedAt: '2026-10-01T11:00:00Z',
  }));

  it('loads the next page with the opaque cursor only on request', async () => {
    const backend = createPatientBackend({ history: many });
    await renderPatientApp({ backend, initialUrl: '/patient/history' });
    expect(await screen.findByTestId(`patient-history-${many[0].encounterId}`)).toBeTruthy();
    expect(screen.getByText('This is only the visit history, not the medical record: it contains no diagnoses, results or documents.')).toBeTruthy();
    expect(screen.queryByTestId(`patient-history-${many[24].encounterId}`)).toBeNull();
    expect(get(backend, '/encounters/history')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('patient-history-more'));
    expect(await screen.findByTestId(`patient-history-${many[24].encounterId}`)).toBeTruthy();
    const pages = get(backend, '/encounters/history');
    expect(pages[1].query.get('cursor')).toBe('c20');
  });

  it('a status filter is sent to the server and restarts from the first page', async () => {
    const { backend } = await renderPatientApp({ initialUrl: '/patient/requests' });
    expect(await screen.findByTestId(`patient-request-${PAT.req2}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('patient-requests-filter-COMPLETED'));
    await waitFor(() => expect(screen.queryByTestId(`patient-request-${PAT.req1}`)).toBeNull());
    const last = get(backend, '/requests').at(-1)!;
    expect(last.query.get('status')).toBe('COMPLETED');
    expect(last.query.get('cursor')).toBeNull();
  });

  it('a failed page waits for an explicit retry', async () => {
    const backend = createPatientBackend();
    backend.fault((r) => r.path.endsWith('/encounters/history'), () => ({ status: 503, body: { error: { code: 'SERVICE_UNAVAILABLE' } } }));
    await renderPatientApp({ backend, initialUrl: '/patient/history' });
    expect(await screen.findByTestId('patient-history-error')).toBeTruthy();
    expect(get(backend, '/encounters/history')).toHaveLength(1);
    await fireEvent.press(within(screen.getByTestId('patient-history-error')).getByText('Try again'));
    expect(await screen.findByTestId(`patient-history-${PAT.encOld}`)).toBeTruthy();
  });
});

describe('G. authorization and privacy', () => {
  it('without the request-read code: no requests UI and a deep link is denied without a call', async () => {
    const codes = PATIENT_FULL_CODES.filter((c) => c !== 'workflow.request.read.self');
    const { backend } = await renderPatientApp({ codes, initialUrl: '/patient/requests' });
    expect(await screen.findByTestId('screen-patient-requests-denied')).toBeTruthy();
    expect(get(backend, '/requests')).toHaveLength(0);
  });

  it('without the create code there is no help action', async () => {
    const codes = PATIENT_FULL_CODES.filter((c) => c !== 'workflow.request.create');
    await renderPatientApp({ codes });
    expect(await screen.findByTestId('patient-encounter-current')).toBeTruthy();
    expect(screen.queryByTestId('patient-request-help')).toBeNull();
  });

  it('without the contact code the contact section is not requested', async () => {
    const codes = PATIENT_FULL_CODES.filter((c) => c !== 'patient.contact.manage.self');
    const { backend } = await renderPatientApp({ codes, initialUrl: '/patient/profile' });
    expect(await screen.findByTestId('patient-record-card')).toBeTruthy();
    expect(screen.queryByTestId('patient-contact')).toBeNull();
    expect(get(backend, '/contact')).toHaveLength(0);
  });

  it('a server 403 is shown as an error with no data, and patient data is never persisted', async () => {
    const backend = createPatientBackend();
    backend.fault((r) => r.path.endsWith('/encounters/history'), () => ({ status: 403, body: { error: { code: 'PERMISSION_DENIED' } } }));
    const { prefs } = await renderPatientApp({ backend, initialUrl: '/patient/history' });
    expect(await screen.findByTestId('patient-history-error')).toBeTruthy();
    // The only app-owned persistence in tests is the preference backend: it
    // must hold no patient value (records live in component memory only).
    const stored = JSON.stringify(prefs.snapshot());
    for (const secret of ['SYN-0001', PAT.patient, '+355600000001', PAT.encA]) expect(stored).not.toContain(secret);
  });

  it('a forged patient deep link that is not a resumable shape is not replayed', async () => {
    const { isResumablePath } = jest.requireActual('@/navigation/route-targets') as typeof import('@/navigation/route-targets');
    expect(isResumablePath(`/patient/requests/${PAT.req1}`)).toBe(true);
    expect(isResumablePath('/patient/requests/../../account')).toBe(false);
    expect(isResumablePath('/patient/requests/x')).toBe(false);
    expect(isResumablePath('/patient/unknown')).toBe(false);
  });
});

describe('navigation and definite failures', () => {
  it('every dashboard link opens its screen and returns to the patient home', async () => {
    const { app } = await renderPatientApp();
    for (const [link, screenId, back] of [
      ['patient-link-requests', 'screen-patient-requests', 'patient-requests-home'],
      ['patient-link-history', 'screen-patient-history', 'patient-history-home'],
      ['patient-link-profile', 'screen-patient-profile', 'patient-profile-home'],
      ['patient-open-profile', 'screen-patient-profile', 'patient-profile-home'],
    ] as const) {
      await fireEvent.press(await screen.findByTestId(link));
      expect(await screen.findByTestId(screenId)).toBeTruthy();
      await afterPressCooldown();
      await fireEvent.press(screen.getByTestId(back));
      expect(await screen.findByTestId('screen-patient-home')).toBeTruthy();
      expect(app.getPathname()).toBe('/patient');
      await afterPressCooldown();
    }
    await fireEvent.press(await screen.findByTestId(`patient-open-request-${PAT.req1}`));
    expect(await screen.findByTestId('patient-progress-view')).toBeTruthy();
    expect(app.getPathname()).toBe(`/patient/requests/${PAT.req1}`);
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('patient-progress-refresh'));
    await waitFor(() => expect(screen.getByTestId('patient-progress-view')).toBeTruthy());
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('patient-progress-requests'));
    expect(await screen.findByTestId('screen-patient-requests')).toBeTruthy();
  });

  it('a definite contact failure is reported and the draft can be cancelled', async () => {
    const backend = createPatientBackend();
    backend.fault((r) => r.method === 'PATCH', () => ({ status: 503, body: { error: { code: 'SERVICE_UNAVAILABLE' } } }));
    await renderPatientApp({ backend, initialUrl: '/patient/profile' });
    await fireEvent.press(await screen.findByTestId('patient-contact-edit'));
    await fireEvent.changeText(screen.getByTestId('patient-contact-telephone'), '+355600000099');
    await fireEvent.press(screen.getByTestId('patient-contact-save'));
    expect(await screen.findByTestId('patient-contact-feedback')).toBeTruthy();
    expect(screen.queryByTestId('patient-contact-saved')).toBeNull();
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('patient-contact-cancel'));
    expect(await screen.findByTestId('patient-contact-values')).toBeTruthy();
    expect(backend.state.contact.telephone).toBe('+355600000001');
  });

  it('an assistance request for a closed encounter fails definitively and can be sent again', async () => {
    const backend = createPatientBackend();
    backend.fault((r) => r.method === 'POST', () => ({ status: 409, body: { error: { code: 'BUSINESS_STATE_CONFLICT' } } }));
    await renderPatientApp({ backend, initialUrl: '/patient/assistance' });
    await fireEvent.press(await screen.findByTestId('patient-assistance-send'));
    expect(await screen.findByTestId('patient-assistance-feedback')).toBeTruthy();
    expect(screen.queryByTestId('patient-assistance-confirmed')).toBeNull();
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('patient-assistance-send'));
    expect(await screen.findByTestId('patient-assistance-confirmed')).toBeTruthy();
    const keys = backend.callsTo('POST', '/requests').map((c) => c.headers['Idempotency-Key']);
    expect(keys).toEqual([keys[0], keys[0]]); // same payload after a definite failure: same key
  });

  it('an idempotency conflict offers a new request only', async () => {
    const backend = createPatientBackend();
    backend.fault((r) => r.method === 'POST', () => ({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } }));
    await renderPatientApp({ backend, initialUrl: '/patient/assistance' });
    await fireEvent.press(await screen.findByTestId('patient-assistance-send'));
    expect(await screen.findByTestId('patient-assistance-conflict')).toBeTruthy();
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('patient-assistance-start-over'));
    expect(await screen.findByTestId('patient-assistance-send')).toBeTruthy();
  });

  it('verification and escalation counters are shown only when reported', async () => {
    const backend = createPatientBackend();
    backend.fault(
      (r) => r.path.endsWith('/progress'),
      () => ({
        status: 200,
        body: {
          data: {
            requestId: PAT.req1,
            encounterId: PAT.encA,
            status: 'OPEN',
            createdAt: '2026-12-01T10:00:00Z',
            updatedAt: '2026-12-01T10:05:00Z',
            description: null,
            tasks: { pending: 0, assigned: 0, accepted: 0, inProgress: 0, pendingVerification: 0, verified: 0, completed: 0, cancelled: 0 },
            verifications: { pending: 1, approved: 0, rejected: 0, voided: 0 },
            escalations: { open: 1, resolved: 0 },
          },
          meta: { requestId: SYN.user },
        },
      }),
    );
    await renderPatientApp({ backend, initialUrl: `/patient/requests/${PAT.req1}` });
    expect(await screen.findByTestId('patient-progress-no-tasks')).toBeTruthy();
    expect(screen.getByTestId('patient-progress-verifications')).toBeTruthy();
    expect(screen.getByTestId('patient-progress-escalations')).toBeTruthy();
    expect(screen.queryByTestId('patient-progress-description')).toBeNull();
  });

  it('when progress is available the basic request read is not made', async () => {
    const backend = createPatientBackend();
    await renderPatientApp({ backend, initialUrl: `/patient/requests/${PAT.req1}` });
    await screen.findByTestId('patient-progress-view');
    expect(get(backend, `/requests/${PAT.req1}`)).toHaveLength(0);
  });
});

describe('H. hospital switching', () => {
  it('switching hospital discards patient data and uses the new hospital context only', async () => {
    const backend = createPatientBackend();
    await renderPatientApp({ backend, hospitals: 2, codes: PATIENT_ONLY_CODES, initialUrl: '/' });
    expect(await screen.findByText('Record SYN-0001')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('open-account'));
    await fireEvent.press(await screen.findByTestId('switch-hospital'));
    expect(await screen.findByTestId('screen-select-hospital')).toBeTruthy();
    expect(screen.queryByText('Record SYN-0001')).toBeNull();
    const before = backend.calls.length;
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h2}`));
    expect(await screen.findByText('Record SYN-0001')).toBeTruthy();
    const after = backend.calls.slice(before);
    expect(after.length).toBeGreaterThan(0);
    for (const c of after) expect(c.headers['X-Hospital-Id']).toBe(SYN.h2);
  });

  it('a late answer from the previous hospital is never shown', async () => {
    const backend = createPatientBackend();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const original = backend.fetch.getMockImplementation()!;
    backend.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      const hospital = (init.headers as Record<string, string>)['X-Hospital-Id'];
      if (hospital === SYN.h1 && new URL(url).pathname === '/api/v1/hospitals/patients/me') await gate;
      return original(url, init);
    });
    backend.fault(
      (r) => r.headers['X-Hospital-Id'] === SYN.h2 && r.path === '/api/v1/hospitals/patients/me',
      () => ({ status: 200, body: { data: { patientId: PAT.patient, recordCode: 'SYN-H2', identityStatus: 'VERIFIED' }, meta: { requestId: SYN.user } } }),
      false,
    );
    const { controller } = await renderPatientApp({ backend, hospitals: 2, codes: PATIENT_ONLY_CODES, initialUrl: '/' });
    expect(await screen.findByTestId('patient-profile-loading')).toBeTruthy();
    await act(async () => {
      await controller.chooseAnotherHospital();
    });
    expect(await screen.findByTestId('screen-select-hospital')).toBeTruthy();
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h2}`));
    expect(await screen.findByText('Record SYN-H2')).toBeTruthy();
    expect(screen.queryByText('Record SYN-0001')).toBeNull();
  });
});
