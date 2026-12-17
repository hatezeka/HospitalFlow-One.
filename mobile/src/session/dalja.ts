/**
 * Dalja nga llogaria qe nuk ngec kurre: "Dil" duhet te funksionoje edhe kur
 * serveri vonohet ose telefoni s'ka lidhje.
 *
 * 1. Provohet dalja ne server (token-i shfuqizohet), por me afat.
 * 2. Nese deshton ose vonohet, sesioni hiqet te pajisja (scope 'local').
 * 3. Gjendja e aplikacionit pastrohet gjithmone, cfaredo qe ndodh.
 */
type RezultatiIDaljes = { error: { message: string } | null };

export type AuthPerDalje = {
  signOut(opts?: { scope: 'global' | 'local' | 'others' }): Promise<RezultatiIDaljes>;
};

export const AFATI_I_DALJES_MS = 4000;
const AFATI_LOKAL_MS = 2000;

const AFATI = Symbol('afati');

function meAfat<T>(premtimi: Promise<T>, ms: number): Promise<T | typeof AFATI> {
  return Promise.race([premtimi, new Promise<typeof AFATI>((zgjidh) => setTimeout(() => zgjidh(AFATI), ms))]);
}

/** Kthen 'server' kur dalja u konfirmua nga serveri, perndryshe 'lokale'. */
export async function dilNgaLlogaria(
  auth: AuthPerDalje,
  pastro: () => void,
  afatiMs: number = AFATI_I_DALJES_MS,
): Promise<'server' | 'lokale'> {
  try {
    const r = await meAfat(
      auth.signOut().catch((e: unknown) => ({ error: { message: e instanceof Error ? e.message : String(e) } })),
      afatiMs,
    );
    if (r !== AFATI && !r.error) return 'server';
    console.error('Gabim gjate daljes:', r === AFATI ? 'serveri nuk u pergjigj me kohe' : r.error?.message);
    await meAfat(
      auth.signOut({ scope: 'local' }).catch(() => ({ error: null })),
      Math.min(afatiMs, AFATI_LOKAL_MS),
    );
    return 'lokale';
  } finally {
    pastro();
  }
}
