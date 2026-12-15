import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';

import { AppState, Platform } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import {
  SupabaseConfigError,
  validateSupabaseConfig,
  type SupabaseConfigResult,
} from '@/config/supabase-config';
import { createSessionStorage, purgeLegacyPlaintextSession } from '@/session/secure-session-storage';

// Validimi (marre nga P16.01): refuzon URL jo-HTTPS, vlera placeholder dhe
// celesat service-role / sb_secret_, qe nuk duhet te jene kurre ne aplikacion.
// Gabimi permend vetem emrin e variablit, kurre vleren.
export const konfigurimiSupabase: SupabaseConfigResult = validateSupabaseConfig({
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  isDev: typeof __DEV__ !== 'undefined' && __DEV__,
});

/**
 * Pa konfigurim te vlefshem nuk krijohet klient (fail closed). Ne vend qe
 * aplikacioni te rrezohej ne nisje (p.sh. nje build EAS pa variablat), layout-i
 * kryesor shfaq ekranin "Konfigurimi mungon"; cdo perdorim i klientit hedh
 * SupabaseConfigError, keshtu asgje nuk punon pa u vene re.
 */
function klientIPakonfiguruar(issues: SupabaseConfigError['issues']): SupabaseClient {
  return new Proxy({} as SupabaseClient, {
    get() {
      throw new SupabaseConfigError(issues);
    },
  });
}

function krijoKlientin(): SupabaseClient {
  if (!konfigurimiSupabase.ok) {
    return klientIPakonfiguruar(konfigurimiSupabase.issues);
  }

  // Ide nga P16.03 i Hates: ne telefon sesioni (token-at) ruhet ne keystore
  // (iOS Keychain / Android Keystore) permes expo-secure-store, jo ne SQLite pa
  // enkriptim. Ne web mbetet localStorage (shfletuesi s'ka keystore).
  // Kopjet e vjetra pa enkriptim fshihen nje here, prandaj ne telefon
  // perdoruesi duhet te hyje edhe nje here pas ketij perditesimi.
  if (Platform.OS !== 'web') {
    purgeLegacyPlaintextSession((globalThis as { localStorage?: Storage }).localStorage);
  }

  return createClient(konfigurimiSupabase.config.url, konfigurimiSupabase.config.anonKey, {
    auth: {
      storage: createSessionStorage(),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

export const supabase = krijoKlientin();

// Mban sesionin aktiv: kur aplikacioni kthehet ne ekran, token-i rifreskohet
// automatikisht, keshtu perdoruesi nuk i kerkohet te identifikohet perseri.
if (Platform.OS !== 'web' && konfigurimiSupabase.ok) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void supabase.auth.startAutoRefresh();
    } else {
      void supabase.auth.stopAutoRefresh();
    }
  });
}
