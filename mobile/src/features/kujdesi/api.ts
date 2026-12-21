import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

// ---------------------------------------------------------------
// Tipet (pasqyrojne tabelat e supabase/migrations/20261125000000_m5_motori_kerkesave.sql)
// ---------------------------------------------------------------

export type Roli =
  | 'ADMIN'
  | 'DOCTOR'
  | 'NURSE'
  | 'HEAD_NURSE'
  | 'PATIENT'
  | 'CLEANER'
  | 'RECEPTIONIST'
  | 'PHARMACIST';

export type StatusiKerkeses =
  | 'PENDING'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'ESCALATED'
  | 'DOCTOR_RESPONDED'
  | 'FOLLOW_UP'
  | 'COMPLETED'
  | 'CANCELLED';

export type StatusiEskalimit =
  | 'PENDING_REVIEW'
  | 'ACCEPTED'
  | 'RESPONDED'
  | 'ACKNOWLEDGED'
  /** M17: mjeku nuk e mori (me arsye); kerkesa kthehet te infermierja. */
  | 'REFUZUAR';

export type Prioriteti = 'ulet' | 'normal' | 'larte';

export type Kerkesa = {
  id: string;
  kategoria: string;
  dhoma: string;
  shtrati: string | null;
  pacienti_etiketa: string | null;
  pershkrimi: string;
  prioriteti: Prioriteti;
  statusi: StatusiKerkeses;
  krijuar_nga: string;
  infermieri_id: string | null;
  krijuar_me: string;
  perditesuar_me: string;
  /** M10: pacienti i shtruar, kur kerkesa lidhet me nje hospitalizim. */
  hospitalizimi_id?: string | null;
  /** M10/M15: lloji i kerkeses se pacientit; 'urgjent' = "Kërko ndihmë tani". */
  lloji_pacientit?: string | null;
  /** M29: pergjigjja e shkruar per pacientin (e vetmja qe pacienti sheh nga stafi). */
  pergjigjja_per_pacientin?: string | null;
  pergjigjur_pacientit_me?: string | null;
  /** M32: vendi i kerkeses urgjente dhe burimi i tij (dhoma e caktuar ose QR i pacientit). */
  vendi_lokacioni_id?: string | null;
  vendi_burimi?: 'DHOMA_E_CAKTUAR' | 'QR' | null;
  vendi_konfirmuar_me?: string | null;
};

/** M29: infermierja i pergjigjet pacientit; serveri pranon vetem kerkesat e pacientit. */
export async function pergjigjuPacientit(kerkesaId: string, teksti: string): Promise<void> {
  const { error } = await supabase.rpc('pergjigju_pacientit', { p_kerkesa: kerkesaId, p_teksti: teksti.trim() });
  if (error) throw gabimNgaServeri(error);
}

export type Eskalimi = {
  id: string;
  kerkesa_id: string;
  infermieri_id: string;
  mjeku_id: string;
  arsyeja: string;
  prioriteti: Prioriteti;
  statusi: StatusiEskalimit;
  krijuar_me: string;
  pranuar_me: string | null;
  refuzuar_me?: string | null;
  arsyeja_e_refuzimit?: string | null;
  /** M26: SBAR (mungon te eskalimet e vjetra me arsye te lire). */
  sbar_situata?: string | null;
  sbar_sfondi?: string | null;
  sbar_vleresimi?: string | null;
  sbar_kerkesa?: string | null;
};

export type Sbar = { situata: string; sfondi: string; vleresimi: string; kerkesa: string };

/** Teksti i perbere, i njejte me ate qe ruan serveri ne `arsyeja` (S/B/A/R, pa fushat bosh). */
export const tekstiISbar = (s: Sbar) =>
  [
    ['S', s.situata],
    ['B', s.sfondi],
    ['A', s.vleresimi],
    ['R', s.kerkesa],
  ]
    .filter(([, v]) => v.trim())
    .map(([k, v]) => `${k}: ${v.trim()}`)
    .join('\n');

export type EskalimiMeKerkese = Eskalimi & { kerkesa: Kerkesa | null };

export type Pergjigjja = {
  id: string;
  eskalimi_id: string;
  mjeku_id: string;
  kategoria: string;
  pergjigjja: string;
  versioni: number;
  krijuar_me: string;
};

export type Konfirmimi = {
  id: string;
  pergjigjja_id: string;
  infermieri_id: string;
  konfirmuar_me: string;
};

