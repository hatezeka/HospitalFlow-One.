/**
 * Session state machine. All gateways are in-memory test doubles (labelled
 * MOCK below); no Supabase project and no backend are contacted.
 */
import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { IdentityApi } from '@/services/identity/identity-api';

import type { AuthGateway, ProviderSessionEvent, ProviderSession } from './auth-gateway';
import { hospitalTimezoneFromApi } from './hospital-timezone';
import { INACTIVITY_LIMIT_MS, SessionController, type ActivityStore, type SessionState } from './session-controller';

const USER = '5e000000-0000-4000-8000-000000000001';
const PROFILE = '5e000000-0000-4000-8000-000000000002';
const H1 = '5e000000-0000-4000-8000-0000000000a1';
const H2 = '5e000000-0000-4000-8000-0000000000a2';
const M1 = '5e000000-0000-4000-8000-0000000000b1';
const M2 = '5e000000-0000-4000-8000-0000000000b2';

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, requestId: null });
const fail = (status: number, code: string | null, kind: ApiFailure['kind'] = 'http'): ApiFailure => ({
  ok: false,
  kind,
  status,
  error: toPresentableError(code ? { code } : null),
  outcomeUnknown: false,
  requestId: null,
});

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** MOCK AuthGateway. */
function mockAuth(initial: ProviderSession | null = { subject: USER }) {
  let session = initial;
  let listener: ((e: ProviderSessionEvent, s: ProviderSession | null) => void) | null = null;
  const auth: AuthGateway & { emit: (e: ProviderSessionEvent, s: ProviderSession | null) => void; signOutCalls: number } = {
    signOutCalls: 0,
    restoreSession: jest.fn(async () => session),
    getAccessToken: jest.fn(async () => (session ? 'synthetic-token' : null)),
    signInWithPassword: jest.fn(async (email: string) => {
      if (email === 'bad@hf1.invalid') return { ok: false as const, reason: 'invalidCredentials' as const };
      session = { subject: USER };
      return { ok: true as const };
    }),
    signOut: jest.fn(async () => {
      auth.signOutCalls += 1;
      session = null;
    }),
    onSessionChange: (l) => {
      listener = l;
      return () => (listener = null);
    },
    emit: (e, s) => {
      session = s;
      listener?.(e, s);
    },
  };
  return auth;
}

type IdentityOverrides = Partial<{ [K in keyof IdentityApi]: IdentityApi[K] }>;

/** MOCK IdentityApi with two memberships by default. */
function mockIdentity(over: IdentityOverrides = {}, memberships = [{ hospitalId: H1, membershipId: M1 }, { hospitalId: H2, membershipId: M2 }]) {
  const permissionsFor: Record<string, string[]> = {
    [H1]: ['nursing.response.acknowledge', 'future.unknown.code'],
    [H2]: ['workflow.task.read.assigned'],
  };
  const api: IdentityApi = {
    getIdentity: jest.fn(async () => ok({ user: { id: USER, email: null } })),
    getProfile: jest.fn(async () => ok({ profile: { id: PROFILE, displayName: 'Synthetic User', status: 'ACTIVE' as const } })),
    listHospitals: jest.fn(async () => ok({ hospitals: memberships })),
    getContext: jest.fn(async (hospitalId: string) =>
      ok({ context: { hospitalId, membershipId: memberships.find((m) => m.hospitalId === hospitalId)!.membershipId } }),
    ),
    listPermissions: jest.fn(async (hospitalId: string) => ok({ permissions: permissionsFor[hospitalId] ?? [] })),
    ...over,
  };
  return api;
}

function memoryActivity(initial: number | null = null): ActivityStore & { value: number | null } {
  const store = {
    value: initial,
    read: async () => store.value,
    write: async (t: number) => void (store.value = t),
    clear: async () => void (store.value = null),
  };
  return store;
}

