import { supabase } from '../../../lib/supabase';

import type { Disponueshmeria } from '../kartela/api';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * SMART-02 (M24): kreu i mjekut dhe radha e unifikuar e infermieres.
 * Serveri vendos qasjen, numrat, kategorite dhe renditjen (rregulla SQL te testuara, pa AI).
 * Klienti vetem i shfaq, i filtron dhe i numeron per cipat.
 */

export type KreuIMjekut = {
  eskalimet: { te_reja: number; urgjente: number; ne_rishikim: number; me_e_vjetra_me: string | null };
  detyrat: { pa_pranuar: number; ne_pune: number; me_vonese: number; nuk_u_kryen_24h: number };
  /** Kontrollet e planifikuara (jo detyrat e derguara) qe kane kaluar afatin. */
  kontrollet_me_vonese: number;
  raportet_draft: number;
  terminet: { sot: number; ne_pritje: number; tjetri: string | null };
  pacientet: number;
  profili: {
    specialiteti: string | null;
    reparti: string | null;
    disponueshmeria: Disponueshmeria | null;
    disponueshmeria_me: string | null;
  };
  perditesuar_me: string;
};

export type KategoriaERadhes =
  | 'URGJENTE'
  | 'PRET_KONFIRMIM'
  | 'PRIORITET_I_LARTE'
  | 'NE_PROGRES'
  | 'TE_MJEKU'
  | 'RUTINE'
  | 'PERFUNDUAR';

/** Rendi i kategorive, i njejte me `renditja` qe kthen serveri. */
export const KATEGORITE: readonly KategoriaERadhes[] = [
  'URGJENTE',
  'PRET_KONFIRMIM',
  'PRIORITET_I_LARTE',
  'NE_PROGRES',
  'TE_MJEKU',
  'RUTINE',
  'PERFUNDUAR',
];

export type ElementIRadhes = {
  lloji: 'KERKESE' | 'DETYRE';
  id: string;
  kategoria: KategoriaERadhes;
  renditja: number;
  me_vonese: boolean;
  hospitalizimi_id: string | null;
  dhoma: string;
  shtrati: string | null;
  etiketa: string | null;
  /** Kategoria e kerkeses (p.sh. `asistence`) ose lloji i detyres (`DETYRE` / `KONTROLL`). */
  tipi: string;
  pershkrimi: string;
  prioriteti: 'ulet' | 'normal' | 'larte';
  statusi: string;
  afati: string | null;
  krijuar_me: string;
  nga_mjeku: boolean;
  /**
   * M25: dimensionet e ndara nga serveri. Mungojne kur serveri nuk e ka ende M25;
   * atehere filtrat sillen si ne M24 (sipas `kategoria`).
   */
  gjendja?: GjendjaERadhes;
  urgjent?: boolean;
  prioritet_i_larte?: boolean;
  /** M34: drejtimi i kerkeses se pacientit; serveri vendos se kush e sheh si te veten. */
  per_mua?: boolean;
  /** E drejtuar te dikush tjeter qe eshte ne sherbim dhe ende pa u vonuar 15 minuta. */
  per_kolege?: boolean;
  drejtuar_per?: 'PERSONI' | 'FUSHA' | 'TE_GJITHE' | null;
  drejtuar_emri?: string | null;
  drejtuar_fusha?: string | null;
};

/** Gjendja e rrjedhes, e ndare nga urgjenca dhe prioriteti (M25). */
export type GjendjaERadhes = 'NE_PRITJE' | 'NE_PROGRES' | 'TE_MJEKU' | 'PRET_KONFIRMIM' | 'PERFUNDUAR';

export type FiltriIRadhes = KategoriaERadhes | 'AKTIVE' | 'KOLEGET';

/** Kategorite qe kerkojne veprim (pa "Te perfunduara"). */
export const eshteAktive = (k: KategoriaERadhes) => k !== 'PERFUNDUAR';

/** Ndihma urgjente e hapur: nuk fshihet kurre nga filtrat e ngushte. */
export const eshteUrgjent = (e: ElementIRadhes) =>
  eshteAktive(e.kategoria) && (e.urgjent ?? e.kategoria === 'URGJENTE');

/**
 * M25: nje element i perket cdo filtri qe pershkruan nje nga dimensionet e tij.
 * Nje kerkese urgjente qe pret konfirmimin del edhe te "Urgjente", edhe te
 * "Pret konfirmimin tend". Asnje rregull klinik ketu: vetem leximi i fushave te serverit.
 */
