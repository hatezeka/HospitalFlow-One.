/**
 * UX-S0 (R-10): gabimet e Supabase/PostgREST kthehen ne mesazh te kuptueshem.
 *
 * - Mesazhet qe shkruan vete serveri (RAISE ne shqip, p.sh. "Nuk ke leje per kete veprim.")
 *   mbeten sic jane: jane tashme te kuptueshme.
 * - Mesazhet teknike (RLS, JWT, skema, rrjeti) zevendesohen.
 * - Asnjehere nuk kthehet sukses: kjo vetem pershkruan gabimin.
 */

export type GabimINjohur = { message?: string | null; code?: string | null } | null | undefined;

export const MESAZHET = {
  rrjeti: 'Nuk u lidh me serverin. Kontrollo internetin dhe provo përsëri.',
  leje: 'Nuk ke leje për këtë veprim.',
  sesioni: 'Sesioni ka skaduar. Dil dhe hyr përsëri.',
  joAktiv: 'Ky funksion ende nuk është aktivizuar në server.',
  pergjithshem: 'Veprimi dështoi. Provo përsëri.',
} as const;

const RRJETI = /network|fetch failed|failed to fetch|network request failed|timeout|load failed/i;
const LEJE_TEKNIKE = /row-level security|permission denied|violates row level|not allowed/i;
const SESIONI = /jwt expired|invalid jwt|refresh token not found|invalid refresh token/i;
const JO_AKTIV = /schema cache|could not find the function|does not exist/i;

/** Mesazhi qe i shfaqet perdoruesit per nje gabim nga serveri. */
export function mesazhIGabimit(error: GabimINjohur, rezerva: string = MESAZHET.pergjithshem): string {
  const mesazhi = (error?.message ?? '').trim();
  const kodi = error?.code ?? '';

  if (RRJETI.test(mesazhi)) return MESAZHET.rrjeti;
  if (kodi === 'PGRST301' || kodi === 'PGRST303' || SESIONI.test(mesazhi)) {
    return MESAZHET.sesioni;
  }
  if (kodi === '42501' || LEJE_TEKNIKE.test(mesazhi)) {
    // Serveri yne i shkruan vete mesazhet e lejeve ne shqip; ato mbahen.
    return LEJE_TEKNIKE.test(mesazhi) || !mesazhi ? MESAZHET.leje : mesazhi;
  }
  if (kodi === 'PGRST202' || kodi === '42883' || kodi === '42P01' || JO_AKTIV.test(mesazhi)) {
    return MESAZHET.joAktiv;
  }
  return mesazhi || rezerva;
}

/** Gabim i gatshem per `throw`. */
export function gabimNgaServeri(error: GabimINjohur, rezerva?: string): Error {
  return new Error(mesazhIGabimit(error, rezerva));
}

/** A eshte gabim mungese lidhjeje (per rastet qe e trajtojne vecmas). */
export function eshteGabimRrjeti(error: GabimINjohur): boolean {
  return RRJETI.test(error?.message ?? '');
}
