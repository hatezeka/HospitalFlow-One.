import { disponueshmeriaAktuale, eshteVonuar, fillimiINderrimit, renditRadhen, validoMatjen, teEkipitTeParat, type HyrjaEMatjes } from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const TANI = new Date('2026-12-15T12:00:00Z').getTime();

describe('renditRadhen', () => {
  const d = (id: string, prioriteti: 'ulet' | 'normal' | 'larte', afati: string | null, krijuar_me = '2026-12-15T08:00:00Z') => ({
    id,
    prioriteti,
    afati,
    krijuar_me,
    statusi: 'KRIJUAR' as const,
  });

  it('te vonuarat lart, pastaj prioriteti, afati dhe koha e krijimit', () => {
    const r = renditRadhen(
      [
        d('normal-pa-afat', 'normal', null),
        d('larte-pas', 'larte', '2026-12-15T15:00:00Z'),
        d('normal-vonuar', 'normal', '2026-12-15T11:00:00Z'),
        d('normal-afat', 'normal', '2026-12-15T13:00:00Z'),
        d('larte-pa-afat', 'larte', null),
      ],
      TANI
    );
    expect(r.map((x) => x.id)).toEqual(['normal-vonuar', 'larte-pas', 'larte-pa-afat', 'normal-afat', 'normal-pa-afat']);
  });

  it('nje detyre e mbyllur nuk eshte me vonese', () => {
    expect(eshteVonuar({ afati: '2026-12-15T11:00:00Z', statusi: 'KRYER' }, TANI)).toBe(false);
    expect(eshteVonuar({ afati: '2026-12-15T11:00:00Z', statusi: 'PRANUAR' }, TANI)).toBe(true);
  });
});

describe('validoMatjen', () => {
  const bosh: HyrjaEMatjes = { ta_sistolike: '', ta_diastolike: '', pulsi: '', temperatura: '', spo2: '', frymemarrja: '', shenimi: '' };

  it('kerkon te pakten nje matje', () => {
    expect(validoMatjen(bosh)).toEqual({ ok: false, gabimi: { lloji: 'err_one' } });
  });

  it('tensioni kerkon te dyja vlerat', () => {
    expect(validoMatjen({ ...bosh, ta_sistolike: '120' })).toEqual({ ok: false, gabimi: { lloji: 'err_bp' } });
  });

  it('pranon presjen dhjetore vetem per temperaturen', () => {
    const r = validoMatjen({ ...bosh, temperatura: '36,64', pulsi: '72' });
    expect(r).toEqual({
      ok: true,
      vlerat: { ta_sistolike: null, ta_diastolike: null, pulsi: 72, temperatura: 36.6, spo2: null, frymemarrja: null, shenimi: null },
    });
    expect(validoMatjen({ ...bosh, pulsi: '72.5' })).toEqual({ ok: false, gabimi: { lloji: 'err_number', fusha: 'pulsi' } });
    expect(validoMatjen({ ...bosh, spo2: 'abc' })).toEqual({ ok: false, gabimi: { lloji: 'err_number', fusha: 'spo2' } });
  });

  it('nuk i vlereson vlerat klinikisht (kufijte i kontrollon serveri)', () => {
    expect(validoMatjen({ ...bosh, pulsi: '180' }).ok).toBe(true);
  });
});

describe('fillimiINderrimit', () => {
  const ne = (ora: number, min = 0) => new Date(2026, 11, 15, ora, min);
  it('07:00, 15:00 dhe 23:00', () => {
    expect(fillimiINderrimit(ne(9, 30)).getHours()).toBe(7);
    expect(fillimiINderrimit(ne(15)).getHours()).toBe(15);
    expect(fillimiINderrimit(ne(23, 45)).getHours()).toBe(23);
  });
  it('pas mesnate i perket nderrimit te nates se djeshme', () => {
    const f = fillimiINderrimit(ne(2));
    expect(f.getDate()).toBe(14);
    expect(f.getHours()).toBe(23);
  });
});

describe('disponueshmeriaAktuale', () => {
  it('statusi me i vjeter se 12 ore nuk shfaqet', () => {
    expect(disponueshmeriaAktuale('I_LIRE', '2026-12-15T10:00:00Z', TANI)).toBe('I_LIRE');
    expect(disponueshmeriaAktuale('I_LIRE', '2026-12-14T20:00:00Z', TANI)).toBeNull();
    expect(disponueshmeriaAktuale(null, null, TANI)).toBeNull();
  });
});

describe('teEkipitTeParat (Smart Routing)', () => {
  const k = (id: string, h: string | null) => ({ id, hospitalizimi_id: h });
  it('kerkesat e pacienteve te ekipit dalin te parat, renditja brenda grupit ruhet', () => {
    const lista = [k('a', 'h9'), k('b', 'h1'), k('c', null), k('d', 'h2'), k('e', 'h1')];
    expect(teEkipitTeParat(lista, new Set(['h1', 'h2'])).map((x) => x.id)).toEqual(['b', 'd', 'e', 'a', 'c']);
  });
  it('pa ekip lista mbetet e njejte dhe asnje kerkese nuk humbet', () => {
    const lista = [k('a', 'h9'), k('b', null)];
    expect(teEkipitTeParat(lista, new Set()).map((x) => x.id)).toEqual(['a', 'b']);
  });
});
