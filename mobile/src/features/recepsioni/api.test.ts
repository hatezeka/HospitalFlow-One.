import {
  dataLokale,
  ditaEJaves,
  euro,
  grafikuIDites,
  inicialet,
  kolonaEVizites,
  lexoDaten,
  lexoShumen,
  mbetja,
  minutaPritje,
  mjeketEHistorikut,
  ndajSipasKolonave,
  oraLokale,
  shtoDite,
  veprimiKryesor,
  type Vizita,
} from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const v = (x: Partial<Vizita>): Vizita => ({
  id: '1', statusi: 'E_CAKTUAR', pa_termin: false, fillon_me: '2026-12-20T08:00:00Z', mbaron_me: '2026-12-20T08:30:00Z',
  radha_nr: null, mberriti_me: null, nisi_me: null, perfundoi_me: null, arsyeja: null, klienti_id: 'k', klienti: 'A B',
  telefoni: '044', mjeku_id: 'm', mjeku: 'Dr. X Y', sherbimi_id: 's', sherbimi: 'Kontroll', cmimi: 20, paguar: 0, ...x,
});

describe('recepsioni: paneli i dites', () => {
  it('vizita e perfunduar shkon te pagesa vetem kur ka mbetje', () => {
    expect(kolonaEVizites(v({ statusi: 'PERFUNDUAR', paguar: 5 }))).toBe('pagesa');
    expect(kolonaEVizites(v({ statusi: 'PERFUNDUAR', paguar: 20 }))).toBe('mbyllur');
    expect(kolonaEVizites(v({ statusi: 'PERFUNDUAR', cmimi: 0 }))).toBe('mbyllur');
    expect(kolonaEVizites(v({ statusi: 'ANULUAR' }))).toBe('mbyllur');
  });

  it('pritorja renditet sipas numrit te radhes', () => {
    const k = ndajSipasKolonave([v({ id: 'b', statusi: 'NE_PRITJE', radha_nr: 3 }), v({ id: 'a', statusi: 'NE_PRITJE', radha_nr: 1 })]);
    expect(k.pritore.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('nje veprim kryesor per cdo gjendje; mberritja vetem ne diten e terminit', () => {
    expect(veprimiKryesor(v({}), '2026-12-20')).toBe('MBERRITI');
    expect(veprimiKryesor(v({}), '2026-12-19')).toBeNull();
    expect(veprimiKryesor(v({ statusi: 'NE_PRITJE' }), '2026-12-20')).toBe('FILLO');
    expect(veprimiKryesor(v({ statusi: 'NE_VIZITE' }), '2026-12-20')).toBe('PERFUNDO');
    expect(veprimiKryesor(v({ statusi: 'PERFUNDUAR' }), '2026-12-20')).toBe('PAGUAJ');
    expect(veprimiKryesor(v({ statusi: 'PERFUNDUAR', paguar: 20 }), '2026-12-20')).toBeNull();
  });
});

describe('recepsioni: shumat dhe datat', () => {
  it('mbetja pa gabime te presjes dhjetore', () => {
    expect(mbetja({ cmimi: 0.3, paguar: 0.1 })).toBe(0.2);
    expect(mbetja({ cmimi: 10, paguar: 12 })).toBe(0);
  });

  it('shuma lexohet me presje ose pike, jo me me shume se dy shifra', () => {
    expect(lexoShumen('12,5')).toBe(12.5);
    expect(lexoShumen(' 30.00 ')).toBe(30);
    expect(lexoShumen('12,555')).toBeNull();
    expect(lexoShumen('-5')).toBeNull();
    expect(lexoShumen('')).toBeNull();
    expect(euro(12.5)).toBe('12,50 €');
  });

  it('datelindja: formati i zakonshem dhe data qe nuk ekziston', () => {
    expect(lexoDaten('5.4.1990')).toBe('1990-04-05');
    expect(lexoDaten('1990-04-05')).toBe('1990-04-05');
    expect(lexoDaten('31.02.2000')).toBeNull();
    expect(lexoDaten('dje')).toBeNull();
  });

  it('dita dhe ora ndjekin zonen e klinikes, jo pajisjen', () => {
    expect(dataLokale('2026-12-20T23:30:00Z')).toBe('2026-12-21');
    expect(oraLokale('2026-12-20T08:00:00Z')).toBe('09:00');
    expect(oraLokale('2026-07-01T08:00:00Z')).toBe('10:00');
    expect(shtoDite('2026-12-31', 1)).toBe('2027-01-01');
    expect(ditaEJaves('2026-12-20')).toBe(0);
  });

  it('pritja dhe inicialet', () => {
    expect(minutaPritje('2026-12-20T08:00:00Z', Date.parse('2026-12-20T08:12:59Z'))).toBe(12);
    expect(minutaPritje(null, 0)).toBe(0);
    expect(inicialet('Dr. Besnik Krasniqi')).toBe('BK');
  });
});

describe('M34: grafiket e dites', () => {
  // 2026-12-20 ne Prishtine eshte UTC+1.
  const mjeket = [
    { id: 'm1', emri: 'Dr. A', specialiteti: null, disponueshmeria: null, fillon: '08:00:00', mbaron: '16:00:00' },
    { id: 'm2', emri: 'Dr. B', specialiteti: null, disponueshmeria: null, fillon: '08:00:00', mbaron: '16:00:00' },
    { id: 'm3', emri: 'Dr. C', specialiteti: null, disponueshmeria: null, fillon: null, mbaron: null },
  ];
  const vizitat = [
    v({ id: '1', klienti_id: 'k1', mjeku_id: 'm1', mjeku: 'Dr. A', statusi: 'PERFUNDUAR', fillon_me: '2026-12-20T08:00:00Z', mberriti_me: '2026-12-20T07:50:00Z' }),
    // I njejti pacient, vizite e dyte me termin: personi numrohet nje here per dite.
    v({ id: '2', klienti_id: 'k1', mjeku_id: 'm1', mjeku: 'Dr. A', fillon_me: '2026-12-20T13:00:00Z' }),
    v({ id: '3', klienti_id: 'k2', mjeku_id: 'm1', mjeku: 'Dr. A', fillon_me: '2026-12-20T17:00:00Z' }),
    v({ id: '4', klienti_id: 'k3', mjeku_id: 'm1', mjeku: 'Dr. A', statusi: 'NUK_ERDHI' }),
    v({ id: '5', klienti_id: 'k4', mjeku_id: 'm1', mjeku: 'Dr. A', statusi: 'ANULUAR', mberriti_me: '2026-12-20T08:00:00Z' }),
  ];
  const g = grafikuIDites({ vizitat, mjeket });

  it('numeron personat, jo vizitat; te anuluarat jashte', () => {
    // k1 erdhi dhe ka edhe nje termin: del te dy numrat, por nje here te gjithsej.
    expect([g.gjithsej, g.erdhen, g.meTermin, g.nukErdhen]).toEqual([2, 1, 2, 1]);
  });

  it('ora eshte e mberritjes ose e terminit, ne kohen e klinikes, pa boshlleqe', () => {
    expect(g.oret.map((o) => o.ora)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(g.oret.filter((o) => o.erdhen + o.priten > 0)).toEqual([
      { ora: 8, erdhen: 1, priten: 0 },
      { ora: 14, erdhen: 0, priten: 1 },
      { ora: 18, erdhen: 0, priten: 1 },
    ]);
  });

  it('sipas mjekut: ai qe punon pa paciente del me 0, ai qe nuk punon nuk del', () => {
    expect(g.mjeket).toEqual([
      { id: 'm1', emri: 'Dr. A', erdhen: 1, priten: 1 },
      { id: 'm2', emri: 'Dr. B', erdhen: 0, priten: 0 },
    ]);
  });

  it('dita bosh mban oret e punes', () => {
    const b = grafikuIDites({ vizitat: [], mjeket: [] });
    expect(b.oret).toHaveLength(9);
    expect(b.mjeket).toEqual([]);
  });

  it('historiku: mjeket me numrin e vizitave', () => {
    expect(mjeketEHistorikut([...vizitat, v({ mjeku_id: 'm2', mjeku: 'Dr. B' })])).toEqual([
      { id: 'm1', emri: 'Dr. A', n: 5 },
      { id: 'm2', emri: 'Dr. B', n: 1 },
    ]);
  });
});
