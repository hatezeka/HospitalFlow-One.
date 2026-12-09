import { Stack } from 'expo-router';

import { CommunicationProvider } from '@/features/communication/CommunicationProvider';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useSession } from '@/session/SessionProvider';

/**
 * Authorized area. Rendered only in the `ready` state; the subtree is keyed by
 * the hospital context, so switching hospital, re-selecting after revocation,
 * or a new sign-in discards every protected screen and its in-memory data and
 * restarts navigation from the workspace home.
 */
export default function AppLayout() {
  const state = useSession();
  const theme = useAppTheme();
  if (state.status !== 'ready') return null;
  return (
    <CommunicationProvider key={state.contextKey}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.background.canvas } }} />
    </CommunicationProvider>
  );
}
