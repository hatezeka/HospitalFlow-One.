/**
 * Exact decimal values for hospital-service results (P16.08 guide §3).
 *
 * The contract publishes NUMERIC laboratory values as strings with the
 * DECIMAL(38,18) response grammar `^-?[0-9]{1,20}\.[0-9]{18}$`. Every helper
 * here works on the decimal text only: no binary floating point is ever
 * involved, so a value such as `0.100000000000000001` survives input,
 * request, response and display unchanged. Invalid input fails closed
 * (`null`) instead of being rounded, truncated or "fixed".
 */
import type { Locale } from '@/localization/locales';

/** Published limits of the response grammar. */
export const DECIMAL_INTEGER_DIGITS = 20;
export const DECIMAL_FRACTION_DIGITS = 18;

const CONTRACT = /^-?[0-9]{1,20}\.[0-9]{18}$/;
const INPUT = /^(-?)([0-9]+)(?:[.,]([0-9]+))?$/;
const ZERO_FRACTION = '0'.repeat(DECIMAL_FRACTION_DIGITS);

/** True only for the exact response form returned by the backend. */
export function isContractDecimal(value: unknown): value is string {
  return typeof value === 'string' && CONTRACT.test(value);
}

interface Parts {
  readonly negative: boolean;
  readonly integer: string;
  readonly fraction: string;
}

function canonicalParts(negative: boolean, integer: string, fraction: string): Parts {
  const int = integer.replace(/^0+(?=[0-9])/, '');
  const frac = fraction.replace(/0+$/, '');
  const zero = int === '0' && frac === '';
  return { negative: negative && !zero, integer: int, fraction: frac };
}

function partsOfContract(value: string): Parts {
  const negative = value.startsWith('-');
  const [integer, fraction] = (negative ? value.slice(1) : value).split('.');
  return canonicalParts(negative, integer, fraction);
}

function text(p: Parts, separator: string): string {
  return `${p.negative ? '-' : ''}${p.integer}${p.fraction ? `${separator}${p.fraction}` : ''}`;
}

/**
 * Canonical request text for a typed value, or `null` when the input is not
 * an exact decimal within the published limits. Accepts one `.` or `,`
 * separator; rejects grouping, exponents, `+`, blanks inside and empty parts.
 * Leading integer zeros and trailing fractional zeros carry no value and
 * are removed; negative zero becomes zero.
 */
export function canonicalDecimalInput(raw: string): string | null {
  const m = INPUT.exec(raw.trim());
  if (!m) return null;
  const [, sign, integer, fraction = ''] = m;
  const p = canonicalParts(sign === '-', integer, fraction);
  if (p.integer.length > DECIMAL_INTEGER_DIGITS || p.fraction.length > DECIMAL_FRACTION_DIGITS) return null;
  return text(p, '.');
}

/** Response form (18 fractional digits) of a canonical value; `null` when out of range. */
export function toContractDecimal(raw: string): string | null {
  const canonical = canonicalDecimalInput(raw);
  if (canonical === null) return null;
  const [integer, fraction = ''] = canonical.split('.');
  return `${integer}.${(fraction + ZERO_FRACTION).slice(0, DECIMAL_FRACTION_DIGITS)}`;
}

/** Locale separator: Albanian uses a comma, English a point. No grouping. */
export const decimalSeparator = (locale: Locale): string => (locale === 'sq' ? ',' : '.');

/**
 * Display text of a contract value: trailing fractional zeros are trimmed
 * (they carry no value), nothing is rounded. A value outside the grammar
 * returns `null` so the caller shows "unavailable" instead of a guess.
 */
export function displayDecimal(value: unknown, locale: Locale): string | null {
  if (!isContractDecimal(value)) return null;
  return text(partsOfContract(value), decimalSeparator(locale));
}

