import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';

// ---------------------------------------------------------------
// M33: recepsioni. Tipet ndjekin supabase/migrations/20270111000000_m33_recepsioni.sql.
// Statusin, oret e lira dhe shumat i vendos gjithmone serveri.
// ---------------------------------------------------------------

export type StatusiIVizites = 'E_CAKTUAR' | 'NE_PRITJE' | 'NE_VIZITE' | 'PERFUNDUAR' | 'ANULUAR' | 'NUK_ERDHI';
export type VeprimiIVizites = 'MBERRITI' | 'FILLO' | 'PERFUNDO' | 'NUK_ERDHI' | 'ANULO';
export const MENYRAT_E_PAGESES = ['KESH', 'KARTELE', 'TRANSFER', 'SIGURIM'] as const;
export type MenyraEPageses = (typeof MENYRAT_E_PAGESES)[number];

export type Vizita = {
  id: string;
  statusi: StatusiIVizites;
  pa_termin: boolean;
  fillon_me: string;
  mbaron_me: string;
  radha_nr: number | null;
  mberriti_me: string | null;
  nisi_me: string | null;
  perfundoi_me: string | null;
  arsyeja: string | null;
  klienti_id: string;
  klienti: string;
  telefoni: string;
  mjeku_id: string;
  mjeku: string;
  sherbimi_id: string;
  sherbimi: string;
  cmimi: number;
  paguar: number;
};

export type MjekuIRecepsionit = {
  id: string;
  emri: string;
  specialiteti: string | null;
  disponueshmeria: string | null;
  /** Orari i dites se zgjedhur ("08:00:00"); null kur mjeku nuk punon ate dite. */
  fillon: string | null;
  mbaron: string | null;
};

export type Sherbimi = { id: string; emri: string; cmimi: number; demo: boolean };

export type DitaERecepsionit = {
  data: string;
  sot: string;
  publik: boolean;
  vizitat: Vizita[];
  mjeket: MjekuIRecepsionit[];
  sherbimet: Sherbimi[];
};

export type Klienti = {
  id: string;
  emri: string;
  mbiemri: string;
  telefoni: string;
  datelindja: string | null;
  vizita_e_fundit?: string | null;
};

/** M34: nje pagese e vizites, per historikun e pacientit. */
export type PagesaEVizites = {
  id: string;
  numri: number;
  shuma: number;
  menyra: MenyraEPageses;
  marre_me: string;
  anuluar_me: string | null;
};
/** `pagesat` mungon kur serveri nuk e ka ende M34. */
export type VizitaMePagesa = Vizita & { pagesat?: PagesaEVizites[] };

export type ProfiliIKlientit = Klienti & { publik: boolean; vizitat: VizitaMePagesa[] };

export type Pagesa = {
  id: string;
  numri: number;
  shuma: number;
  menyra: MenyraEPageses;
  marre_me: string;
  anuluar_me: string | null;
  arsyeja_anulimit: string | null;
  marre_nga: string | null;
  vizita: Vizita;
};

export type Arka = {
  data: string;
  sot: string;
  publik: boolean;
  totali: number;
  sipas_menyres: Partial<Record<MenyraEPageses, number>>;
  pagesat: Pagesa[];
  papaguar: Vizita[];
};

export type VizitaEMjekut = {
  id: string;
  klienti: string;
  mosha: number | null;
  sherbimi: string;
  statusi: StatusiIVizites;
  pa_termin: boolean;
  fillon_me: string;
  radha_nr: number | null;
  mberriti_me: string | null;
  nisi_me: string | null;
};

export type SherbimiIAdminit = Sherbimi & { aktiv: boolean };

async function rpc<T>(emri: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(emri, args);
  if (error) throw gabimNgaServeri(error);
  return data as T;
}

export const merrDiten = (data?: string) => rpc<DitaERecepsionit>('recepsioni_dita', { p_data: data ?? null });
export const merrOret = (mjeku: string, data: string) =>
  rpc<{ fillon_me: string; e_lire: boolean }[]>('recepsioni_oret', { p_mjeku: mjeku, p_data: data });
export const kerkoKliente = (teksti: string) => rpc<Klienti[]>('recepsioni_kerko_kliente', { p_teksti: teksti });
export const merrKlientin = (id: string) => rpc<ProfiliIKlientit>('recepsioni_klienti', { p_klienti: id });
export const merrArken = (data?: string) => rpc<Arka>('recepsioni_arka', { p_data: data ?? null });

export const ruajKlientin = (k: { id?: string; emri: string; mbiemri: string; telefoni: string; datelindja: string | null }) =>
  rpc<string>('recepsioni_ruaj_klientin', {
    p_id: k.id ?? null,
    p_emri: k.emri,
    p_mbiemri: k.mbiemri,
    p_telefoni: k.telefoni,
    p_datelindja: k.datelindja,
  });

