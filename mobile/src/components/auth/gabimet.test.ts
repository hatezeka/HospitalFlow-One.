import { TEKSTET_M5 } from '@/i18n/tekstiM5';

import { arsyejaEGabimit, MESAZHI_I_GABIMIT } from './gabimet';

describe('Gabimet e hyrjes (pa error.message)', () => {
  it.each([
    [{ code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' }, false, 'kredenciale'],
    [{ code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' }, false, 'email_pa_konfirmuar'],
    [{ code: 'over_request_rate_limit', status: 429 }, false, 'shume_tentime'],
    [{ status: 429 }, true, 'shume_tentime'],
    [{ code: 'weak_password', status: 422 }, true, 'fjalekalim_i_dobet'],
    [{ status: 400 }, false, 'kredenciale'],
    [{ status: 422 }, true, 'regjistrimi'],
    [{ status: 500 }, false, 'pa_lidhje'],
    [new Error('Failed to fetch'), false, 'pa_lidhje'],
    [null, false, 'pa_lidhje'],
  ])('%j (regjistrim=%s) -> %s', (gabimi, regjistrim, pritur) => {
    expect(arsyejaEGabimit(gabimi, regjistrim)).toBe(pritur);
  });

  it('nuk zbulon nese nje email ekziston gjate regjistrimit', () => {
    const ekziston = arsyejaEGabimit({ code: 'user_already_exists', status: 422 }, true);
    const tjeter = arsyejaEGabimit({ status: 422 }, true);
    expect(ekziston).toBe(tjeter);
  });

  it('cdo arsye ka tekst ne shqip dhe anglisht, pa tekstin e Supabase', () => {
    for (const celesi of Object.values(MESAZHI_I_GABIMIT)) {
      for (const gjuha of ['sq', 'en'] as const) {
        const teksti = TEKSTET_M5[gjuha][celesi];
        expect(teksti).toBeTruthy();
        expect(teksti).not.toMatch(/Invalid login|not confirmed|already registered/i);
      }
    }
  });
});
