import type { Lokacioni } from './api';
import { katiIDhomes, vendiNeSkeme } from './orientimi';

jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

const d = (id: string, x: number, y: number) => ({ id, x, y, lartesia: 30, demo: true });

describe('orientimi DEMO', () => {
  const skema = [d('101', 50, 5), d('102', 10, 5), d('103', 10, 65), d('104', 70, 65), d('105', 40, 65)];

  it('ana e korridorit dhe radha nga e majta, vetem nga pozicionet', () => {
    expect(vendiNeSkeme(skema, '101')).toEqual({ ana: 'SIPER', radha: 2, gjithsej: 2, demo: true });
    expect(vendiNeSkeme(skema, '104')).toEqual({ ana: 'POSHTE', radha: 3, gjithsej: 3, demo: true });
  });

  it('dhoma pa pozicion ne skeme: asnje vend i sajuar', () => {
    expect(vendiNeSkeme(skema, '999')).toBeNull();
  });

  it('kati gjendet permes repartit', () => {
    const l = (id: string, lloji: Lokacioni['lloji'], prind_id: string | null) =>
      ({ id, lloji, prind_id, kodi: id, emri: id, udhezimet: null, aksesueshem: true, aktiv: true, kodi_publik: null }) as unknown as Lokacioni;
    const lista = [l('S', 'SPITALI', null), l('N', 'NDERTESA', 'S'), l('K1', 'KATI', 'N'), l('R', 'REPARTI', 'K1'), l('D', 'DHOMA', 'R')];
    expect(katiIDhomes(lista, lista[4])).toBe('K1');
  });
});