/** `fillon` null: pacienti eshte ketu pa termin dhe hyn direkt ne pritore. */
export const caktoViziten = (klienti: string, mjeku: string, sherbimi: string, fillon: string | null) =>
  rpc<string>('recepsioni_cakto', { p_klienti: klienti, p_mjeku: mjeku, p_sherbimi: sherbimi, p_fillon: fillon });
export const zhvendosViziten = (vizita: string, mjeku: string, fillon: string) =>
  rpc<null>('recepsioni_zhvendos', { p_vizita: vizita, p_mjeku: mjeku, p_fillon: fillon });
export const veprimNeVizite = (vizita: string, veprimi: VeprimiIVizites, arsyeja?: string) =>
  rpc<StatusiIVizites>('vizita_veprim', { p_vizita: vizita, p_veprimi: veprimi, p_arsyeja: arsyeja?.trim() || null });
export const paguajViziten = (vizita: string, shuma: number, menyra: MenyraEPageses) =>
  rpc<{ id: string; numri: number; marre_me: string; mbetja: number }>('recepsioni_paguaj', {
    p_vizita: vizita,
    p_shuma: shuma,
    p_menyra: menyra,
  });
export const anuloPagesen = (pagesa: string, arsyeja: string) =>
  rpc<null>('recepsioni_anulo_pagesen', { p_pagesa: pagesa, p_arsyeja: arsyeja.trim() });

export const merrVizitatEMjekut = () => rpc<VizitaEMjekut[]>('mjeku_vizitat_e_klinikes');

export const merrKliniken = () => rpc<{ publik: boolean; sherbimet: SherbimiIAdminit[] }>('admin_klinika');
export const ruajSherbimin = (s: { id?: string; emri: string; cmimi: number; aktiv: boolean }) =>
  rpc<string>('admin_ruaj_sherbimin', { p_id: s.id ?? null, p_emri: s.emri, p_cmimi: s.cmimi, p_aktiv: s.aktiv });
export const vendosInstitucionin = (publik: boolean) => rpc<null>('vendos_institucionin', { p_publik: publik });

// ---------------------------------------------------------------
// Ndihmese te paster (te testuar)
// ---------------------------------------------------------------

export const mbetja = (v: Pick<Vizita, 'cmimi' | 'paguar'>) => Math.max(0, Math.round((v.cmimi - v.paguar) * 100) / 100);

export type Kolona = 'pritet' | 'pritore' | 'te_mjeku' | 'pagesa' | 'mbyllur';

/** Kolona e panelit. Vizita e perfunduar me mbetje shkon te "Për pagesë". */
export function kolonaEVizites(v: Pick<Vizita, 'statusi' | 'cmimi' | 'paguar'>): Kolona {
  if (v.statusi === 'E_CAKTUAR') return 'pritet';
  if (v.statusi === 'NE_PRITJE') return 'pritore';
  if (v.statusi === 'NE_VIZITE') return 'te_mjeku';
  if (v.statusi === 'PERFUNDUAR' && mbetja(v) > 0) return 'pagesa';
  return 'mbyllur';
}

export function ndajSipasKolonave(vizitat: readonly Vizita[]): Record<Kolona, Vizita[]> {
  const k: Record<Kolona, Vizita[]> = { pritet: [], pritore: [], te_mjeku: [], pagesa: [], mbyllur: [] };
  for (const v of vizitat) k[kolonaEVizites(v)].push(v);
  // Ne pritore radha eshte sipas mberritjes, jo sipas ores se terminit.
  k.pritore.sort((a, b) => (a.radha_nr ?? 0) - (b.radha_nr ?? 0));
  return k;
}

/** Veprimi kryesor (nje buton) qe i pershtatet gjendjes; serveri e kontrollon perseri. */
export function veprimiKryesor(v: Vizita, sot: string): VeprimiIVizites | 'PAGUAJ' | null {
  if (v.statusi === 'E_CAKTUAR') return dataLokale(v.fillon_me) === sot ? 'MBERRITI' : null;
  if (v.statusi === 'NE_PRITJE') return 'FILLO';
  if (v.statusi === 'NE_VIZITE') return 'PERFUNDO';
  if (v.statusi === 'PERFUNDUAR' && mbetja(v) > 0) return 'PAGUAJ';
  return null;
}

/** Data e klinikes (Europe/Belgrade, si ne server) si "YYYY-MM-DD". */
export function dataLokale(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const m = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${m('year')}-${m('month')}-${m('day')}`;
}

/** Ora e klinikes, p.sh. "09:30". */
export function oraLokale(iso: string): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
  const m = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${m('hour')}:${m('minute')}`;
}

