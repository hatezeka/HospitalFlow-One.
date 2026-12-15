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
