import {
  afatiPerTerminin,
  gjejDhomen,
  repartiI,
  rrugaNgaLista,
  eshteUuid,
  femijet,
  hapatEUdhezimit,
  kodiIVendit,
  lexoLinkunEFteses,
  linkuIFteses,
  linkuIVendit,
  pasardhesit,
  rrugaPaShkalle,
  statusiEfektiv,
  statusiIShoqerimit,
  type Lokacioni,
} from './api';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const ID = '3f2b8c1e-9d4a-4c6b-8e2f-1a7d5b9c0e34';

describe('link-u i ftesës', () => {
  it('mbart vetem id-ne opake, pa emer, dhome apo qellim', () => {
    const url = linkuIFteses(ID);
    expect(url).toBe(`hospitalflow://ftesa/${ID}`);
    expect(url).toMatch(/^hospitalflow:\/\/ftesa\/[0-9a-f-]{36}$/);
  });

  it('lexon vetem uuid te vlefshme', () => {
    expect(lexoLinkunEFteses(`hospitalflow://ftesa/${ID}`)).toBe(ID);
    expect(lexoLinkunEFteses(`hospitalflow://ftesa/${ID.toUpperCase()}/`)).toBe(ID);
    expect(lexoLinkunEFteses(`/ftesa/${ID}?x=1`)).toBe(ID);
    expect(lexoLinkunEFteses('hospitalflow://ftesa/dhoma-305')).toBeNull();
    expect(lexoLinkunEFteses(`hospitalflow://ftesa/${ID}/../admin`)).toBeNull();
    expect(lexoLinkunEFteses(`https://example.com/ftesa/${ID}`)).toBeNull();
    expect(eshteUuid(undefined)).toBe(false);
  });
});

describe('statusi efektiv dhe shoqerimi', () => {
  const tani = new Date('2026-12-15T12:00:00Z').getTime();
  it('ftesa e hapur pertej afatit shihet si e skaduar; e mbyllura mbetet si eshte', () => {
    expect(statusiEfektiv({ statusi: 'PARE', skadon_me: '2026-12-15T11:59:00Z' }, tani)).toBe('SKADUAR');
    expect(statusiEfektiv({ statusi: 'KONFIRMUAR', skadon_me: '2026-12-15T13:00:00Z' }, tani)).toBe('KONFIRMUAR');
    expect(statusiEfektiv({ statusi: 'ARRITUR', skadon_me: '2026-12-15T11:00:00Z' }, tani)).toBe('ARRITUR');
  });
  it('statusi i shoqerimit ne fjalet e pacientit', () => {
    expect(statusiIShoqerimit(null)).toBeNull();
    expect(statusiIShoqerimit('PENDING')).toBe('DERGUAR');
    expect(statusiIShoqerimit('ACCEPTED')).toBe('PRANUAR');
    expect(statusiIShoqerimit('ESCALATED')).toBe('NE_PROCES');
    expect(statusiIShoqerimit('COMPLETED')).toBe('PERFUNDUAR');
  });
});

describe('rruga dhe hierarkia', () => {
  const h = (lloji: 'SPITALI' | 'KATI' | 'DHOMA', aksesueshem = true) => ({ lloji, emri: lloji, udhezimet: null, aksesueshem });
  it('pa shkalle vetem kur cdo nivel eshte i aksesueshem; spitali nuk eshte hap', () => {
    expect(rrugaPaShkalle([h('SPITALI'), h('KATI'), h('DHOMA')])).toBe(true);
    expect(rrugaPaShkalle([h('SPITALI'), h('KATI', false), h('DHOMA')])).toBe(false);
    expect(rrugaPaShkalle([])).toBe(false);
    expect(hapatEUdhezimit([h('SPITALI'), h('KATI'), h('DHOMA')]).map((x) => x.lloji)).toEqual(['KATI', 'DHOMA']);
  });
  it('femijet aktive te renditur sipas numrit', () => {
    const l = (id: string, kodi: string, aktiv = true): Lokacioni => ({
      id, lloji: 'DHOMA', prind_id: 'r', kodi, emri: kodi, udhezimet: null, aksesueshem: true, aktiv,
    });
    const lista = [l('a', '110'), l('b', '102'), l('c', '9'), l('d', '105', false)];
    expect(femijet(lista, 'r').map((x) => x.kodi)).toEqual(['9', '102', '110']);
  });
});