async function settle() {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

function track(controller: SessionController) {
  const seen: SessionState['status'][] = [];
  controller.subscribe((s) => seen.push(s.status));
  return seen;
}

describe('session lifecycle', () => {
  it('fails closed without services: configuration unavailable, sign-in refused', async () => {
    const c = new SessionController(null);
    expect(c.getState()).toEqual({ status: 'configUnavailable' });
    await c.start();
    expect(c.getState().status).toBe('configUnavailable');
    expect(await c.signIn('a@hf1.invalid', 'x')).toEqual({ ok: false, reason: 'configUnavailable' });
  });

  it('presents signed-out when no session is restored', async () => {
    const identity = mockIdentity();
    const c = new SessionController({ auth: mockAuth(null), identity });
    const seen = track(c);
    await c.start();
    expect(seen).toEqual(['restoring', 'signedOut']);
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'none' });
    expect(identity.getIdentity).not.toHaveBeenCalled();
  });

  it('restores a session, verifies identity and profile, and waits for a hospital choice with several memberships', async () => {
    const c = new SessionController({ auth: mockAuth(), identity: mockIdentity() });
    const seen = track(c);
    await c.start();
    await settle();
    expect(seen).toEqual(['restoring', 'loadingIdentity', 'selectingHospital']);
    const s = c.getState();
    expect(s).toMatchObject({ status: 'selectingHospital', notice: null, identity: { userId: USER, profile: { id: PROFILE } } });
    expect(s.status === 'selectingHospital' && s.memberships.map((m) => m.hospitalId)).toEqual([H1, H2]);
  });

  it('auto-selects a single membership and loads its permissions; unknown codes are isolated', async () => {
    const identity = mockIdentity({}, [{ hospitalId: H1, membershipId: M1 }]);
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();
    const s = c.getState();
    expect(s.status).toBe('ready');
    if (s.status !== 'ready') return;
    expect(s.hospitalId).toBe(H1);
    expect([...s.permissions.known]).toEqual(['nursing.response.acknowledge']);
    expect(s.permissions.unknown).toEqual(['future.unknown.code']);
    expect(s.timezone).toEqual({ status: 'unavailable', reason: 'notInPublishedContract' });
    expect(identity.getContext).toHaveBeenCalledWith(H1, expect.anything());
  });

  it('signs in, then loads identity; invalid credentials leave the user signed out', async () => {
    const auth = mockAuth(null);
    const c = new SessionController({ auth, identity: mockIdentity() });
    await c.start();
    expect(await c.signIn('bad@hf1.invalid', 'x')).toEqual({ ok: false, reason: 'invalidCredentials' });
    expect(c.getState().status).toBe('signedOut');
    expect(await c.signIn('  user@hf1.invalid ', 'synthetic')).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith('user@hf1.invalid', 'synthetic');
    await settle();
    expect(c.getState().status).toBe('selectingHospital');
  });

  it('sign-in fails safely when the provider reports success but no session can be read', async () => {
    const auth = mockAuth(null);
    (auth.signInWithPassword as jest.Mock).mockResolvedValueOnce({ ok: true });
    const c = new SessionController({ auth, identity: mockIdentity() });
    await c.start();
    expect(await c.signIn('user@hf1.invalid', 'x')).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('identity and profile failures', () => {
  it.each([
    ['APPLICATION_PROFILE_MISSING', 'missing'],
    ['APPLICATION_PROFILE_DISABLED', 'disabled'],
    ['PROFILE_MAPPING_CONFLICT', 'conflict'],
  ])('%s presents profileUnavailable(%s) and loads nothing else', async (code, reason) => {
    const identity = mockIdentity({ getProfile: jest.fn(async () => fail(403, code)) });
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();
    expect(c.getState()).toEqual({ status: 'profileUnavailable', reason });
    expect(identity.listHospitals).not.toHaveBeenCalled();
  });

  it('an expired token during identity loading signs out (session alone authorizes nothing)', async () => {
    const auth = mockAuth();
    const c = new SessionController({ auth, identity: mockIdentity({ getIdentity: jest.fn(async () => fail(401, 'AUTH_TOKEN_EXPIRED')) }) });
    await c.start();
    await settle();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'expired' });
    expect(auth.signOutCalls).toBe(1);
  });

  it('infrastructure failure presents identityError and retry recovers', async () => {
    const identity = mockIdentity();
    (identity.getIdentity as jest.Mock).mockResolvedValueOnce(fail(503, 'AUTH_PROVIDER_UNAVAILABLE'));
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();
    expect(c.getState()).toMatchObject({ status: 'identityError', error: { category: 'unavailable' } });
    await c.retry();
    await settle();
    expect(c.getState().status).toBe('selectingHospital');
  });

  it('no memberships presents noHospitalAccess', async () => {
    const c = new SessionController({ auth: mockAuth(), identity: mockIdentity({}, []) });
    await c.start();
    await settle();
    expect(c.getState()).toMatchObject({ status: 'noHospitalAccess', notice: null });
  });
});

describe('hospital selection', () => {
  async function selecting(over: IdentityOverrides = {}) {
    const identity = mockIdentity(over);
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();
    return { c, identity };
  }

  it('refuses a hospital that is not a server-provided membership, without any request', async () => {
    const { c, identity } = await selecting();
    await c.selectHospital('5e000000-0000-4000-8000-0000000000ff');
    expect(c.getState().status).toBe('selectingHospital');
    expect(identity.getContext).not.toHaveBeenCalled();
  });

  it('rejects a context whose membership does not match the membership list', async () => {
    const { c } = await selecting({ getContext: jest.fn(async () => ok({ context: { hospitalId: H1, membershipId: M2 } })) });
    await c.selectHospital(H1);
    expect(c.getState()).toMatchObject({ status: 'contextError', error: { code: 'HOSPITAL_CONTEXT_MISMATCH' } });
  });

  it('HOSPITAL_ACCESS_DENIED re-reads memberships and never falls back to the denied hospital', async () => {
    const { c, identity } = await selecting({ getContext: jest.fn(async () => fail(403, 'HOSPITAL_ACCESS_DENIED')) });
    (identity.listHospitals as jest.Mock).mockResolvedValueOnce(ok({ hospitals: [{ hospitalId: H2, membershipId: M2 }] }));
    await c.selectHospital(H1);
    await settle();
    const s = c.getState();
    expect(s).toMatchObject({ status: 'selectingHospital', notice: 'accessRevoked' });
    expect(s.status === 'selectingHospital' && s.memberships.map((m) => m.hospitalId)).toEqual([H2]);
  });

  it('an invalid context returns to selection with a notice', async () => {
    const { c } = await selecting({ getContext: jest.fn(async () => fail(400, 'HOSPITAL_CONTEXT_INVALID')) });
    await c.selectHospital(H1);
    expect(c.getState()).toMatchObject({ status: 'selectingHospital', notice: 'contextInvalid' });
  });

  it('a failing permission load presents contextError, and retry reloads that hospital', async () => {
    const { c, identity } = await selecting();
    (identity.listPermissions as jest.Mock).mockResolvedValueOnce(fail(503, 'AUTHORIZATION_UNAVAILABLE'));
    await c.selectHospital(H1);
    expect(c.getState()).toMatchObject({ status: 'contextError', hospitalId: H1 });
    await c.retry();
    expect(c.getState()).toMatchObject({ status: 'ready', hospitalId: H1 });
  });

  it('chooseAnotherHospital returns to selection and drops permissions', async () => {
    const { c } = await selecting();
    await c.selectHospital(H1);
    await c.chooseAnotherHospital();
    expect(c.getState()).toMatchObject({ status: 'selectingHospital', notice: null });
  });
});

describe('switching and stale responses', () => {
  it('a late response from the previous hospital never restores its data', async () => {
    const slowH1 = deferred<ApiResult<{ permissions: string[] }>>();
    const identity = mockIdentity();
    (identity.listPermissions as jest.Mock).mockImplementation(async (id: string, signal: AbortSignal) => {
      if (id === H1) return slowH1.promise;
      return ok({ permissions: ['workflow.task.read.assigned'] });
    });
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();

    const first = c.selectHospital(H1);
    await settle();
    const firstSignal = (identity.listPermissions as jest.Mock).mock.calls[0][1] as AbortSignal;
    await c.selectHospital(H2);
    expect(firstSignal.aborted).toBe(true); // outstanding request cancelled
    slowH1.resolve(ok({ permissions: ['nursing.response.acknowledge'] }));
    await first;

    const s = c.getState();
    expect(s).toMatchObject({ status: 'ready', hospitalId: H2 });
    expect(s.status === 'ready' && [...s.permissions.known]).toEqual(['workflow.task.read.assigned']);
    expect(s.status === 'ready' && s.permissions.hospitalId).toBe(H2);
  });

  it('switching changes the context key and aborts the previous context signal', async () => {
    const c = new SessionController({ auth: mockAuth(), identity: mockIdentity() });
    await c.start();
    await settle();
    await c.selectHospital(H1);
    const s1 = c.getState();
    const signal = c.getContextSignal();
    await c.selectHospital(H2);
    const s2 = c.getState();
    expect(signal.aborted).toBe(true);
    expect(s1.status === 'ready' && s2.status === 'ready' && s1.contextKey !== s2.contextKey).toBe(true);
  });

  it('a stale refreshPermissions result after a switch is discarded', async () => {
    const identity = mockIdentity();
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();
    await c.selectHospital(H1);
    const late = deferred<ApiResult<{ permissions: string[] }>>();
    (identity.listPermissions as jest.Mock).mockImplementationOnce(() => late.promise);
    const refresh = c.refreshPermissions();
    await c.selectHospital(H2);
    late.resolve(ok({ permissions: ['nursing.response.acknowledge', 'workflow.task.read.assigned'] }));
    await refresh;
    const s = c.getState();
    expect(s.status === 'ready' && s.hospitalId).toBe(H2);
    expect(s.status === 'ready' && [...s.permissions.known]).toEqual(['workflow.task.read.assigned']);
  });

  it('a stale identity load after sign-out cannot resurrect the session', async () => {
    const slow = deferred<ApiResult<{ user: { id: string; email: null } }>>();
    const identity = mockIdentity({ getIdentity: jest.fn(() => slow.promise) });
    const c = new SessionController({ auth: mockAuth(), identity });
    const starting = c.start();
    await settle();
    await c.signOut();
    slow.resolve(ok({ user: { id: USER, email: null } }));
    await starting;
    await settle();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'signedOut' });
    expect(identity.getProfile).not.toHaveBeenCalled();
  });
});

