import { numeroStatuset, renditDhomat, type DhomaMeStatus } from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const d = (kodi: string, statusi: DhomaMeStatus['statusi'], tjera: Partial<DhomaMeStatus> = {}) =>
  ({ kodi, statusi, prioriteti: null, kerkuar_me: null, reparti: 'Interno', ...tjera }) as const;

describe('statusi i dhomave (M16)', () => {
  it('numeron dhomat sipas statusit', () => {
    expect(numeroStatuset([d('1', 'E_ZENE'), d('2', 'E_ZENE'), d('3', 'PER_PASTRIM')])).toEqual({
      E_ZENE: 2,
      PER_PASTRIM: 1,
      NE_PASTRIM: 0,
      PER_INSPEKTIM: 0,
      ME_PENGESE: 0,
      E_GATSHME: 0,
    });
  });

  it('ato qe presin pastrim dalin te parat; urgjentet, pastaj me te vjetrat', () => {
    const lista = renditDhomat([
      d('110', 'E_GATSHME'),
      d('102', 'E_ZENE'),
      d('105', 'NE_PASTRIM'),
      d('107', 'PER_PASTRIM', { kerkuar_me: '2026-12-16T09:00:00Z' }),
      d('104', 'PER_PASTRIM', { kerkuar_me: '2026-12-16T08:00:00Z' }),
      d('108', 'PER_PASTRIM', { kerkuar_me: '2026-12-16T10:00:00Z', prioriteti: 'larte' }),
    ]);
    expect(lista.map((x) => x.kodi)).toEqual(['108', '104', '107', '105', '102', '110']);
  });

  it('brenda te njejtit status: kodi me renditje numerike', () => {
    expect(renditDhomat([d('110', 'E_GATSHME'), d('9', 'E_GATSHME'), d('101', 'E_GATSHME')]).map((x) => x.kodi)).toEqual([
      '9',
      '101',
      '110',
    ]);
  });
});

describe('dhomat e repartit (M17)', () => {
  it('vetem dhomat me repartin si prind', () => {
    const { dhomatERepartit } = jest.requireActual('./api') as typeof import('./api');
    const lok = [
      { id: 'd1', prind_id: 'rA' },
      { id: 'd2', prind_id: 'rB' },
      { id: 'd3', prind_id: 'rA' },
    ];
    expect(dhomatERepartit([{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }, { id: 'd4' }], lok, 'rA').map((d) => d.id)).toEqual(['d1', 'd3']);
  });
});

describe('M18: inspektimi', () => {
  const { eshtePastrimIHapur, numeroStatuset, renditDhomat } = jest.requireActual('./api') as typeof import('./api');
  it('vetem pastrimi i hapur ka veprime te pastruesit', () => {
    expect(eshtePastrimIHapur({ statusi: 'PER_PASTRIM', pastrimi_id: 'a' })).toBe(true);
    expect(eshtePastrimIHapur({ statusi: 'NE_PASTRIM', pastrimi_id: 'a' })).toBe(true);
    expect(eshtePastrimIHapur({ statusi: 'PER_INSPEKTIM', pastrimi_id: 'a' })).toBe(false);
    expect(eshtePastrimIHapur({ statusi: 'PER_PASTRIM', pastrimi_id: null })).toBe(false);
  });
  it('per inspektim numerohet dhe renditet pas pastrimeve, para te zenave', () => {
    const d = (kodi: string, statusi: 'E_ZENE' | 'PER_INSPEKTIM' | 'NE_PASTRIM') => ({ kodi, statusi, prioriteti: null, kerkuar_me: null, reparti: null });
    expect(numeroStatuset([d('1', 'PER_INSPEKTIM')]).PER_INSPEKTIM).toBe(1);
    expect(renditDhomat([d('1', 'E_ZENE'), d('2', 'PER_INSPEKTIM'), d('3', 'NE_PASTRIM')]).map((x) => x.kodi)).toEqual(['3', '2', '1']);
  });
});

describe('M21 kufizoPozicionin', () => {
  it('e mban dhomen brenda katit', () => {
    const { kufizoPozicionin } = jest.requireActual('./api') as typeof import('./api');
    expect(kufizoPozicionin({ x: 95, y: -3, gjeresia: 10, lartesia: 34 })).toEqual({ x: 90, y: 0, gjeresia: 10, lartesia: 34 });
    expect(kufizoPozicionin({ x: 0, y: 0, gjeresia: 0, lartesia: 150 })).toEqual({ x: 0, y: 0, gjeresia: 1, lartesia: 100 });
  });
});
