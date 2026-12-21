import { supabase } from "../../../lib/supabase";
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * M23: qendra e administrimit. Cdo funksion therret nje RPC qe kerkon rolin
 * ADMIN ne server; te dhenat jane operative (numra, statuse, kohe, emra stafi),
 * pa pershkrime kerkesash, pa kartela dhe pa te dhena pacientesh.
 */

export type RoliIStafit = "DOCTOR" | "NURSE" | "HEAD_NURSE" | "CLEANER" | "RECEPTIONIST" | "PHARMACIST";
export const ROLET_E_STAFIT: readonly RoliIStafit[] = ["DOCTOR", "NURSE", "HEAD_NURSE", "CLEANER", "RECEPTIONIST", "PHARMACIST"];

export type Pasqyra = {
  stafi: {
    mjeket: number;
    mjeket_aktive: number;
    infermieret: number;
    infermieret_aktive: number;
    kryeinfermieret: number;
    kryeinfermieret_aktive: number;
    pastruesit: number;
    pastruesit_aktive: number;
    /** M33; mungon derisa migrimi te aplikohet ne server. */
    recepsionistet?: number;
    recepsionistet_aktive?: number;
    /** M35; mungon derisa migrimi te aplikohet ne server. */
    barnatoret?: number;
    barnatoret_aktive?: number;
    te_lire: number;
    te_zene: number;
    ne_pushim: number;
    jashte_sherbimit: number;
    caktivizuar: number;
    licenca_pa_vlere: number;
    licenca_skadon: number;
  };
  kerkesat: {
    pa_caktuar: number;
    pranuar: number;
    ne_proces: number;
    te_eskaluara: number;
    me_vonese: number;
    urgjente: number;
    te_reja: number;
    perfunduar: number;
    anuluar: number;
  };
  pastrimi: {
    ne_pritje: number;
    marre: number;
    ne_pastrim: number;
    per_inspektim: number;
    verifikuar: number;
    perfunduar: number;
  };
  dhomat: {
    gjithsej: number;
    e_zene: number;
    e_gatshme: number;
    per_pastrim: number;
    ne_pastrim: number;
    per_inspektim: number;
  };
  pacientet_aktive: number;
  sinjale_iot: number;
  /** M35: furnizimet e barnatores, vetem numra; mungon derisa migrimi te aplikohet. */
  barnatorja?: { ne_pritje: number; ne_pergatitje: number; derguar: number; nuk_ka: number };
  perditesuar_me: string;
};

export type AnetariINgarkeses = {
  user_id: string;
  emri: string | null;
  roli: RoliIStafit;
  reparti_id: string | null;
  reparti: string | null;
  disponueshmeria: string | null;
  aktive: boolean;
  arsyeja: string | null;
  licenca: "MUNGON" | "SKADUAR" | "SKADON" | "E_VLEFSHME" | null;
  ne_pune: number;
  kryer_7d: number;
};

export type StatusiIOperacionit =
  | "PENDING"
  | "ACCEPTED"
  | "IN_PROGRESS"
  | "ESCALATED"
  | "DOCTOR_RESPONDED"
  | "FOLLOW_UP"
  | "PER_INSPEKTIM"
  | "VERIFIKUAR"
  | "COMPLETED"
  | "CANCELLED";

export type Operacioni = {
  id: string;
  lloji: "KUJDES" | "PASTRIM";
  kategoria: string;
  dhoma: string;
  reparti: string | null;
  statusi: StatusiIOperacionit;
  prioriteti: string;
  burimi: string;
  krijuar_me: string;
  perditesuar_me: string;
  pergjegjesi: string | null;
  me_vonese: boolean;
};

export type HapIHistorise = {
  statusi_vjeter: string | null;
  statusi_ri: string;
  aktori: string | null;
  roli: string | null;
  ndodhur_me: string;
};

export type Raporti = {
  kerkesat: {
    gjithsej: number;
    perfunduar: number;
    anuluar: number;
    hapur: number;
    pranimi_min: number | null;
    perfundimi_min: number | null;
    sipas_kategorise: { kategoria: string; gjithsej: number; perfunduar: number }[];
    sipas_repartit: { reparti: string; gjithsej: number; perfunduar: number }[];
  };
  pastrimi: { gjithsej: number; perfunduar: number; koha_min: number | null; inspektuar_ok: number; kthyer: number };
  iot: { sinjale: number; trajtuar: number };
};

export type LlojiIVendit = "SPITALI" | "NDERTESA" | "KATI" | "REPARTI" | "DHOMA" | "SHTRATI";
export const NIVELET: readonly LlojiIVendit[] = ["SPITALI", "NDERTESA", "KATI", "REPARTI", "DHOMA", "SHTRATI"];

export type VendiIStruktures = {
  id: string;
  lloji: LlojiIVendit;
  prind_id: string | null;
  kodi: string;
  emri: string;
  aktiv: boolean;
  femijet: number;
  stafi: number;
  pacientet: number;
};

export type NgjarjaEAuditimit = {
  id: number;
  ndodhur_me: string;
  aktori: string | null;
  veprimi: string;
  objekti: string | null;
  detajet: Record<string, unknown>;
};

export type Periudha = "sot" | "7d" | "30d" | "gjitha";

/** Fillimi i periudhes ne ISO (ora lokale e telefonit); "gjitha" = pa kufi. */
export function fillimiIPeriudhes(p: Periudha, tani: Date = new Date()): string | null {
  if (p === "gjitha") return null;
  const d = new Date(tani);
  d.setHours(0, 0, 0, 0);
  if (p === "7d") d.setDate(d.getDate() - 6);
  if (p === "30d") d.setDate(d.getDate() - 29);
  return d.toISOString();
}