export type Historia = {
  id: number;
  kerkesa_id: string;
  statusi_vjeter: string | null;
  statusi_ri: string;
  aktori_id: string;
  shenim: string | null;
  ndodhur_me: string;
};

export type DetajetEKerkeses = {
  kerkesa: Kerkesa;
  historia: Historia[];
  eskalimet: Eskalimi[];
  pergjigjet: Pergjigjja[];
  konfirmimet: Konfirmimi[];
};

// ---------------------------------------------------------------
// Gabimet: mesazh i kuptueshem, asnjehere sukses i rreme (AC-21)
// ---------------------------------------------------------------

function gabimi(error: { message?: string; code?: string } | null | undefined): Error {
  return gabimNgaServeri(error);
}

async function rpc<T>(emri: string, parametrat: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimi(error);
  return data as T;
}

// ---------------------------------------------------------------
// Leximi
// ---------------------------------------------------------------

export async function merrRolin(userId: string): Promise<Roli | null> {
  const { data, error } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw gabimi(error);
  return (data?.role as Roli | undefined) ?? null;
}

export async function merrKerkesat(): Promise<Kerkesa[]> {
  const { data, error } = await supabase
    .from('service_requests')
    .select('*')
    .order('krijuar_me', { ascending: false })
    .limit(200);

  if (error) throw gabimi(error);
  return (data ?? []) as Kerkesa[];
}

export async function merrEskalimet(): Promise<EskalimiMeKerkese[]> {
  const { data, error } = await supabase
    .from('task_escalations')
    .select('*, kerkesa:service_requests(*)')
    .order('krijuar_me', { ascending: false })
    .limit(200);

  if (error) throw gabimi(error);
  return (data ?? []) as EskalimiMeKerkese[];
}

export async function merrDetajet(kerkesaId: string): Promise<DetajetEKerkeses> {
  const [kerkesa, historia, eskalimet] = await Promise.all([
    supabase.from('service_requests').select('*').eq('id', kerkesaId).maybeSingle(),
    supabase
      .from('task_status_history')
      .select('*')
      .eq('kerkesa_id', kerkesaId)
      .order('ndodhur_me', { ascending: true }),
    supabase
      .from('task_escalations')
      .select('*')
      .eq('kerkesa_id', kerkesaId)
      .order('krijuar_me', { ascending: true }),
  ]);

  if (kerkesa.error) throw gabimi(kerkesa.error);
  if (historia.error) throw gabimi(historia.error);
  if (eskalimet.error) throw gabimi(eskalimet.error);
  if (!kerkesa.data) throw new Error('Kërkesa nuk u gjet ose nuk ke qasje në të.');

  const eskalimiIds = (eskalimet.data ?? []).map((e) => e.id as string);
  let pergjigjet: Pergjigjja[] = [];
  let konfirmimet: Konfirmimi[] = [];

  if (eskalimiIds.length > 0) {
    const p = await supabase
      .from('doctor_responses')
      .select('*')
      .in('eskalimi_id', eskalimiIds)
      .order('krijuar_me', { ascending: true });
    if (p.error) throw gabimi(p.error);
    pergjigjet = (p.data ?? []) as Pergjigjja[];

    if (pergjigjet.length > 0) {
      const k = await supabase
        .from('response_acknowledgments')
        .select('*')
        .in('pergjigjja_id', pergjigjet.map((x) => x.id));
      if (k.error) throw gabimi(k.error);
      konfirmimet = (k.data ?? []) as Konfirmimi[];
    }
  }

  return {
    kerkesa: kerkesa.data as Kerkesa,
    historia: (historia.data ?? []) as Historia[],
    eskalimet: (eskalimet.data ?? []) as Eskalimi[],
    pergjigjet,
    konfirmimet,
  };
}

/** Emrat e stafit (vetem per rolet e stafit; pacientet kthejne liste bosh). */
export async function merrEmrat(ids: string[]): Promise<Record<string, string>> {
  const unike = Array.from(new Set(ids.filter(Boolean)));
  if (unike.length === 0) return {};
  try {
    const rreshtat = await rpc<{ id: string; emri: string }[]>('emrat_e_stafit', {
      p_ids: unike,
    });
    return Object.fromEntries(rreshtat.map((r) => [r.id, r.emri]));
  } catch {
    return {};
  }
}

