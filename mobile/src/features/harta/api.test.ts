import {
  celesiIGjendjes,
  celesiIProblemit,
  eshteIHapur,
  katetERruges,
  kufizo,
  lexoDistancen,
  lidhjetENyjes,
  llojiISugjeruar,
  metrat,
  normalizoRrugen,
  vijatEKatit,
  type Rruga,
  type RrugaOK,
} from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

// Rruge sintetike: Kati 1 → shkallet → Kati 2 → kthim ne Kati 1 me ashensor (rast skajor).
const rruga = {
  gjendja: 'OK',
  menyra: 'MESHE',
  versioni: { id: 'v', numri: 1 },
  demo: true,
  distanca_m: '29.0',
  pikenisja: { lokacioni_id: 'a', emri: 'A', burimi: 'MANUALE' },
  destinacioni: { lokacioni_id: 'b', emri: 'B', udhezimet: null },
  segmentet: [
    { lloji: 'ECI', kati_id: 'k1', kati: 'Kati 1', distanca_m: '8', nyjet: [{ id: 'n1', x: '10.5', y: '40', lloji: 'DHOME' }, { id: 'n2', x: 2, y: 50, lloji: 'KORRIDOR' }] },
    { lloji: 'SHKALLE', distanca_m: 6, nga_kati: 'Kati 1', deri_kati: 'Kati 2', deri_ndertesa: 'A' },
    { lloji: 'ECI', kati_id: 'k2', kati: 'Kati 2', distanca_m: 5, nyjet: [{ id: 'n3', x: 2, y: 50, lloji: 'SHKALLE' }] },
    { lloji: 'ASHENSOR', distanca_m: 8, nga_kati: 'Kati 2', deri_kati: 'Kati 1', deri_ndertesa: 'A' },
    { lloji: 'ECI', kati_id: 'k1', kati: 'Kati 1', distanca_m: 2, nyjet: [{ id: 'n4', x: 1, y: 44, lloji: 'ASHENSOR' }] },
  ],
} as unknown as Rruga;

describe('M30 harta: ndihmesat', () => {
  it('normalizoRrugen i kthen numrat qe vijne si tekst', () => {
    const r = normalizoRrugen(rruga) as RrugaOK;
    expect(r.distanca_m).toBe(29);
    const s0 = r.segmentet[0];
    expect(s0.lloji === 'ECI' && s0.nyjet[0].x).toBe(10.5);
    expect(s0.distanca_m).toBe(8);
    expect(normalizoRrugen({ gjendja: 'PA_HARTE' })).toEqual({ gjendja: 'PA_HARTE' });
  });

  it('vijatEKatit dhe katetERruges ndajne rrugen sipas katit', () => {
    const r = normalizoRrugen(rruga) as RrugaOK;
    expect(vijatEKatit(r, 'k1').map((v) => v.map((p) => p.id))).toEqual([['n1', 'n2'], ['n4']]);
    expect(vijatEKatit(r, 'k3')).toEqual([]);
    expect(katetERruges(r).map((k) => k.id)).toEqual(['k1', 'k2', 'k1']);
  });

  it('metrat dhe distanca e shkruar', () => {
    expect(metrat(0.2)).toBe(1);
    expect(metrat(12.6)).toBe(13);
    expect(lexoDistancen('12,55')).toBe(12.6);
    expect(lexoDistancen(' 3 ')).toBe(3);
    expect(lexoDistancen('0')).toBeNull();
    expect(lexoDistancen('6000')).toBeNull();
    expect(lexoDistancen('abc')).toBeNull();
    expect(kufizo(120)).toBe(100);
    expect(kufizo(-3)).toBe(0);
  });

  it('llojiISugjeruar sipas nyjeve dhe kateve', () => {
    expect(llojiISugjeruar({ lloji: 'KORRIDOR', kati_id: 'a' }, { lloji: 'KORRIDOR', kati_id: 'a' })).toBe('KORRIDOR');
    expect(llojiISugjeruar({ lloji: 'DHOME', kati_id: 'a' }, { lloji: 'KORRIDOR', kati_id: 'a' })).toBe('DERE');
    expect(llojiISugjeruar({ lloji: 'ASHENSOR', kati_id: 'a' }, { lloji: 'ASHENSOR', kati_id: 'b' })).toBe('ASHENSOR');
    expect(llojiISugjeruar({ lloji: 'SHKALLE', kati_id: 'a' }, { lloji: 'SHKALLE', kati_id: 'b' })).toBe('SHKALLE');
    expect(llojiISugjeruar({ lloji: 'HYRJE', kati_id: 'a' }, { lloji: 'HYRJE', kati_id: 'b' })).toBe('KALIM_NDERTESE');
  });

  it('statusi i hapur, lidhjet e nyjes dhe tekstet', () => {
    expect(eshteIHapur('DRAFT')).toBe(true);
    expect(eshteIHapur('E_VALIDUAR')).toBe(true);
    expect(eshteIHapur('PUBLIKUAR')).toBe(false);
    expect(eshteIHapur('ARKIVUAR')).toBe(false);
    const l = [
      { nga_id: 'a', deri_id: 'b' },
      { nga_id: 'b', deri_id: 'c' },
    ];
    expect(lidhjetENyjes(l, 'b')).toHaveLength(2);
    expect(lidhjetENyjes(l, 'c')).toHaveLength(1);
    expect(celesiIProblemit('PA_HYRJE')).toBe('m30_p_no_entrance');
    expect(celesiIProblemit('I_PANJOHUR')).toBeNull();
    expect(celesiIGjendjes('KERKOHET_PIKENISJA')).toBe('m30_r_need_start');
  });
});

describe('M30 harta: rruga e pacientit', () => {
  it('normalizoRrugen pranon segmente pa koordinata', () => {
    const r = normalizoRrugen({
      ...(rruga as RrugaOK),
      segmentet: [{ lloji: 'ECI', kati: 'Kati 1', distanca_m: '4' }],
    } as unknown as Rruga) as RrugaOK;
    const s0 = r.segmentet[0];
    expect(s0.lloji === 'ECI' && s0.nyjet).toEqual([]);
    expect(vijatEKatit(r, 'k1')).toEqual([]);
  });
});
