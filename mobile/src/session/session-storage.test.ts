/**
 * Secure session storage (marre nga P16.03 i Hates; pjeset per activity store
 * dhe auth gateway u hoqen sepse ato module nuk ekzistojne ne kete dege). expo-secure-store and
 * the Supabase client are replaced by labelled in-memory MOCKS; no keystore,
 * no network and no Supabase project are used.
 */
import { createChunkedSecureStorage, CHUNK_SIZE, purgeLegacyPlaintextSession, type SecureBackend } from './secure-session-storage';
import { createSessionStorage as createWebSessionStorage } from './secure-session-storage.web';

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
