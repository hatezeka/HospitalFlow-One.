import {
  cfareKerkonVemendje,
  filtroRadhen,
  kufijteEDites,
  numeroKategorite,
  type ElementIRadhes,
  type KategoriaERadhes,
  type KreuIMjekut,
} from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const kreu = (ndryshime: Partial<KreuIMjekut> = {}): KreuIMjekut => ({
  eskalimet: { te_reja: 0, urgjente: 0, ne_rishikim: 0, me_e_vjetra_me: null },
  detyrat: { pa_pranuar: 0, ne_pune: 0, me_vonese: 0, nuk_u_kryen_24h: 0 },
  kontrollet_me_vonese: 0,
  raportet_draft: 0,
  terminet: { sot: 0, ne_pritje: 0, tjetri: null },
  pacientet: 0,
  profili: { specialiteti: null, reparti: null, disponueshmeria: null, disponueshmeria_me: null },
  perditesuar_me: '2026-12-17T08:00:00Z',
  ...ndryshime,
});

const element = (id: string, kategoria: KategoriaERadhes): ElementIRadhes => ({
  lloji: 'KERKESE',
  id,
  kategoria,
  renditja: 0,
  me_vonese: false,
  hospitalizimi_id: null,
  dhoma: '101',
  shtrati: null,
  etiketa: null,
  tipi: 'asistence',
  pershkrimi: 'Test',
  prioriteti: 'normal',
  statusi: 'PENDING',
  afati: null,
  krijuar_me: '2026-12-17T08:00:00Z',
  nga_mjeku: false,
});

describe('cfareKerkonVemendje', () => {
  it('kthen liste bosh kur nuk ka asgje', () => {
    expect(cfareKerkonVemendje(kreu())).toEqual([]);
  });

  it('urgjentet dalin te parat dhe nuk numerohen dy here te "te rejat"', () => {
    const v = cfareKerkonVemendje(
      kreu({
        eskalimet: { te_reja: 3, urgjente: 1, ne_rishikim: 2, me_e_vjetra_me: null },
        raportet_draft: 1,
        detyrat: { pa_pranuar: 4, ne_pune: 0, me_vonese: 2, nuk_u_kryen_24h: 0 },
        kontrollet_me_vonese: 1,
      })
    );
    expect(v.map((x) => [x.celesi, x.n])).toEqual([
      ['eskalimet_urgjente', 1],
      ['detyrat_me_vonese', 2],
      ['kontrollet_me_vonese', 1],
      ['eskalimet_te_reja', 2],
      ['raportet_draft', 1],
      ['eskalimet_ne_rishikim', 2],
      ['detyrat_pa_pranuar', 4],
    ]);
    expect(v[0].niveli).toBe('rrezik');
  });

  it('nuk kthen numer negativ kur urgjentet jane me shume se te rejat', () => {
    const v = cfareKerkonVemendje(kreu({ eskalimet: { te_reja: 1, urgjente: 2, ne_rishikim: 0, me_e_vjetra_me: null } }));
    expect(v.find((x) => x.celesi === 'eskalimet_te_reja')).toBeUndefined();
  });
});

describe('radha e unifikuar', () => {
  const radha = [
    element('a', 'URGJENTE'),
    element('b', 'RUTINE'),
    element('c', 'RUTINE'),
    element('d', 'PERFUNDUAR'),
  ];

  it('numeron cdo kategori, edhe ato me zero', () => {
    const n = numeroKategorite(radha);
    expect(n.URGJENTE).toBe(1);
    expect(n.RUTINE).toBe(2);
    expect(n.PERFUNDUAR).toBe(1);
    expect(n.TE_MJEKU).toBe(0);
  });

  it('"AKTIVE" heq te perfunduarat dhe ruan renditjen e serverit', () => {
    expect(filtroRadhen(radha, 'AKTIVE').map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(filtroRadhen(radha, 'PERFUNDUAR').map((e) => e.id)).toEqual(['d']);
    expect(filtroRadhen(radha, 'TE_MJEKU')).toEqual([]);
  });
});

describe('kufijteEDites', () => {
  it('kthen nje dite te plote lokale', () => {
    const { nga, deri } = kufijteEDites(new Date(2026, 11, 17, 15, 30));
    expect(new Date(deri).getTime() - new Date(nga).getTime()).toBe(24 * 3600 * 1000);
    expect(new Date(nga).getHours()).toBe(0);
  });
});
