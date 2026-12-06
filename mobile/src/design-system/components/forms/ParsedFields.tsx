import { useState } from 'react';

import { useI18n } from '@/localization/LocalizationProvider';

import { Icon } from '../Icon';
import { TextField, type TextFieldProps } from '../TextField';
import {
  compareLocal,
  DATE_INPUT_PATTERN,
  formatLocalDate,
  formatLocalDateInput,
  parseLocalDateInput,
  parseLocalTimeInput,
  type LocalDate,
  type LocalTime,
} from './date-time-values';

type ParseOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

/**
 * Controlled text entry for a parsed value.
 *  - `value` is the authoritative parsed value (`null` = no valid value).
 *  - Typing never gets wiped by the parent echoing back what we emitted.
 *  - A genuine external change (reset, server data) replaces the text.
 *  - Errors appear after the field loses focus, or immediately when the
 *    caller passes `errorText` (e.g. a server validation result).
 */
function useParsedText<T extends string | number>(options: {
  value: T | null;
  format: (value: T) => string;
  parse: (text: string) => ParseOutcome<T>;
  onChange: (value: T | null) => void;
}) {
  const { value, format, parse, onChange } = options;
  const [state, setState] = useState(() => ({ text: value === null ? '' : format(value), value, touched: false }));
  if (value !== state.value) {
    // External change: derive the text from the new value (render-phase sync, no effect).
    setState({ text: value === null ? '' : format(value), value, touched: state.touched });
  }
  const outcome = state.text.trim() === '' ? null : parse(state.text);
  return {
    text: state.text,
    error: state.touched && outcome && !outcome.ok ? outcome.error : undefined,
    onChangeText: (text: string) => {
      const next = text.trim() === '' ? null : parse(text);
      const nextValue = next && next.ok ? next.value : null;
      setState({ text, value: nextValue, touched: state.touched });
      if (nextValue !== value) onChange(nextValue);
    },
    onBlur: () => setState((s) => ({ ...s, touched: true })),
  };
}

type BaseProps = Omit<TextFieldProps, 'value' | 'onChangeText' | 'keyboardType' | 'inputMode' | 'onBlur' | 'leading'>;

// ---------------------------------------------------------------- Numeric

export type NumericConstraints = {
  /** Bounds come from the authoritative API schema; none are assumed. */
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
};

/** Accepts one sign, digits and at most one decimal separator ("," or "."); no grouping. */
export function parseNumberInput(text: string, constraints: NumericConstraints = {}): ParseOutcome<number> {
  const normalized = text.trim().replace(/\s/g, '');
  if (!/^[-+]?\d+([.,]\d+)?$/.test(normalized)) return { ok: false, error: 'number' };
  const value = Number(normalized.replace(',', '.'));
  if (!Number.isFinite(value)) return { ok: false, error: 'number' };
  if (constraints.integer && !Number.isInteger(value)) return { ok: false, error: 'integer' };
  if (constraints.min !== undefined && value < constraints.min) return { ok: false, error: 'min' };
  if (constraints.max !== undefined && value > constraints.max) return { ok: false, error: 'max' };
  return { ok: true, value };
}

export type NumericFieldProps = BaseProps &
  NumericConstraints & {
    readonly value: number | null;
    readonly onChange: (value: number | null) => void;
    /** Visible unit, e.g. "mmHg"; included in the accessible name. */
    readonly unit?: string;
  };

export function NumericField({ value, onChange, min, max, integer, unit, errorText, label, ...rest }: NumericFieldProps) {
  const { t, formatNumber } = useI18n();
  const field = useParsedText<number>({
    value,
    onChange,
    format: (v) => formatNumber(v, { useGrouping: false, maximumFractionDigits: 20 }),
    parse: (text) => {
      const r = parseNumberInput(text, { min, max, integer });
      if (r.ok) return r;
      const messages: Record<string, string> = {
        number: t('form.error.number'),
        integer: t('form.error.integer'),
        min: t('form.error.min', { min: min === undefined ? '' : formatNumber(min) }),
        max: t('form.error.max', { max: max === undefined ? '' : formatNumber(max) }),
      };
      return { ok: false, error: messages[r.error] };
    },
  });
  return (
    <TextField
      {...rest}
      label={unit ? `${label} (${unit})` : label}
      value={field.text}
      onChangeText={field.onChangeText}
      onBlur={field.onBlur}
      errorText={errorText ?? field.error}
      keyboardType={integer ? 'number-pad' : 'decimal-pad'}
      inputMode={integer ? 'numeric' : 'decimal'}
    />
  );
}

// ---------------------------------------------------------------- Date

export type DateFieldProps = BaseProps & {
  readonly value: LocalDate | null;
  readonly onChange: (value: LocalDate | null) => void;
  readonly min?: LocalDate;
  readonly max?: LocalDate;
};

/**
 * Calendar-date entry (no time zone). Typed in the locale pattern
 * (`DD.MM.YYYY` / `DD/MM/YYYY`); emits `YYYY-MM-DD` or `null`.
 */
export function DateField({ value, onChange, min, max, errorText, helperText, ...rest }: DateFieldProps) {
  const { t, locale } = useI18n();
  const field = useParsedText<LocalDate>({
    value,
    onChange,
    format: (v) => formatLocalDateInput(v, locale),
    parse: (text) => {
      const r = parseLocalDateInput(text);
      if (!r.ok) return { ok: false, error: t('form.error.date', { pattern: DATE_INPUT_PATTERN[locale].hint }) };
      if (min && compareLocal(r.value, min) < 0) return { ok: false, error: t('form.error.dateMin', { date: formatLocalDate(min, locale) }) };
      if (max && compareLocal(r.value, max) > 0) return { ok: false, error: t('form.error.dateMax', { date: formatLocalDate(max, locale) }) };
      return r;
    },
  });
  return (
    <TextField
      {...rest}
      value={field.text}
      onChangeText={field.onChangeText}
      onBlur={field.onBlur}
      errorText={errorText ?? field.error}
      helperText={helperText ?? t('form.dateHint', { pattern: DATE_INPUT_PATTERN[locale].hint })}
      placeholder={DATE_INPUT_PATTERN[locale].hint}
      keyboardType="numbers-and-punctuation"
      leading={<Icon name="calendar" size="md" />}
    />
  );
}

// ---------------------------------------------------------------- Time

export type TimeFieldProps = BaseProps & {
  readonly value: LocalTime | null;
  readonly onChange: (value: LocalTime | null) => void;
};

/** Wall-clock time entry (24-hour, no date, no zone). Emits `HH:mm` or `null`. */
export function TimeField({ value, onChange, errorText, helperText, ...rest }: TimeFieldProps) {
  const { t } = useI18n();
  const field = useParsedText<LocalTime>({
    value,
    onChange,
    format: (v) => v,
    parse: (text) => {
      const r = parseLocalTimeInput(text);
      return r.ok ? r : { ok: false, error: t('form.error.time') };
    },
  });
  return (
    <TextField
      {...rest}
      value={field.text}
      onChangeText={field.onChangeText}
      onBlur={field.onBlur}
      errorText={errorText ?? field.error}
      helperText={helperText ?? t('form.timeHint')}
      placeholder="HH:MM"
      keyboardType="numbers-and-punctuation"
      leading={<Icon name="clock" size="md" />}
    />
  );
}
