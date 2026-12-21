import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * M27: shqyrtimi i rezultateve, raundi i vizitave dhe konsultimi.
 * Te gjitha kontrollet (roli, ekipi, licenca, tranzicionet) behen ne server.
 */
async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimNgaServeri(error);
  return data as T;
}

export type RezultatiPerShqyrtim = {
  detyra_id: string;
  hospitalizimi_id: string;
  dhoma: string;
  shtrati: string | null;
  kodi: string;
  pershkrimi: string;
  statusi: 'KRYER' | 'NUK_U_KRYE';
  mbyllur_me: string;
  mbyllur_nga: string | null;
  arsyeja: string | null;
  nga_urdhri: boolean;
  shqyrtuar_me: string | null;
};

export const merrRezultatet = async () => (await rpc<RezultatiPerShqyrtim[]>('rezultatet_per_shqyrtim', { p_ditet: 7 })) ?? [];
export const shqyrtoRezultatin = (detyraId: string) => rpc<unknown>('shqyrto_rezultatin', { p_detyra: detyraId });

export type PacientiIRaundit = {
  hospitalizimi_id: string;
  dhoma: string;
  shtrati: string | null;
  kodi: string;
  roli_ne_ekip: 'MJEK' | 'INFERMIERE' | 'KONSULENT';
  vizita_e_fundit: string | null;
  vizituar_sot: boolean;
  raporti_i_fundit: string | null;
  shenime_te_reja: number;
  matje_te_reja: number;
  detyra_te_hapura: number;
  te_pakryera_te_reja: number;
};

export const merrRaundin = async () => (await rpc<PacientiIRaundit[]>('raundi_im')) ?? [];
export const shenjoViziten = (hospitalizimiId: string) => rpc<unknown>('shenjo_viziten', { p_hospitalizimi: hospitalizimiId });

/** Pacienti i radhes: i pari i pavizituar sot, sipas rendit te serverit (dhoma, shtrati). */
export const iRadhes = (lista: readonly PacientiIRaundit[]) => lista.find((p) => !p.vizituar_sot) ?? null;

export type StatusiIKonsultimit = 'KERKUAR' | 'PRANUAR' | 'PERGJIGJUR' | 'MBYLLUR' | 'REFUZUAR' | 'ANULUAR';

export type Konsultimi = {
  id: string;
  drejtimi: 'HYRESE' | 'DALESE';
  hospitalizimi_id: string;
  dhoma: string;
  shtrati: string | null;
  kodi: string;
  kerkuesi: string | null;
  konsulenti: string | null;
  specialiteti: string | null;
  arsyeja: string;
  prioriteti: 'normal' | 'larte';
  statusi: StatusiIKonsultimit;
  pergjigjja: string | null;
  arsyeja_e_refuzimit: string | null;
  kerkuar_me: string;
  pergjigjur_me: string | null;
  mbyllur_me: string | null;
};

export type VeprimiIKonsultimit = 'PRANO' | 'REFUZO' | 'PERGJIGJU' | 'MBYLL' | 'ANULO';

export const merrKonsultimet = async () => (await rpc<Konsultimi[]>('konsultimet_e_mia')) ?? [];
export const kerkoKonsultim = (hospitalizimiId: string, konsulentiId: string, arsyeja: string, iLarte: boolean) =>
  rpc<Konsultimi>('kerko_konsultim', {
    p_hospitalizimi: hospitalizimiId,
    p_konsulenti: konsulentiId,
    p_arsyeja: arsyeja.trim(),
    p_prioriteti: iLarte ? 'larte' : 'normal',
  });
export const veproKonsultimin = (id: string, veprimi: VeprimiIKonsultimit, teksti?: string) =>
  rpc<unknown>('vepro_konsultimin', { p_konsultimi: id, p_veprimi: veprimi, p_teksti: teksti?.trim() || null });

/** Cilat veprime i shfaqen kujt; serveri i kontrollon perseri. */
export function veprimetEKonsultimit(k: Pick<Konsultimi, 'drejtimi' | 'statusi'>): VeprimiIKonsultimit[] {
  if (k.drejtimi === 'HYRESE') {
    if (k.statusi === 'KERKUAR') return ['PRANO', 'REFUZO'];
    if (k.statusi === 'PRANUAR') return ['PERGJIGJU'];
    return [];
  }
  if (k.statusi === 'PERGJIGJUR') return ['MBYLL'];
  if (k.statusi === 'KERKUAR' || k.statusi === 'PRANUAR') return ['ANULO'];
  return [];
}

/** Sa konsultime presin veprimin tim: hyrese te reja + pergjigje qe duhen konfirmuar. */
export const konsultimetQePresin = (lista: readonly Konsultimi[]) =>
  lista.filter((k) => (k.drejtimi === 'HYRESE' && k.statusi === 'KERKUAR') || (k.drejtimi === 'DALESE' && k.statusi === 'PERGJIGJUR')).length;
