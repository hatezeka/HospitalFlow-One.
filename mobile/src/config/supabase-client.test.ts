/**
 * Lazy Supabase Auth client (lib/supabase.ts). `@supabase/supabase-js` is
 * mocked: these tests never contact any Supabase project.
 */
const mockCreateClient = jest.fn((url: string, key: string, options: unknown) => ({
  kind: 'mock-supabase-client',
  url,
  key,
  options,
}));

jest.mock('@supabase/supabase-js', () => ({ createClient: mockCreateClient }));

// MOCK: expo-sqlite's native localStorage cannot run under Jest. The install
// module is replaced by a labelled in-memory storage so the test can assert
// that the client still receives the persistent localStorage global.
jest.mock('expo-sqlite/localStorage/install', () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    label: 'mock-expo-sqlite-localStorage',
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  return {};
});

// MOCK: the keystore-backed session storage (P16.03). The test asserts that the
// client receives it instead of the plaintext SQLite localStorage.
const mockSessionStorage = { label: 'mock-secure-session-storage' };
const mockPurge = jest.fn((_storage: unknown) => 0);
jest.mock('@/session/secure-session-storage', () => ({
  createSessionStorage: () => mockSessionStorage,
  purgeLegacyPlaintextSession: (storage: unknown) => mockPurge(storage),
}));

type LibSupabase = typeof import('../../lib/supabase');

const ENV_KEYS = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function loadWithEnv(env: Partial<Record<(typeof ENV_KEYS)[number], string>>): LibSupabase {
  for (const k of ENV_KEYS) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  let mod: LibSupabase | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module instance per environment
    mod = require('../../lib/supabase') as LibSupabase;
  });
  return mod!;
}

afterEach(() => {
  mockCreateClient.mockClear();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('lib/supabase lazy client', () => {
  it('can be imported without configuration (no module-evaluation failure)', () => {
    expect(() => loadWithEnv({})).not.toThrow();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('fails closed when configuration is missing: no client, typed error, no values', () => {
    const lib = loadWithEnv({});
    expect(lib.readSupabaseConfig().ok).toBe(false);
    expect(() => lib.getSupabase()).toThrow(
      expect.objectContaining({ name: 'SupabaseConfigError' }),
    );
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('fails closed on invalid configuration, including privileged keys', () => {
    const lib = loadWithEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://synthetic-project.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_synthetic000000000000000000',
    });
    expect(() => lib.getSupabase()).toThrow(/EXPO_PUBLIC_SUPABASE_ANON_KEY: privileged-key/);
    expect(() => lib.getSupabase()).toThrow(expect.not.objectContaining({ message: /sb_secret_/ }));
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('creates exactly one client from a valid configuration with the existing auth options', () => {
    const lib = loadWithEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://synthetic-project.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic0000000000000000',
    });
    const first = lib.getSupabase();
    const second = lib.getSupabase();
    expect(first).toBe(second);
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    expect(mockCreateClient).toHaveBeenCalledWith(
      'https://synthetic-project.supabase.co',
      'sb_publishable_synthetic0000000000000000',
      {
        auth: expect.objectContaining({
          storage: mockSessionStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        }),
      },
    );
  });

  it('stores the session in secure storage and purges the plaintext legacy copy first (P16.03)', () => {
    const lib = loadWithEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://synthetic-project.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic0000000000000000',
    });
    mockPurge.mockClear();
    lib.getSupabase();
    expect(mockPurge).toHaveBeenCalledWith(expect.objectContaining({ label: 'mock-expo-sqlite-localStorage' }));
    const options = mockCreateClient.mock.calls[0][2] as { auth: { storage: unknown } };
    expect(options.auth.storage).not.toBe((globalThis as { localStorage?: unknown }).localStorage);
    lib.resetSupabaseForTests();
  });

  it('follows foreground state for token auto-refresh on native', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- the mocked react-native AppState
    const { AppState } = require('react-native') as typeof import('react-native');
    const listeners: ((s: string) => void)[] = [];
    const remove = jest.fn();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
      listeners.push(l);
      return { remove };
    }) as never);
    const startAutoRefresh = jest.fn();
    const stopAutoRefresh = jest.fn();
    mockCreateClient.mockImplementationOnce(((url: string, key: string, options: unknown) => ({
      kind: 'mock-supabase-client',
      url,
      key,
      options,
      auth: { startAutoRefresh, stopAutoRefresh },
    })) as never);
    const lib = loadWithEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://synthetic-project.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic0000000000000000',
    });
    lib.getSupabase();
    listeners.forEach((l) => l('background'));
    listeners.forEach((l) => l('active'));
    expect(stopAutoRefresh).toHaveBeenCalledTimes(1);
    expect(startAutoRefresh).toHaveBeenCalledTimes(1);
    lib.resetSupabaseForTests();
    expect(remove).toHaveBeenCalled();
    spy.mockRestore();
  });
});
