import { isThemePreference, type ThemePreference } from '@/design-system/theme/theme';
import { isLocale, type Locale } from '@/localization/locales';

/**
 * Local storage for NON-SENSITIVE presentation preferences only.
 *
 * The schema below is a closed allow-list. Patient data, clinical text,
 * identifiers, hospital context, permissions and authentication tokens are
 * deliberately impossible to store here: there is no key for them, unknown
 * keys are rejected at runtime, and every value is validated on read and
 * write.
 */
const schema = {
  theme: { storageKey: 'hf1.pref.theme', validate: isThemePreference },
  locale: { storageKey: 'hf1.pref.locale', validate: isLocale },
} as const;

export type PreferenceValues = {
  theme: ThemePreference;
  locale: Locale;
};
export type PreferenceKey = keyof PreferenceValues;

export const PREFERENCE_STORAGE_KEYS: readonly string[] = Object.values(schema).map(
  (entry) => entry.storageKey,
);

/** Minimal synchronous key/value backend (Web Storage shaped). */
export interface KeyValueBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PreferenceStore {
  get<K extends PreferenceKey>(key: K): PreferenceValues[K] | undefined;
  set<K extends PreferenceKey>(key: K, value: PreferenceValues[K]): void;
  clear(key: PreferenceKey): void;
}

function entryFor(key: string) {
  if (!Object.prototype.hasOwnProperty.call(schema, key)) {
    throw new Error(`"${key}" is not an allowed preference key.`);
  }
  return schema[key as PreferenceKey];
}

export function createPreferenceStore(backend: KeyValueBackend): PreferenceStore {
  return {
    get(key) {
      const entry = entryFor(key);
      try {
        const raw = backend.getItem(entry.storageKey);
        // Corrupted or tampered values are ignored, never trusted.
        return raw !== null && entry.validate(raw) ? (raw as PreferenceValues[typeof key]) : undefined;
      } catch {
        return undefined;
      }
    },
    set(key, value) {
      const entry = entryFor(key);
      if (!entry.validate(value)) {
        throw new Error(`Rejected invalid value for preference "${key}".`);
      }
      try {
        backend.setItem(entry.storageKey, value);
      } catch {
        // Storage unavailable: the choice stays in memory for this session.
      }
    },
    clear(key) {
      const entry = entryFor(key);
      try {
        backend.removeItem(entry.storageKey);
      } catch {
        // Nothing to clear.
      }
    },
  };
}

/** In-memory backend for tests and for platforms without persistent storage. */
export function createMemoryBackend(initial: Record<string, string> = {}): KeyValueBackend & {
  snapshot(): Record<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    snapshot: () => Object.fromEntries(data),
  };
}
