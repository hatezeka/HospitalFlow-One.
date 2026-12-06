import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, useRouter, useSegments, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';

import { AppProviders } from '@/app-shell/AppProviders';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { SHOWCASE_ENABLED } from '@/config/app-config';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { describeConfigIssues, ConfigIssuesContext } from '@/navigation/config-issues';
import { isResumablePath, ROUTE_FOR_GROUP, routeGroupFor } from '@/navigation/route-targets';
import { useSessionFeedback } from '@/navigation/session-feedback';
import { createDevicePreferenceStore } from '@/preferences/device-preference-store';
import { createRuntimeServices } from '@/session/runtime-services';
import { SessionController } from '@/session/session-controller';
import { SessionProvider, useSession } from '@/session/SessionProvider';

SplashScreen.preventAutoHideAsync();

/**
 * Application root (P16.03, MOB-NAV-03).
 *
 * Provider order, outermost first:
 *   AppProviders (theme -> localization -> error boundary)
 *   -> ToastProvider (global transient feedback; needs translations)
 *   -> SessionProvider (provider session -> identity -> hospital -> permissions;
 *      also feeds AccessProvider with the presentation snapshot)
 *   -> navigation (one Stack.Protected guard per session state).
 *
 * Services are created once. With invalid authentication or API configuration
 * no service exists and the app stays on "configuration unavailable".
 */
export default function RootLayout() {
  const [store] = useState(createDevicePreferenceStore);
  const [runtime] = useState(() => {
    const result = createRuntimeServices();
    return {
      controller: new SessionController(result.ok ? result.services : null),
      issues: result.ok ? undefined : describeConfigIssues(result.issues),
    };
  });
  return (
    <AppProviders store={store}>
      <ToastProvider>
        <SessionProvider controller={runtime.controller}>
          <ConfigIssuesContext.Provider value={runtime.issues}>
            <RootNavigator />
          </ConfigIssuesContext.Provider>
        </SessionProvider>
      </ToastProvider>
    </AppProviders>
  );
}

export function RootNavigator() {
  const state = useSession();
  const theme = useAppTheme();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();
  /** Deep link requested at launch, before any hospital context was ready. */
  const pendingPath = useRef<string | null>(null);
  const reachedReady = useRef(false);
  useSessionFeedback(state);

  // The development showcase is reachable only when explicitly opened at
  // launch (a /dev URL), never as the router's fallback for a guarded deep
  // link. Release builds never enable it (SHOWCASE_ENABLED is false).
  const [devRequested] = useState(() => SHOWCASE_ENABLED && pathname.startsWith('/dev'));
  const target = routeGroupFor(state.status);
  const current = segments[0] as string | undefined;
  const onDevRoute = devRequested && current === 'dev';

  /** Group a replace() was issued for and not yet reached: issue it only once. */
  const navigatingTo = useRef<string | null>(null);

  useEffect(() => {
    if (onDevRoute) return;
    if (navigatingTo.current === current) navigatingTo.current = null;
    if (target === '(app)' && current === '(app)' && navigatingTo.current === null && pendingPath.current) {
      // Second step of resuming a launch-time deep link: the authorized group
      // is mounted at its start screen; now open the requested screen, which
      // re-checks its own permissions.
      const resume = pendingPath.current;
      pendingPath.current = null;
      router.replace(resume as Href);
      return;
    }
    if (current === target || navigatingTo.current === target) return;
    if (target === '(app)') {
      reachedReady.current = true;
      navigatingTo.current = target;
      router.replace(ROUTE_FOR_GROUP['(app)']);
      return;
    }
    // Only a launch-time deep link is resumed; switching, revocation and
    // sign-out always reset navigation to the start of the new context.
    if (!reachedReady.current && pendingPath.current === null && isResumablePath(pathname)) {
      pendingPath.current = pathname;
    }
    if (state.status === 'signedOut' && reachedReady.current) pendingPath.current = null;
    navigatingTo.current = target;
    router.replace(ROUTE_FOR_GROUP[target]);
  }, [current, onDevRoute, pathname, router, state.status, target]);

  useEffect(() => {
    if (state.status !== 'restoring') void SplashScreen.hideAsync();
  }, [state.status]);

  const status = state.status;
  return (
    <ThemeProvider value={theme.scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.background.canvas } }}>
        <Stack.Protected guard={status === 'ready'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'selectingHospital'}>
          <Stack.Screen name="select-hospital" />
        </Stack.Protected>
        <Stack.Protected guard={target === 'session'}>
          <Stack.Screen name="session" />
        </Stack.Protected>
        <Stack.Protected guard={devRequested}>
          <Stack.Screen name="dev" />
        </Stack.Protected>
        <Stack.Screen name="+not-found" />
      </Stack>
    </ThemeProvider>
  );
}
