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

describe('radha me dimensione (M25)', () => {
  const urgjentePretKonfirmim: ElementIRadhes = {
    ...element('u', 'URGJENTE'),
    statusi: 'DOCTOR_RESPONDED',
    gjendja: 'PRET_KONFIRMIM',
    urgjent: true,
    prioritet_i_larte: true,
  };
  const eLarteNeProgres: ElementIRadhes = {
    ...element('l', 'NE_PROGRES'),
    statusi: 'IN_PROGRESS',
    gjendja: 'NE_PROGRES',
    urgjent: false,
    prioritet_i_larte: true,
  };
  const rutine: ElementIRadhes = { ...element('r', 'RUTINE'), gjendja: 'NE_PRITJE', urgjent: false, prioritet_i_larte: false };
  const kryer: ElementIRadhes = { ...element('k', 'PERFUNDUAR'), gjendja: 'PERFUNDUAR', urgjent: true, prioritet_i_larte: false };
  const radha = [urgjentePretKonfirmim, eLarteNeProgres, rutine, kryer];

  it('urgjentja me pergjigje nga mjeku del edhe te "Urgjente", edhe te "Pret konfirmim"', () => {
    expect(filtroRadhen(radha, 'URGJENTE').map((e) => e.id)).toEqual(['u']);
    expect(filtroRadhen(radha, 'PRET_KONFIRMIM').map((e) => e.id)).toEqual(['u']);
  });

  it('prioriteti i larte nuk e fsheh punen ne progres', () => {
    expect(filtroRadhen(radha, 'PRIORITET_I_LARTE').map((e) => e.id)).toEqual(['u', 'l']);
    expect(filtroRadhen(radha, 'NE_PROGRES').map((e) => e.id)).toEqual(['l']);
    expect(filtroRadhen(radha, 'RUTINE').map((e) => e.id)).toEqual(['r']);
  });

  it('e perfunduara nuk numerohet si urgjente; numrat ndjekin filtrat', () => {
    const n = numeroKategorite(radha);
    expect(n.URGJENTE).toBe(1);
    expect(n.PRET_KONFIRMIM).toBe(1);
    expect(n.PRIORITET_I_LARTE).toBe(2);
    expect(n.PERFUNDUAR).toBe(1);
  });

  it('cdo element aktiv del te te pakten nje filter kategorie', () => {
    for (const e of radha.filter((x) => x.gjendja !== 'PERFUNDUAR')) {
      const filtrat = (['URGJENTE', 'PRET_KONFIRMIM', 'PRIORITET_I_LARTE', 'NE_PROGRES', 'TE_MJEKU', 'RUTINE'] as const).filter((f) =>
        filtroRadhen([e], f).length
      );
      expect(filtrat.length).toBeGreaterThan(0);
    }
  });
});

describe('kufijteEDites', () => {
  it('kthen nje dite te plote lokale', () => {
    const { nga, deri } = kufijteEDites(new Date(2026, 11, 17, 15, 30));
    expect(new Date(deri).getTime() - new Date(nga).getTime()).toBe(24 * 3600 * 1000);
    expect(new Date(nga).getHours()).toBe(0);
  });
});

describe('M34: kerkesat e drejtuara te koleget', () => {
  const baze: ElementIRadhes = { ...element('a', 'RUTINE'), gjendja: 'NE_PRITJE', urgjent: false, prioritet_i_larte: false };
  const imja = { ...baze, id: 'imja', per_mua: true, per_kolege: false };
  const kolegu = { ...baze, id: 'kolegu', per_kolege: true };
  const urgjente = { ...element('u', 'URGJENTE'), gjendja: 'NE_PRITJE' as const, urgjent: true, per_kolege: true };

  it('dalin vetem te filtri "Për kolegët" dhe nuk numerohen te kategorite', () => {
    expect(filtroRadhen([imja, kolegu], 'AKTIVE').map((e) => e.id)).toEqual(['imja']);
    expect(filtroRadhen([imja, kolegu], 'KOLEGET').map((e) => e.id)).toEqual(['kolegu']);
    expect(numeroKategorite([imja, kolegu]).RUTINE).toBe(1);
  });

  it('ndihma urgjente nuk fshihet kurre', () => {
    expect(filtroRadhen([urgjente], 'AKTIVE')).toHaveLength(1);
    expect(filtroRadhen([urgjente], 'KOLEGET')).toHaveLength(0);
  });
});
