import type { Kerkesa, Roli, StatusiEskalimit, StatusiKerkeses, Termini } from './api';

/**
 * Rregullat e anulimit (M8), te njejta me RPC anulo_kerkesen / anulo_terminin.
 * Perdoren vetem per te shfaqur ose fshehur butonin; vendimi perfundimtar
 * merret gjithmone nga serveri.
 */

const ESKALIM_I_HAPUR: readonly StatusiEskalimit[] = ['PENDING_REVIEW', 'ACCEPTED', 'RESPONDED'];
const AKTIVE_TE_PERGJEGJESI: readonly StatusiKerkeses[] = ['ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP'];

export function mundTeAnulojeKerkesen(p: {
  kerkesa: Pick<Kerkesa, 'statusi' | 'krijuar_nga' | 'infermieri_id'>;
  eskalimet: readonly { statusi: StatusiEskalimit }[];
  userId: string;
  roli: Roli;
}): boolean {
  const { kerkesa, eskalimet, userId, roli } = p;
  if (eskalimet.some((e) => ESKALIM_I_HAPUR.includes(e.statusi))) return false;

  if (kerkesa.statusi === 'PENDING' && kerkesa.krijuar_nga === userId) return true;
  if (kerkesa.infermieri_id === userId && AKTIVE_TE_PERGJEGJESI.includes(kerkesa.statusi)) return true;
  return roli === 'HEAD_NURSE' && (kerkesa.statusi === 'PENDING' || AKTIVE_TE_PERGJEGJESI.includes(kerkesa.statusi));
}

export function mundTeAnulojeTerminin(
  termini: Pick<Termini, 'statusi' | 'infermieri_id' | 'mjeku_id' | 'mbaron_me'>,
  userId: string,
  tani: number
): boolean {
  if (new Date(termini.mbaron_me).getTime() <= tani) return false;
  if (termini.infermieri_id === userId) {
    return termini.statusi === 'REQUESTED' || termini.statusi === 'ACCEPTED';
  }
  // Mjeku anulon vetem terminet e pranuara; ato ne pritje i refuzon.
  return termini.mjeku_id === userId && termini.statusi === 'ACCEPTED';
}
