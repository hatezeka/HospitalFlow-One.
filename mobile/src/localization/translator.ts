import { en } from './resources/en';
import { sq, type TranslationKey } from './resources/sq';
import { FALLBACK_CHAIN, INTL_TAGS, type Locale } from './locales';

export type { TranslationKey };

export type TranslationResources = Readonly<Record<Locale, Partial<Record<string, string>>>>;

export const resources: TranslationResources = { sq, en };

/** Keys that have `_one` / `_other` plural variants. */
export type PluralKey = TranslationKey extends infer K
  ? K extends `${infer Base}_one`
    ? Base
    : never
  : never;

export type InterpolationValues = Readonly<Record<string, string | number>>;

export type MissingTranslation = {
  readonly key: string;
  readonly requestedLocale: Locale;
  /** Locale that supplied the text, or `null` when no resource had it. */
  readonly resolvedFrom: Locale | null;
};

export type Translator = {
  readonly locale: Locale;
  t(key: TranslationKey, values?: InterpolationValues): string;
  tp(key: PluralKey, count: number, values?: InterpolationValues): string;
};

/** Replace `{name}` placeholders. Unknown placeholders are left visible. */
export function interpolate(template: string, values?: InterpolationValues): string {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match,
  );
}

/** Keys present in `base` but missing (or empty) in `candidate`. */
export function findMissingKeys(
  base: Readonly<Record<string, string>>,
  candidate: Readonly<Partial<Record<string, string>>>,
): string[] {
  return Object.keys(base).filter((key) => {
    const value = candidate[key];
    return typeof value !== 'string' || value.trim() === '';
  });
}

export function createTranslator(options: {
  locale: Locale;
  resources?: TranslationResources;
  onMissing?: (missing: MissingTranslation) => void;
}): Translator {
  const { locale, onMissing } = options;
  const source = options.resources ?? resources;
  const chain = [locale, ...FALLBACK_CHAIN.filter((l) => l !== locale)];

  const lookup = (key: string): string => {
    for (const candidate of chain) {
      const text = source[candidate]?.[key];
      if (typeof text === 'string' && text.trim() !== '') {
        if (candidate !== locale) onMissing?.({ key, requestedLocale: locale, resolvedFrom: candidate });
        return text;
      }
    }
    onMissing?.({ key, requestedLocale: locale, resolvedFrom: null });
    // Safe fallback: show the key (never a blank label, never another value).
    return key;
  };

  const plural = new Intl.PluralRules(INTL_TAGS[locale]);

  return {
    locale,
    t: (key, values) => interpolate(lookup(key), values),
    tp: (key, count, values) => {
      const category = plural.select(count) === 'one' ? 'one' : 'other';
      return interpolate(lookup(`${key}_${category}`), { ...values, count });
    },
  };
}
