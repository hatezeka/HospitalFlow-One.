import { supabase } from "../../../lib/supabase";
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/** M17 (A8): stafi i kujdesit dhe reparti ku punon; disponueshmeria e vendosur nga vete personi. */
export type AnetariIStafit = {
  user_id: string;
  emri: string | null;
  mbiemri: string | null;
  roli: string;
  reparti_id: string | null;
  reparti: string | null;
  disponueshmeria: string | null;
  /** M34; mungon kur serveri nuk e ka ende M34. */
  specialiteti?: string | null;
};

export async function merrStafin(): Promise<AnetariIStafit[]> {
  const { data, error } = await supabase.rpc("stafi_me_repartet");
  if (error) throw gabimNgaServeri(error, "Stafi nuk u lexua.");
  return (data ?? []) as AnetariIStafit[];
}

/** Vetem kryeinfermierja ose administratori; reparti duhet te jete REPARTI aktiv (serveri e kontrollon). */
export async function caktoRepartin(
  perdoruesi: string,
  reparti: string | null,
): Promise<void> {
  const { error } = await supabase.rpc("cakto_repartin", {
    p_perdoruesi: perdoruesi,
    p_reparti: reparti,
  });
  if (error) throw gabimNgaServeri(error, "Reparti nuk u ruajt.");
}

/** M34: i mjekut vetem nga administratori; i infermieres edhe nga kryeinfermierja (serveri e kontrollon). */
export async function caktoSpecialitetin(perdoruesi: string, specialiteti: string | null): Promise<void> {
  const { error } = await supabase.rpc("cakto_specialitetin", {
    p_perdoruesi: perdoruesi,
    p_specialiteti: specialiteti,
  });
  if (error) throw gabimNgaServeri(error, "Specialiteti nuk u ruajt.");
}

/** Grupimi per ekranin: sipas repartit, "pa repart" ne fund; brenda grupit sipas emrit. */
export function grupoSipasRepartit(
  stafi: readonly AnetariIStafit[],
): { reparti: string | null; anetaret: AnetariIStafit[] }[] {
  const grupet = new Map<string | null, AnetariIStafit[]>();
  for (const a of stafi) {
    const k = a.reparti ?? null;
    grupet.set(k, [...(grupet.get(k) ?? []), a]);
  }
  const emri = (a: AnetariIStafit) =>
    `${a.emri ?? ""} ${a.mbiemri ?? ""}`.trim();
  return [...grupet.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
    .map(([reparti, anetaret]) => ({
      reparti,
      anetaret: [...anetaret].sort((x, y) => emri(x).localeCompare(emri(y))),
    }));
}
