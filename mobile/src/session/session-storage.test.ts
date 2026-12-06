/**
 * Secure session storage and the Supabase auth gateway. expo-secure-store and
 * the Supabase client are replaced by labelled in-memory MOCKS; no keystore,
 * no network and no Supabase project are used.
 */
import { createChunkedSecureStorage, CHUNK_SIZE, purgeLegacyPlaintextSession, type SecureBackend } from './secure-session-storage';
import { createSessionStorage as createWebSessionStorage } from './secure-session-storage.web';
import { createActivityStore } from './activity-store';
import { createSupabaseAuthGateway } from './supabase-auth-gateway';

jest.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'mock-when-unlocked-this-device-only' }));

function mockSecureBackend() {
  const map = new Map<string, string>();
  const backend: SecureBackend & { map: Map<string, string> } = {
    map,
    getItemAsync: jest.fn(async (k: string) => map.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error('invalid key');
      if (v.length > 2048) throw new Error('value too large');
      map.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => void map.delete(k)),
  };
  return backend;
}

describe('chunked secure session storage (native)', () => {
  it('round-trips large session values in chunks under keystore-safe keys, device-only', async () => {
    const backend = mockSecureBackend();
    const storage = createChunkedSecureStorage(backend);
    const value = 'x'.repeat(CHUNK_SIZE * 2 + 5);
    await storage.setItem('sb-synthetic-auth-token', value);
    expect(await storage.getItem('sb-synthetic-auth-token')).toBe(value);
    expect([...backend.map.keys()].sort()).toEqual([
      'hf1.sb-synthetic-auth-token.0',
      'hf1.sb-synthetic-auth-token.1',
      'hf1.sb-synthetic-auth-token.2',
      'hf1.sb-synthetic-auth-token.n',
    ]);
    expect(backend.setItemAsync).toHaveBeenCalledWith(expect.any(String), expect.any(String), {
      keychainAccessible: 'mock-when-unlocked-this-device-only',
    });
  });

  it('shrinking a value removes stale chunks; removeItem deletes everything', async () => {
    const backend = mockSecureBackend();
    const storage = createChunkedSecureStorage(backend);
    await storage.setItem('k', 'y'.repeat(CHUNK_SIZE * 3));
    await storage.setItem('k', 'short');
    expect(await storage.getItem('k')).toBe('short');
    expect(backend.map.size).toBe(2);
    await storage.removeItem('k');
    expect(backend.map.size).toBe(0);
    expect(await storage.getItem('k')).toBeNull();
  });

  it('treats a corrupt or incomplete entry as no session', async () => {
    const backend = mockSecureBackend();
    const storage = createChunkedSecureStorage(backend);
    backend.map.set('hf1.k.n', 'NaN');
    expect(await storage.getItem('k')).toBeNull();
    backend.map.set('hf1.k.n', '2');
    backend.map.set('hf1.k.0', 'part');
    expect(await storage.getItem('k')).toBeNull();
    backend.map.set('hf1.k.n', '999');
    expect(await storage.getItem('k')).toBeNull();
  });

  it('refuses values beyond the chunk limit', async () => {
    const storage = createChunkedSecureStorage(mockSecureBackend());
    await expect(storage.setItem('k', 'z'.repeat(CHUNK_SIZE * 33))).rejects.toThrow('secure storage limit');
  });

  it('purges plaintext Supabase session copies left by the pre-P16.03 build, and nothing else', () => {
    const data = new Map<string, string>([
      ['sb-synthetic-auth-token', '{"access_token":"synthetic"}'],
      ['sb-synthetic-auth-token-code-verifier', 'v'],
      ['hf1.pref.theme', 'dark'],
    ]);
    const storage = {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      removeItem: (k: string) => void data.delete(k),
    } as unknown as Storage;
    expect(purgeLegacyPlaintextSession(storage)).toBe(2);
    expect([...data.keys()]).toEqual(['hf1.pref.theme']);
    expect(purgeLegacyPlaintextSession(undefined)).toBe(0);
  });
});

describe('web session storage', () => {
  it('is inert without browser storage (static rendering) and uses window.localStorage when available', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { value: undefined, configurable: true });
    const ssr = createWebSessionStorage();
    await ssr.setItem('k', 'v');
    expect(await ssr.getItem('k')).toBeNull();
    await expect(ssr.removeItem('k')).resolves.toBeUndefined();

    const map = new Map<string, string>(); // MOCK browser localStorage
    Object.defineProperty(window, 'localStorage', {
      value: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v), removeItem: (k: string) => map.delete(k) },
      configurable: true,
    });
    const storage = createWebSessionStorage();
    await storage.setItem('k', 'v');
    expect(await storage.getItem('k')).toBe('v');
    await storage.removeItem('k');
    expect(await storage.getItem('k')).toBeNull();
    if (original) Object.defineProperty(window, 'localStorage', original);
    else delete (window as { localStorage?: unknown }).localStorage;
  });
});

