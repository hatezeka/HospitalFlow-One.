import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import {
  SupabaseConfigError,
  validateSupabaseConfig,
  type SupabaseConfigResult,
} from '@/config/supabase-config';

/**
 * Supabase Auth client (existing architecture: Supabase Auth with persistent
 * localStorage sessions). P16.01.01 moves configuration validation out of
 * module evaluation: importing this module no longer throws, so static web
 * rendering and builds do not need authentication configuration. The client is
 * created on first use only, and only from a valid configuration; otherwise
 * `getSupabase()` throws `SupabaseConfigError` and no session can be created.
 * There is no fallback client, no default URL and no default key.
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

export function getSupabase(): SupabaseClient {
  if (client) return client;
  const result = readSupabaseConfig();
  if (!result.ok) throw new SupabaseConfigError(result.issues);
  client = createClient(result.config.url, result.config.anonKey, {
    auth: {
      storage: localStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return client;
}
