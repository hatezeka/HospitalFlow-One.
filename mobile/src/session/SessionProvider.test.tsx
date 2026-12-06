/**
 * React bindings of the session (MOB-NAV-03/09/10/17). Services are labelled
 * MOCKS from src/test-utils/session-doubles.ts; nothing leaves the process.
 */
import { act, renderHook } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';
import type { ReactNode } from 'react';

import { PresentWhen } from '@/access/AccessProvider';
import type { ApiClient } from '@/services/api/client/api-client';
import { createMockAuth, createMockIdentity, failure, NURSING_CODES, okResult, SYN } from '@/test-utils/session-doubles';
import { renderWithProviders } from '@/test-utils/render';

import { SessionController, type SessionServices } from './session-controller';
import { SessionProvider, toAccessSnapshot, useHospitalApi, useSession, useSessionController } from './SessionProvider';

async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
}

function setup(extra: Partial<SessionServices> = {}) {
  const identity = createMockIdentity({
    memberships: [{ hospitalId: SYN.h1, membershipId: SYN.m1 }, { hospitalId: SYN.h2, membershipId: SYN.m2 }],
    permissions: { [SYN.h1]: NURSING_CODES, [SYN.h2]: [] },
  });
  const controller = new SessionController({ auth: createMockAuth(), identity, ...extra });
  const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider controller={controller}>{children}</SessionProvider>;
  return { controller, identity, wrapper };
}

describe('SessionProvider', () => {
  it('starts the session on mount and exposes state through useSession', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => useSession(), { wrapper });
    await settle();
    expect(result.current.status).toBe('selectingHospital');
  });

  it('feeds AccessProvider: PresentWhen shows content only for the ready hospital permissions', async () => {
    const { controller } = setup();
    const view = await renderWithProviders(
      <SessionProvider controller={controller}>
        <PresentWhen requirement={{ all: ['encounter.read.assigned'] }} fallback={<Text>hidden</Text>}>
          <Text>visible</Text>
        </PresentWhen>
      </SessionProvider>,
    );
    await settle();
    expect(view.getByText('hidden')).toBeTruthy();
    await act(async () => controller.selectHospital(SYN.h1));
    expect(view.getByText('visible')).toBeTruthy();
    await act(async () => controller.selectHospital(SYN.h2));
    expect(view.getByText('hidden')).toBeTruthy();
  });

  it('maps states to presentation snapshots without leaking permissions outside ready', () => {
    expect(toAccessSnapshot({ status: 'restoring' })).toEqual({ status: 'unresolved' });
    expect(toAccessSnapshot({ status: 'signedOut', reason: 'none' })).toEqual({ status: 'unresolved' });
    const identity = { userId: SYN.user, email: null, profile: { id: SYN.profile, displayName: 'S', status: 'ACTIVE' as const } };
    const memberships = [{ hospitalId: SYN.h1, membershipId: SYN.m1 }];
    expect(toAccessSnapshot({ status: 'loadingContext', identity, memberships, hospitalId: SYN.h1 })).toMatchObject({
      status: 'resolved',
      selectedHospitalId: null,
      permissions: null,
      source: 'api',
    });
  });

  it('revalidates when the app returns to the foreground', async () => {
    const listeners: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
      listeners.push(l);
      return { remove: jest.fn() };
    }) as never);
    const { controller, identity, wrapper } = setup();
    await renderHook(() => useSession(), { wrapper });
    await settle();
    await act(async () => controller.selectHospital(SYN.h1));
    const before = (identity.listHospitals as jest.Mock).mock.calls.length;
    await act(async () => {
      listeners.forEach((l) => l('active'));
    });
    await settle();
    expect((identity.listHospitals as jest.Mock).mock.calls.length).toBe(before + 1);
    spy.mockRestore();
  });

  it('useSessionController requires the provider', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(renderHook(() => useSessionController())).rejects.toThrow('inside <SessionProvider>');
  });
});

describe('useHospitalApi', () => {
  function mockApi(respond: (op: string, opts: { hospitalId?: string; signal?: AbortSignal }) => Promise<unknown>): ApiClient {
    return { call: jest.fn((op: string, opts: { hospitalId?: string; signal?: AbortSignal }) => respond(op, opts)) as never };
  }

  it('refuses to call outside a ready hospital context', async () => {
    const api = mockApi(async () => okResult({}));
    const { wrapper } = setup({ api });
    const { result } = await renderHook(() => useHospitalApi(), { wrapper });
    await settle();
    const r = await result.current('readOwnNursingContext', { validate: (_: unknown): _ is never => true });
    expect(r).toMatchObject({ ok: false, kind: 'invalidRequest', error: { code: 'HOSPITAL_CONTEXT_REQUIRED' } });
    expect(api.call).not.toHaveBeenCalled();
  });

  it('sends the verified hospital id and the context signal', async () => {
    const api = mockApi(async () => okResult({ data: [] }));
    const { controller, wrapper } = setup({ api });
    const { result } = await renderHook(() => useHospitalApi(), { wrapper });
    await settle();
    await act(async () => controller.selectHospital(SYN.h1));
    const r = await result.current('readOwnNursingContext', { validate: (_: unknown): _ is never => true });
    expect(r.ok).toBe(true);
    expect(api.call).toHaveBeenCalledWith('readOwnNursingContext', expect.objectContaining({ hospitalId: SYN.h1, signal: expect.any(Object) }));
  });

  it('discards a result that arrives after a hospital switch; a write becomes an unknown outcome', async () => {
    let release!: (v: unknown) => void;
    const api = mockApi(() => new Promise((resolve) => (release = resolve)));
    const { controller, wrapper } = setup({ api });
    const { result } = await renderHook(() => useHospitalApi(), { wrapper });
    await settle();
    await act(async () => controller.selectHospital(SYN.h1));

    const read = result.current('readOwnNursingContext', { validate: (_: unknown): _ is never => true });
    await act(async () => controller.selectHospital(SYN.h2));
    release(okResult({ data: ['from previous hospital'] }));
    expect(await read).toMatchObject({ ok: false, kind: 'aborted', outcomeUnknown: false });

    const write = result.current('createWorkflowRequest', {
      idempotencyKey: SYN.m1,
      body: {} as never,
      validate: (_: unknown): _ is never => true,
    });
    await act(async () => controller.selectHospital(SYN.h1));
    release(okResult({ data: {} }));
    expect(await write).toMatchObject({ ok: false, kind: 'aborted', outcomeUnknown: true, error: { category: 'outcomeUnknown' } });
  });

  it('reports revocation-type failures to the session', async () => {
    const api = mockApi(async () => failure(403, 'PERMISSION_DENIED'));
    const { controller, identity, wrapper } = setup({ api });
    const { result } = await renderHook(() => useHospitalApi(), { wrapper });
    await settle();
    await act(async () => controller.selectHospital(SYN.h1));
    identity.setPermissions(SYN.h1, []);
    await act(async () => {
      await result.current('readOwnNursingContext', { validate: (_: unknown): _ is never => true });
    });
    const s = controller.getState();
    expect(s.status === 'ready' && s.permissions.known.size).toBe(0);
  });
});
