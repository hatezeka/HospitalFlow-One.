import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * M19 — IoT DEMO. Spitali nuk ka ende pajisje te lidhura: pajisjet dhe sinjalet jane DEMO
 * (`demo = true`) dhe sinjali krijohet me dore nga administratori. Sinjali nuk ndryshon
 * statusin e dhomes; vetem stafi e konfirmon ("Krijo pastrim") ose e injoron me arsye.
 */
export type LlojiIPajisjes = 'SAPUNI' | 'KOSHI' | 'PESHQIRET';

export const LLOJET_E_PAJISJEVE: readonly LlojiIPajisjes[] = ['SAPUNI', 'KOSHI', 'PESHQIRET'];

export type PajisjaIoT = {
  id: string;
  dhoma_id: string;
  dhoma_kodi: string;
  dhoma_emri: string;
  reparti: string | null;
  lloji: LlojiIPajisjes;
  demo: boolean;
  aktive: boolean;
  sinjali_hapur: string | null;
};

export type SinjaliIoT = {
  id: string;
  pajisja_id: string;
  lloji: LlojiIPajisjes;
  dhoma_id: string;
  dhoma_kodi: string;
  dhoma_emri: string;
  reparti: string | null;
  demo: boolean;
  krijuar_me: string;
};

export type RezultatiITrajtimit = {
  statusi: 'PASTRIM' | 'INJORUAR';
  kerkesa_id: string | null;
  ekzistonte?: boolean;
  ishte: boolean;
};

export async function merrPajisjet(): Promise<PajisjaIoT[]> {
  const { data, error } = await supabase.rpc('pajisjet_iot_lista');
  if (error) throw gabimNgaServeri(error, 'Pajisjet nuk u lexuan.');
  return (data ?? []) as PajisjaIoT[];
}

export async function merrSinjaletEHapura(): Promise<SinjaliIoT[]> {
  const { data, error } = await supabase.rpc('sinjalet_iot_hapura');
  if (error) throw gabimNgaServeri(error, 'Sinjalet nuk u lexuan.');
  return (data ?? []) as SinjaliIoT[];
}

export async function regjistroPajisjenDemo(dhoma: string, lloji: LlojiIPajisjes): Promise<void> {
  const { error } = await supabase.rpc('regjistro_pajisjen_demo', { p_dhoma: dhoma, p_lloji: lloji });
  if (error) throw gabimNgaServeri(error, 'Pajisja nuk u shtua.');
}

export async function caktivizoPajisjen(pajisja: string): Promise<void> {
  const { error } = await supabase.rpc('caktivizo_pajisjen', { p_pajisja: pajisja });
  if (error) throw gabimNgaServeri(error, 'Pajisja nuk u çaktivizua.');
}

export async function dergoSinjalDemo(pajisja: string): Promise<{ id: string; ishte: boolean }> {
  const { data, error } = await supabase.rpc('dergo_sinjal_demo', { p_pajisja: pajisja });
  if (error) throw gabimNgaServeri(error, 'Sinjali nuk u dërgua.');
  return data as { id: string; ishte: boolean };
}

/** pastrim = true: dhoma hyn ne radhen e pastrimit; false: injorohet me arsye (min. 3 shkronja). */
export async function trajtoSinjalin(sinjali: string, pastrim: boolean, shenim?: string): Promise<RezultatiITrajtimit> {
  const { data, error } = await supabase.rpc('trajto_sinjalin', {
    p_sinjali: sinjali,
    p_pastrim: pastrim,
    p_shenim: shenim ?? null,
  });
  if (error) throw gabimNgaServeri(error, 'Sinjali nuk u ruajt.');
  return data as RezultatiITrajtimit;
}

/** Pajisjet e grupuara sipas dhomes (renditja e serverit ruhet). */
export function grupoSipasDhomes(pajisjet: readonly PajisjaIoT[]): { dhoma_id: string; kodi: string; emri: string; reparti: string | null; pajisjet: PajisjaIoT[] }[] {
  const grupet = new Map<string, { dhoma_id: string; kodi: string; emri: string; reparti: string | null; pajisjet: PajisjaIoT[] }>();
  for (const p of pajisjet) {
    let g = grupet.get(p.dhoma_id);
    if (!g) {
      g = { dhoma_id: p.dhoma_id, kodi: p.dhoma_kodi, emri: p.dhoma_emri, reparti: p.reparti, pajisjet: [] };
      grupet.set(p.dhoma_id, g);
    }
    g.pajisjet.push(p);
  }
  return [...grupet.values()];
}

/** Llojet qe dhoma nuk i ka ende (per butonat "Shto pajisje DEMO"). */
export function llojetQeMungojne(pajisjet: readonly Pick<PajisjaIoT, 'lloji' | 'aktive'>[]): LlojiIPajisjes[] {
  const ka = new Set(pajisjet.filter((p) => p.aktive).map((p) => p.lloji));
  return LLOJET_E_PAJISJEVE.filter((l) => !ka.has(l));
}

/**
 * M21: administratori e kthen pajisjen ne reale (`demo = false`) dhe merr celesin e saj.
 * Celesi shfaqet vetem nje here (serveri ruan vetem hash-in); pajisja e dergon te funksioni
 * `sinjal-nga-pajisja`. Nuk eshte testuar me hardware fizik.
 */
export async function regjistroPajisjenReale(
  dhoma: string,
  lloji: LlojiIPajisjes,
): Promise<{ pajisja_id: string; celesi: string }> {
  const { data, error } = await supabase.rpc('regjistro_pajisjen_reale', { p_dhoma: dhoma, p_lloji: lloji });
  if (error) throw gabimNgaServeri(error, 'Pajisja nuk u regjistrua.');
  return data as { pajisja_id: string; celesi: string };
}
