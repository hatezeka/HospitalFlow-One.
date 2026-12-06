import { Redirect, Stack } from 'expo-router';
import { useState } from 'react';

import { AppProviders } from '@/app-shell/AppProviders';
import { SHOWCASE_ENABLED } from '@/config/app-config';
import { createDevicePreferenceStore } from '@/preferences/device-preference-store';

/**
 * Development-only route group. In release builds (`__DEV__ === false`) the
 * group redirects to the app root before rendering anything. The showcase
 * reads no session, calls no API and holds only synthetic fixtures.
 */
export default function DevLayout() {
  const [store] = useState(createDevicePreferenceStore);
  if (!SHOWCASE_ENABLED) return <Redirect href="/" />;
  return (
    <AppProviders store={store}>
      <Stack screenOptions={{ headerShown: false }} />
    </AppProviders>
  );
}
