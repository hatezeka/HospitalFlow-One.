import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * M15 / V-1: dokumentimi nga mjeku. Raporti dhe urdhri i terapise jane tekst i lire
 * qe e shkruan VETEM mjeku; aplikacioni nuk sugjeron, nuk ka katalog barnash dhe nuk
 * kontrollon alergji ose nderveprime. Demo, pa validim klinik.
 */

export type StatusiIRaportit = 'DRAFT' | 'KONFIRMUAR';

export type Raporti = {
  id: string;
  mjeku: string | null;
  eshte_imi: boolean;
  statusi: StatusiIRaportit;
  anamneza: string;
  ekzaminimi: string;
  diagnoza: string;
  plani: string;
  korrigjon_id: string | null;
  ndare_me_pacientin: boolean;
  krijuar_me: string;
  perditesuar_me: string;
  konfirmuar_me: string | null;
};

export type HyrjaERaportit = { anamneza: string; ekzaminimi: string; diagnoza: string; plani: string };

export type Urdhri = {
  id: string;
  mjeku: string | null;
  eshte_imi: boolean;
  preparati: string;
  doza: string;
  rruga: string;
  cdo_ore: number | null;
  udhezimet: string | null;
  fillon_me: string;
  deri_me: string | null;
  statusi: 'AKTIV' | 'NDERPRERE';
  nderprere_me: string | null;
  arsyeja_e_nderprerjes: string | null;
  ndare_me_pacientin: boolean;
  krijuar_me: string;
  dhene: number;
  pa_dhene: number;
  e_fundit: string | null;
  e_radhes: string | null;
};

export type HyrjaEUrdhrit = { preparati: string; doza: string; rruga: string; cdo_ore: number | null; udhezimet: string };

export type RaportiIPacientit = Pick<Raporti, 'id' | 'mjeku' | 'konfirmuar_me' | 'anamneza' | 'ekzaminimi' | 'diagnoza' | 'plani'>;
export type TerapiaEPacientit = Pick<
  Urdhri,
  'id' | 'preparati' | 'doza' | 'rruga' | 'cdo_ore' | 'udhezimet' | 'fillon_me' | 'deri_me' | 'statusi'
>;

/** Intervalet qe mjeku mund te zgjedhe; null = nje here. */
export const INTERVALET_E_TERAPISE: readonly (number | null)[] = [null, 4, 6, 8, 12, 24];

async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimNgaServeri(error, 'Veprimi dështoi.');
  return data as T;
}

/** Raporti mund te konfirmohet kur ka te pakten diagnozen ose planin (si serveri). */
export const raportiMundKonfirmohet = (r: Pick<HyrjaERaportit, 'diagnoza' | 'plani'>) =>
  r.diagnoza.trim().length >= 3 || r.plani.trim().length >= 3;

export const raportiEshteBosh = (r: HyrjaERaportit) =>
  !r.anamneza.trim() && !r.ekzaminimi.trim() && !r.diagnoza.trim() && !r.plani.trim();

/** Kontrolli i formes, njesoj si ne server (2–120, 1–60, 1–40, <=300). Pa asnje kontroll klinik. */
export function urdhriEshteIPlote(u: HyrjaEUrdhrit): boolean {
  const p = u.preparati.trim().length;
  const d = u.doza.trim().length;
  const r = u.rruga.trim().length;
  return (
    p >= 2 && p <= 120 && d >= 1 && d <= 60 && r >= 1 && r <= 40 && u.udhezimet.length <= 300 &&
    (u.cdo_ore === null || (Number.isInteger(u.cdo_ore) && u.cdo_ore >= 1 && u.cdo_ore <= 24))
  );
}

/** "Paracetamol 500 mg · oral" — pa interpretim. */
export const pershkrimiIUrdhrit = (u: Pick<Urdhri, 'preparati' | 'doza' | 'rruga'>) =>
  `${u.preparati} ${u.doza} · ${u.rruga}`;

export const merrRaportet = async (h: string) =>
  (await rpc<Raporti[]>('raportet_e_hospitalizimit', { p_hospitalizimi: h })) ?? [];

export const ruajRaportin = (h: string, raporti: string | null, r: HyrjaERaportit, korrigjon: string | null = null) =>
  rpc<{ id: string }>('ruaj_raportin', {
    p_hospitalizimi: h,
    p_raporti: raporti,
    p_anamneza: r.anamneza,
    p_ekzaminimi: r.ekzaminimi,
    p_diagnoza: r.diagnoza,
    p_plani: r.plani,
    p_korrigjon: korrigjon,
  });

export const konfirmoRaportin = (id: string) => rpc<unknown>('konfirmo_raportin', { p_raporti: id });
export const fshiDraftin = (id: string) => rpc<null>('fshi_draftin', { p_raporti: id });
export const ndajRaportin = (id: string, po: boolean) => rpc<unknown>('ndaj_raportin_me_pacientin', { p_raporti: id, p_po: po });

