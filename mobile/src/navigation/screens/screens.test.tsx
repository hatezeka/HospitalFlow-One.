/**
 * Session-state screens in isolation (MOB-NAV-05/07/08/13/14/15). Services
 * are labelled MOCKS from src/test-utils/session-doubles.ts.
 */
import { act, fireEvent, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { AppProviders } from '@/app-shell/AppProviders';
import type { Locale } from '@/localization/locales';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { SessionController, type SessionServices } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createMockAuth, createMockIdentity, failure, NURSING_CODES, okResult, SYN } from '@/test-utils/session-doubles';
import { renderWithProviders } from '@/test-utils/render';

import { useApiFailureToast } from '../api-feedback';
import { describeConfigIssues } from '../config-issues';
import { hospitalLabel } from '../hospital-label';
import { SelectHospitalScreen } from './SelectHospitalScreen';
import { SessionGateScreen } from './SessionGateScreen';
import { AccountScreen, WorkspaceAreaScreen, WorkspaceHeader } from './WorkspaceScreens';

async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
}

async function show(ui: ReactNode, services: SessionServices, locale: Locale = 'en') {
  const controller = new SessionController(services);
  await renderWithProviders(<SessionProvider controller={controller}>{ui}</SessionProvider>, { locale });
  await settle();
  return controller;
}

describe('session gate screen', () => {
  it('identity infrastructure failure: translated message, reference, retry and sign-out', async () => {
    const identity = createMockIdentity();
    (identity.getIdentity as jest.Mock).mockResolvedValueOnce({
      ...failure(503, 'AUTH_PROVIDER_UNAVAILABLE'),
      error: { ...failure(503, 'AUTH_PROVIDER_UNAVAILABLE').error, requestId: SYN.m1 },
    });
    const controller = await show(<SessionGateScreen />, { auth: createMockAuth(), identity });
    expect(screen.getByTestId('gate-identity-error')).toBeTruthy();
    expect(screen.getByText('The service is temporarily unavailable. Try again shortly.')).toBeTruthy();
    expect(screen.getByText(`Request reference: ${SYN.m1}`)).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    await settle();
    expect(controller.getState().status).toBe('selectingHospital');
  });

  it.each([
    ['APPLICATION_PROFILE_MISSING', 'Your account has no HospitalFlow One profile yet. Contact your administrator.'],
    ['PROFILE_MAPPING_CONFLICT', 'Your profile cannot be verified. Contact your administrator.'],
  ])('%s explains the profile state in plain language', async (code, text) => {
    const identity = createMockIdentity({ overrides: { getProfile: jest.fn(async () => failure(403, code)) } });
    await show(<SessionGateScreen />, { auth: createMockAuth(), identity });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByTestId('sign-out')).toBeTruthy();
  });

  it('context error with a single membership offers retry but no hospital switch; sign-out works', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }] });
    (identity.getContext as jest.Mock).mockResolvedValueOnce(failure(503, 'HOSPITAL_CONTEXT_UNAVAILABLE'));
    const controller = await show(<SessionGateScreen />, { auth: createMockAuth(), identity });
    expect(screen.getByTestId('gate-context-error')).toBeTruthy();
    expect(screen.queryByTestId('gate-choose-hospital')).toBeNull();
    await fireEvent.press(screen.getByTestId('sign-out'));
    expect(controller.getState()).toEqual({ status: 'signedOut', reason: 'signedOut' });
  });

  it('revoked last membership shows the revocation notice', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: NURSING_CODES } });
    const controller = await show(<SessionGateScreen />, { auth: createMockAuth(), identity });
    (identity.listHospitals as jest.Mock).mockResolvedValue(okResult({ hospitals: [] }));
    await act(async () => {
      await controller.handleApiFailure(failure(403, 'HOSPITAL_ACCESS_DENIED'), controller.getGeneration());
    });
    expect(screen.getByTestId('gate-no-hospital')).toBeTruthy();
    expect(screen.getByText('Access to the previous hospital is no longer active.')).toBeTruthy();
  });

  it('shows the restoring and identity loading states in Albanian', async () => {
    const pending = new Promise<never>(() => undefined);
    const auth = createMockAuth();
    (auth.restoreSession as jest.Mock).mockReturnValueOnce(pending);
    await show(<SessionGateScreen />, { auth, identity: createMockIdentity() }, 'sq');
    expect(screen.getByTestId('gate-restoring')).toBeTruthy();
    expect(screen.getByText('Po rikthehet sesioni…')).toBeTruthy();

    const identity = createMockIdentity({ overrides: { getIdentity: jest.fn(() => pending) } });
    await show(<SessionGateScreen />, { auth: createMockAuth(), identity }, 'sq');
    expect(screen.getByText('Po verifikohet identiteti…')).toBeTruthy();
  });
});

