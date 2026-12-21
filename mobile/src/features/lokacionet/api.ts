import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * Lokacionet dhe ftesat (M13 / N1). Vendi zgjidhet me dore nga hierarkia;
 * aplikacioni nuk perdor GPS dhe nuk ndjek askend. Shkrimi vetem me RPC.
 */

export type LlojiILokacionit = 'SPITALI' | 'NDERTESA' | 'KATI' | 'REPARTI' | 'DHOMA' | 'SHTRATI';
export const NIVELET: readonly LlojiILokacionit[] = ['SPITALI', 'NDERTESA', 'KATI', 'REPARTI', 'DHOMA', 'SHTRATI'];

export type Lokacioni = {
  id: string;
  lloji: LlojiILokacionit;
  prind_id: string | null;
  kodi: string;
  emri: string;
  udhezimet: string | null;
  aksesueshem: boolean;
  aktiv: boolean;
  /** Kodi i rastesishem qe vihet ne QR (stafi e lexon; pacienti jo). */
  kodi_publik?: string;
};

export type Qellimi = 'KONSULTE' | 'EKZAMINIM' | 'TAKIM_ME_STAF' | 'TJETER';
export const QELLIMET: readonly Qellimi[] = ['KONSULTE', 'EKZAMINIM', 'TAKIM_ME_STAF', 'TJETER'];

export type StatusiIFteses = 'DERGUAR' | 'PARE' | 'KONFIRMUAR' | 'ARRITUR' | 'ANULUAR' | 'SKADUAR';

export type HapIRruges = { lloji: LlojiILokacionit; emri: string; udhezimet: string | null; aksesueshem: boolean };

/** Ftesa sic e sheh marresi. */
export type Ftesa = {
  id: string;
  derguesi: string | null;
  qellimi: Qellimi;
  shenimi: string | null;
  ora_e_takimit: string | null;
  statusi: StatusiIFteses;
  krijuar_me: string;
  skadon_me: string;
  arritur_me: string | null;
  /** MANUALE ose QR_E_VERIFIKUAR (M14). */
  menyra_e_arritjes?: 'MANUALE' | 'QR_E_VERIFIKUAR' | null;
  destinacioni: string;
  rruga: HapIRruges[];
  kerkon_shoqerim: boolean;
  shoqerimi_statusi: string | null;
};

/** Ftesa sic e sheh derguesi (pacienti me kod dhe dhome, pa emer). */
export type FtesaEDerguar = {
  id: string;
  marresi: string | null;
  eshte_pacient: boolean;
  destinacioni: string;
  qellimi: Qellimi;
  ora_e_takimit: string | null;
  statusi: StatusiIFteses;
  krijuar_me: string;
  skadon_me: string;
  arritur_me: string | null;
  kerkon_shoqerim: boolean;
  hospitalizimi_id: string | null;
  /** Lexohet nga tabela (RLS: derguesi sheh rreshtat e vet). */
  menyra_e_arritjes?: 'MANUALE' | 'QR_E_VERIFIKUAR' | null;
};

export type Kolegu = { id: string; emri: string | null; roli: 'NURSE' | 'HEAD_NURSE' | 'DOCTOR' };

async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimNgaServeri(error, 'Veprimi dështoi.');
  return data as T;
}

export async function merrLokacionet(): Promise<Lokacioni[]> {
  const { data, error } = await supabase
    .from('lokacionet')
    .select('id, lloji, prind_id, kodi, emri, udhezimet, aksesueshem, aktiv, kodi_publik')
    .eq('aktiv', true)
    .order('kodi')
    .limit(1000);
  if (error) throw gabimNgaServeri(error);
  return (data ?? []) as Lokacioni[];
}

export const merrKolleget = async () => (await rpc<Kolegu[]>('kolleget_per_ftese')) ?? [];
export const merrShoqerimin = (h: string) => rpc<boolean>('shoqerimi_i_pacientit', { p_hospitalizimi: h });
export const vendosShoqerimin = (h: string, po: boolean) =>
  rpc<boolean>('vendos_shoqerimin', { p_hospitalizimi: h, p_nevojitet: po });

