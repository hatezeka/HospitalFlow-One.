import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AppErrorBoundary } from '@/errors/AppErrorBoundary';
import { SesioniProvider, useSesioni } from '@/providers/sesioni';
import { GjuhaProvider } from '@/i18n/gjuha';
import { TemaProvider } from '@/tema/tema';

SplashScreen.preventAutoHideAsync();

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
        <Stack.Screen name="explore" />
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
          <SesioniProvider>
            {/* Kokat jane te erreta (gradient), prandaj shiriti i statusit eshte i bardhe. */}
            <StatusBar style="light" />
            <AnimatedSplashOverlay />
            <AppErrorBoundary>
              <ProtectedNavigation />
            </AppErrorBoundary>
          </SesioniProvider>
        </GjuhaProvider>
      </TemaProvider>
    </ThemeProvider>
  );
}