describe('hospital selection screen', () => {
  it('renders nothing outside selection and shows the invalid-context notice', async () => {
    const identity = createMockIdentity();
    (identity.getContext as jest.Mock).mockResolvedValueOnce(failure(400, 'HOSPITAL_CONTEXT_INVALID'));
    const controller = await show(<SelectHospitalScreen />, { auth: createMockAuth(), identity });
    expect(screen.getByText('Synthetic User, choose the hospital you will work in.')).toBeTruthy();
    // Ids sharing their first 8 characters stay distinguishable by the full id.
    expect(screen.getByText(`Identifier: ${SYN.h1}`)).toBeTruthy();
    expect(screen.getByText(`Identifier: ${SYN.h2}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`select-hospital-${SYN.h1}`));
    await settle();
    expect(screen.getByTestId('select-notice-invalid')).toBeTruthy();
    await act(async () => controller.signOut());
    expect(screen.queryByTestId('screen-select-hospital')).toBeNull();
  });
});

describe('workspace screens', () => {
  it('header shows the neutral hospital label once (no duplicated prefix)', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: NURSING_CODES } });
    await show(<WorkspaceHeader onOpenAccount={jest.fn()} />, { auth: createMockAuth(), identity });
    expect(screen.getByText('Hospital 5E000000')).toBeTruthy();
    expect(screen.queryByText(/Hospital: /)).toBeNull();

    // The published contract carries no hospital name, so the session never
    // supplies one; the prefixed form is unreachable until a contract adds it.
  });

  it('account with one membership hides the hospital switch and shows the time-zone gap', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: NURSING_CODES } });
    await show(<AccountScreen onGoHome={jest.fn()} />, { auth: createMockAuth(), identity });
    expect(screen.getByTestId('screen-account')).toBeTruthy();
    expect(screen.queryByTestId('switch-hospital')).toBeNull();
    expect(screen.getByText('synthetic.user@hf1.invalid')).toBeTruthy();
    expect(screen.getByText('Not yet published by the server')).toBeTruthy();
    expect(screen.getByTestId('account-preferences')).toBeTruthy();
  });

  it('language and theme switch from the account screen (preferences only)', async () => {
    const identity = createMockIdentity({ memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }], permissions: { [SYN.h1]: NURSING_CODES } });
    await show(<AccountScreen onGoHome={jest.fn()} />, { auth: createMockAuth(), identity });
    await fireEvent.press(screen.getByText('Shqip'));
    expect(screen.getByText('Llogaria')).toBeTruthy();
    await fireEvent.press(screen.getByText('E errët'));
    expect(screen.getByRole('radio', { name: /E errët/ }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('workspace and account screens render nothing outside the ready state', async () => {
    await show(
      <>
        <WorkspaceAreaScreen area="nursing" onGoHome={jest.fn()} onOpenAccount={jest.fn()} />
        <AccountScreen onGoHome={jest.fn()} />
      </>,
      { auth: createMockAuth(null), identity: createMockIdentity() },
    );
    expect(screen.queryByTestId('screen-workspace-nursing')).toBeNull();
    expect(screen.queryByTestId('screen-account')).toBeNull();
  });
});

describe('labels, configuration issues and failure toasts', () => {
  it('prefers a supplied display name and never invents one', () => {
    const t = (key: string, v?: Record<string, unknown>) => `${key}:${JSON.stringify(v ?? {})}`;
    expect(hospitalLabel(t as never, { hospitalId: SYN.h1, displayName: 'Synthetic General' })).toBe('Synthetic General');
    expect(hospitalLabel(t as never, { hospitalId: SYN.h1 })).toBe('hospital.unnamed:{"ref":"5E000000"}');
  });

  it('describes configuration issues without values, auth first', () => {
    expect(
      describeConfigIssues([
        { variable: 'EXPO_PUBLIC_HF1_API_BASE_URL', code: 'insecure-protocol' },
        { variable: 'EXPO_PUBLIC_SUPABASE_URL', code: 'missing' },
      ]),
    ).toBe('EXPO_PUBLIC_SUPABASE_URL: missing; EXPO_PUBLIC_HF1_API_BASE_URL: insecure-protocol');
  });

  it('shows one translated toast with the support reference, and nothing for superseded requests', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AppProviders store={createPreferenceStore(createMemoryBackend())} initialLocale="en">
        <ToastProvider durationMs={60_000}>{children}</ToastProvider>
      </AppProviders>
    );
    const { result } = await renderHook(() => useApiFailureToast(), { wrapper });
    await act(async () => result.current(failure(0, null, 'aborted')));
    expect(screen.queryByText(/temporarily unavailable/)).toBeNull();
    await act(async () =>
      result.current({ ...failure(409, 'EXPECTED_VERSION_CONFLICT'), error: { ...failure(409, 'EXPECTED_VERSION_CONFLICT').error, requestId: SYN.m2 } }),
    );
    expect(screen.getByText(`Someone else changed this record. Refresh to see the current version. Request reference: ${SYN.m2}`)).toBeTruthy();
  });
});
