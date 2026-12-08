/**
 * Exact decimal handling (P16.08 guide §3). Values are text from input to
 * display; nothing here may pass through binary floating point.
 */
import {
  canonicalDecimalInput,
  compareDecimal,
  decimalSeparator,
  displayDecimal,
  isContractDecimal,
  sameDecimal,
  toContractDecimal,
} from './decimal';

const PRECISE = '0.100000000000000001';
const TWENTY = '12345678901234567890';

describe('contract grammar ^-?[0-9]{1,20}\\.[0-9]{18}$', () => {
  it.each([
    '0.000000000000000000',
    '-1.500000000000000000',
    `${TWENTY}.000000000000000001`,
    '0.100000000000000001',
  ])('accepts %s', (v) => expect(isContractDecimal(v)).toBe(true));

  it.each([
    ['a JSON number', 1.5],
    ['missing fraction digits', '1.5'],
    ['19 fraction digits', '1.5000000000000000000'],
    ['21 integer digits', `1${TWENTY}.000000000000000000`],
    ['exponent', '1e3.000000000000000000'],
    ['plus sign', '+1.000000000000000000'],
    ['comma', '1,000000000000000000'],
    ['null', null],
  ])('rejects %s', (_l, v) => expect(isContractDecimal(v)).toBe(false));
});

describe('canonical input', () => {
  it.each([
    ['12', '12'],
    [' 12.50 ', '12.5'],
    ['12,50', '12.5'],
    ['0007.000', '7'],
    ['-0', '0'],
    ['-0.000', '0'],
    ['-3.25', '-3.25'],
    [PRECISE, PRECISE],
    ['0,100000000000000001', PRECISE],
    [TWENTY, TWENTY],
    [`${TWENTY}.123456789012345678`, `${TWENTY}.123456789012345678`],
  ])('%s -> %s', (raw, expected) => expect(canonicalDecimalInput(raw)).toBe(expected));

  it.each([
    ['empty', ''],
    ['grouping', '1 000'],
    ['grouping comma and point', '1,000.5'],
    ['exponent', '1e3'],
    ['plus', '+1'],
    ['leading separator', '.5'],
    ['trailing separator', '5.'],
    ['letters', 'abc'],
    ['two separators', '1.2.3'],
    ['21 integer digits', `1${TWENTY}`],
    ['19 fraction digits', '0.1000000000000000001'],
    ['Infinity', 'Infinity'],
    ['NaN', 'NaN'],
  ])('rejects %s', (_l, raw) => expect(canonicalDecimalInput(raw)).toBeNull());

  it('keeps a value beyond binary floating point exactly', () => {
    // 0.1 + 1e-18 is not representable as a double; the text must survive.
    expect(canonicalDecimalInput(PRECISE)).toBe(PRECISE);
    expect(toContractDecimal(PRECISE)).toBe(PRECISE);
    expect(toContractDecimal('99999999999999999999.999999999999999999')).toBe('99999999999999999999.999999999999999999');
  });

  it('accepts 20 integer digits and rejects 21 (the schema allows 20, not 38)', () => {
    expect(toContractDecimal(TWENTY)).toBe(`${TWENTY}.000000000000000000`);
    expect(toContractDecimal(`9${TWENTY}`)).toBeNull();
  });

  it('pads to the response form', () => {
    expect(toContractDecimal('12,5')).toBe('12.500000000000000000');
    expect(toContractDecimal('-0')).toBe('0.000000000000000000');
    expect(toContractDecimal('x')).toBeNull();
  });
});

describe('display', () => {
  it('uses the locale separator and trims non-significant zeros only', () => {
    expect(decimalSeparator('sq')).toBe(',');
    expect(decimalSeparator('en')).toBe('.');
    expect(displayDecimal('12.500000000000000000', 'sq')).toBe('12,5');
    expect(displayDecimal('12.500000000000000000', 'en')).toBe('12.5');
    expect(displayDecimal('7.000000000000000000', 'en')).toBe('7');
    expect(displayDecimal('-0.000000000000000000', 'en')).toBe('0');
    expect(displayDecimal(PRECISE, 'sq')).toBe('0,100000000000000001');
    expect(displayDecimal(`${TWENTY}.000000000000000000`, 'en')).toBe(TWENTY);
  });

  it('fails closed on anything outside the grammar', () => {
    expect(displayDecimal(12.5, 'en')).toBeNull();
    expect(displayDecimal('12.5', 'en')).toBeNull();
  });
});

describe('exact comparison', () => {
  const d = (v: string) => toContractDecimal(v) as string;

  it('orders by sign, integer length, digits and fraction', () => {
    expect(compareDecimal(d('1'), d('1.0'))).toBe(0);
    expect(compareDecimal(d('-1'), d('1'))).toBe(-1);
    expect(compareDecimal(d('1'), d('-1'))).toBe(1);
    expect(compareDecimal(d('10'), d('9'))).toBe(1);
    expect(compareDecimal(d('19'), d('21'))).toBe(-1);
    expect(compareDecimal(d('-10'), d('-9'))).toBe(-1);
    expect(compareDecimal(d('0.1'), d(PRECISE))).toBe(-1);
    expect(compareDecimal(d(PRECISE), d('0.1'))).toBe(1);
    expect(compareDecimal(d('-0'), d('0'))).toBe(0);
  });

  it('returns null for invalid operands', () => {
    expect(compareDecimal('1', d('1'))).toBeNull();
    expect(compareDecimal(d('1'), 1)).toBeNull();
  });

  it('matches a typed value against a returned value exactly', () => {
    expect(sameDecimal('0,100000000000000001', `${PRECISE}`)).toBe(true);
    expect(sameDecimal('0.1', PRECISE)).toBe(false);
    expect(sameDecimal('bad', PRECISE)).toBe(false);
  });
});
