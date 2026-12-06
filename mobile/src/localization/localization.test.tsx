import { fireEvent, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { renderWithProviders } from '@/test-utils/render';

import { formatDateTime, formatNumber } from './format';
import { DEFAULT_LOCALE, isLocale, matchLocale } from './locales';
import { useI18n } from './LocalizationProvider';
import { en } from './resources/en';
import { sq } from './resources/sq';
import { createTranslator, findMissingKeys, interpolate, type MissingTranslation } from './translator';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translation resources', () => {
  it('English defines every Albanian key and vice versa', () => {
    expect(findMissingKeys(sq, en)).toEqual([]);
    expect(findMissingKeys(en, sq)).toEqual([]);
  });

  it('no translation is empty and placeholders match across languages', () => {
    for (const key of Object.keys(sq) as (keyof typeof sq)[]) {
      expect({ key, sq: sq[key].trim().length > 0, en: en[key].trim().length > 0 }).toEqual({ key, sq: true, en: true });
      expect({ key, p: placeholders(en[key]) }).toEqual({ key, p: placeholders(sq[key]) });
    }
  });

  it('plural keys always come in _one/_other pairs', () => {
    const keys = Object.keys(sq);
    for (const key of keys.filter((k) => k.endsWith('_one'))) {
      expect(keys).toContain(key.replace(/_one$/, '_other'));
    }
  });

  it('uses Albanian healthcare terminology for core labels', () => {
    expect(sq['urgency.urgent']).toBe('Urgjente');
    expect(sq['feature.nurse']).toBe('Kujdesi infermieror');
    expect(sq['state.offline.title']).toBe('Nuk ka lidhje me rrjetin');
  });

  it('detects keys missing from a partial resource', () => {
    expect(findMissingKeys({ a: 'A', b: 'B', c: 'C' }, { a: 'x', b: ' ' })).toEqual(['b', 'c']);
  });
});

describe('translator', () => {
  it('translates and interpolates in each locale', () => {
    expect(createTranslator({ locale: 'sq' }).t('a11y.status', { label: 'Sukses' })).toBe('Statusi: Sukses');
    expect(createTranslator({ locale: 'en' }).t('a11y.status', { label: 'Done' })).toBe('Status: Done');
  });

  it('falls back to Albanian, then English, and reports the gap', () => {
    const missing: MissingTranslation[] = [];
    const t = createTranslator({
      locale: 'en',
      resources: { sq: { 'common.retry': 'Provo përsëri' }, en: {} },
      onMissing: (m) => missing.push(m),
    });
    expect(t.t('common.retry')).toBe('Provo përsëri');
    expect(missing).toEqual([{ key: 'common.retry', requestedLocale: 'en', resolvedFrom: 'sq' }]);
  });

  it('shows the key (never blank text) when no resource has it', () => {
    const missing: MissingTranslation[] = [];
    const t = createTranslator({ locale: 'sq', resources: { sq: {}, en: {} }, onMissing: (m) => missing.push(m) });
    expect(t.t('common.retry')).toBe('common.retry');
    expect(missing[0]).toMatchObject({ resolvedFrom: null });
  });

  it('selects plural forms with Intl.PluralRules', () => {
    const sqT = createTranslator({ locale: 'sq' });
    const enT = createTranslator({ locale: 'en' });
    expect(sqT.tp('showcase.pressCount', 1)).toBe('1 shtypje e pranuar');
    expect(sqT.tp('showcase.pressCount', 3)).toBe('3 shtypje të pranuara');
    expect(enT.tp('showcase.pressCount', 0)).toBe('0 presses accepted');
  });

  it('leaves unknown placeholders visible and never translates values', () => {
    expect(interpolate('Status: {label} {other}', { label: 'PERMISSION_DENIED' })).toBe('Status: PERMISSION_DENIED {other}');
  });
});

describe('locale-aware formatting', () => {
  const instant = Date.UTC(2026, 11, 6, 14, 30);

  it('formats numbers with locale separators', () => {
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5');
    expect(formatNumber(1234.5, 'sq')).toMatch(/^1\s?234,5$/u);
    expect(formatNumber(Number.NaN, 'en')).toBe('');
  });

  it('formats dates differently per locale and rejects invalid dates', () => {
    const opts = { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' } as const;
    const enText = formatDateTime(instant, 'en', opts);
    const sqText = formatDateTime(instant, 'sq', opts);
    expect(enText).toContain('December 2026');
    expect(sqText).toMatch(/dhjetor/i);
    expect(enText).not.toBe(sqText);
    expect(formatDateTime('not-a-date', 'en')).toBe('');
  });
});

describe('locale helpers', () => {
  it('maps OS tags and validates locales', () => {
    expect(matchLocale('sq-XK')).toBe('sq');
    expect(matchLocale('en_US')).toBe('en');
    expect(matchLocale('de-DE')).toBeUndefined();
    expect(matchLocale(null)).toBeUndefined();
    expect(isLocale('sq')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(DEFAULT_LOCALE).toBe('sq');
  });
});

describe('LocalizationProvider', () => {
  function Probe() {
    const { t, locale, setLocale } = useI18n();
    return (
      <>
        <Text testID="text">{t('common.retry')}</Text>
        <Text testID="locale">{locale}</Text>
        <Pressable accessibilityRole="button" onPress={() => setLocale(locale === 'sq' ? 'en' : 'sq')}>
          <Text>switch</Text>
        </Pressable>
      </>
    );
  }

  it('switches language at runtime and persists only the locale preference', async () => {
    const backend = createMemoryBackend();
    const store = createPreferenceStore(backend);
    await renderWithProviders(<Probe />, { locale: 'sq', store });
    expect(screen.getByTestId('text')).toHaveTextContent('Provo përsëri');
    await fireEvent.press(screen.getByRole('button', { name: 'switch' }));
    expect(screen.getByTestId('text')).toHaveTextContent('Try again');
    expect(backend.snapshot()).toEqual({ 'hf1.pref.locale': 'en' });
  });

  it('restores a stored locale over the initial one', async () => {
    const store = createPreferenceStore(createMemoryBackend({ 'hf1.pref.locale': 'en' }));
    await renderWithProviders(<Probe />, { locale: 'sq', store });
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
  });
});
