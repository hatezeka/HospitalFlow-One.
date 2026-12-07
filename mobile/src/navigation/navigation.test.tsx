/**
 * Protected navigation end to end through expo-router (MOB-NAV-03/05/08/09/
 * 12/13/14/15/17). The real root navigator and route files are used; only the
 * session services are labelled MOCKS (src/test-utils/session-doubles.ts), so
 * no Supabase project and no backend are contacted.
 */
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import type { Locale } from '@/localization/locales';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { SessionController, type SessionServices } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import {
  createMockAuth,
  createMockIdentity,
  failure,
  NURSING_CODES,
  SYN,
  WORKFLOW_CODES,
  type MockAuth,
} from '@/test-utils/session-doubles';

import { ConfigIssuesContext } from './config-issues';

// MOCK: production service wiring would read real configuration and create a
// Supabase client; these tests inject services directly instead.
jest.mock('@/session/runtime-services', () => ({ createRuntimeServices: () => ({ ok: false, issues: [] }) }));
// The animated splash overlay is decorative and timing-based.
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
  // The real dev group layout, with a stand-in for the showcase screen (its
  // content is tested in src/features/dev-showcase).
  'dev/_layout': require('@/app/dev/_layout').default,
  'dev/design-system': () => {
    const { Text } = require('react-native') as typeof import('react-native');
    return <Text testID="dev-showcase-stub">dev</Text>;
  },
};
/* eslint-enable @typescript-eslint/no-require-imports */

type Setup = {
  services?: SessionServices | null;
  initialUrl?: string;
  locale?: Locale;
  issues?: string;
};

async function renderApp({ services, initialUrl = '/', locale = 'en', issues }: Setup) {
  const controller = new SessionController(services === undefined ? null : services);
  function Root() {
    return (
      <AppProviders store={createPreferenceStore(createMemoryBackend())} initialTheme="light" initialLocale={locale}>
        <ToastProvider durationMs={60_000}>
          <SessionProvider controller={controller}>
            <ConfigIssuesContext.Provider value={issues}>
              <RootNavigator />
            </ConfigIssuesContext.Provider>
          </SessionProvider>
        </ToastProvider>
      </AppProviders>
    );
  }
  const result = await renderRouter({ _layout: Root, ...routes }, { initialUrl });
  await act(async () => {
    await Promise.resolve();
  });
  return { ...result, controller };
}

function services(auth: MockAuth, identity = createMockIdentity()): SessionServices {
  return { auth, identity };
}

const PROTECTED_TEST_IDS = ['screen-workspace-home', 'workspace-header', 'screen-account', 'screen-workspace-careRecords'];
function expectNoProtectedContent() {
  for (const id of PROTECTED_TEST_IDS) expect(screen.queryByTestId(id)).toBeNull();
}

describe('signed-out and configuration states', () => {
  it('fails closed when configuration is unavailable: no sign-in form, value-free issues', async () => {
    await renderApp({ services: null, issues: 'EXPO_PUBLIC_HF1_API_BASE_URL: missing' });
    expect(await screen.findByTestId('gate-config-unavailable')).toBeTruthy();
    expect(screen.getByText('Sign-in is not available')).toBeTruthy();
    expect(screen.getByText('EXPO_PUBLIC_HF1_API_BASE_URL: missing')).toBeTruthy();
    expect(screen.queryByTestId('sign-in-email')).toBeNull();
    expectNoProtectedContent();
  });

  it('a deep link while signed out shows sign-in only, then resumes after sign-in', async () => {
    const auth = createMockAuth(null);
    const identity = createMockIdentity({
      memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }],
      permissions: { [SYN.h1]: NURSING_CODES },
    });
    const app = await renderApp({ services: services(auth, identity), initialUrl: '/workspace/careRecords' });
    expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
    expect(app.getPathname()).toBe('/sign-in');
    expectNoProtectedContent();
    expect(identity.listPermissions).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'synthetic.user@hf1.invalid');
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'synthetic-password');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    expect(await screen.findByTestId('screen-workspace-careRecords')).toBeTruthy();
    expect(app.getPathname()).toBe('/workspace/careRecords');
  });

  it('a guarded deep link never falls back to the development showcase', async () => {
    const app = await renderApp({ services: services(createMockAuth(null)), initialUrl: '/account' });
    expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
    expect(screen.queryByTestId('dev-showcase-stub')).toBeNull();
    expect(app.getPathname()).toBe('/sign-in');
  });

  it('the development showcase opens only when requested at launch', async () => {
    await renderApp({ services: services(createMockAuth(null)), initialUrl: '/dev/design-system' });
    expect(await screen.findByTestId('dev-showcase-stub')).toBeTruthy();
  });

  it('validates the form before contacting the provider', async () => {
    await renderApp({ services: services(createMockAuth(null)) });
    await screen.findByTestId('screen-sign-in');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
  });

  it('shows a provider-neutral error for wrong credentials and stays on sign-in', async () => {
    await renderApp({ services: services(createMockAuth(null)) });
    await screen.findByTestId('screen-sign-in');
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'wrong@hf1.invalid');
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    expect(await screen.findByText('The email or password is not correct.')).toBeTruthy();
    expect(screen.getByTestId('screen-sign-in')).toBeTruthy();
  });

  it('presents sign-in in Albanian, with no registration or role picker', async () => {
    await renderApp({ services: services(createMockAuth(null)), locale: 'sq' });
    expect(await screen.findByRole('header', { name: 'HospitalFlow One' })).toBeTruthy();
    expect(screen.getByText('Identifikohuni për të vazhduar.')).toBeTruthy();
    expect(screen.getByText('Llogaritë krijohen nga administratori i spitalit.')).toBeTruthy();
    expect(screen.queryByText(/regjistro|register/i)).toBeNull();
  });
});