export type NumriIPacienteve = { erdhen: number; priten: number };
export type GrafikuIDites = {
  gjithsej: number;
  erdhen: number;
  /** Kane termin te mbetur sot; mund te kene ardhur edhe me heret, prandaj s'eshte diference. */
  meTermin: number;
  nukErdhen: number;
  oret: ({ ora: number } & NumriIPacienteve)[];
  mjeket: ({ id: string; emri: string } & NumriIPacienteve)[];
};

/**
 * M34: pacientet e dites. Numrohen personat, jo vizitat. Brenda nje ore ose nje mjeku kush erdhi nuk
 * numrohet edhe te "me termin", qe shtylla te jete numri i pacienteve.
 * Ora: e mberritjes per ata qe erdhen, e terminit per te tjeret. Vizitat e anuluara nuk numrohen.
 */
export function grafikuIDites(d: Pick<DitaERecepsionit, 'vizitat' | 'mjeket'>): GrafikuIDites {
  const numero = (lista: readonly Vizita[]): NumriIPacienteve => {
    const erdhen = new Set(lista.filter((v) => v.mberriti_me).map((v) => v.klienti_id));
    const priten = new Set(lista.filter((v) => !v.mberriti_me && !erdhen.has(v.klienti_id)).map((v) => v.klienti_id));
    return { erdhen: erdhen.size, priten: priten.size };
  };
  const aktive = d.vizitat.filter((v) => v.statusi !== 'ANULUAR' && v.statusi !== 'NUK_ERDHI');
  const mePjese = new Set(aktive.map((v) => v.klienti_id));
  const nukErdhen = new Set(d.vizitat.filter((v) => v.statusi === 'NUK_ERDHI' && !mePjese.has(v.klienti_id)).map((v) => v.klienti_id)).size;

  const oraE = (v: Vizita) => Number(oraLokale(v.mberriti_me ?? v.fillon_me).slice(0, 2));
  const oret = aktive.map(oraE);
  // Dita e punes 8–16 shihet gjithmone; zgjerohet kur dikush vjen para ose pas saj.
  const nga = Math.min(8, ...oret);
  const deri = Math.max(16, ...oret);

  const emrat = new Map(d.mjeket.filter((m) => m.fillon).map((m) => [m.id, m.emri]));
  for (const v of aktive) emrat.set(v.mjeku_id, v.mjeku);

  return {
    gjithsej: mePjese.size,
    erdhen: numero(aktive).erdhen,
    meTermin: new Set(aktive.filter((v) => !v.mberriti_me).map((v) => v.klienti_id)).size,
    nukErdhen,
    oret: Array.from({ length: deri - nga + 1 }, (_, i) => ({ ora: nga + i, ...numero(aktive.filter((v) => oraE(v) === nga + i)) })),
    mjeket: [...emrat]
      .map(([id, emri]) => ({ id, emri, ...numero(aktive.filter((v) => v.mjeku_id === id)) }))
      .sort((a, b) => b.erdhen + b.priten - (a.erdhen + a.priten) || a.emri.localeCompare(b.emri)),
  };
}

/** M34: mjeket te te cilet ka qene pacienti, me numrin e vizitave; me te shpeshtit te parat. */
export function mjeketEHistorikut(vizitat: readonly Vizita[]): { id: string; emri: string; n: number }[] {
  const m = new Map<string, { id: string; emri: string; n: number }>();
  for (const v of vizitat) {
    const x = m.get(v.mjeku_id) ?? { id: v.mjeku_id, emri: v.mjeku, n: 0 };
    x.n += 1;
    m.set(v.mjeku_id, x);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.emri.localeCompare(b.emri));
}

export function shtoDite(data: string, n: number): string {
  const [y, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Dita e javes 0 = e diel … 6 = e shtune, pa ndikim nga zona e pajisjes. */
export const ditaEJaves = (data: string) => new Date(`${data}T12:00:00Z`).getUTCDay();

/** "20,00 €" */
export const euro = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;

/** Lexon "12", "12,5" ose "12.50"; null kur nuk eshte shume e vlefshme. */
export function lexoShumen(teksti: string): number | null {
  const t = teksti.trim().replace(',', '.');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  return Number(t);
}

/** Lexon "15.04.1990", "15/4/1990" ose "1990-04-15" ne ISO; null kur data nuk ekziston. */
export function lexoDaten(teksti: string): string | null {
  const t = teksti.trim();
  const a = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t);
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const [y, m, d] = a ? [a[3], a[2], a[1]].map(Number) : b ? [b[1], b[2], b[3]].map(Number) : [0, 0, 0];
  if (!y) return null;
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
}

export const shfaqDaten = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');

/** Minutat qe pacienti pret ne pritore. */
export const minutaPritje = (mberriti: string | null, tani: number) =>
  mberriti ? Math.max(0, Math.floor((tani - new Date(mberriti).getTime()) / 60000)) : 0;

export const inicialet = (emri: string) =>
  emri
    .replace(/^Dr\.\s*/, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0].toUpperCase())
    .join('');
