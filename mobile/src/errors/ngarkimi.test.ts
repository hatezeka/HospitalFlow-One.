import { Platform } from 'react-native';

import { AFATI_I_RINGARKIMIT_MS, eshteGabimNgarkimi, ringarkoNjeHere } from './ngarkimi';

function ruajtjeNeMemorie() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('eshteGabimNgarkimi', () => {
  it('njeh gabimin e Expo kur mungon skedari i ekranit', () => {
    const e = new Error('Loading module /_expo/static/js/web/hyrja-abc.js failed.\n(error: ...)');
    e.name = 'AsyncRequireError';
    expect(eshteGabimNgarkimi(e)).toBe(true);
  });

  it('njeh "Failed to fetch" nga serveri i zhvillimit', () => {
    expect(eshteGabimNgarkimi(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('nuk e ngaterron me gabimet e zakonshme', () => {
    expect(eshteGabimNgarkimi(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(eshteGabimNgarkimi('Failed to fetch')).toBe(false);
  });
});

describe('ringarkoNjeHere', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });

  it('ne web ringarkon nje here, pastaj jo perseri brenda afatit', () => {
    Platform.OS = 'web';
    const ringarko = jest.fn();
    const r = ruajtjeNeMemorie();
    expect(ringarkoNjeHere(ringarko, r, 1000)).toBe(true);
    expect(ringarkoNjeHere(ringarko, r, 1000 + AFATI_I_RINGARKIMIT_MS - 1)).toBe(false);
    expect(ringarko).toHaveBeenCalledTimes(1);
    expect(ringarkoNjeHere(ringarko, r, 1000 + AFATI_I_RINGARKIMIT_MS + 1)).toBe(true);
    expect(ringarko).toHaveBeenCalledTimes(2);
  });

  it('ne telefon nuk ringarkon kurre', () => {
    Platform.OS = 'android';
    const ringarko = jest.fn();
    expect(ringarkoNjeHere(ringarko, ruajtjeNeMemorie(), 1000)).toBe(false);
    expect(ringarko).not.toHaveBeenCalled();
  });
});