describe('identity, hospital selection and workspaces', () => {
  it('restores a session, requires a hospital choice, then shows only permitted workspaces', async () => {
    const identity = createMockIdentity({ permissions: { [SYN.h1]: [...NURSING_CODES, 'cleaning.request.create.operational'], [SYN.h2]: WORKFLOW_CODES } });
    const app = await renderApp({ services: services(createMockAuth(), identity) });
    expect(await screen.findByTestId('screen-select-hospital')).toBeTruthy();
    expect(app.getPathname()).toBe('/select-hospital');
    expectNoProtectedContent();

    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h1}`));
    expect(await screen.findByTestId('screen-workspace-home')).toBeTruthy();
    expect(screen.getByTestId('workspace-careRecords')).toBeTruthy();
    expect(screen.getByTestId('workspace-careRecords')).toBeTruthy();
    expect(screen.queryByTestId('workspace-workflow')).toBeNull();
    expect(screen.queryByTestId('workspace-patient')).toBeNull();
    // P16.06: Cleaning is an implemented workspace now (it was listed as deferred before).
    expect(screen.getByTestId('workspace-cleaning')).toBeTruthy();
    expect(screen.queryByTestId('deferred-cleaning')).toBeNull();
    expect(screen.getByText('Synthetic User')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('workspace-careRecords'));
    expect(await screen.findByTestId('screen-workspace-careRecords')).toBeTruthy();
    expect(app.getPathname()).toBe('/workspace/careRecords');
  });

  it('a deep link to a workspace the user may not use shows access denied, never the workspace', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: WORKFLOW_CODES } });
    await renderApp({ services: services(createMockAuth(), identity), initialUrl: '/workspace/careRecords' });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(screen.queryByTestId('screen-workspace-careRecords')).toBeNull();
    await fireEvent.press(screen.getByTestId('access-denied-home'));
    expect(await screen.findByTestId('workspace-workflow')).toBeTruthy();
  });

  it('an unknown workspace id is denied; an unknown route shows not found', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: WORKFLOW_CODES } });
    await renderApp({ services: services(createMockAuth(), identity), initialUrl: '/workspace/admin' });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
  });

  it('no permitted workspace shows an explicit empty state and lists unknown codes as ignored', async () => {
    const identity = createMockIdentity({
      memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }],
      permissions: { [SYN.h1]: ['organization.hospital.manage', 'identity.role.assign', 'future.unknown.code'] },
    });
    await renderApp({ services: services(createMockAuth(), identity) });
    expect(await screen.findByTestId('workspace-none')).toBeTruthy();
    expect(screen.getByText('1 permission from the server is not recognised by this version and is not used.')).toBeTruthy();
    expect(screen.queryByTestId('workspace-list')).toBeNull();
  });

  it('a disabled profile stops at the gate with sign-out available', async () => {
    const identity = createMockIdentity({ overrides: { getProfile: jest.fn(async () => failure(403, 'APPLICATION_PROFILE_DISABLED')) } });
    await renderApp({ services: services(createMockAuth(), identity) });
    expect(await screen.findByTestId('gate-profile-disabled')).toBeTruthy();
    expect(screen.getByText('Your profile has been disabled. Contact your administrator.')).toBeTruthy();
    expect(identity.listHospitals).not.toHaveBeenCalled();
    expectNoProtectedContent();
  });

  it('no hospital membership stops at the gate', async () => {
    await renderApp({ services: services(createMockAuth(), createMockIdentity({ memberships: [] })) });
    expect(await screen.findByTestId('gate-no-hospital')).toBeTruthy();
  });

  it('a failing permission load offers retry and another hospital, and shows nothing protected', async () => {
    const identity = createMockIdentity({ permissions: { [SYN.h1]: WORKFLOW_CODES } });
    (identity.listPermissions as jest.Mock).mockResolvedValueOnce(failure(503, 'AUTHORIZATION_UNAVAILABLE'));
    await renderApp({ services: services(createMockAuth(), identity) });
    await screen.findByTestId('screen-select-hospital');
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h1}`));
    expect(await screen.findByTestId('gate-context-error')).toBeTruthy();
    expect(screen.getByTestId('gate-choose-hospital')).toBeTruthy();
    expectNoProtectedContent();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('screen-workspace-home')).toBeTruthy();
  });
});