export function iPerketFiltrit(e: ElementIRadhes, filtri: FiltriIRadhes): boolean {
  // M34: kerkesat e drejtuara te koleget rrine vetem te filtri i tyre; urgjentja nuk fshihet kurre.
  const eKolegut = !!e.per_kolege && !eshteUrgjent(e);
  if (filtri === 'KOLEGET') return eKolegut;
  if (eKolegut) return false;
  if (filtri === 'AKTIVE') return eshteAktive(e.kategoria);
  if (!e.gjendja) return e.kategoria === filtri;
  switch (filtri) {
    case 'URGJENTE':
      return eshteUrgjent(e);
    case 'PRIORITET_I_LARTE':
      return eshteAktive(e.kategoria) && (!!e.prioritet_i_larte || e.me_vonese);
    case 'RUTINE':
      return e.gjendja === 'NE_PRITJE' && !e.urgjent && !e.prioritet_i_larte && !e.me_vonese;
    default:
      return e.gjendja === filtri;
  }
}

export function numeroKategorite(radha: readonly ElementIRadhes[]): Record<KategoriaERadhes, number> {
  const numrat = Object.fromEntries(KATEGORITE.map((k) => [k, 0])) as Record<KategoriaERadhes, number>;
  for (const e of radha) for (const k of KATEGORITE) if (iPerketFiltrit(e, k)) numrat[k] += 1;
  return numrat;
}

/** "AKTIVE" = gjithcka qe kerkon veprim; renditja e serverit ruhet. */
export function filtroRadhen(radha: readonly ElementIRadhes[], filtri: FiltriIRadhes): ElementIRadhes[] {
  return radha.filter((e) => iPerketFiltrit(e, filtri));
}

export type Vemendja = {
  celesi:
    | 'eskalimet_urgjente'
    | 'eskalimet_te_reja'
    | 'detyrat_me_vonese'
    | 'kontrollet_me_vonese'
    | 'detyrat_nuk_u_kryen'
    | 'terminet_ne_pritje'
    | 'raportet_draft'
    | 'eskalimet_ne_rishikim'
    | 'detyrat_pa_pranuar'
    | 'terminet_sot';
  n: number;
  niveli: 'rrezik' | 'kujdes' | 'info';
  destinacioni: 'eskalimet' | 'eskalimet_ne_rishikim' | 'detyrat' | 'pacientet' | 'orari';
};

/**
 * Cfare kerkon vemendjen e mjekut, sipas rendesise (rregull i fiksuar):
 * urgjentet → me vonese → te reja → pa kryer → terminet ne pritje → raportet draft
 * → ne rishikim → detyrat pa pranuar → terminet e sotme. Shfaqen vetem ato me numer > 0.
 */
export function cfareKerkonVemendje(k: KreuIMjekut): Vemendja[] {
  const teRejaJoUrgjente = Math.max(0, k.eskalimet.te_reja - k.eskalimet.urgjente);
  const lista: Vemendja[] = [
    { celesi: 'eskalimet_urgjente', n: k.eskalimet.urgjente, niveli: 'rrezik', destinacioni: 'eskalimet' },
    { celesi: 'detyrat_me_vonese', n: k.detyrat.me_vonese, niveli: 'rrezik', destinacioni: 'detyrat' },
    { celesi: 'kontrollet_me_vonese', n: k.kontrollet_me_vonese ?? 0, niveli: 'rrezik', destinacioni: 'pacientet' },
    { celesi: 'eskalimet_te_reja', n: teRejaJoUrgjente, niveli: 'kujdes', destinacioni: 'eskalimet' },
    { celesi: 'detyrat_nuk_u_kryen', n: k.detyrat.nuk_u_kryen_24h, niveli: 'kujdes', destinacioni: 'detyrat' },
    { celesi: 'terminet_ne_pritje', n: k.terminet.ne_pritje, niveli: 'kujdes', destinacioni: 'orari' },
    { celesi: 'raportet_draft', n: k.raportet_draft, niveli: 'kujdes', destinacioni: 'pacientet' },
    { celesi: 'eskalimet_ne_rishikim', n: k.eskalimet.ne_rishikim, niveli: 'info', destinacioni: 'eskalimet_ne_rishikim' },
    { celesi: 'detyrat_pa_pranuar', n: k.detyrat.pa_pranuar, niveli: 'info', destinacioni: 'detyrat' },
    { celesi: 'terminet_sot', n: k.terminet.sot, niveli: 'info', destinacioni: 'orari' },
  ];
  return lista.filter((v) => v.n > 0);
}

/** Kufijte e dites lokale te telefonit, per terminet "sot". */
export function kufijteEDites(tani: Date): { nga: string; deri: string } {
  const nga = new Date(tani);
  nga.setHours(0, 0, 0, 0);
  const deri = new Date(nga);
  deri.setDate(deri.getDate() + 1);
  return { nga: nga.toISOString(), deri: deri.toISOString() };
}

async function rpc<T>(emri: string, parametrat?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimNgaServeri(error);
  return data as T;
}

export function merrKreunEMjekut(tani = new Date()): Promise<KreuIMjekut> {
  const { nga, deri } = kufijteEDites(tani);
  return rpc<KreuIMjekut>('mjeku_kreu', { p_nga: nga, p_deri: deri });
}

export async function merrRadhenTime(): Promise<ElementIRadhes[]> {
  return (await rpc<ElementIRadhes[] | null>('radha_ime')) ?? [];
}
