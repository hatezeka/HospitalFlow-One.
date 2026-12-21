import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

/**
 * M16 (A3): statusi i dhomes, i nxjerre nga veprimet e konfirmuara te stafit:
 * pranimi/shkarkimi i pacientit nga infermierja dhe Merre → Fillo → U krye nga pastruesi.
 * Asgje nuk llogaritet ne telefon dhe asgje nuk simulohet.
 */
/** M29: ME_PENGESE = do te ishte e gatshme, por ka pengese te hapur qe pengon. */
export type StatusiIDhomes = 'E_ZENE' | 'PER_PASTRIM' | 'NE_PASTRIM' | 'PER_INSPEKTIM' | 'ME_PENGESE' | 'E_GATSHME';

export type DhomaMeStatus = {
  id: string;
  kodi: string;
  emri: string;
  reparti: string | null;
  /** Vetem numri; kush jane pacientet nuk kthehet. */
  pacientet: number;
  statusi: StatusiIDhomes;
  /** Pastrimi i hapur; per PER_INSPEKTIM: pastrimi i kryer qe pret inspektim (M18). */
  pastrimi_id: string | null;
  prioriteti: string | null;
  marre: boolean | null;
  imja: boolean | null;
  filluar_me: string | null;
  kerkuar_me: string | null;
};

export async function merrDhomat(): Promise<DhomaMeStatus[]> {
  const { data, error } = await supabase.rpc('dhomat_me_status');
  if (error) throw gabimNgaServeri(error, 'Dhomat nuk u lexuan.');
  return (data ?? []) as DhomaMeStatus[];
}

export const STATUSET_E_DHOMES: readonly StatusiIDhomes[] = ['PER_PASTRIM', 'NE_PASTRIM', 'PER_INSPEKTIM', 'ME_PENGESE', 'E_ZENE', 'E_GATSHME'];

/** Sa dhoma ka ne secilin status (per filtrat dhe karten ne kryefaqe). */
export function numeroStatuset(dhomat: readonly Pick<DhomaMeStatus, 'statusi'>[]): Record<StatusiIDhomes, number> {
  const n: Record<StatusiIDhomes, number> = { E_ZENE: 0, PER_PASTRIM: 0, NE_PASTRIM: 0, PER_INSPEKTIM: 0, ME_PENGESE: 0, E_GATSHME: 0 };
  for (const d of dhomat) n[d.statusi] += 1;
  return n;
}

/**
 * Renditja per pune: se pari ato qe presin pastrim (prioriteti i larte, pastaj me te vjetrat),
 * pastaj ne pastrim, te zena dhe te gatshme; brenda grupit sipas repartit dhe kodit.
 */
export function renditDhomat<T extends Pick<DhomaMeStatus, 'statusi' | 'prioriteti' | 'kerkuar_me' | 'reparti' | 'kodi'>>(
  dhomat: readonly T[]
): T[] {
  const radha = (d: T) => STATUSET_E_DHOMES.indexOf(d.statusi);
  return [...dhomat].sort(
    (a, b) =>
      radha(a) - radha(b) ||
      Number(b.prioriteti === 'larte') - Number(a.prioriteti === 'larte') ||
      (a.kerkuar_me ?? '').localeCompare(b.kerkuar_me ?? '') ||
      (a.reparti ?? '').localeCompare(b.reparti ?? '') ||
      a.kodi.localeCompare(b.kodi, undefined, { numeric: true })
  );
}

// ---------------- M17 ----------------

export type RezultatiIDhomesQR =
  | { ok: true; dhoma: DhomaMeStatus | null }
  | { ok: false; arsyeja: 'nuk_u_gjet' | 'shume_tentativa' | 'jo_dhome'; vendi?: string };

/** A4: QR ne deren e dhomes (ose te shtratit) → statusi i asaj dhome. */
export async function dhomaNgaQr(kodi: string): Promise<RezultatiIDhomesQR> {
  const { data, error } = await supabase.rpc('dhoma_nga_qr', { p_kodi: kodi });
  if (error) throw gabimNgaServeri(error, 'Kodi nuk u kontrollua.');
  return data as RezultatiIDhomesQR;
}

/** A5: pastruesi qe e mori e leshon, qe ta marre nje koleg. */
export async function leshoPastrimin(id: string): Promise<void> {
  const { error } = await supabase.rpc('lesho_pastrimin', { p_id: id });
  if (error) throw gabimNgaServeri(error, 'Veprimi dështoi.');
}

/** A8: reparti im (nga profili); null kur s'eshte caktuar. */
export async function merrRepartinIm(): Promise<{ id: string; emri: string } | null> {
  const { data, error } = await supabase.rpc('reparti_im');
  if (error) throw gabimNgaServeri(error, 'Reparti nuk u lexua.');
  return (data as { id: string; emri: string } | null) ?? null;
}

/** Dhomat e repartit: dhoma qe kane repartin si prind te drejtperdrejte ne strukture. */
export function dhomatERepartit<T extends { id: string }>(
  dhomat: readonly T[],
  lokacionet: readonly { id: string; prind_id: string | null }[],
  repartiId: string
): T[] {
  const prindi = new Map(lokacionet.map((l) => [l.id, l.prind_id]));
  return dhomat.filter((d) => prindi.get(d.id) === repartiId);
}

// ---------------- M18: pjeset DEMO qe presin te dhena reale ----------------

/** Pastrimi qe pret inspektim: vetem status PER_INSPEKTIM; veprimet e pastruesit vetem per pastrim te hapur. */
export const eshtePastrimIHapur = (d: Pick<DhomaMeStatus, 'statusi' | 'pastrimi_id'>) =>
  !!d.pastrimi_id && (d.statusi === 'PER_PASTRIM' || d.statusi === 'NE_PASTRIM');

