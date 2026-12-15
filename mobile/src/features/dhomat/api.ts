import { supabase } from '../../../lib/supabase';

/**
 * M16 (A3): statusi i dhomes, i nxjerre nga veprimet e konfirmuara te stafit:
 * pranimi/shkarkimi i pacientit nga infermierja dhe Merre → Fillo → U krye nga pastruesi.
 * Asgje nuk llogaritet ne telefon dhe asgje nuk simulohet.
 */
export type StatusiIDhomes = 'E_ZENE' | 'PER_PASTRIM' | 'NE_PASTRIM' | 'E_GATSHME';

export type DhomaMeStatus = {
  id: string;
  kodi: string;
  emri: string;
  reparti: string | null;
  /** Vetem numri; kush jane pacientet nuk kthehet. */
  pacientet: number;
  statusi: StatusiIDhomes;
  pastrimi_id: string | null;
  prioriteti: string | null;
  marre: boolean | null;
  imja: boolean | null;
  filluar_me: string | null;
  kerkuar_me: string | null;
};

export async function merrDhomat(): Promise<DhomaMeStatus[]> {
  const { data, error } = await supabase.rpc('dhomat_me_status');
  if (error) throw new Error(error.message || 'Dhomat nuk u lexuan.');
  return (data ?? []) as DhomaMeStatus[];
}

export const STATUSET_E_DHOMES: readonly StatusiIDhomes[] = ['PER_PASTRIM', 'NE_PASTRIM', 'E_ZENE', 'E_GATSHME'];

/** Sa dhoma ka ne secilin status (per filtrat dhe karten ne kryefaqe). */
export function numeroStatuset(dhomat: readonly Pick<DhomaMeStatus, 'statusi'>[]): Record<StatusiIDhomes, number> {
  const n: Record<StatusiIDhomes, number> = { E_ZENE: 0, PER_PASTRIM: 0, NE_PASTRIM: 0, E_GATSHME: 0 };
  for (const d of dhomat) n[d.statusi] += 1;
  return n;
}

/**
 * Renditja per pune: se pari ato qe presin pastrim (prioriteti i larte, pastaj me te vjetrat),
 * pastaj ne pastrim, te zena dhe te gatshme; brenda grupit sipas repartit dhe kodit.
 */
export function renditDhomat<T extends Pick<DhomaMeStatus, 'statusi' | 'prioriteti' | 'kerkuar_me' | 'reparti' | 'kodi'>>(
  dhomat: readonly T[]
): T[] {
  const radha = (d: T) => STATUSET_E_DHOMES.indexOf(d.statusi);
  return [...dhomat].sort(
    (a, b) =>
      radha(a) - radha(b) ||
      Number(b.prioriteti === 'larte') - Number(a.prioriteti === 'larte') ||
      (a.kerkuar_me ?? '').localeCompare(b.kerkuar_me ?? '') ||
      (a.reparti ?? '').localeCompare(b.reparti ?? '') ||
      a.kodi.localeCompare(b.kodi, undefined, { numeric: true })
  );
}
