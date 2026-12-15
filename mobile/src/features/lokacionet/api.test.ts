import {
  eshteUuid,
  femijet,
  hapatEUdhezimit,
  lexoLinkunEFteses,
  linkuIFteses,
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
