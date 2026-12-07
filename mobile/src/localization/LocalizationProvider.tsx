import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import type { PreferenceStore } from '@/preferences/preference-store';

import { formatDateTime, formatNumber, type DateFormatOptions } from './format';
import { DEFAULT_LOCALE, matchLocale, type Locale } from './locales';
import { createTranslator, type MissingTranslation, type Translator } from './translator';

type LocalizationContextValue = Translator & {
  readonly setLocale: (locale: Locale) => void;
  readonly formatDateTime: (value: Date | string | number, options?: DateFormatOptions) => string;
  readonly formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
};

const LocalizationContext = createContext<LocalizationContextValue | null>(null);

const reported = new Set<string>();

/** Development-only warning, reported once per key/locale pair. */
export function warnMissingTranslation(missing: MissingTranslation): void {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  const id = `${missing.requestedLocale}:${missing.key}`;
  if (reported.has(id)) return;
  reported.add(id);
  console.warn(
    `[i18n] Missing "${missing.key}" for "${missing.requestedLocale}"` +
      (missing.resolvedFrom ? `; used "${missing.resolvedFrom}".` : '; showing the key.'),
  );
}

/**
 * The device language. On web the browser's language list comes first: an
 * engine without Albanian Intl data resolves an Albanian browser to "en-US"
 * (P16.06.02, F-WEB-03), so `Intl` alone would start such users in English.
 */
export function deviceLocale(): Locale | undefined {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const tag of tags) {
      const match = matchLocale(tag);
      if (match) return match;
    }
  }
  try {
    return matchLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return undefined;
  }
}

/** Web only: keeps `<html lang>` equal to the UI language so screen readers use the right voice (F-WEB-02). */
function useDocumentLanguage(locale: Locale): void {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.lang = locale;
  }, [locale]);
}

type Props = {
  readonly children: ReactNode;
  readonly store?: PreferenceStore;
  /** Forces the starting locale when nothing is stored (tests, showcase). */
  readonly initialLocale?: Locale;
  readonly onMissing?: (missing: MissingTranslation) => void;
};

export function LocalizationProvider({
  children,
  store,
  initialLocale,
  onMissing = warnMissingTranslation,
}: Props) {
  const [locale, setLocaleState] = useState<Locale>(
    () => store?.get('locale') ?? initialLocale ?? deviceLocale() ?? DEFAULT_LOCALE,
  );

  useDocumentLanguage(locale);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      store?.set('locale', next);
    },
    [store],
  );

  const value = useMemo<LocalizationContextValue>(() => {
    const translator = createTranslator({ locale, onMissing });
    return {
      ...translator,
      setLocale,
      formatDateTime: (v, options) => formatDateTime(v, locale, options),
      formatNumber: (v, options) => formatNumber(v, locale, options),
    };
  }, [locale, onMissing, setLocale]);

  return <LocalizationContext.Provider value={value}>{children}</LocalizationContext.Provider>;
}

export function useI18n(): LocalizationContextValue {
  const ctx = useContext(LocalizationContext);
  if (!ctx) throw new Error('useI18n must be used inside <LocalizationProvider>.');
  return ctx;
}
