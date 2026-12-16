import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Text, View, useColorScheme } from 'react-native';

import { konfigurimiSupabase } from '../../lib/supabase';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AppErrorBoundary } from '@/errors/AppErrorBoundary';
import { KycjaProvider } from '@/providers/kycja';
import { BanneriILidhjes, LidhjaProvider } from '@/providers/lidhja';
import { SesioniProvider, useSesioni } from '@/providers/sesioni';
import { GjuhaProvider, useGjuha } from '@/i18n/gjuha';
import { TemaProvider, useTema } from '@/tema/tema';

SplashScreen.preventAutoHideAsync();

/**
 * Shfaqet kur build-i nuk ka EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY te vlefshme
 * (p.sh. profili EAS pa variablat e ambientit). Nuk tregon vlerat, vetem
 * qe konfigurimi mungon, dhe nuk krijon asnje sesion.
 */
function KonfigurimiMungon() {
  const { c } = useTema();
  const { t } = useGjuha();
  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, justifyContent: 'center', padding: 24 }}
      testID="config-missing"
    >
      <Text
        accessibilityRole="header"
        style={{ color: c.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }}
      >
        {t('m6_config_missing_title')}
      </Text>
      <Text style={{ color: c.textMuted, fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
        {t('m6_config_missing_body')}
      </Text>
    </View>
  );
}

function ProtectedNavigation() {
  const { session, loading } = useSesioni();

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="hyrja" />
      </Stack.Protected>

      <Stack.Protected guard={!!session}>
        <Stack.Screen name="index" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <TemaProvider>
        <GjuhaProvider>
          {konfigurimiSupabase.ok ? (
            <SesioniProvider>
              <LidhjaProvider>
              <KycjaProvider>
              {/* Kokat jane te erreta (gradient), prandaj shiriti i statusit eshte i bardhe. */}
              <StatusBar style="light" />
              <AnimatedSplashOverlay />
              <AppErrorBoundary>
                <ProtectedNavigation />
              </AppErrorBoundary>
              <BanneriILidhjes />
              </KycjaProvider>
              </LidhjaProvider>
            </SesioniProvider>
          ) : (
            <>
              <AnimatedSplashOverlay />
              <KonfigurimiMungon />
            </>
          )}
        </GjuhaProvider>
      </TemaProvider>
    </ThemeProvider>
  );
}
