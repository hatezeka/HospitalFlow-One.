import type { DhomaNeSkeme } from '../dhomat/api';
import { rrugaNgaLista, type Lokacioni } from './api';

/**
 * Orientimi DEMO: vendi i dhomes ne skemen e katit, i nxjerre vetem nga pozicionet e ruajtura.
 * Asnje gjurmim personash dhe asnje "ju jeni ketu": skema tregon dhomen, jo ku ndodhet njeriu.
 */
export type VendiNeSkeme = { ana: 'SIPER' | 'POSHTE'; radha: number; gjithsej: number; demo: boolean };

export function vendiNeSkeme(
  dhomat: readonly Pick<DhomaNeSkeme, 'id' | 'x' | 'y' | 'lartesia' | 'demo'>[],
  id: string,
): VendiNeSkeme | null {
  const qendra = (d: Pick<DhomaNeSkeme, 'y' | 'lartesia'>) => d.y + d.lartesia / 2;
  const dhoma = dhomat.find((d) => d.id === id);
  if (!dhoma) return null;
  const ana = qendra(dhoma) < 50 ? 'SIPER' : 'POSHTE';
  const neAne = dhomat
    .filter((d) => (qendra(d) < 50 ? 'SIPER' : 'POSHTE') === ana)
    .sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
  return { ana, radha: neAne.findIndex((d) => d.id === id) + 1, gjithsej: neAne.length, demo: dhoma.demo };
}

/** Kati (lokacion i llojit KATI) ku ndodhet dhoma: dhoma -> reparti -> kati. */
export const katiIDhomes = (lista: readonly Lokacioni[], dhoma: Lokacioni) =>
  rrugaNgaLista(lista, dhoma).find((l) => l.lloji === 'KATI')?.id ?? null;