export const dergoFtesen = (p: {
  destinacioni: string;
  qellimi: Qellimi;
  hospitalizimi?: string;
  marresi?: string;
  shenimi?: string | null;
  ora?: string | null;
  skadonPasMinutash?: number;
  /** Termini mjek–infermiere (M6) per takimin ne zyre; serveri kontrollon qe u perket te dyve. */
  termini?: string;
}) =>
  rpc<{ id: string }>('dergo_ftesen', {
    p_destinacioni: p.destinacioni,
    p_qellimi: p.qellimi,
    p_hospitalizimi: p.hospitalizimi ?? null,
    p_marresi: p.marresi ?? null,
    p_shenimi: p.shenimi ?? null,
    p_ora: p.ora ?? null,
    p_skadon_pas_minutash: p.skadonPasMinutash ?? 120,
    p_termini: p.termini ?? null,
  });

export const merrFtesatEMia = async () => (await rpc<Ftesa[]>('ftesat_e_mia')) ?? [];
export async function merrFtesatEDerguara(): Promise<FtesaEDerguar[]> {
  const lista = (await rpc<FtesaEDerguar[]>('ftesat_e_derguara')) ?? [];
  const arritura = lista.filter((f) => f.statusi === 'ARRITUR').map((f) => f.id);
  if (arritura.length === 0) return lista;
  // RLS: derguesi lexon rreshtat e vet; nese deshton, thjesht nuk shfaqet "me QR".
  const { data } = await supabase.from('ftesat_e_lokacionit').select('id, menyra_e_arritjes').in('id', arritura);
  const menyrat = new Map((data ?? []).map((r) => [r.id as string, r.menyra_e_arritjes as FtesaEDerguar['menyra_e_arritjes']]));
  return lista.map((f) => ({ ...f, menyra_e_arritjes: menyrat.get(f.id) ?? null }));
}
export const hapFtesen = (id: string) => rpc<Ftesa>('hap_ftesen', { p_ftesa: id });
export const konfirmoFtesen = (id: string) => rpc<Ftesa>('konfirmo_ftesen', { p_ftesa: id });
export const shenjoArritjen = (id: string) => rpc<unknown>('shenjo_arritjen', { p_ftesa: id });
export const anuloFtesen = (id: string) => rpc<unknown>('anulo_ftesen', { p_ftesa: id });
export const kerkoShoqerim = (id: string) => rpc<Ftesa>('kerko_shoqerim', { p_ftesa: id });

// ---------------------------------------------------------------
// Ndihmes te paster (te testuara)
// ---------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const eshteUuid = (v: string | null | undefined): v is string => !!v && UUID.test(v);

/** Link-u mbart vetem id-ne opake; serveri vendos kush e sheh. */
export const linkuIFteses = (id: string) => `hospitalflow://ftesa/${id}`;

/** Kthen id-ne e ftesës nga nje link `hospitalflow://ftesa/<uuid>` ose `/ftesa/<uuid>`; perndryshe null. */
export function lexoLinkunEFteses(url: string): string | null {
  const m = /^(?:hospitalflow:\/\/|\/)ftesa\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(url.trim());
  return m && eshteUuid(m[1]) ? m[1].toLowerCase() : null;
}

// --- N2: QR ne deren e vendit -------------------------------------------
// QR-ja mbart vetem kodin publik te rastesishem (p.sh. LK-3F2B8C1E), asnje emer.

const KODI_I_VENDIT = /^LK-[0-9A-F]{8}$/;

export const linkuIVendit = (kodi: string) => `hospitalflow://vend/${kodi}`;

/** Kodi i vendit nga permbajtja e QR-se, nga link-u ose nga teksti i shtypur; perndryshe null. */
export function kodiIVendit(teksti: string | null | undefined): string | null {
  if (!teksti) return null;
  const t = teksti.trim();
  const m = /^(?:hospitalflow:\/\/|\/)vend\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(t);
  const kodi = (m ? m[1] : t).toUpperCase();
  return KODI_I_VENDIT.test(kodi) ? kodi : null;
}

export type RezultatiISkanimit =
  | { ok: false; arsyeja: 'nuk_u_gjet' | 'shume_tentativa' }
  | { ok: true; vendi: string; rruga: HapIRruges[]; verifikuar: boolean; ftesa: Ftesa | null };

/** Dergon vetem tekstin e kodit; asnje foto. */
export const skanoVendin = (kodi: string) => rpc<RezultatiISkanimit>('skano_vendin', { p_kodi: kodi });

export const eshteEHapur = (s: StatusiIFteses) => s === 'DERGUAR' || s === 'PARE' || s === 'KONFIRMUAR';

/** Statusi qe shfaqet: ftesa e hapur pertej afatit shihet si e skaduar edhe para se serveri ta shenoje. */
export function statusiEfektiv(f: Pick<Ftesa, 'statusi' | 'skadon_me'>, tani: number): StatusiIFteses {
  return eshteEHapur(f.statusi) && new Date(f.skadon_me).getTime() <= tani ? 'SKADUAR' : f.statusi;
}

