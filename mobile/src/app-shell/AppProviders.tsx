import type { ReactNode } from 'react';

import { AppThemeProvider } from '@/design-system/theme/ThemeProvider';
import type { ThemePreference } from '@/design-system/theme/theme';
import { LocalizationProvider } from '@/localization/LocalizationProvider';
import type { Locale } from '@/localization/locales';
import type { PreferenceStore } from '@/preferences/preference-store';
import { AppErrorBoundary } from '@/errors/AppErrorBoundary';

/**
 * Foundation providers for HospitalFlow One screens (theme, localization,
 * error containment). P16.03 mounts this at the root layout; in P16.01 it
 * wraps only the development showcase so the existing MVP screens are not
 * changed.
 */
export function AppProviders({
  children,
  store,
  initialTheme,
  initialLocale,
}: {
  readonly children: ReactNode;
  readonly store?: PreferenceStore;
  readonly initialTheme?: ThemePreference;
  readonly initialLocale?: Locale;
}) {
  return (
    <AppThemeProvider store={store} initialPreference={initialTheme}>
      <LocalizationProvider store={store} initialLocale={initialLocale}>
        <AppErrorBoundary>{children}</AppErrorBoundary>
      </LocalizationProvider>
    </AppThemeProvider>
  );
}