describe('sign-out, revocation and expiry', () => {
  async function ready() {
    const auth = mockAuth();
    const identity = mockIdentity();
    const activity = memoryActivity();
    let now = 1_000_000;
    const c = new SessionController({ auth, identity, activity, now: () => now });
    await c.start();
    await settle();
    await c.selectHospital(H1);
    return { c, auth, identity, activity, advance: (ms: number) => (now += ms) };
  }

  it('sign-out clears identity, context, permissions and the remembered hospital', async () => {
    const { c, auth, identity, activity } = await ready();
    await c.signOut();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'signedOut' });
    expect(auth.signOutCalls).toBe(1);
    expect(activity.value).toBeNull();
    // Signing in again does not silently reuse the previous hospital.
    await c.signIn('user@hf1.invalid', 'x');
    await settle();
    expect(c.getState().status).toBe('selectingHospital');
    expect(identity.getContext).toHaveBeenCalledTimes(1);
  });

  it('a provider sign-out event (expiry or another tab) removes protected state', async () => {
    const { c, auth } = await ready();
    auth.emit('signedOut', null);
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'expired' });
  });

  it('a different user taking over the provider session reloads identity from scratch', async () => {
    const { c, auth, identity } = await ready();
    auth.emit('signedIn', { subject: '5e000000-0000-4000-8000-0000000000cc' });
    await settle();
    expect(identity.getIdentity).toHaveBeenCalledTimes(2);
    expect(c.getState().status).toBe('selectingHospital');
    auth.emit('refreshed', { subject: '5e000000-0000-4000-8000-0000000000cc' });
    expect(identity.getIdentity).toHaveBeenCalledTimes(2);
  });

  it('foreground revalidation removes a revoked hospital and refreshes permissions otherwise', async () => {
    const { c, identity } = await ready();
    (identity.listPermissions as jest.Mock).mockResolvedValueOnce(ok({ permissions: [] }));
    await c.revalidate();
    const s = c.getState();
    expect(s.status === 'ready' && s.permissions.known.size).toBe(0);

    (identity.listHospitals as jest.Mock).mockResolvedValueOnce(ok({ hospitals: [{ hospitalId: H2, membershipId: M2 }] }));
    (identity.listHospitals as jest.Mock).mockResolvedValueOnce(ok({ hospitals: [{ hospitalId: H2, membershipId: M2 }] }));
    await c.revalidate();
    await settle();
    expect(c.getState()).toMatchObject({ status: 'selectingHospital', notice: 'accessRevoked' });
  });

  it('foreground revalidation signs out when the provider session is gone', async () => {
    const { c, auth } = await ready();
    (auth.restoreSession as jest.Mock).mockResolvedValueOnce(null);
    await c.revalidate();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'expired' });
  });

  it('signs out after 60 minutes of inactivity, including on restore', async () => {
    const { c, advance } = await ready();
    advance(INACTIVITY_LIMIT_MS - 1);
    await c.checkInactivity();
    expect(c.getState().status).toBe('ready');
    advance(2);
    await c.checkInactivity();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'inactivity' });

    const activity = memoryActivity(1);
    const restored = new SessionController({ auth: mockAuth(), identity: mockIdentity(), activity, now: () => 1 + INACTIVITY_LIMIT_MS + 1 });
    await restored.start();
    expect(restored.getState()).toEqual({ status: 'signedOut', reason: 'inactivity' });
  });

  it('throttles activity writes', async () => {
    const { c, activity, advance } = await ready();
    const before = activity.value;
    advance(1000);
    await c.recordActivity();
    expect(activity.value).toBe(before);
    advance(30_000);
    await c.recordActivity();
    expect(activity.value).not.toBe(before);
  });
});