/** D-8: infermierja konfirmon pastrimin ose e kthen per ripastrim (me shenim). */
export async function inspektoDhomen(pastrimi: string, ok: boolean, shenim?: string): Promise<void> {
  const { error } = await supabase.rpc('inspekto_dhomen', { p_pastrimi: pastrimi, p_ok: ok, p_shenim: shenim ?? null });
  if (error) throw gabimNgaServeri(error, 'Inspektimi nuk u ruajt.');
}

export type Cilesimi = { celesi: 'inspektimi_pas_pastrimit'; aktiv: boolean; demo: boolean; perditesuar_me: string | null };

export async function merrCilesimet(): Promise<Cilesimi[]> {
  const { data, error } = await supabase.rpc('cilesimet_e_spitalit_lista');
  if (error) throw gabimNgaServeri(error, 'Cilësimet nuk u lexuan.');
  return (data ?? []) as Cilesimi[];
}

export async function vendosCilesimin(celesi: Cilesimi['celesi'], aktiv: boolean): Promise<void> {
  const { error } = await supabase.rpc('vendos_cilesimin', { p_celesi: celesi, p_aktiv: aktiv });
  if (error) throw gabimNgaServeri(error, 'Cilësimi nuk u ruajt.');
}

/** N4: kati me skeme dhe dhomat e tij (koordinata 0–100 te katit). demo = jo planimetri reale. */
export type KatiMeSkeme = { id: string; kodi: string; emri: string; dhoma: number; demo: boolean };
export type DhomaNeSkeme = {
  id: string;
  kodi: string;
  emri: string;
  reparti: string | null;
  x: number;
  y: number;
  gjeresia: number;
  lartesia: number;
  demo: boolean;
};

export async function merrKatet(): Promise<KatiMeSkeme[]> {
  const { data, error } = await supabase.rpc('katet_me_planimetri');
  if (error) throw gabimNgaServeri(error, 'Katet nuk u lexuan.');
  return (data ?? []) as KatiMeSkeme[];
}

export async function merrSkemen(kati: string): Promise<DhomaNeSkeme[]> {
  const { data, error } = await supabase.rpc('planimetria_e_katit', { p_kati: kati });
  if (error) throw gabimNgaServeri(error, 'Skema nuk u lexua.');
  // numeric vjen si tekst nga PostgREST ne disa raste: kthehet ne numer.
  return ((data ?? []) as DhomaNeSkeme[]).map((d) => ({
    ...d,
    x: Number(d.x),
    y: Number(d.y),
    gjeresia: Number(d.gjeresia),
    lartesia: Number(d.lartesia),
  }));
}

/** M21 (N4): pozicioni i nje dhome ne skeme, ne perqindje te katit; mbahet brenda 0–100. */
export type Pozicioni = { x: number; y: number; gjeresia: number; lartesia: number };

export function kufizoPozicionin(p: Pozicioni): Pozicioni {
  const r = (v: number) => Math.round(v * 100) / 100;
  const gjeresia = r(Math.min(100, Math.max(1, p.gjeresia)));
  const lartesia = r(Math.min(100, Math.max(1, p.lartesia)));
  return {
    x: r(Math.min(100 - gjeresia, Math.max(0, p.x))),
    y: r(Math.min(100 - lartesia, Math.max(0, p.y))),
    gjeresia,
    lartesia,
  };
}

/** Vetem administratori; pozicioni real heq shenjen DEMO te asaj dhome. */
export async function vendosPozicionin(dhoma: string, p: Pozicioni): Promise<void> {
  const k = kufizoPozicionin(p);
  const { error } = await supabase.rpc('vendos_pozicionin', {
    p_lokacioni: dhoma,
    p_x: k.x,
    p_y: k.y,
    p_gjeresia: k.gjeresia,
    p_lartesia: k.lartesia,
  });
  if (error) throw gabimNgaServeri(error, 'Pozicioni nuk u ruajt.');
}

/**
 * M29: pengesat e dhomes (pajisje, uje, energji, dyer/dritare, tjeter). Nje pengese qe "pengon"
 * e mban dhomen "Me pengese" ne vend te "E gatshme" derisa kryeinfermierja ose administratori ta zgjidhe.
 */
export const LLOJET_E_PENGESES = ['PAJISJE', 'UJE', 'ENERGJI', 'DYER_DRITARE', 'TJETER'] as const;
export type LlojiIPengeses = (typeof LLOJET_E_PENGESES)[number];

export type Pengesa = {
  id: string;
  dhoma_id: string;
  dhoma: string;
  lloji: LlojiIPengeses;
  pershkrimi: string;
  pengon: boolean;
  raportuar_nga: string | null;
  raportuar_me: string;
};

export async function merrPengesat(dhomaId?: string): Promise<Pengesa[]> {
  const { data, error } = await supabase.rpc('pengesat_e_hapura', dhomaId ? { p_dhoma: dhomaId } : {});
  if (error) throw gabimNgaServeri(error);
  return (data ?? []) as Pengesa[];
}

export async function raportoPengesen(dhomaId: string, lloji: LlojiIPengeses, pershkrimi: string, pengon: boolean) {
  const { error } = await supabase.rpc('raporto_pengesen', {
    p_dhoma: dhomaId,
    p_lloji: lloji,
    p_pershkrimi: pershkrimi.trim(),
    p_pengon: pengon,
  });
  if (error) throw gabimNgaServeri(error);
}

export async function zgjidhPengesen(id: string, shenimi?: string) {
  const { error } = await supabase.rpc('zgjidh_pengesen', { p_pengesa: id, p_shenimi: shenimi?.trim() || null });
  if (error) throw gabimNgaServeri(error);
}