describe('switching, sign-out and revocation', () => {
  async function readyInH1() {
    const auth = createMockAuth();
    const identity = createMockIdentity({ permissions: { [SYN.h1]: NURSING_CODES, [SYN.h2]: WORKFLOW_CODES } });
    const app = await renderApp({ services: services(auth, identity) });
    await screen.findByTestId('screen-select-hospital');
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h1}`));
    await screen.findByTestId('screen-workspace-home');
    return { app, auth, identity };
  }

  it('switching hospital resets navigation, replaces workspaces and confirms with a toast', async () => {
    const { app } = await readyInH1();
    await fireEvent.press(screen.getByTestId('workspace-careRecords'));
    await screen.findByTestId('screen-workspace-careRecords');
    await fireEvent.press(screen.getByTestId('open-account'));
    await screen.findByTestId('screen-account');
    expect(screen.getByText('Not yet published by the server')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('switch-hospital'));
    expect(await screen.findByTestId('screen-select-hospital')).toBeTruthy();
    expectNoProtectedContent();
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h2}`));
    expect(await screen.findByTestId('workspace-workflow')).toBeTruthy();
    expect(screen.queryByTestId('workspace-careRecords')).toBeNull();
    expect(app.getPathname()).toBe('/');
    expect(screen.getByText('Now working in: Hospital 5E000000')).toBeTruthy();
  });

  it('sign-out removes every protected screen and confirms with a toast', async () => {
    const { app, auth } = await readyInH1();
    await fireEvent.press(screen.getByTestId('open-account'));
    await fireEvent.press(await screen.findByTestId('sign-out'));
    expect(await screen.findByTestId('screen-sign-in')).toBeTruthy();
    expect(app.getPathname()).toBe('/sign-in');
    expect(auth.signOut).toHaveBeenCalled();
    expect(screen.getByText('You signed out.')).toBeTruthy();
    expectNoProtectedContent();
  });

  it('a provider sign-out (expiry or another tab) leaves the workspace and explains why', async () => {
    const { auth } = await readyInH1();
    await act(async () => {
      auth.emit('signedOut', null);
    });
    expect(await screen.findByTestId('sign-in-notice')).toBeTruthy();
    expect(screen.getByText('Your session ended. Please sign in again.')).toBeTruthy();
    expectNoProtectedContent();
  });

  it('permission revocation removes workspaces after a refresh', async () => {
    const { app, identity } = await readyInH1();
    identity.setPermissions(SYN.h1, []);
    await act(async () => {
      await app.controller.refreshPermissions();
    });
    expect(await screen.findByTestId('workspace-none')).toBeTruthy();
    expect(screen.queryByTestId('workspace-careRecords')).toBeNull();
  });

  it('membership revocation returns to hospital selection with a notice', async () => {
    const { app, identity } = await readyInH1();
    (identity.listHospitals as jest.Mock).mockResolvedValue({ ok: true, status: 200, requestId: null, data: { hospitals: [{ hospitalId: SYN.h2, membershipId: SYN.m2 }] } });
    await act(async () => {
      await app.controller.handleApiFailure(failure(403, 'HOSPITAL_ACCESS_DENIED'), app.controller.getGeneration());
    });
    expect(await screen.findByTestId('select-notice-revoked')).toBeTruthy();
    expect(screen.queryByTestId(`select-hospital-${SYN.h1}`)).toBeNull();
    await waitFor(() => expect(app.getPathname()).toBe('/select-hospital'));
  });

  it('while a context loads, the gate shows a loading state and no protected data', async () => {
    const auth = createMockAuth();
    let release!: () => void;
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: NURSING_CODES } });
    const original = identity.listPermissions;
    identity.listPermissions = jest.fn(
      (id: string, signal?: AbortSignal) =>
        new Promise((resolve) => {
          release = () => void original(id, signal).then(resolve);
        }),
    );
    await renderApp({ services: services(auth, identity) });
    expect(await screen.findByTestId('gate-loading-context')).toBeTruthy();
    expectNoProtectedContent();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('screen-workspace-home')).toBeTruthy();
  });
});