/** Niveli qe mund te shtohet nen nje vend (serveri e zbaton te njejtin rregull). */
export function niveliIFemijes(lloji: LlojiIVendit): LlojiIVendit | null {
  const i = NIVELET.indexOf(lloji);
  return i >= 0 && i < NIVELET.length - 1 ? NIVELET[i + 1] : null;
}

/** Pema e struktures: femijet e nje prindi, sipas kodit. */
export function femijetE(lista: readonly VendiIStruktures[], prind: string | null): VendiIStruktures[] {
  return lista
    .filter((v) => v.prind_id === prind)
    .sort((a, b) => a.kodi.localeCompare(b.kodi, undefined, { numeric: true }));
}

/** Filtri i listes se stafit sipas emrit (pa dallim shkronjash dhe theksash). */
export function perputhetMeKerkimin(emri: string | null, kerkimi: string): boolean {
  const pa = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  const k = pa(kerkimi);
  return k === "" || pa(emri ?? "").includes(k);
}

/** Minutat si tekst i shkurter: 45 min, 2 h 10 min. */
export function kohezgjatja(min: number | null): string {
  if (min === null || !Number.isFinite(min)) return "—";
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${h} h ${mm} min` : `${h} h`;
}

const gabimi = (e: { message?: string; code?: string } | null, mesazhi: string) => gabimNgaServeri(e, mesazhi);

export async function merrPasqyren(reparti: string | null, nga: string | null): Promise<Pasqyra> {
  const { data, error } = await supabase.rpc("admin_pasqyra", { p_reparti: reparti, p_nga: nga });
  if (error) throw gabimi(error, "Pasqyra nuk u lexua.");
  return data as Pasqyra;
}

export async function merrNgarkesen(reparti: string | null): Promise<AnetariINgarkeses[]> {
  const { data, error } = await supabase.rpc("admin_ngarkesa", { p_reparti: reparti });
  if (error) throw gabimi(error, "Stafi nuk u lexua.");
  return (data ?? []) as AnetariINgarkeses[];
}

export async function merrOperacionet(reparti: string | null): Promise<Operacioni[]> {
  const { data, error } = await supabase.rpc("admin_operacionet", { p_reparti: reparti, p_limit: 150 });
  if (error) throw gabimi(error, "Operacionet nuk u lexuan.");
  return (data ?? []) as Operacioni[];
}

export async function merrHistorine(kerkesa: string): Promise<HapIHistorise[]> {
  const { data, error } = await supabase.rpc("admin_historia_e_kerkeses", { p_kerkesa: kerkesa });
  if (error) throw gabimi(error, "Historia nuk u lexua.");
  return (data ?? []) as HapIHistorise[];
}

export async function merrRaportin(nga: string | null, reparti: string | null): Promise<Raporti> {
  const { data, error } = await supabase.rpc("admin_raportet", { p_nga: nga, p_reparti: reparti });
  if (error) throw gabimi(error, "Raporti nuk u lexua.");
  return data as Raporti;
}

export async function merrStrukturen(): Promise<VendiIStruktures[]> {
  const { data, error } = await supabase.rpc("admin_struktura");
  if (error) throw gabimi(error, "Struktura nuk u lexua.");
  return (data ?? []) as VendiIStruktures[];
}

export async function merrAuditimin(): Promise<NgjarjaEAuditimit[]> {
  const { data, error } = await supabase.rpc("admin_auditimi", { p_limit: 200 });
  if (error) throw gabimi(error, "Auditimi nuk u lexua.");
  return (data ?? []) as NgjarjaEAuditimit[];
}

export async function ndryshoRolin(perdoruesi: string, roli: RoliIStafit): Promise<void> {
  const { error } = await supabase.rpc("ndrysho_rolin", { p_perdoruesi: perdoruesi, p_roli: roli });
  if (error) throw gabimi(error, "Roli nuk u ndryshua.");
}

export async function caktivizoLlogarine(perdoruesi: string, arsyeja: string): Promise<void> {
  const { error } = await supabase.rpc("caktivizo_llogarine", { p_perdoruesi: perdoruesi, p_arsyeja: arsyeja });
  if (error) throw gabimi(error, "Llogaria nuk u çaktivizua.");
}

export async function aktivizoLlogarine(perdoruesi: string): Promise<void> {
  const { error } = await supabase.rpc("aktivizo_llogarine", { p_perdoruesi: perdoruesi });
  if (error) throw gabimi(error, "Llogaria nuk u aktivizua.");
}

export async function shtoVendin(prind: string, lloji: LlojiIVendit, kodi: string, emri: string): Promise<void> {
  const { error } = await supabase.rpc("shto_lokacionin", {
    p_prind: prind,
    p_lloji: lloji,
    p_kodi: kodi,
    p_emri: emri,
  });
  if (error) throw gabimi(error, "Vendi nuk u shtua.");
}

export async function vendosVendinAktiv(vendi: string, aktiv: boolean): Promise<void> {
  const { error } = await supabase.rpc("vendos_lokacionin_aktiv", { p_lokacioni: vendi, p_aktiv: aktiv });
  if (error) throw gabimi(error, "Vendi nuk u ndryshua.");
}

/** Llogaria e perdoruesit te kycur: aktive apo e caktivizuar nga administratori. */
export async function merrLlogarineTime(): Promise<{ aktive: boolean; arsyeja: string | null } | null> {
  const { data, error } = await supabase.rpc("llogaria_ime");
  // Pa migrimin M23 ne server: sillemi si me pare (llogaria konsiderohet aktive).
  if (error) return null;
  const r = (Array.isArray(data) ? data[0] : data) as { aktive: boolean; arsyeja: string | null } | undefined;
  return r ?? null;
}
