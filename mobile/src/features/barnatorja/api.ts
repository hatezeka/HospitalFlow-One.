import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

// ---------------------------------------------------------------
// M35: barnatorja e spitalit. Tipet ndjekin supabase/migrations/20270113000000_m35_barnatorja.sql.
// Statusin, sasine ne stok dhe lejet i vendos gjithmone serveri.
// Lista e stokut eshte DEMO: nuk eshte katalog barnash; aplikacioni nuk sugjeron barna.
// ---------------------------------------------------------------

export const STATUSET_E_FURNIZIMIT = ['KERKUAR', 'NE_PERGATITJE', 'GATI', 'DERGUAR', 'MARRE', 'NUK_KA', 'ANULUAR'] as const;
export type StatusiIFurnizimit = (typeof STATUSET_E_FURNIZIMIT)[number];
export type VeprimiIBarnatores = 'PERGATIT' | 'GATI' | 'DERGO' | 'NUK_KA';

export type Furnizimi = {
  id: string;
  statusi: StatusiIFurnizimit;
  urdhri_id: string;
  preparati: string;
  doza: string;
  rruga: string;
  cdo_ore: number | null;
  udhezimet: string | null;
  urdhri_aktiv: boolean;
  kodi: string;
  dhoma: string;
  shtrati: string | null;
  reparti: string | null;
  mjeku: string | null;
  barna_id: string | null;
  barna: string | null;
  njesia: string | null;
  sasia: number | null;
  arsyeja: string | null;
  barnatori: string | null;
  krijuar_me: string;
  perditesuar_me: string;
};

export type BarnaEStokut = {
  id: string;
  emri: string;
  forma: string | null;
  njesia: string;
  sasia: number;
  minimumi: number;
  aktive: boolean;
  demo: boolean;
  e_ulet: boolean;
  perditesuar_me: string;
};

export type LevizjaEStokut = { ndryshimi: number; sasia_pas: number; arsyeja: string; kush: string | null; krijuar_me: string };

/** Ajo qe mjeku dhe infermierja shohin per urdhrin: vetem statusi, pa stokun. */
export type FurnizimiIUrdhrit = {
  urdhri_id: string;
  id: string;
  statusi: StatusiIFurnizimit;
  arsyeja: string | null;
  perditesuar_me: string;
  derguar_me: string | null;
  marre_me: string | null;
};

async function rpc<T>(emri: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(emri, args);
  if (error) throw gabimNgaServeri(error);
  return data as T;
}

export const merrRadhen = async () => (await rpc<Furnizimi[] | null>('barnatorja_radha')) ?? [];
export const vepro = (id: string, veprimi: VeprimiIBarnatores, opsione: { barna?: string | null; sasia?: number | null; arsyeja?: string } = {}) =>
  rpc<StatusiIFurnizimit>('barnatorja_vepro', {
    p_id: id,
    p_veprimi: veprimi,
    p_barna: opsione.barna ?? null,
    p_sasia: opsione.sasia ?? null,
    p_arsyeja: opsione.arsyeja ?? null,
  });

export const merrStokun = async () => (await rpc<BarnaEStokut[] | null>('barnatorja_stoku')) ?? [];
export const ruajBarnen = (b: { id: string | null; emri: string; forma: string; njesia: string; minimumi: number; aktive: boolean }) =>
  rpc<string>('barnatorja_ruaj_barnen', {
    p_id: b.id,
    p_emri: b.emri,
    p_forma: b.forma,
    p_njesia: b.njesia,
    p_minimumi: b.minimumi,
    p_aktive: b.aktive,
  });
export const ndryshoSasine = (id: string, ndryshimi: number, arsyeja: string) =>
  rpc<number>('barnatorja_ndrysho_sasine', { p_id: id, p_ndryshimi: ndryshimi, p_arsyeja: arsyeja });
export const merrLevizjet = async (id: string) => (await rpc<LevizjaEStokut[] | null>('barnatorja_levizjet', { p_barna: id })) ?? [];

// Mjeku dhe infermierja.
export const merrFurnizimetEUrdhrave = async (hospitalizimi: string) =>
  (await rpc<FurnizimiIUrdhrit[] | null>('furnizimet_e_hospitalizimit', { p_hospitalizimi: hospitalizimi })) ?? [];
export const konfirmoMarrjen = (id: string) => rpc<StatusiIFurnizimit>('konfirmo_marrjen_e_barnave', { p_id: id });
export const kerkoPerseri = (urdhri: string) => rpc<string>('kerko_furnizim_perseri', { p_urdhri: urdhri });

// ---------------------------------------------------------------
// Ndihmesit (te testuar ne api.test.ts)
// ---------------------------------------------------------------

export type FiltriIRadhes = 'hapur' | 'derguar' | 'mbyllur';

/** Ku shfaqet nje furnizim te radha e barnatores. */
export function filtriIFurnizimit(s: StatusiIFurnizimit): FiltriIRadhes {
  if (s === 'KERKUAR' || s === 'NE_PERGATITJE' || s === 'GATI') return 'hapur';
  if (s === 'DERGUAR') return 'derguar';
  return 'mbyllur';
}

/** Veprimi kryesor i barnatores per secilin status; null kur nuk ka me veprim. */
export function veprimiIRadhes(s: StatusiIFurnizimit): VeprimiIBarnatores | null {
  if (s === 'KERKUAR') return 'PERGATIT';
  if (s === 'NE_PERGATITJE') return 'GATI';
  if (s === 'GATI') return 'DERGO';
  return null;
}

/** "Nuk ka" lejohet derisa barnat nuk jane nisur. */
export const mundNukKa = (s: StatusiIFurnizimit) => s === 'KERKUAR' || s === 'NE_PERGATITJE' || s === 'GATI';

/** Kerkimi ne stok: emri ose forma, pa dallim shkronjash dhe pa shenja (ë = e, ç = c). */
export function kerkoNeStok(lista: readonly BarnaEStokut[], teksti: string): BarnaEStokut[] {
  const pa = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = pa(teksti.trim());
  const aktive = lista.filter((b) => b.aktive);
  if (!q) return aktive;
  return aktive.filter((b) => pa(`${b.emri} ${b.forma ?? ''}`).includes(q));
}

/** Sasia e shkruar: numer i plote 1..10000, perndryshe null. */
export function sasiaEVlefshme(teksti: string): number | null {
  if (!/^\d{1,5}$/.test(teksti.trim())) return null;
  const n = Number(teksti.trim());
  return n >= 1 && n <= 10000 ? n : null;
}

/** Infermierja konfirmon marrjen vetem kur barnat jane derguar; kerkon perseri kur kerkesa eshte mbyllur. */
export function veprimiIInfermieres(f: FurnizimiIUrdhrit | undefined, urdhriAktiv: boolean): 'MARRE' | 'KERKO' | null {
  if (f?.statusi === 'DERGUAR') return 'MARRE';
  if (!urdhriAktiv) return null;
  if (!f || f.statusi === 'MARRE' || f.statusi === 'NUK_KA' || f.statusi === 'ANULUAR') return 'KERKO';
  return null;
}
