import 'react-native-url-polyfill/auto';
// Installs the SQLite-backed `localStorage` polyfill on native. Since P16.03 it
// is no longer the session store; it is loaded only so the plaintext session
// copy written by earlier builds can be found and removed.
import 'expo-sqlite/localStorage/install';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform, type NativeEventSubscription } from 'react-native';

import {
  SupabaseConfigError,
  validateSupabaseConfig,
  type SupabaseConfigResult,
} from '@/config/supabase-config';
import { createSessionStorage, purgeLegacyPlaintextSession } from '@/session/secure-session-storage';

/**
 * Supabase Auth client.
 *
 * P16.01.01: configuration is validated lazily, at first use, so importing
 * this module never throws and static rendering / builds need no auth
 * configuration. Invalid or missing configuration fails closed:
 * `getSupabase()` throws `SupabaseConfigError` and no session can exist.
 * There is no fallback client, no default URL and no default key.
 *
 * P16.03: the session is persisted through `createSessionStorage()`
 * (platform keystore on native, origin-scoped localStorage on web) instead of
 * the unencrypted SQLite localStorage polyfill, and any plaintext copy the
 * previous build left behind is removed. On native, token auto-refresh follows
 * the app's foreground state (adapted from `master` lib/supabase.ts).
 *
 * Supabase is used for AUTHENTICATION ONLY. Identity, profile, hospital
 * memberships and permissions come from the backend API (P07 contract).
 */

export function readSupabaseConfig(): SupabaseConfigResult {
  return validateSupabaseConfig({
    // Static `process.env.EXPO_PUBLIC_*` member access so Expo inlines the values.
    url: process.env.EXPO_PUBLIC_SUPABASE_URL,
    anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    isDev: typeof __DEV__ !== 'undefined' && __DEV__,
  });
}

let client: SupabaseClient | undefined;
let appStateSubscription: NativeEventSubscription | undefined;

export function getSupabase(): SupabaseClient {
  if (client) return client;
  const result = readSupabaseConfig();
  if (!result.ok) throw new SupabaseConfigError(result.issues);
  if (Platform.OS !== 'web') {
    purgeLegacyPlaintextSession((globalThis as { localStorage?: Storage }).localStorage);
  }
  client = createClient(result.config.url, result.config.anonKey, {
    auth: {
      storage: createSessionStorage(),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  if (Platform.OS !== 'web') {
    const created = client;
    appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void created.auth.startAutoRefresh();
      else void created.auth.stopAutoRefresh();
    });
  }
  return client;
}

/** Test seam: drop the singleton and its foreground listener. */
export function resetSupabaseForTests(): void {
  appStateSubscription?.remove();
  appStateSubscription = undefined;
  client = undefined;
}