export function merrMjeket() {
  return rpc<{ id: string; emri: string }[]>('mjeket_e_disponueshem', {});
}

// ---------------------------------------------------------------
// Veprimet (vetem permes RPC)
// ---------------------------------------------------------------

export function krijoKerkese(p: {
  kategoria: string;
  dhoma: string;
  pershkrimi: string;
  prioriteti: Prioriteti;
  shtrati?: string;
  idempotence: string;
}) {
  return rpc<Kerkesa>('krijo_kerkese', {
    p_kategoria: p.kategoria,
    p_dhoma: p.dhoma,
    p_pershkrimi: p.pershkrimi,
    p_prioriteti: p.prioriteti,
    p_shtrati: p.shtrati ?? null,
    // Aplikacioni nuk ruan te dhena pacienti.
    p_pacienti: null,
    p_idempotence: p.idempotence,
  });
}

export const pranoKerkesen = (id: string) => rpc<Kerkesa>('prano_kerkesen', { p_kerkesa: id });
export const filloKerkesen = (id: string) => rpc<Kerkesa>('fillo_kerkesen', { p_kerkesa: id });
export const perfundoKerkesen = (id: string) => rpc<Kerkesa>('perfundo_kerkesen', { p_kerkesa: id });

export const eskaloTeMjeku = (kerkesaId: string, mjekuId: string, arsyeja: string) =>
  rpc<Eskalimi>('eskalo_te_mjeku', {
    p_kerkesa: kerkesaId,
    p_mjeku: mjekuId,
    p_arsyeja: arsyeja,
  });

/**
 * M26: eskalimi me SBAR. Serveri ben te njejtat kontrolle si eskalo_te_mjeku.
 * Nese serveri nuk e ka ende M26 (funksioni mungon), dergohet i njejti tekst si arsye e lire.
 */
export async function eskaloMeSbar(kerkesaId: string, mjekuId: string, s: Sbar): Promise<Eskalimi> {
  const { data, error } = await supabase.rpc('eskalo_me_sbar', {
    p_kerkesa: kerkesaId,
    p_mjeku: mjekuId,
    p_situata: s.situata.trim(),
    p_sfondi: s.sfondi.trim() || null,
    p_vleresimi: s.vleresimi.trim() || null,
    p_kerkesa_tekst: s.kerkesa.trim(),
  });
  if (error?.code === 'PGRST202') return eskaloTeMjeku(kerkesaId, mjekuId, tekstiISbar(s));
  if (error) throw gabimi(error);
  return data as Eskalimi;
}

export const mjekuPranon = (eskalimiId: string) =>
  rpc<Eskalimi>('mjeku_pranon_eskalimin', { p_eskalimi: eskalimiId });

/** M17: mjeku nuk mund ta marre eskalimin (p.sh. s'eshte ne turn); arsyeja 5–300 shkronja. */
export const mjekuRefuzon = (eskalimiId: string, arsyeja: string) =>
  rpc<Eskalimi>('mjeku_refuzon_eskalimin', { p_eskalimi: eskalimiId, p_arsyeja: arsyeja });

/** M17: kryeinfermierja ia kalon kerkesen ose detyren nje infermiereje tjeter. */
export const ricaktoKerkesen = (kerkesaId: string, infermierjaId: string) =>
  rpc<Kerkesa>('ricakto_kerkesen', { p_kerkesa: kerkesaId, p_infermierja: infermierjaId });
export const ricaktoDetyren = (detyraId: string, infermierjaId: string) =>
  rpc<unknown>('ricakto_detyren', { p_detyra: detyraId, p_infermierja: infermierjaId });
export type InfermierjaPerRicaktim = {
  user_id: string;
  emri: string;
  roli: string;
  disponueshmeria: string | null;
  reparti: string | null;
};
export const infermieretPerRicaktim = async () =>
  (await rpc<InfermierjaPerRicaktim[] | null>('infermieret_per_ricaktim', {})) ?? [];
/** Kerkesat qe kryeinfermierja mund t'i ricaktoje (si serveri). */
export const mundTeRicaktohet = (statusi: StatusiKerkeses) =>
  statusi === 'ACCEPTED' || statusi === 'IN_PROGRESS' || statusi === 'FOLLOW_UP';

