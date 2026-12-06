import { DarkTheme, DefaultTheme, Slot, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { SHOWCASE_ENABLED } from '@/config/app-config';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const pathname = usePathname();
  // P16.01: the tab navigator registers only its own tabs, so the dev-only
  // /dev routes render through a plain Slot. Never true in release builds.
  const devRoute = SHOWCASE_ENABLED && pathname.startsWith('/dev');
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      {devRoute ? <Slot /> : <AppTabs />}
    </ThemeProvider>
  );
}
