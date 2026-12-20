jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

import { filtroMjeket, fushaKaMjekNeSherbim, fushatNeListe, grupoMjeket, normalizo, type MjekuPerPacientin } from './apiMjeket';

const m = (id: string, x: Partial<MjekuPerPacientin> = {}): MjekuPerPacientin => ({
  id,
  emri: 'Emri',
  mbiemri: id,
  specialiteti: null,
  vendi: null,
  disponueshmeria: null,
  i_imi: false,
  i_fushes: false,
  ...x,
});
const EMRAT: Record<string, string> = { gastroenterologji: 'Gastroenterologji', oftalmologji: 'Oftalmologji', interne: 'Interne' };
const emri = (sp: string) => EMRAT[sp] ?? sp;

const lista = [
  m('1', { emri: 'Gazmend', mbiemri: 'Gashi', specialiteti: 'gastroenterologji', vendi: 'Kati 1 · Interne', i_imi: true, i_fushes: true }),
  m('2', { emri: 'Goneta', mbiemri: 'Hoxha', specialiteti: 'gastroenterologji', i_fushes: true, disponueshmeria: 'JO_NE_SHERBIM' }),
  m('3', { emri: 'Orgës', mbiemri: 'Çela', specialiteti: 'oftalmologji', disponueshmeria: 'JO_NE_SHERBIM' }),
  m('4', { emri: 'Pa', mbiemri: 'Specialitet' }),
];

describe('M34: lista e mjekeve per pacientin', () => {
  it('grupon: mjeku im, fusha ime, te tjeret; askush nuk del dy here', () => {
    const g = grupoMjeket(lista);
    expect(g.imi.map((x) => x.id)).toEqual(['1']);
    expect(g.fusha.map((x) => x.id)).toEqual(['2']);
    expect(g.tjere.map((x) => x.id)).toEqual(['3', '4']);
  });

  it('kerkon me emer, mbiemer, profesion ose vend, pa dalluar shkronjat dhe theksat', () => {
    const k = (q: string, f: string | null = null) => filtroMjeket(lista, q, f, emri).map((x) => x.id);
    expect(k('orges cela')).toEqual(['3']);
    expect(k('Dr. Gashi')).toEqual(['1']);
    expect(k('oftal')).toEqual(['3']);
    expect(k('kati 1')).toEqual(['1']);
    expect(k('gastro hoxha')).toEqual(['2']);
    expect(k('')).toHaveLength(4);
    expect(k('', 'gastroenterologji')).toEqual(['1', '2']);
    expect(k('cela', 'gastroenterologji')).toEqual([]);
    expect(normalizo(' Ç Ë ')).toBe('c e');
  });

  it('fusha e pacientit del e para dhe dergohet vetem kur ka mjek ne sherbim', () => {
    expect(fushatNeListe({ fusha: 'oftalmologji', mjeket: lista })).toEqual(['oftalmologji', 'gastroenterologji']);
    expect(fushatNeListe({ fusha: 'interne', mjeket: lista })).toEqual(['gastroenterologji', 'oftalmologji']);
    expect(fushaKaMjekNeSherbim({ fusha: null, mjeket: lista }, 'gastroenterologji')).toBe(true);
    expect(fushaKaMjekNeSherbim({ fusha: null, mjeket: lista }, 'oftalmologji')).toBe(false);
    expect(fushaKaMjekNeSherbim({ fusha: null, mjeket: lista }, 'interne')).toBe(false);
  });
});
