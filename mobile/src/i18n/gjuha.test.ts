import { gjejTekstin } from './gjuha';
import { TEKSTET_M5 } from './tekstiM5';

describe('gjejTekstin', () => {
  it('celesat klinike m7+ gjenden (me pare dilnin bosh)', () => {
    expect(gjejTekstin('sq', 'm15_take')).toBe('Merre');
    expect(gjejTekstin('en', 'm16_rooms')).toBe('Rooms');
    expect(gjejTekstin('sq', 'm5_cancel')).toBe('Anulo');
  });

  it('celes i panjohur: kthehet vete celesi, kurre undefined', () => {
    expect(gjejTekstin('de', 'm99_s_ekziston' as never)).toBe('m99_s_ekziston');
  });

  it('cdo celes klinik ka tekst ne shqip dhe anglisht', () => {
    for (const k of Object.keys(TEKSTET_M5.sq) as (keyof typeof TEKSTET_M5.sq)[]) {
      expect(typeof gjejTekstin('sq', k)).toBe('string');
      expect(gjejTekstin('en', k)).toBe(TEKSTET_M5.en[k]);
    }
  });

  it('tekstet e zakonshme mbeten si me pare', () => {
    expect(gjejTekstin('de', 'checking_auth')).toBe('Sitzung wird geprüft...');
  });
});

describe('perkthimet e moduleve klinike (A7)', () => {
  const { PERKTHIMET_M5 } = jest.requireActual('./m5') as typeof import('./m5');
  const vendet = (s: string) => (s.match(/\{[a-z_]+\}/g) ?? []).sort().join(',');

  it('12 gjuhe; cdo perkthim ka te njejtat {vende} si anglishtja', () => {
    expect(Object.keys(PERKTHIMET_M5).sort()).toEqual(['de', 'el', 'es', 'fr', 'hr', 'it', 'mk', 'pt', 'ru', 'sr', 'tr', 'zh']);
    for (const [gjuha, p] of Object.entries(PERKTHIMET_M5)) {
      for (const [k, v] of Object.entries(p ?? {})) {
        const en = TEKSTET_M5.en[k as keyof typeof TEKSTET_M5.en];
        expect({ gjuha, k, ok: en !== undefined && vendet(v as string) === vendet(en) }).toEqual({ gjuha, k, ok: true });
      }
    }
  });

  it('gjermanishtja perdor perkthimin, jo anglishten', () => {
    expect(gjejTekstin('de', 'm16_rooms')).not.toBe(TEKSTET_M5.en.m16_rooms);
  });
});