export const mjekuPergjigjet = (eskalimiId: string, kategoria: string, pergjigjja: string) =>
  rpc<Pergjigjja>('mjeku_pergjigjet', {
    p_eskalimi: eskalimiId,
    p_kategoria: kategoria,
    p_pergjigjja: pergjigjja,
  });

export const infermieriKonfirmon = (pergjigjjaId: string) =>
  rpc<Kerkesa>('infermieri_konfirmon', { p_pergjigjja: pergjigjjaId });

/** Anulimi (M8): kush mund te anuloje dhe arsyeja verifikohen ne server. */
export const anuloKerkesen = (kerkesaId: string, arsyeja: string) =>
  rpc<Kerkesa>('anulo_kerkesen', { p_kerkesa: kerkesaId, p_arsyeja: arsyeja });

/** Celes idempotence qe nje kerkese te mos dublikohet kur dergohet perseri. */
export function celesIRi(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ---------------------------------------------------------------
// M6 — Profilet, orari i mjekut dhe terminet
// ---------------------------------------------------------------

export const SPECIALITETET = [
  'kirurgji',
  'dermatologji',
  'kardiologji',
  'neurologji',
  'pediatri',
  'ortopedi',
  'interne',
  'gjinekologji',
  'orl',
  'gastroenterologji',
  'oftalmologji',
] as const;
export type Specialiteti = (typeof SPECIALITETET)[number];

export type Profili = { emri: string; mbiemri: string; specialiteti: Specialiteti | null };

export type MjekuMeSpecialitet = {
  id: string;
  emri: string;
  mbiemri: string;
  specialiteti: Specialiteti;
};

/** dita_javes: 1 = e hene ... 7 = e diel. Oret ne formatin "08:00:00". */
export type OrariIPunes = { dita_javes: number; fillon: string; mbaron: string };

export type StatusiTerminit = 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';

export type Termini = {
  id: string;
  mjeku_id: string;
  infermieri_id: string;
  fillon_me: string;
  mbaron_me: string;
  arsyeja: string;
  statusi: StatusiTerminit;
  krijuar_me: string;
  vendosur_me: string | null;
  /** M8: kush e anuloi terminin. */
  anuluar_nga?: string | null;
};

/** Profili i perdoruesit. Kthen null nese migrimi M6 ende nuk eshte ekzekutuar. */
export async function merrProfilin(): Promise<Profili | null> {
  try {
    const r = await rpc<Profili[]>('profili_im', {});
    return r?.[0] ?? null;
  } catch {
    return null;
  }
}

export const merrMjeketSipasSpecialitetit = () =>
  rpc<MjekuMeSpecialitet[]>('mjeket_sipas_specialitetit', {});

export async function merrOrarin(mjekuId: string): Promise<OrariIPunes[]> {
  const { data, error } = await supabase
    .from('doctor_schedules')
    .select('dita_javes, fillon, mbaron')
    .eq('mjeku_id', mjekuId);
  if (error) throw gabimi(error);
  return (data ?? []) as OrariIPunes[];
}

/** Terminet ku perdoruesi eshte pjesemarres (RLS), nga sot e tutje. */
export async function merrTerminet(ngaData: Date): Promise<Termini[]> {
  const { data, error } = await supabase
    .from('appointments')
    .select('*')
    .gte('fillon_me', ngaData.toISOString())
    .order('fillon_me', { ascending: true })
    .limit(300);
  if (error) throw gabimi(error);
  return (data ?? []) as Termini[];
}

/** Oret e lira (30 min) te mjekut per daten "YYYY-MM-DD". */
export async function merrOretELira(mjekuId: string, data: string): Promise<string[]> {
  const r = await rpc<{ fillon_me: string }[]>('oret_e_lira', { p_mjeku: mjekuId, p_data: data });
  return (r ?? []).map((x) => x.fillon_me);
}

export const kerkoTermin = (mjekuId: string, fillonMe: string, arsyeja: string) =>
  rpc<string>('kerko_termin', { p_mjeku: mjekuId, p_fillon: fillonMe, p_arsyeja: arsyeja });

export const vendosTerminin = (terminId: string, pranon: boolean) =>
  rpc<null>('mjeku_vendos_terminin', { p_termin: terminId, p_pranon: pranon });

/** Anulimi i terminit (M8): infermierja (ne pritje/pranuar) ose mjeku (pranuar). */
export const anuloTerminin = (terminId: string) => rpc<null>('anulo_terminin', { p_termin: terminId });
