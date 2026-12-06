import { Redirect, Stack } from 'expo-router';

import { SHOWCASE_ENABLED } from '@/config/app-config';

/**
 * Development-only route group. In release builds (`__DEV__ === false`) the
 * group redirects to the app root before rendering anything. The showcase
 * reads no session, calls no API and holds only synthetic fixtures. Since
 * P16.03 the shared providers (theme, localization, toasts) come from the root
 * layout; the showcase keeps its own synthetic AccessProvider.
 */
export default function DevLayout() {
  if (!SHOWCASE_ENABLED) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
