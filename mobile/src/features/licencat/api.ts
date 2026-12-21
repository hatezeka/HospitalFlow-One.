import { supabase } from "../../../lib/supabase";
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * M22: mjeket dhe infermieret hyjne vetem me licence te vlefshme nga Oda.
 * Oda nuk ka regjister publik qe aplikacioni ta lexoje; administratori e
 * kontrollon personin me Oden dhe e fut licencen. Kontrolli i qasjes behet ne
 * server (roli_im, _m5_kerko_rolin); ketu vetem lexohet statusi per ekranin.
 */
export type Oda = "ODA_E_MJEKEVE" | "ODA_E_INFERMIERISE" | "ODA_E_FARMACISTEVE";
export type StatusiILicences =
  | "NUK_KERKOHET"
  | "MUNGON"
  | "SKADUAR"
  | "SKADON"
  | "E_VLEFSHME";

export type LicencaIme = {
  roli: string | null;
  oda: Oda | null;
  numri: string | null;
  vlen_deri: string | null;
  demo: boolean;
  statusi: StatusiILicences;
};

export type LicencaEStafit = {
  user_id: string;
  emri: string | null;
  roli: string;
  oda: Oda;
  numri: string | null;
  vlen_deri: string | null;
  demo: boolean;
  statusi: StatusiILicences;
  verifikuar_me: string | null;
};

/** Rolet qe kerkojne licence nga Oda (njesoj si _m22_oda_e_rolit ne server). */
export function odaERolit(roli: string | null | undefined): Oda | null {
  if (roli === "DOCTOR") return "ODA_E_MJEKEVE";
  if (roli === "NURSE" || roli === "HEAD_NURSE") return "ODA_E_INFERMIERISE";
  // M35: barnatorja e spitalit.
  if (roli === "PHARMACIST") return "ODA_E_FARMACISTEVE";
  return null;
}

/** true kur paneli mund te hapet: roli s'ka nevoje per licence ose licenca vlen. */
export function licencaLejon(statusi: StatusiILicences): boolean {
  return statusi === "NUK_KERKOHET" || statusi === "E_VLEFSHME" || statusi === "SKADON";
}

export async function merrLicencenTime(): Promise<LicencaIme> {
  const { data, error } = await supabase.rpc("licenca_ime");
  if (error) throw gabimNgaServeri(error, "Licenca nuk u lexua.");
  const r = (Array.isArray(data) ? data[0] : data) as LicencaIme | undefined;
  if (!r) throw new Error("Licenca nuk u lexua.");
  return r;
}

export async function merrLicencatEStafit(): Promise<LicencaEStafit[]> {
  const { data, error } = await supabase.rpc("licencat_e_stafit");
  if (error) throw gabimNgaServeri(error, "Licencat nuk u lexuan.");
  return (data ?? []) as LicencaEStafit[];
}

/** Vetem administratori; serveri e kontrollon numrin, afatin dhe rolin. */
export async function vendosLicencen(
  perdoruesi: string,
  numri: string,
  vlenDeri: string,
): Promise<void> {
  const { error } = await supabase.rpc("vendos_licencen", {
    p_perdoruesi: perdoruesi,
    p_numri: numri,
    p_vlen_deri: vlenDeri,
  });
  if (error) throw gabimNgaServeri(error, "Licenca nuk u ruajt.");
}

export async function hiqLicencen(perdoruesi: string): Promise<void> {
  const { error } = await supabase.rpc("hiq_licencen", { p_perdoruesi: perdoruesi });
  if (error) throw gabimNgaServeri(error, "Licenca nuk u hoq.");
}

/**
 * Data e shkruar nga administratori: "DD.MM.YYYY" (si ne Kosove) ose
 * "YYYY-MM-DD". Kthen "YYYY-MM-DD" ose null kur data nuk ekziston.
 */
export function lexoDaten(teksti: string): string | null {
  const t = teksti.trim();
  let v: number, m: number, d: number;
  let x = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t);
  if (x) {
    d = Number(x[1]);
    m = Number(x[2]);
    v = Number(x[3]);
  } else {
    x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (!x) return null;
    v = Number(x[1]);
    m = Number(x[2]);
    d = Number(x[3]);
  }
  const data = new Date(Date.UTC(v, m - 1, d));
  if (data.getUTCFullYear() !== v || data.getUTCMonth() !== m - 1 || data.getUTCDate() !== d) return null;
  return `${v}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "2027-06-15" → "15.06.2027" per ekranin. */
export function shfaqDaten(iso: string | null | undefined): string {
  const x = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return x ? `${x[3]}.${x[2]}.${x[1]}` : "";
}
