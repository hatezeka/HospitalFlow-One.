import { duhetKycur, PRITJA_NE_SFOND_MS } from './kycja-zgjedhja';
import { eshteNeLinje } from './lidhja';

jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => undefined } }));

describe('lidhja (MF-06)', () => {
  it('pa lidhje vetem kur rrjeti ose interneti mungojne me siguri', () => {
    expect(eshteNeLinje({ isConnected: true, isInternetReachable: true }, false)).toBe(true);
    expect(eshteNeLinje({ isConnected: true, isInternetReachable: null }, false)).toBe(true);
    expect(eshteNeLinje({ isConnected: false, isInternetReachable: null }, false)).toBe(false);
    expect(eshteNeLinje({ isConnected: true, isInternetReachable: false }, false)).toBe(false);
    // Web: kontrolli HEAD i deshtuar nuk e bllokon aplikacionin.
    expect(eshteNeLinje({ isConnected: true, isInternetReachable: false }, true)).toBe(true);
    expect(eshteNeLinje({ isConnected: false, isInternetReachable: null }, true)).toBe(false);
  });
});

describe('kycja biometrike (MF-08)', () => {
  it('kycet vetem kur eshte ndezur dhe aplikacioni qendroi ne sfond mjaftueshem', () => {
    expect(duhetKycur(true, 1000, 1000 + PRITJA_NE_SFOND_MS)).toBe(true);
    expect(duhetKycur(true, 1000, 1000 + PRITJA_NE_SFOND_MS - 1)).toBe(false);
    expect(duhetKycur(false, 1000, 1000 + PRITJA_NE_SFOND_MS * 10)).toBe(false);
    expect(duhetKycur(true, null, 99999999)).toBe(false);
  });
});