export const merrTerapite = async (h: string) =>
  (await rpc<Urdhri[]>('terapite_e_hospitalizimit', { p_hospitalizimi: h })) ?? [];

export const urdheroTerapine = (h: string, u: HyrjaEUrdhrit) =>
  rpc<{ id: string }>('urdhero_terapine', {
    p_hospitalizimi: h,
    p_preparati: u.preparati.trim(),
    p_doza: u.doza.trim(),
    p_rruga: u.rruga.trim(),
    p_cdo_ore: u.cdo_ore,
    p_udhezimet: u.udhezimet.trim() || null,
  });

/** M26: administrimet e nje urdhri (koha e planifikuar, kush, statusi, arsyeja). */
export type Administrimi = {
  detyra_id: string;
  planifikuar_me: string | null;
  statusi: 'KRIJUAR' | 'PRANUAR' | 'KRYER' | 'NUK_U_KRYE' | 'ANULUAR';
  pranuar_nga: string | null;
  mbyllur_nga: string | null;
  mbyllur_me: string | null;
  arsyeja: string | null;
};
export const merrAdministrimet = async (urdhriId: string) =>
  (await rpc<Administrimi[]>('administrimet_e_urdhrit', { p_urdhri: urdhriId })) ?? [];

export const nderpreTerapine = (id: string, arsyeja: string) =>
  rpc<unknown>('nderpre_terapine', { p_urdhri: id, p_arsyeja: arsyeja.trim() || null });
export const ndajTerapine = (id: string, po: boolean) => rpc<unknown>('ndaj_terapine_me_pacientin', { p_urdhri: id, p_po: po });

export const merrRaportetEMia = async () => (await rpc<RaportiIPacientit[]>('raportet_e_mia')) ?? [];
export const merrTerapiteEMia = async () => (await rpc<TerapiaEPacientit[]>('terapite_e_mia')) ?? [];

// ---------------- V-2: radha e perbashket e pastrimit ----------------

export const kerkoPastrimin = (p: { dhoma?: string; pershkrimi?: string; hospitalizimi?: string; iRendesishem?: boolean }) =>
  rpc<{ id: string; ekzistonte: boolean }>('kerko_pastrimin', {
    p_dhoma: p.dhoma ?? null,
    p_pershkrimi: p.pershkrimi ?? null,
    p_prioriteti: p.iRendesishem ? 'larte' : 'normal',
    p_hospitalizimi: p.hospitalizimi ?? null,
  });

export const merrPastrimin = (id: string) => rpc<unknown>('merr_pastrimin', { p_id: id });
export const perfundoPastrimin = (id: string) => rpc<unknown>('perfundo_pastrimin', { p_id: id });
/** M16: pastruesi qe e mori shenon fillimin (dhoma kalon "ne pastrim"). */
export const filloPastrimin = (id: string) => rpc<unknown>('fillo_pastrimin', { p_id: id });

export type BurimiIPastrimit = 'PASTRUES' | 'PACIENT' | 'STAF';

/** Cfare veprimi i takon pastruesit per nje kerkese te radhes se perbashket. */
export function veprimiIPastruesit(
  k: { burimi?: string | null; statusi: string; marre_nga?: string | null; filluar_me?: string | null },
  userId: string
): 'personale' | 'merre' | 'fillo' | 'kryeje' | 'e_marre' | 'asnje' {
  if (!k.burimi || k.burimi === 'PASTRUES') return 'personale';
  if (k.statusi === 'perfunduar') return 'asnje';
  if (!k.marre_nga) return k.statusi === 'ne_pritje' ? 'merre' : 'asnje';
  if (k.marre_nga !== userId) return 'e_marre';
  // M16: Merre → Fillo pastrimin → U krye.
  return k.filluar_me ? 'kryeje' : 'fillo';
}

// ---------------- V-4: ndihma urgjente ----------------

export const kerkoNdihmeUrgjente = () => rpc<{ id: string; ekzistonte: boolean }>('pacienti_kerkon_ndihme_urgjente');

/** M32: pacienti konfirmon me QR ku ndodhet, per kerkesen e vet urgjente te hapur. */
export const konfirmoVendinEUrgjences = (kodi: string) =>
  rpc<{ id: string; emri: string; konfirmuar_me: string }>('konfirmo_vendin_e_urgjences', { p_kodi: kodi });

/** Kerkesat urgjente te pacienteve (te pa-mbyllura) dalin te parat; renditja tjeter mbetet. */
export function urgjentetTeParat<T extends { lloji_pacientit?: string | null; statusi: string }>(lista: readonly T[]): T[] {
  const urgjente = (k: T) => eshteUrgjenteEHapur(k);
  return [...lista.filter(urgjente), ...lista.filter((k) => !urgjente(k))];
}

export const eshteUrgjenteEHapur = (k: { lloji_pacientit?: string | null; statusi: string }) =>
  k.lloji_pacientit === 'urgjent' && k.statusi !== 'COMPLETED' && k.statusi !== 'CANCELLED';
