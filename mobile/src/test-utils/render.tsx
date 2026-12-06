import { render, type RenderOptions } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { AppProviders } from '@/app-shell/AppProviders';
import type { ThemePreference } from '@/design-system/theme/theme';
import type { Locale } from '@/localization/locales';
import { createMemoryBackend, createPreferenceStore, type PreferenceStore } from '@/preferences/preference-store';

export type ProviderOptions = {
  theme?: ThemePreference;
  locale?: Locale;
  store?: PreferenceStore;
};

/** Render inside the real foundation providers with an in-memory preference store. */
export function renderWithProviders(ui: ReactElement, options: ProviderOptions & RenderOptions = {}) {
  const { theme = 'light', locale = 'en', store = createPreferenceStore(createMemoryBackend()), ...rest } = options;
  return render(
    <AppProviders store={store} initialTheme={theme} initialLocale={locale}>
      {ui}
    </AppProviders>,
    rest,
  );
}

/** Flatten a style prop (arrays, nested arrays, falsy) into one object. */
export function flatStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatStyle));
  return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
}
