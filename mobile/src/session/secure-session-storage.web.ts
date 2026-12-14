/**
 * Web storage for the Supabase Auth session (P16.03).
 *
 * Browsers offer no keystore. The session stays in `window.localStorage`
 * (Supabase's default on web), scoped to the app origin, and is guarded for
 * static rendering where `window` does not exist (no session at build time).
 * Protected API data is never written here; only the provider session.
 */
export type SessionStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export function purgeLegacyPlaintextSession(): number {
  return 0; // web always used localStorage; nothing to migrate
}

export function createSessionStorage(): SessionStorage {
  const storage = (): Storage | undefined => (typeof window !== 'undefined' ? window.localStorage : undefined);
  return {
    async getItem(key) {
      return storage()?.getItem(key) ?? null;
    },
    async setItem(key, value) {
      storage()?.setItem(key, value);
    },
    async removeItem(key) {
      storage()?.removeItem(key);
    },
  };
}
