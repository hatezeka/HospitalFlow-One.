import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * Moduli i pacientit (M10). Dizajni vjen nga moduli i pacientit ne branch-in
 * e Hates (`feature/hospitalflow-one-frontend-cloud`): serveri e gjen pacientin
 * nga llogaria e lidhur, klienti nuk dergon kurre dhomen, shtratin apo
 * identitetin; cdo kerkese ka nje celes idempotence.
 * Ketu gjithcka shkon permes RPC te Supabase (pa backend te dyte).
 */

/** M29: 'pyetje' = pyetje jo urgjente per infermieren; teksti eshte i detyrueshem. */
export const LLOJET = ['ndihme', 'uje', 'levizje', 'higjiene', 'pastrim', 'shqetesim', 'pyetje'] as const;
export type LlojiIPacientit = (typeof LLOJET)[number];

export type StatusiPublik = 'DERGUAR' | 'PRANUAR' | 'NE_PROCES' | 'PERFUNDUAR' | 'ANULUAR';

export type ShtratiIm = {
  dhoma: string;
  shtrati: string | null;
  hapur_me: string;
  infermierja: string | null;
  mjeku: string | null;
};

export type KerkesaEPacientit = {
  id: string;
  /** 'urgjent' vjen nga butoni "Kërko ndihmë tani" (M15), jo nga pllakat. */
  lloji: LlojiIPacientit | 'urgjent';
  shenimi: string | null;
  statusi: StatusiPublik;
  krijuar_me: string;
  perditesuar_me: string;
  infermierja: string | null;
  /** M29: pergjigjja qe infermierja shkroi per pacientin (jo shenimet e brendshme te stafit). */
  pergjigjja?: string | null;
  pergjigjur_me?: string | null;
  /** M34: te kush shkoi kerkesa; mungon kur serveri nuk e ka ende M34. */
  drejtuar_per?: 'PERSONI' | 'FUSHA' | 'TE_GJITHE' | null;
  drejtuar_emri?: string | null;
  drejtuar_fusha?: string | null;
};

export type RezultatiILidhjes =
  | { ok: true; dhoma: string; shtrati: string | null }
  | { ok: false; arsyeja: 'kodi_i_pavlefshem' | 'shume_tentativa' };

export type RezultatiIDergimit = { id: string; ekzistonte: boolean };

/** Gabim rrjeti: rezultati i veprimit eshte i panjohur (mund te jete ruajtur). */
export class GabimRrjeti extends Error {}

async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) {
    const mesazhi = error.message ?? '';
    if (/network|fetch failed|failed to fetch|timeout/i.test(mesazhi)) throw new GabimRrjeti(mesazhi);
    throw gabimNgaServeri(error, 'Veprimi dështoi.');
  }
  return data as T;
}

export async function merrShtratinTim(): Promise<ShtratiIm | null> {
  const r = await rpc<ShtratiIm[]>('pacienti_im');
  return r?.[0] ?? null;
}

export async function merrKerkesatEMia(): Promise<KerkesaEPacientit[]> {
  return (await rpc<KerkesaEPacientit[]>('kerkesat_e_mia_si_pacient')) ?? [];
}

export const lidhuMeKodin = (kodi: string) => rpc<RezultatiILidhjes>('lidhu_me_kodin', { p_kodi: kodi });

export const dergoKerkesen = (lloji: LlojiIPacientit, shenim: string | null, celesi: string) =>
  rpc<RezultatiIDergimit>('pacienti_kerkon', {
    p_lloji: lloji,
    p_shenim: shenim,
    p_idempotence: celesi,
  });

export const anuloKerkesenTime = (id: string) => rpc<null>('pacienti_anulon', { p_kerkesa: id });

// ---------------------------------------------------------------
// Ndihmes te paster (te testuara)
// ---------------------------------------------------------------

/** Hapat qe pacienti sheh; secili vjen nga nje veprim i konfirmuar i stafit. */
export const HAPAT: readonly StatusiPublik[] = ['DERGUAR', 'PRANUAR', 'NE_PROCES', 'PERFUNDUAR'];

/**
 * Hapi ne shiritin Regjistruar → Pranuar → Ne proces → Perfunduar (0–3), ose -1
 * per anuluar. Eskalimi te mjeku shfaqet si "Ne proces", pa detaje.
 */
export function hapiIStatusit(statusi: StatusiPublik): number {
  return HAPAT.indexOf(statusi);
}

export const eshteAktive = (statusi: StatusiPublik) => statusi !== 'PERFUNDUAR' && statusi !== 'ANULUAR';

/** Formaton kodin gjate shkrimit: shkronja te medha, pa simbole, "ABCD-EFGH". */
export function formatoKodin(hyrja: string): string {
  const pastër = hyrja.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return pastër.length > 4 ? `${pastër.slice(0, 4)}-${pastër.slice(4)}` : pastër;
}

export const kodiIPlote = (kodi: string) => kodi.replace(/-/g, '').length === 8;

/** Renditja: aktivet lart (me te rejat para), pastaj te mbyllurat. */
export function renditKerkesat(lista: readonly KerkesaEPacientit[]): KerkesaEPacientit[] {
  return [...lista].sort((a, b) => {
    const da = eshteAktive(a.statusi) ? 0 : 1;
    const db = eshteAktive(b.statusi) ? 0 : 1;
    return da - db || b.krijuar_me.localeCompare(a.krijuar_me);
  });
}