describe('central API-failure reactions', () => {
  async function ready() {
    const auth = mockAuth();
    const identity = mockIdentity();
    const c = new SessionController({ auth, identity });
    await c.start();
    await settle();
    await c.selectHospital(H1);
    return { c, identity };
  }

  it('ignores failures from a previous generation', async () => {
    const { c } = await ready();
    const old = c.getGeneration() - 1;
    expect(await c.handleApiFailure(fail(401, 'AUTH_TOKEN_EXPIRED'), old)).toBe(false);
    expect(c.getState().status).toBe('ready');
  });

  it('PERMISSION_DENIED re-reads permissions (navigation re-evaluates)', async () => {
    const { c, identity } = await ready();
    (identity.listPermissions as jest.Mock).mockResolvedValueOnce(ok({ permissions: [] }));
    expect(await c.handleApiFailure(fail(403, 'PERMISSION_DENIED'), c.getGeneration())).toBe(true);
    const s = c.getState();
    expect(s.status === 'ready' && s.permissions.known.size).toBe(0);
  });

  it('HOSPITAL_ACCESS_DENIED drops the context', async () => {
    const { c } = await ready();
    expect(await c.handleApiFailure(fail(403, 'HOSPITAL_ACCESS_DENIED'), c.getGeneration())).toBe(true);
    await settle();
    expect(c.getState()).toMatchObject({ status: 'selectingHospital', notice: 'accessRevoked' });
  });

  it('APPLICATION_PROFILE_DISABLED presents profileUnavailable', async () => {
    const { c } = await ready();
    await c.handleApiFailure(fail(403, 'APPLICATION_PROFILE_DISABLED'), c.getGeneration());
    expect(c.getState()).toEqual({ status: 'profileUnavailable', reason: 'disabled' });
  });

  it('an invalid context returns to selection; authentication failure signs out; others change nothing', async () => {
    const { c } = await ready();
    expect(await c.handleApiFailure(fail(409, 'EXPECTED_VERSION_CONFLICT'), c.getGeneration())).toBe(false);
    expect(c.getState().status).toBe('ready');
    await c.handleApiFailure(fail(400, 'HOSPITAL_CONTEXT_MISMATCH'), c.getGeneration());
    expect(c.getState()).toMatchObject({ status: 'selectingHospital', notice: 'contextInvalid' });
    await c.handleApiFailure(fail(0, null, 'unauthenticated'), c.getGeneration());
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'expired' });
  });
});

