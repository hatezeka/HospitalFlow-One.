import {
  eshteAktive,
  formatoKodin,
  hapiIStatusit,
  kodiIPacientitIVlefshem,
  kodiIPlote,
  LLOJET,
  LLOJET_E_THJESHTA,
  numriIPalexuarave,
  renditKerkesat,
  type KerkesaEPacientit,
} from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

describe('formatoKodin', () => {
  it('shkronja te medha, pa simbole dhe me vize pas kater shenjave', () => {
    expect(formatoKodin('abcd')).toBe('ABCD');
    expect(formatoKodin('abcde')).toBe('ABCD-E');
    expect(formatoKodin('ab cd-ef gh')).toBe('ABCD-EFGH');
    expect(formatoKodin('ABCD-EFGH-XYZ')).toBe('ABCD-EFGH');
  });

  it('kodi eshte i plote vetem me 8 shenja', () => {
    expect(kodiIPlote('ABCD-EFG')).toBe(false);
    expect(kodiIPlote('ABCD-EFGH')).toBe(true);
  });
});

describe('statusi publik', () => {
  it('kater hapa, secili nga nje veprim i stafit; anuluar jashte shiritit', () => {
    expect(hapiIStatusit('DERGUAR')).toBe(0);
    expect(hapiIStatusit('PRANUAR')).toBe(1);
    expect(hapiIStatusit('NE_PROCES')).toBe(2);
    expect(hapiIStatusit('PERFUNDUAR')).toBe(3);
    expect(hapiIStatusit('ANULUAR')).toBe(-1);
  });

  it('aktive jane vetem ato qe s\'jane mbyllur', () => {
    expect(eshteAktive('NE_PROCES')).toBe(true);
    expect(eshteAktive('PERFUNDUAR')).toBe(false);
    expect(eshteAktive('ANULUAR')).toBe(false);
  });
});

describe('renditKerkesat', () => {
  const k = (id: string, statusi: KerkesaEPacientit['statusi'], krijuar_me: string): KerkesaEPacientit => ({
    id,
    statusi,
    krijuar_me,
    lloji: 'uje',
    shenimi: null,
    perditesuar_me: krijuar_me,
    infermierja: null,
  });

  it('aktivet lart, me te rejat para', () => {
    const r = renditKerkesat([
      k('a', 'PERFUNDUAR', '2026-12-15T10:00:00Z'),
      k('b', 'DERGUAR', '2026-12-15T08:00:00Z'),
      k('c', 'PRANUAR', '2026-12-15T09:00:00Z'),
    ]);
    expect(r.map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('kodiIPacientitIVlefshem', () => {
  it('pranon kode regjistri dhe refuzon emra me hapesira', () => {
    expect(kodiIPacientitIVlefshem('pac-014')).toBe(true);
    expect(kodiIPacientitIVlefshem('Artan Krasniqi')).toBe(false);
    expect(kodiIPacientitIVlefshem('')).toBe(false);
    expect(kodiIPacientitIVlefshem('-A')).toBe(false);
  });
});

describe('njoftimet dhe menyra e aksesueshme (M12)', () => {
  const n = (ndodhur_me: string) => ({ ndodhur_me });
  it('numeron vetem njoftimet pas shikimit te fundit', () => {
    const lista = [n('2026-12-15T10:00:00Z'), n('2026-12-15T10:05:00Z'), n('2026-12-15T10:10:00Z')];
    expect(numriIPalexuarave(lista, null)).toBe(3);
    expect(numriIPalexuarave(lista, '2026-12-15T10:05:00Z')).toBe(1);
    expect(numriIPalexuarave(lista, '2026-12-15T11:00:00Z')).toBe(0);
  });
  it('menyra e aksesueshme ka kater butona, te gjithe nga lista e plote, me thirrjen e infermieres', () => {
    expect(LLOJET_E_THJESHTA).toHaveLength(4);
    expect(LLOJET_E_THJESHTA.every((l) => (LLOJET as readonly string[]).includes(l))).toBe(true);
    expect(LLOJET_E_THJESHTA).toContain('ndihme');
  });
});