/** Rruga eshte pa shkalle vetem kur cdo nivel eshte i aksesueshem. */
export const rrugaPaShkalle = (rruga: readonly Pick<HapIRruges, 'aksesueshem'>[]) =>
  rruga.length > 0 && rruga.every((h) => h.aksesueshem);

/** Hapat qe i tregohen njeriut: pa nivelin e spitalit (ai eshte tashme aty). */
export const hapatEUdhezimit = <T extends Pick<HapIRruges, 'lloji'>>(rruga: readonly T[]) =>
  rruga.filter((h) => h.lloji !== 'SPITALI');

/** Femijet aktive te nje lokacioni, renditur sipas kodit (numrat sipas vleres). */
export function femijet(lista: readonly Lokacioni[], prind: string | null): Lokacioni[] {
  return lista
    .filter((l) => l.prind_id === prind && l.aktiv)
    .sort((a, b) => a.kodi.localeCompare(b.kodi, undefined, { numeric: true }));
}

/** Statusi i kerkeses se shoqerimit ne fjalet e pacientit (si ne M10). */
/** Vendi dhe gjithe vendet brenda tij, sipas pemes (per etiketat QR). Spitali nuk merr etikete. */
export function pasardhesit(lista: readonly Lokacioni[], id: string): Lokacioni[] {
  const rrenja = lista.find((l) => l.id === id && l.aktiv);
  if (!rrenja) return [];
  const rezultati: Lokacioni[] = [];
  const shko = (l: Lokacioni) => {
    if (l.lloji !== 'SPITALI') rezultati.push(l);
    femijet(lista, l.id).forEach(shko);
  };
  shko(rrenja);
  return rezultati;
}

/**
 * Dhoma qe i perket tekstit te lire (p.sh. "102"), me te njejtin rregull si serveri (M13):
 * vetem kur ka saktesisht nje dhome aktive me ate kod. Perndryshe null (teksti mbetet si eshte).
 */
export function gjejDhomen(lista: readonly Lokacioni[], teksti: string | null | undefined): Lokacioni | null {
  const k = (teksti ?? '').trim().toLowerCase();
  if (!k) return null;
  const gjetur = lista.filter((l) => l.lloji === 'DHOMA' && l.aktiv && l.kodi.toLowerCase() === k);
  return gjetur.length === 1 ? gjetur[0] : null;
}

/** Rruga nga lista lokale: nga ndertesa deri te vendi (pa spitalin). */
export function rrugaNgaLista(lista: readonly Lokacioni[], vendi: Lokacioni): Lokacioni[] {
  const rruga: Lokacioni[] = [];
  let l: Lokacioni | undefined = vendi;
  while (l && rruga.length < NIVELET.length) {
    if (l.lloji !== 'SPITALI') rruga.unshift(l);
    const prindi: string | null = l.prind_id;
    l = lista.find((x) => x.id === prindi);
  }
  return rruga;
}

/** Reparti ku ndodhet vendi (ose vete vendi nese eshte repart). */
export function repartiI(lista: readonly Lokacioni[], vendi: Lokacioni | null): Lokacioni | null {
  return vendi ? (rrugaNgaLista(lista, vendi).find((l) => l.lloji === 'REPARTI') ?? null) : null;
}

/**
 * Afati i ftesës per nje termin (minuta): deri 30 min pas mbarimit, brenda 15 min – 24 ore.
 * null kur termini ka mbaruar ose fillon pas me shume se 24 oresh (ftesa nuk do ta mbulonte).
 */
export function afatiPerTerminin(fillon: string, mbaron: string, tani: number): number | null {
  const f = Date.parse(fillon);
  const m = Date.parse(mbaron);
  if (!(m > tani) || f - tani > 24 * 3600000) return null;
  return Math.min(1440, Math.max(15, Math.ceil((m - tani) / 60000) + 30));
}

export function statusiIShoqerimit(s: string | null): 'DERGUAR' | 'PRANUAR' | 'NE_PROCES' | 'PERFUNDUAR' | 'ANULUAR' | null {
  switch (s) {
    case null:
      return null;
    case 'PENDING':
      return 'DERGUAR';
    case 'ACCEPTED':
      return 'PRANUAR';
    case 'COMPLETED':
      return 'PERFUNDUAR';
    case 'CANCELLED':
      return 'ANULUAR';
    default:
      return 'NE_PROCES';
  }
}
