/**
 * Native storage for the Supabase Auth session (P16.03, MOB-NAV-04/05/18).
 *
 * The session (access + refresh token) is kept in the platform keystore via
 * expo-secure-store (iOS Keychain / Android Keystore-backed), never in the
 * preference store and never in plain SQLite storage. SecureStore values are
 * limited in size, so a value is split into chunks under derived keys.
 *
 * Before P16.03 the session lived in the expo-sqlite `localStorage` polyfill
 * (unencrypted). `purgeLegacyPlaintextSession` removes such copies once.
 */
import * as SecureStore from 'expo-secure-store';

export type SessionStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/** SecureStore keys allow only [A-Za-z0-9._-]. */
const safe = (key: string) => `hf1.${key.replace(/[^A-Za-z0-9._-]/g, '_')}`;
export const CHUNK_SIZE = 1800;
const MAX_CHUNKS = 32;

export type SecureBackend = Pick<typeof SecureStore, 'getItemAsync' | 'setItemAsync' | 'deleteItemAsync'>;

export function createChunkedSecureStorage(backend: SecureBackend = SecureStore): SessionStorage {
  const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  const countKey = (key: string) => `${safe(key)}.n`;
  const chunkKey = (key: string, i: number) => `${safe(key)}.${i}`;

  async function removeChunks(key: string) {
    const raw = await backend.getItemAsync(countKey(key), options);
    const n = Math.min(Number(raw) || 0, MAX_CHUNKS);
    for (let i = 0; i < n; i += 1) await backend.deleteItemAsync(chunkKey(key, i), options);
    await backend.deleteItemAsync(countKey(key), options);
  }

  return {
    async getItem(key) {
      const raw = await backend.getItemAsync(countKey(key), options);
      const n = Number(raw);
      if (!raw || !Number.isInteger(n) || n < 1 || n > MAX_CHUNKS) return null;
      const parts: string[] = [];
      for (let i = 0; i < n; i += 1) {
        const part = await backend.getItemAsync(chunkKey(key, i), options);
        if (part === null) return null; // incomplete write: treat as no session
        parts.push(part);
      }
      return parts.join('');
    },
    async setItem(key, value) {
      const n = Math.ceil(value.length / CHUNK_SIZE) || 1;
      if (n > MAX_CHUNKS) throw new Error('Session value exceeds secure storage limit.');
      await removeChunks(key);
      for (let i = 0; i < n; i += 1) {
        await backend.setItemAsync(chunkKey(key, i), value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE), options);
      }
      await backend.setItemAsync(countKey(key), String(n), options);
    },
    async removeItem(key) {
      await removeChunks(key);
    },
  };
}

/** Remove Supabase session copies the pre-P16.03 build left in plain storage. */
export function purgeLegacyPlaintextSession(storage: Storage | undefined): number {
  if (!storage) return 0;
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && /^sb-.+-auth-token(-code-verifier)?$/.test(key)) keys.push(key);
  }
  keys.forEach((key) => storage.removeItem(key));
  return keys.length;
}

export function createSessionStorage(): SessionStorage {
  return createChunkedSecureStorage();
}
