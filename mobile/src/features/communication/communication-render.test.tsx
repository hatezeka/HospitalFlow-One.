import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { createApiClient } from '@/services/api/client/api-client';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { COM, COM_ACTORS, createCommunicationBackend, type CommActor } from '@/test-utils/communication-backend';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';

jest.mock('@/session/runtime-services', () => ({ createRuntimeServices: () => ({ ok: false, issues: [] }) }));
jest.mock('@/components/animated-icon', () => ({ AnimatedSplashOverlay: () => null }));

async function open(actor: CommActor = COM_ACTORS.owner, locale: 'en' | 'sq' = 'en') {
  /* eslint-disable @typescript-eslint/no-require-imports -- routes loaded after their mocks */
  const { RootNavigator } = require('@/app/_layout') as typeof import('@/app/_layout');
  const routes = {
    'sign-in': require('@/app/sign-in').default,
    session: require('@/app/session').default,
    'select-hospital': require('@/app/select-hospital').default,
    '+not-found': require('@/app/+not-found').default,
    '(app)/_layout': require('@/app/(app)/_layout').default,
    '(app)/index': require('@/app/(app)/index').default,
    '(app)/communication/index': require('@/app/(app)/communication/index').default,
    '(app)/communication/notifications/[recipientId]': require('@/app/(app)/communication/notifications/[recipientId]').default,
    '(app)/communication/threads/[threadId]': require('@/app/(app)/communication/threads/[threadId]').default,
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
  const backend = createCommunicationBackend();
  const auth = createMockAuth();
  const identity = createMockIdentity({
    memberships: [{ hospitalId: actor.hospitalId, membershipId: actor.membershipId }],
    permissions: { [actor.hospitalId]: actor.codes },
    overrides: { getContextMetadata: async (hospitalId) => okResult({
      hospital: { hospitalId, name: 'Synthetic Communication Hospital', timeZone: 'Europe/Berlin' },
    }) },
  });
  const api = createApiClient({ baseUrl: 'https://api.hf1.synthetic', getAccessToken: auth.getAccessToken, fetch: backend.fetchAs(actor) });
  const controller = new SessionController({ auth, identity, api });
  const store = createPreferenceStore(createMemoryBackend());
  function Root() {
    return (
      <AppProviders store={store} initialTheme="light" initialLocale={locale}>
        <ToastProvider durationMs={60_000}>
          <SessionProvider controller={controller}><RootNavigator /></SessionProvider>
        </ToastProvider>
      </AppProviders>
    );
  }
  await renderRouter({ _layout: Root, ...routes }, { initialUrl: '/' });
  await waitFor(() => expect(controller.getState().status).toBe('ready'));
  return backend;
}
const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));
const enter = async (id: string, text: string) => fireEvent.changeText(await screen.findByTestId(id), text);

describe('P16.09-A rendered Communication', () => {
  it('shows a server unread count, preserves read and acknowledgement boundaries, and renders archive history', async () => {
    const backend = await open();
    await press('workspace-notifications');
    expect(await within(await screen.findByTestId('screen-comm-inbox')).findByText('Unread notifications: 2')).toBeTruthy();
    await press('comm-notification-' + COM.note2);
    expect(await screen.findByText('Synthetic laboratory release')).toBeTruthy();
    expect(backend.calls.filter((call) => call.operation === 'markNotificationRead')).toHaveLength(0);
    await press('comm-notice-read');
    await waitFor(() => expect(screen.queryByTestId('comm-notice-read')).toBeNull());
    expect(backend.calls.filter((call) => call.operation === 'acknowledgeNotification')).toHaveLength(0);
    await press('comm-notice-ack');
    await press('comm-notice-command-dialog-confirm');
    await press('comm-notice-archive');
    await press('comm-notice-command-dialog-confirm');
    expect(await screen.findByText('Archived')).toBeTruthy();
    await press('comm-notification-back');
    await press('comm-panel-history');
    expect(await screen.findByTestId('comm-notification-' + COM.note2)).toBeTruthy();
  });

  it('opens Albanian preferences, presents pending and revoked endpoints, and reads delegated audit and metrics', async () => {
    const backend = await open(COM_ACTORS.owner, 'sq');
    await press('workspace-notifications');
    await press('comm-panel-preferences');
    expect(await screen.findByTestId('comm-preferences')).toBeTruthy();
    await press('comm-preference-toggle');
    await waitFor(() => expect(within(screen.getByTestId('comm-preferences')).getByText('Joaktive')).toBeTruthy());
    await press('comm-panel-endpoints');
    await enter('comm-endpoint-reference', COM.endpointRef);
    await press('comm-endpoint-register');
    expect(await screen.findByTestId('comm-endpoint-detail')).toBeTruthy();
    expect(await within(screen.getByTestId('comm-endpoint-detail')).findByText('Në pritje të verifikimit')).toBeTruthy();
    await press('comm-endpoint-revoke');
    await press('comm-revoke-command-dialog-confirm');
    expect(await within(screen.getByTestId('comm-endpoint-detail')).findByText('E revokuar')).toBeTruthy();
    await press('comm-panel-oversight');
    expect(await screen.findByTestId('comm-active-connections')).toBeTruthy();
    await enter('comm-audit-request', COM.request);
    await press('comm-audit-read');
    expect(await screen.findByTestId('comm-audit-event')).toBeTruthy();
    expect(backend.calls.filter((call) => call.operation === 'registerNotificationEndpoint')).toHaveLength(1);
  });

  it('keeps an unknown message outcome locked after a draft edit and explicitly replays the original body and key', async () => {
    const backend = await open();
    await press('workspace-notifications');
    await press('comm-notification-' + COM.notice);
    await press('comm-thread-create');
    expect(await screen.findByTestId('comm-thread-reference')).toBeTruthy();
    await enter('comm-participant-membership', COM.nurse);
    await press('comm-participant-add');
    await press('comm-participant-command-dialog-confirm');
    expect(await screen.findByTestId('comm-participant-result')).toBeTruthy();

    await enter('comm-message-draft', 'Synthetic original message');
    backend.loseResponse('sendContextualCommunicationMessage');
    await press('comm-message-send');
    expect(await screen.findByTestId('comm-send-command-unknown')).toBeTruthy();
    await enter('comm-message-draft', 'Changed synthetic draft');
    expect(screen.getByTestId('comm-message-send')).toBeDisabled();
    const attempts = () => backend.calls.filter((call) => call.operation === 'sendContextualCommunicationMessage');
    expect(attempts()).toHaveLength(1);
    await press('comm-send-command-resend');
    expect(await screen.findByText('Synthetic original message')).toBeTruthy();
    expect(attempts()).toHaveLength(2);
    expect(attempts()[1].idempotencyKey).toBe(attempts()[0].idempotencyKey);
    expect(attempts()[1].body).toEqual(attempts()[0].body);
    expect(attempts()[0].body).toEqual({ text: 'Synthetic original message' });
  });

  it('blocks an unpermitted deep link before any protected request', async () => {
    const backend = await open(COM_ACTORS.outsider);
    expect(screen.queryByTestId('workspace-notifications')).toBeNull();
    await act(async () => {
      router.push(('/communication/notifications/' + COM.notice) as never);
    });
    expect(await screen.findByTestId('access-denied')).toBeTruthy();
    expect(backend.calls).toHaveLength(0);
  });
});