describe('hospital time zone boundary', () => {
  it('accepts only a valid IANA zone from a published API field, never inventing one', () => {
    expect(hospitalTimezoneFromApi('Europe/Tirane')).toEqual({ status: 'available', iana: 'Europe/Tirane', source: 'api' });
    expect(hospitalTimezoneFromApi('UTC')).toMatchObject({ status: 'available' });
    expect(hospitalTimezoneFromApi('Mars/Olympus')).toMatchObject({ status: 'unavailable' });
    expect(hospitalTimezoneFromApi('+01:00')).toMatchObject({ status: 'unavailable' });
    expect(hospitalTimezoneFromApi(undefined)).toMatchObject({ status: 'unavailable' });
  });
});

describe('edge cases', () => {
  it('a profile infrastructure failure presents identityError (not profile unavailable)', async () => {
    const c = new SessionController({ auth: mockAuth(), identity: mockIdentity({ getProfile: jest.fn(async () => fail(503, 'PROFILE_INFRASTRUCTURE_UNAVAILABLE')) }) });
    await c.start();
    await settle();
    expect(c.getState()).toMatchObject({ status: 'identityError', error: { category: 'unavailable' } });
  });

  it('selection and switching are ignored when no identity is loaded', async () => {
    const identity = mockIdentity();
    const c = new SessionController({ auth: mockAuth(null), identity });
    await c.start();
    await c.selectHospital(H1);
    await c.chooseAnotherHospital();
    await c.refreshPermissions();
    await c.revalidate();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'none' });
    expect(identity.getContext).not.toHaveBeenCalled();
  });

  it('foreground revalidation keeps the context on a transient failure and signs out on an auth failure', async () => {
    const identity = mockIdentity();
    const c = new SessionController({ auth: mockAuth(), identity });
    await c.start();
    await settle();
    await c.selectHospital(H1);
    (identity.listHospitals as jest.Mock).mockResolvedValueOnce(fail(503, 'DATABASE_UNAVAILABLE'));
    await c.revalidate();
    expect(c.getState()).toMatchObject({ status: 'ready', hospitalId: H1 });
    (identity.listHospitals as jest.Mock).mockResolvedValueOnce(fail(401, 'AUTH_TOKEN_EXPIRED'));
    await c.revalidate();
    expect(c.getState()).toEqual({ status: 'signedOut', reason: 'expired' });
  });

  it('dispose stops provider events and listeners', async () => {
    const auth = mockAuth();
    const c = new SessionController({ auth, identity: mockIdentity() });
    await c.start();
    await settle();
    const seen = track(c);
    c.dispose();
    auth.emit('signedOut', null);
    expect(seen).toEqual([]);
  });

  it('context responses are validated before use', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- validator under test
    const { isHospitalContextResponse } = require('@/services/identity/identity-api') as typeof import('@/services/identity/identity-api');
    expect(isHospitalContextResponse({ context: { hospitalId: H1, membershipId: M1 } })).toBe(true);
    expect(isHospitalContextResponse({ context: { hospitalId: H1 } })).toBe(false);
    expect(isHospitalContextResponse({ context: null })).toBe(false);
    expect(isHospitalContextResponse([])).toBe(false);
  });
});
