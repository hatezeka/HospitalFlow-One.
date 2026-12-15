import { supabase } from '../../../lib/supabase';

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
};

export type Kolegu = { id: string; emri: string | null; roli: 'NURSE' | 'HEAD_NURSE' | 'DOCTOR' };

async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw new Error(error.message || 'Veprimi dështoi.');
  return data as T;
}

export async function merrLokacionet(): Promise<Lokacioni[]> {
  const { data, error } = await supabase
    .from('lokacionet')
    .select('id, lloji, prind_id, kodi, emri, udhezimet, aksesueshem, aktiv')
    .eq('aktiv', true)
    .order('kodi')
    .limit(1000);
  if (error) throw new Error(error.message);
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
}) =>
  rpc<{ id: string }>('dergo_ftesen', {
    p_destinacioni: p.destinacioni,
    p_qellimi: p.qellimi,
    p_hospitalizimi: p.hospitalizimi ?? null,
    p_marresi: p.marresi ?? null,
    p_shenimi: p.shenimi ?? null,
    p_ora: p.ora ?? null,
    p_skadon_pas_minutash: p.skadonPasMinutash ?? 120,
    p_termini: null,
  });

export const merrFtesatEMia = async () => (await rpc<Ftesa[]>('ftesat_e_mia')) ?? [];
export const merrFtesatEDerguara = async () => (await rpc<FtesaEDerguar[]>('ftesat_e_derguara')) ?? [];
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
