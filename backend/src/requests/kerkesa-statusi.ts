import type { UserRole } from '../common/auth/user-role.js';

/**
 * Rregullat e statusit te kerkeses (M5 — Rritja 1).
 *
 * Burimi i se vertetes eshte databaza: funksionet RPC ne
 * `supabase/migrations/20261125000000_m5_motori_kerkesave.sql`. Ky modul i pasqyron po
 * ato rregulla qe te testohen me Vitest dhe te perdoren nga backend-i.
 * Nese ndryshon njera ane, duhet ndryshuar edhe tjetra.
 */

export const STATUSET_E_KERKESES = [
  'PENDING',
  'ACCEPTED',
  'IN_PROGRESS',
  'ESCALATED',
  'DOCTOR_RESPONDED',
  'FOLLOW_UP',
  'COMPLETED',
  'CANCELLED',
] as const;

export type StatusiKerkeses = (typeof STATUSET_E_KERKESES)[number];

export type Veprimi =
  | 'prano'
  | 'fillo'
  | 'perfundo'
  | 'eskalo'
  | 'mjeku_pergjigjet'
  | 'konfirmo_pergjigjen';

interface Kalimi {
  nga: readonly StatusiKerkeses[];
  ne: StatusiKerkeses;
  rolet: readonly UserRole[];
  /** A duhet qe aktori te jete infermieri i caktuar per kerkesen. */
  vetemInfermieriICaktuar: boolean;
}

const INFERMIERET = ['NURSE', 'HEAD_NURSE'] as const;

export const KALIMET: Record<Veprimi, Kalimi> = {
  prano: {
    nga: ['PENDING'],
    ne: 'ACCEPTED',
    rolet: INFERMIERET,
    vetemInfermieriICaktuar: false,
  },
  fillo: {
    nga: ['ACCEPTED', 'FOLLOW_UP'],
    ne: 'IN_PROGRESS',
    rolet: INFERMIERET,
    vetemInfermieriICaktuar: true,
  },
  perfundo: {
    nga: ['IN_PROGRESS'],
    ne: 'COMPLETED',
    rolet: INFERMIERET,
    vetemInfermieriICaktuar: true,
  },
  eskalo: {
    nga: ['IN_PROGRESS'],
    ne: 'ESCALATED',
    rolet: INFERMIERET,
    vetemInfermieriICaktuar: true,
  },
  mjeku_pergjigjet: {
    nga: ['ESCALATED'],
    ne: 'DOCTOR_RESPONDED',
    rolet: ['DOCTOR'],
    vetemInfermieriICaktuar: false,
  },
  konfirmo_pergjigjen: {
    nga: ['DOCTOR_RESPONDED'],
    ne: 'FOLLOW_UP',
    rolet: INFERMIERET,
    vetemInfermieriICaktuar: true,
  },
};

export interface KontekstiIVeprimit {
  statusi: StatusiKerkeses;
  roli: UserRole;
  eshteInfermieriICaktuar: boolean;
  kaEskalimTeHapur?: boolean;
}

export type Rezultati =
  | { lejohet: true; statusiIRi: StatusiKerkeses }
  | { lejohet: false; arsyeja: string };

export function kontrolloVeprimin(
  veprimi: Veprimi,
  konteksti: KontekstiIVeprimit,
): Rezultati {
  const kalimi = KALIMET[veprimi];

  if (!kalimi.rolet.includes(konteksti.roli)) {
    return { lejohet: false, arsyeja: 'Nuk ke leje për këtë veprim.' };
  }

  if (kalimi.vetemInfermieriICaktuar && !konteksti.eshteInfermieriICaktuar) {
    return { lejohet: false, arsyeja: 'Kjo kërkesë nuk është e caktuar për ty.' };
  }

  if (!kalimi.nga.includes(konteksti.statusi)) {
    return {
      lejohet: false,
      arsyeja: `Veprimi nuk lejohet nga statusi ${konteksti.statusi}.`,
    };
  }

  if (veprimi === 'perfundo' && konteksti.kaEskalimTeHapur) {
    return { lejohet: false, arsyeja: 'Kërkesa ka një eskalim të hapur te mjeku.' };
  }

  return { lejohet: true, statusiIRi: kalimi.ne };
}

/** Veprimet qe nje rol mund t'i beje mbi nje kerkese ne statusin e dhene. */
export function veprimetELejuara(
  konteksti: KontekstiIVeprimit,
): Veprimi[] {
  return (Object.keys(KALIMET) as Veprimi[]).filter(
    (veprimi) => kontrolloVeprimin(veprimi, konteksti).lejohet,
  );
}
