import { iRadhes, konsultimetQePresin, veprimetEKonsultimit, type Konsultimi, type PacientiIRaundit } from './apiMjeku';

jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const pacienti = (id: string, vizituar: boolean): PacientiIRaundit => ({
  hospitalizimi_id: id,
  dhoma: '1',
  shtrati: null,
  kodi: id,
  roli_ne_ekip: 'MJEK',
  vizita_e_fundit: null,
  vizituar_sot: vizituar,
  raporti_i_fundit: null,
  shenime_te_reja: 0,
  matje_te_reja: 0,
  detyra_te_hapura: 0,
  te_pakryera_te_reja: 0,
});

describe('raundi', () => {
  it('i radhes eshte i pari i pavizituar, sipas rendit te serverit', () => {
    expect(iRadhes([pacienti('a', true), pacienti('b', false), pacienti('c', false)])?.kodi).toBe('b');
    expect(iRadhes([pacienti('a', true)])).toBeNull();
  });
});

describe('konsultimi', () => {
  it('konsulenti pranon ose refuzon, pastaj pergjigjet; kerkuesi konfirmon ose anulon', () => {
    expect(veprimetEKonsultimit({ drejtimi: 'HYRESE', statusi: 'KERKUAR' })).toEqual(['PRANO', 'REFUZO']);
    expect(veprimetEKonsultimit({ drejtimi: 'HYRESE', statusi: 'PRANUAR' })).toEqual(['PERGJIGJU']);
    expect(veprimetEKonsultimit({ drejtimi: 'HYRESE', statusi: 'PERGJIGJUR' })).toEqual([]);
    expect(veprimetEKonsultimit({ drejtimi: 'DALESE', statusi: 'KERKUAR' })).toEqual(['ANULO']);
    expect(veprimetEKonsultimit({ drejtimi: 'DALESE', statusi: 'PERGJIGJUR' })).toEqual(['MBYLL']);
    expect(veprimetEKonsultimit({ drejtimi: 'DALESE', statusi: 'MBYLLUR' })).toEqual([]);
  });

  it('numeron vetem ato qe presin veprimin tim', () => {
    const k = (drejtimi: Konsultimi['drejtimi'], statusi: Konsultimi['statusi']) => ({ drejtimi, statusi }) as Konsultimi;
    expect(konsultimetQePresin([k('HYRESE', 'KERKUAR'), k('DALESE', 'PERGJIGJUR'), k('DALESE', 'KERKUAR'), k('HYRESE', 'PRANUAR')])).toBe(2);
  });
});
