import type { CelesiM5 } from '@/i18n/tekstiM5';

/**
 * Arsyet e gabimit te hyrjes / regjistrimit (ide nga P16.03 i Hates).
 * Gabimi i Supabase klasifikohet vetem sipas `code` dhe `status`; teksti i tij
 * (`error.message`) nuk i shfaqet kurre perdoruesit, sepse mund te jete ne
 * anglisht, teknik, ose te zbuloje detaje (p.sh. qe nje email ekziston).
 */
export type ArsyejaEGabimit =
  | 'kredenciale'
  | 'shume_tentime'
  | 'email_pa_konfirmuar'
  | 'fjalekalim_i_dobet'
  | 'regjistrimi'
  | 'pa_lidhje';

const KODET: Record<string, ArsyejaEGabimit> = {
  invalid_credentials: 'kredenciale',
  email_not_confirmed: 'email_pa_konfirmuar',
  over_request_rate_limit: 'shume_tentime',
  over_email_send_rate_limit: 'shume_tentime',
  weak_password: 'fjalekalim_i_dobet',
  // Qellimisht e njejta pergjigje si cdo gabim tjeter regjistrimi:
  // nuk tregojme nese nje email eshte i regjistruar.
  user_already_exists: 'regjistrimi',
  email_exists: 'regjistrimi',
  signup_disabled: 'regjistrimi',
};

export function arsyejaEGabimit(error: unknown, regjistrim: boolean): ArsyejaEGabimit {
  if (!error || typeof error !== 'object') return 'pa_lidhje';
  const { code, status } = error as { code?: unknown; status?: unknown };
  if (typeof code === 'string' && KODET[code]) return KODET[code];
  if (status === 429) return 'shume_tentime';
  if (status === 400 || status === 401 || status === 422) return regjistrim ? 'regjistrimi' : 'kredenciale';
  return 'pa_lidhje';
}

export const MESAZHI_I_GABIMIT: Record<ArsyejaEGabimit, CelesiM5> = {
  kredenciale: 'm5_auth_invalid',
  shume_tentime: 'm5_auth_rate',
  email_pa_konfirmuar: 'm5_auth_unconfirmed',
  fjalekalim_i_dobet: 'm5_auth_weak',
  regjistrimi: 'm5_auth_signup',
  pa_lidhje: 'm5_auth_unavailable',
};
