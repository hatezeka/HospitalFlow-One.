export const SUPPORTED_LOCALES = ['sq', 'en'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Albanian is the product's primary language. */
export const DEFAULT_LOCALE: Locale = 'sq';

/** Order in which resources are consulted after the requested locale. */
export const FALLBACK_CHAIN: readonly Locale[] = ['sq', 'en'];

/** BCP 47 tags used for Intl date/number formatting. */
export const INTL_TAGS: Readonly<Record<Locale, string>> = {
  sq: 'sq-AL',
  en: 'en-GB',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Map an OS language tag such as "sq-XK" or "en-US" to a supported locale. */
export function matchLocale(tag: string | null | undefined): Locale | undefined {
  if (!tag) return undefined;
  const base = tag.toLowerCase().split(/[-_]/)[0];
  return isLocale(base) ? base : undefined;
}
