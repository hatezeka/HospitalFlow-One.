import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';

import { AppState, Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';

import { SupabaseConfigError, validateSupabaseConfig } from '@/config/supabase-config';

// Validimi (marre nga P16.01): refuzon URL jo-HTTPS, vlera placeholder dhe
// celesat service-role / sb_secret_, qe nuk duhet te jene kurre ne aplikacion.
// Gabimi permend vetem emrin e variablit, kurre vleren.
const konfigurimi = validateSupabaseConfig({
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  isDev: typeof __DEV__ !== 'undefined' && __DEV__,
});

if (!konfigurimi.ok) {
  throw new SupabaseConfigError(konfigurimi.issues);
}

export const supabase = createClient(konfigurimi.config.url, konfigurimi.config.anonKey, {
  auth: {
    // Web-i parapergatitet ne Node, ku nuk ka localStorage.
    storage: typeof localStorage === 'undefined' ? undefined : localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Mban sesionin aktiv: kur aplikacioni kthehet ne ekran, token-i rifreskohet
// automatikisht, keshtu perdoruesi nuk i kerkohet te identifikohet perseri.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void supabase.auth.startAutoRefresh();
    } else {
      void supabase.auth.stopAutoRefresh();
    }
  });
}
