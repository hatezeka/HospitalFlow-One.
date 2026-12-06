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
          storage: expect.objectContaining({ label: 'mock-expo-sqlite-localStorage' }),
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        }),
      },
    );
  });
});