describe('activity store', () => {
  it('stores only a timestamp and rejects corrupt values', async () => {
    const backend = mockSecureBackend();
    const store = createActivityStore(createChunkedSecureStorage(backend));
    expect(await store.read()).toBeNull();
    await store.write(1234.9);
    expect(await store.read()).toBe(1234);
    backend.map.set('hf1.hf1.session.lastActivity.0', 'garbage');
    expect(await store.read()).toBeNull();
    await store.clear();
    expect(backend.map.size).toBe(0);
  });
});

describe('Supabase auth gateway (MOCK client)', () => {
  function mockClient() {
    let handler: ((event: string, session: unknown) => void) | null = null;
    const unsubscribe = jest.fn();
    const auth = {
      getSession: jest.fn(async () => ({ data: { session: { access_token: 'synthetic-access', user: { id: 'subject-1' } } }, error: null })),
      signInWithPassword: jest.fn(async () => ({ error: null })),
      signOut: jest.fn(async () => ({ error: null })),
      onAuthStateChange: jest.fn((cb: (event: string, session: unknown) => void) => {
        handler = cb;
        return { data: { subscription: { unsubscribe } } };
      }),
    };
    return { client: { auth } as never, auth, emit: (e: string, s: unknown) => handler?.(e, s), unsubscribe };
  }

  it('restores the session subject and the access token, and never throws', async () => {
    const { client, auth } = mockClient();
    const gateway = createSupabaseAuthGateway(client);
    expect(await gateway.restoreSession()).toEqual({ subject: 'subject-1' });
    expect(await gateway.getAccessToken()).toBe('synthetic-access');
    auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'x' } } as never);
    expect(await gateway.restoreSession()).toBeNull();
    auth.getSession.mockRejectedValueOnce(new Error('storage'));
    expect(await gateway.getAccessToken()).toBeNull();
    auth.getSession.mockRejectedValueOnce(new Error('storage'));
    expect(await gateway.restoreSession()).toBeNull();
    auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'x' } } as never);
    expect(await gateway.getAccessToken()).toBeNull();
  });

  it.each([
    [400, 'invalidCredentials'],
    [422, 'invalidCredentials'],
    [429, 'rateLimited'],
    [500, 'unavailable'],
  ])('maps a sign-in error with status %s to %s without exposing the provider message', async (status, reason) => {
    const { client, auth } = mockClient();
    auth.signInWithPassword.mockResolvedValueOnce({ error: { status, message: 'Invalid login credentials' } } as never);
    const result = await createSupabaseAuthGateway(client).signInWithPassword('user@hf1.invalid', 'x');
    expect(result).toEqual({ ok: false, reason });
    expect(JSON.stringify(result)).not.toContain('Invalid login');
  });

  it('reports success and maps thrown errors to unavailable', async () => {
    const { client, auth } = mockClient();
    const gateway = createSupabaseAuthGateway(client);
    expect(await gateway.signInWithPassword('user@hf1.invalid', 'x')).toEqual({ ok: true });
    auth.signInWithPassword.mockRejectedValueOnce(new Error('offline'));
    expect(await gateway.signInWithPassword('user@hf1.invalid', 'x')).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('signs out with local scope and survives provider failure', async () => {
    const { client, auth } = mockClient();
    const gateway = createSupabaseAuthGateway(client);
    await gateway.signOut();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    auth.signOut.mockRejectedValueOnce(new Error('offline'));
    await expect(gateway.signOut()).resolves.toBeUndefined();
  });

  it('forwards provider events except INITIAL_SESSION and unsubscribes', () => {
    const { client, emit, unsubscribe } = mockClient();
    const events: unknown[] = [];
    const off = createSupabaseAuthGateway(client).onSessionChange((e, s) => events.push([e, s]));
    emit('INITIAL_SESSION', { user: { id: 'a' } });
    emit('SIGNED_IN', { user: { id: 'a' } });
    emit('TOKEN_REFRESHED', { user: { id: 'a' } });
    emit('SIGNED_OUT', null);
    emit('PASSWORD_RECOVERY', null);
    expect(events).toEqual([
      ['signedIn', { subject: 'a' }],
      ['refreshed', { subject: 'a' }],
      ['signedOut', null],
    ]);
    off();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