// ---------------------------------------------------------------
// M12: njoftimet dhe menyra e aksesueshme
// ---------------------------------------------------------------

/** Njoftim = nje veprim real i stafit mbi nje kerkese te pacientit (pa detaje te brendshme). */
export type NjoftimiIPacientit = {
  id: number;
  kerkesa_id: string;
  lloji: LlojiIPacientit;
  statusi: Exclude<StatusiPublik, 'DERGUAR'>;
  ndodhur_me: string;
  nga: string | null;
};

export async function merrNjoftimet(): Promise<NjoftimiIPacientit[]> {
  return (await rpc<NjoftimiIPacientit[] | null>('njoftimet_e_mia_si_pacient')) ?? [];
}

/** Sa njoftime kane ndodhur pas heres se fundit qe pacienti hapi skeden. */
export function numriIPalexuarave(lista: readonly Pick<NjoftimiIPacientit, 'ndodhur_me'>[], pareMe: string | null): number {
  if (!pareMe) return lista.length;
  const kufiri = new Date(pareMe).getTime();
  return lista.filter((n) => new Date(n.ndodhur_me).getTime() > kufiri).length;
}

/** Ne menyren e aksesueshme shfaqen vetem kater butonat kryesore. */
export const LLOJET_E_THJESHTA: readonly LlojiIPacientit[] = ['ndihme', 'uje', 'levizje', 'shqetesim'];

const CELESI_A11Y = 'hf_pacienti_aksesueshem';
const CELESI_PARE = 'hf_pacienti_njoftimet_pare';

/** Preferencat ruhen vetem ne kete pajisje (pa te dhena personale). */
function lexo(celesi: string): string | null {
  try {
    return globalThis.localStorage?.getItem(celesi) ?? null;
  } catch {
    return null;
  }
}
function ruaj(celesi: string, vlera: string) {
  try {
    globalThis.localStorage?.setItem(celesi, vlera);
  } catch {
    // Vlen vetem per kete sesion.
  }
}
export const lexoAksesueshmerine = () => lexo(CELESI_A11Y) === '1';
export const ruajAksesueshmerine = (po: boolean) => ruaj(CELESI_A11Y, po ? '1' : '0');
export const lexoNjoftimetEPara = () => lexo(CELESI_PARE);
export const ruajNjoftimetEPara = (koha: string) => ruaj(CELESI_PARE, koha);

// ---------------------------------------------------------------

// ---------------------------------------------------------------
// Stafi: pacientet e shtruar (infermierja menaxhon, mjeku lexon)
// ---------------------------------------------------------------

export type PacientiIShtruar = {
  hospitalizimi_id: string;
  kodi: string;
  dhoma: string;
  shtrati: string | null;
  hapur_me: string;
  mjeku_id: string | null;
  mjeku: string | null;
  infermierja: string | null;
  ne_ekip: boolean;
  pajisja_e_lidhur: boolean;
  kerkesa_te_hapura: number;
  /** M34: fusha e caktuar nga stafi, ose specialiteti i mjekut (`fusha_e_caktuar` = false). */
  fusha?: string | null;
  fusha_e_caktuar?: boolean;
};

export type KodiILidhjes = { kodi: string; skadon_me: string };

export async function merrPacientetEShtruar(): Promise<PacientiIShtruar[]> {
  return (await rpc<PacientiIShtruar[]>('pacientet_e_shtruar')) ?? [];
}

export const pranoPacientin = (kodi: string, dhoma: string, shtrati: string | null) =>
  rpc<unknown>('prano_pacientin', { p_kodi: kodi, p_dhoma: dhoma, p_shtrati: shtrati });

export const caktoMjekun = (hospitalizimi: string, mjeku: string) =>
  rpc<null>('cakto_mjekun', { p_hospitalizimi: hospitalizimi, p_mjeku: mjeku });

/** M34: fushen e cakton stafi; aplikacioni nuk e nxjerr nga diagnoza. */
export const caktoFushen = (hospitalizimi: string, fusha: string | null) =>
  rpc<null>('cakto_fushen_e_pacientit', { p_hospitalizimi: hospitalizimi, p_fusha: fusha });

export async function krijoKodinELidhjes(hospitalizimi: string): Promise<KodiILidhjes> {
  const r = await rpc<KodiILidhjes[]>('krijo_kodin_e_lidhjes', { p_hospitalizimi: hospitalizimi });
  if (!r?.[0]) throw new Error('Kodi nuk u krijua.');
  return r[0];
}

export const shkarkoPacientin = (hospitalizimi: string) =>
  rpc<null>('shkarko_pacientin', { p_hospitalizimi: hospitalizimi });

/** Kodi i regjistrit: vetem shkronja/shifra/-/_; pa hapesira, pra pa emra. */
export const kodiIPacientitIVlefshem = (kodi: string) => /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(kodi.trim().toUpperCase());

/** M21: vizitat e mjekut qe lidhen me kerkesat e pacientit (ora, mjeku, statusi; pa arsyen e brendshme). */
export type VizitaEPacientit = {
  id: string;
  fillon_me: string;
  mbaron_me: string;
  statusi: 'REQUESTED' | 'ACCEPTED';
  mjeku: string | null;
};

export async function merrVizitatEMia(): Promise<VizitaEPacientit[]> {
  const { data, error } = await supabase.rpc('terminet_e_pacientit');
  if (error) throw gabimNgaServeri(error, 'Vizitat nuk u lexuan.');
  return (data ?? []) as VizitaEPacientit[];
}
