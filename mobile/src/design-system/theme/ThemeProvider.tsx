import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import type { PreferenceStore } from '@/preferences/preference-store';

import {
  darkTheme,
  lightTheme,
  resolveColorScheme,
  type Theme,
  type ThemePreference,
} from './theme';

type ThemeContextValue = {
  readonly theme: Theme;
  readonly preference: ThemePreference;
  readonly setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

type Props = {
  readonly children: ReactNode;
  /** Non-sensitive preference storage. Omit to keep the choice in memory only. */
  readonly store?: PreferenceStore;
  /** Used when nothing is stored (tests and showcase may force a value). */
  readonly initialPreference?: ThemePreference;
};

export function AppThemeProvider({ children, store, initialPreference = 'system' }: Props) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(
    () => store?.get('theme') ?? initialPreference,
  );

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      store?.set('theme', next);
    },
    [store],
  );

  const value = useMemo<ThemeContextValue>(() => {
    const scheme = resolveColorScheme(preference, systemScheme);
    return { theme: scheme === 'dark' ? darkTheme : lightTheme, preference, setPreference };
  }, [preference, systemScheme, setPreference]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

function useThemeContext(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('Design-system components must be rendered inside <AppThemeProvider>.');
  }
  return ctx;
}

/** The resolved theme for styling. */
export function useAppTheme(): Theme {
  return useThemeContext().theme;
}

/** Theme preference controls (settings screens, showcase). */
export function useThemePreference() {
  const { preference, setPreference, theme } = useThemeContext();
  return { preference, setPreference, scheme: theme.scheme };
}