function magnitude(a: Parts, b: Parts): number {
  if (a.integer.length !== b.integer.length) return a.integer.length < b.integer.length ? -1 : 1;
  if (a.integer !== b.integer) return a.integer < b.integer ? -1 : 1;
  const width = Math.max(a.fraction.length, b.fraction.length);
  const fa = a.fraction.padEnd(width, '0');
  const fb = b.fraction.padEnd(width, '0');
  return fa === fb ? 0 : fa < fb ? -1 : 1;
}

/** Exact ordering of two contract values (-1, 0, 1); `null` if either is invalid. */
export function compareDecimal(a: unknown, b: unknown): -1 | 0 | 1 | null {
  if (!isContractDecimal(a) || !isContractDecimal(b)) return null;
  const pa = partsOfContract(a);
  const pb = partsOfContract(b);
  if (pa.negative !== pb.negative) return pa.negative ? -1 : 1;
  const m = magnitude(pa, pb);
  const signed = pa.negative ? -m : m;
  return signed < 0 ? -1 : signed > 0 ? 1 : 0;
}

/** Exact equality of a typed value and a returned contract value. */
export function sameDecimal(input: string, contract: unknown): boolean {
  const expected = toContractDecimal(input);
  return expected !== null && compareDecimal(expected, contract) === 0;
}

// ---------------------------------------------------------------- P16.08-E: stock quantities (numeric(24,6) text)

/**
 * Pharmacy quantities, conversion factors and ledger amounts are published
 * as decimal TEXT (`numeric(24,6)` in the narrative): requests use the
 * published pattern `^[0-9]{1,18}(\.[0-9]{1,6})?$`; responses are plain
 * strings whose exact form the contract does not pin, so the client accepts
 * only the same bounded grammar (an optional `-` for signed ledger amounts,
 * at most 18 integer and 6 fractional digits, no exponent, no `+`, no
 * blanks). Nothing here converts to a binary number; a JSON number, an
 * exponent or any other form fails closed.
 */
export const QUANTITY_INTEGER_DIGITS = 18;
export const QUANTITY_FRACTION_DIGITS = 6;

const QUANTITY = /^[0-9]{1,18}(?:\.[0-9]{1,6})?$/;
const SIGNED_QUANTITY = /^-?[0-9]{1,18}(?:\.[0-9]{1,6})?$/;

/** True only for a quantity text within the bounded grammar (`signed` admits a leading `-`). */
export function isQuantityDecimal(value: unknown, signed = false): value is string {
  return typeof value === 'string' && (signed ? SIGNED_QUANTITY : QUANTITY).test(value);
}

/**
 * Canonical request text of a typed quantity, or `null`: one `.` or `,`
 * separator, no sign, at most 18 integer and 6 fractional digits (the
 * published request pattern). Leading integer zeros and trailing fractional
 * zeros are removed; nothing is rounded.
 */
export function canonicalQuantityInput(raw: string): string | null {
  const m = INPUT.exec(raw.trim());
  if (!m || m[1] === '-') return null;
  const p = canonicalParts(false, m[2], m[3] ?? '');
  if (p.integer.length > QUANTITY_INTEGER_DIGITS || p.fraction.length > QUANTITY_FRACTION_DIGITS) return null;
  return text(p, '.');
}

/** Display text of a returned quantity (trailing fractional zeros trimmed, locale separator); `null` outside the grammar. */
export function displayQuantity(value: unknown, locale: Locale, signed = false): string | null {
  if (!isQuantityDecimal(value, signed)) return null;
  const negative = value.startsWith('-');
  const [integer, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  return text(canonicalParts(negative, integer, fraction), decimalSeparator(locale));
}

/** Exact equality of two quantity texts (string comparison of canonical forms; never through a binary number). */
export function sameQuantity(a: unknown, b: unknown): boolean {
  if (!isQuantityDecimal(a, true) || !isQuantityDecimal(b, true)) return false;
  const canon = (v: string) => {
    const negative = v.startsWith('-');
    const [integer, fraction = ''] = (negative ? v.slice(1) : v).split('.');
    return text(canonicalParts(negative, integer, fraction), '.');
  };
  return canon(a) === canon(b);
}