describe('QR e vendit (N2)', () => {
  it('QR-ja mbart vetem kodin e rastesishem', () => {
    expect(linkuIVendit('LK-3F2B8C1E')).toBe('hospitalflow://vend/LK-3F2B8C1E');
  });
  it('pranon link-un, kodin e shtypur me germa te vogla dhe hapesira', () => {
    expect(kodiIVendit('hospitalflow://vend/LK-3F2B8C1E')).toBe('LK-3F2B8C1E');
    expect(kodiIVendit('/vend/lk-3f2b8c1e?x=1')).toBe('LK-3F2B8C1E');
    expect(kodiIVendit('  lk-3f2b8c1e ')).toBe('LK-3F2B8C1E');
  });
  it('refuzon cdo gje tjeter', () => {
    expect(kodiIVendit('https://example.com/vend/LK-3F2B8C1E')).toBeNull();
    expect(kodiIVendit('hospitalflow://vend/Dhoma-102')).toBeNull();
    expect(kodiIVendit('LK-3F2B8C1')).toBeNull();
    expect(kodiIVendit('LK-3F2B8C1EZ')).toBeNull();
    expect(kodiIVendit('hospitalflow://ftesa/3f2b8c1e-9d4a-4c6b-8e2f-1a7d5b9c0e34')).toBeNull();
    expect(kodiIVendit(undefined)).toBeNull();
  });
});

describe('etiketat QR', () => {
  const l = (id: string, lloji: Lokacioni['lloji'], prind: string | null, kodi: string, aktiv = true): Lokacioni => ({
    id, lloji, prind_id: prind, kodi, emri: kodi, udhezimet: null, aksesueshem: true, aktiv, kodi_publik: 'LK-' + id.padStart(8, '0'),
  });
  const lista = [
    l('s', 'SPITALI', null, 'DEMO'),
    l('k1', 'KATI', 's', '1'),
    l('r', 'REPARTI', 'k1', 'INT'),
    l('d2', 'DHOMA', 'r', '102'),
    l('d1', 'DHOMA', 'r', '101'),
    l('dx', 'DHOMA', 'r', '103', false),
  ];
  it('vendi dhe gjithe vendet aktive brenda tij, sipas pemes; spitali pa etikete', () => {
    expect(pasardhesit(lista, 'r').map((x) => x.id)).toEqual(['r', 'd1', 'd2']);
    expect(pasardhesit(lista, 's').map((x) => x.id)).toEqual(['k1', 'r', 'd1', 'd2']);
    expect(pasardhesit(lista, 'dx')).toEqual([]);
  });
});

describe('dhoma, reparti dhe rruga nga struktura', () => {
  const l = (id: string, lloji: Lokacioni['lloji'], prind: string | null, kodi: string, aktiv = true): Lokacioni => ({
    id, lloji, prind_id: prind, kodi, emri: lloji + ' ' + kodi, udhezimet: null, aksesueshem: true, aktiv,
  });
  const lista = [
    l('s', 'SPITALI', null, 'DEMO'),
    l('a', 'NDERTESA', 's', 'A'),
    l('k1', 'KATI', 'a', '1'),
    l('int', 'REPARTI', 'k1', 'INT'),
    l('kar', 'REPARTI', 'k1', 'KAR'),
    l('d102', 'DHOMA', 'int', '102'),
    l('d7a', 'DHOMA', 'int', '7'),
    l('d7b', 'DHOMA', 'kar', '7'),
    l('dx', 'DHOMA', 'kar', '199', false),
  ];
  it('dhoma gjendet vetem kur kodi eshte unik dhe aktiv (si ne server)', () => {
    expect(gjejDhomen(lista, ' 102 ')?.id).toBe('d102');
    expect(gjejDhomen(lista, '7')).toBeNull();
    expect(gjejDhomen(lista, '199')).toBeNull();
    expect(gjejDhomen(lista, '')).toBeNull();
    expect(gjejDhomen(lista, 'Salla 5')).toBeNull();
  });
  it('rruga pa spitalin dhe reparti i dhomes', () => {
    const d = gjejDhomen(lista, '102');
    expect(rrugaNgaLista(lista, d!).map((x) => x.id)).toEqual(['a', 'k1', 'int', 'd102']);
    expect(repartiI(lista, d)?.id).toBe('int');
    expect(repartiI(lista, null)).toBeNull();
  });
});

describe('afati i ftesës per terminin e zyres', () => {
  const tani = new Date('2026-12-15T10:00:00Z').getTime();
  it('mbulon terminin deri 30 min pas mbarimit, brenda 15 min – 24 ore', () => {
    expect(afatiPerTerminin('2026-12-15T11:00:00Z', '2026-12-15T11:30:00Z', tani)).toBe(120);
    expect(afatiPerTerminin('2026-12-15T09:50:00Z', '2026-12-15T10:05:00Z', tani)).toBe(35);
    expect(afatiPerTerminin('2026-12-16T09:00:00Z', '2026-12-16T09:30:00Z', tani)).toBe(1440);
  });
  it('asnje ftese per termin te mbaruar ose pas me shume se 24 oresh', () => {
    expect(afatiPerTerminin('2026-12-15T09:00:00Z', '2026-12-15T09:30:00Z', tani)).toBeNull();
    expect(afatiPerTerminin('2026-12-16T11:00:00Z', '2026-12-16T11:30:00Z', tani)).toBeNull();
  });
});
