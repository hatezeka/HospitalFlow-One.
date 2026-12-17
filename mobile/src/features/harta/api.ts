import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';
import type { CelesiM5 } from '@/i18n/tekstiM5';

/**
 * M30: harta dixhitale e spitalit. Grafi i navigimit (nyjet dhe lidhjet) ka versione;
 * vetem administratori e nderton dhe e publikon. Rruga llogaritet ne server pasi
 * zbatohen rregullat e rolit, zonat e kufizuara dhe mbylljet; aplikacioni vetem e vizaton.
 * Pozicioni nuk ndiqet: pikenisja zgjidhet me dore ose konfirmohet me QR, me burim te shenuar.
 */

export type LlojiINyjes =
  | 'DHOME'
  | 'DERE'
  | 'KORRIDOR'
  | 'ASHENSOR'
  | 'SHKALLE'
  | 'HYRJE'
  | 'RECEPSION'
  | 'LABORATOR'
  | 'FARMACI'
  | 'DALJE_EMERGJENCE';
export const LLOJET_E_NYJEVE: readonly LlojiINyjes[] = [
  'KORRIDOR',
  'DHOME',
  'DERE',
  'ASHENSOR',
  'SHKALLE',
  'HYRJE',
  'RECEPSION',
  'LABORATOR',
  'FARMACI',
  'DALJE_EMERGJENCE',
];

export type LlojiILidhjes = 'KORRIDOR' | 'DERE' | 'ASHENSOR' | 'SHKALLE' | 'KALIM_NDERTESE';
export const LLOJET_E_LIDHJEVE: readonly LlojiILidhjes[] = ['KORRIDOR', 'DERE', 'ASHENSOR', 'SHKALLE', 'KALIM_NDERTESE'];

export type Qasja = 'TE_GJITHE' | 'STAFI' | 'KUFIZUAR';
export const QASJET: readonly Qasja[] = ['TE_GJITHE', 'STAFI', 'KUFIZUAR'];
export const ROLET_E_ZONES = ['DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'ADMIN'] as const;

export type StatusiIVersionit = 'DRAFT' | 'VALIDIMI_DESHTOI' | 'E_VALIDUAR' | 'PUBLIKUAR' | 'ARKIVUAR';
export type MenyraERruges = 'MESHE' | 'AKSESUESHME' | 'ASHENSOR' | 'SHKALLE';
export const MENYRAT: readonly MenyraERruges[] = ['MESHE', 'AKSESUESHME', 'ASHENSOR', 'SHKALLE'];

/** Gabim (bllokon publikimin) ose paralajmerim nga kontrolli i grafit ne server. */
export type Problemi = { kodi: string; nyja_id?: string; lidhja_id?: string; emri?: string; numri?: number; lloji?: string };

export type SpitaliIHartes = {
  id: string;
  kodi: string;
  emri: string;
  i_publikuar: number | null;
  publikuar_me: string | null;
  drafti: string | null;
  drafti_statusi: StatusiIVersionit | null;
};

export type VersioniNeListe = {
  id: string;
  numri: number;
  statusi: StatusiIVersionit;
  shenimi: string | null;
  nyjet: number;
  lidhjet: number;
  demo: number;
  krijuar_me: string;
  publikuar_me: string | null;
  arkivuar_me: string | null;
};

export type Nyja = {
  id: string;
  kati_id?: string;
  lloji: LlojiINyjes;
  lokacioni_id: string | null;
  emri: string | null;
  x: number;
  y: number;
  aksesueshme: boolean;
  qasja: Qasja;
  rolet?: string[] | null;
  /** Vetem ne harten e publikuar: mbyllje e perkohshme aktive. */
  mbyllur?: boolean;
};

export type Lidhja = {
  id: string;
  nga_id: string;
  deri_id: string;
  lloji: LlojiILidhjes;
  distanca_m?: number;
  aksesueshme: boolean;
  demo?: boolean;
  mbyllur?: boolean;
};

export type HartaEVersionit = {
  versioni: {
    id: string;
    spitali_id: string;
    numri: number;
    statusi: StatusiIVersionit;
    shenimi: string | null;
    gabimet: Problemi[];
    paralajmerimet: Problemi[];
  };
  nyjet: Nyja[];
  lidhjet: Lidhja[];
};

export type HartaEKatit = {
  versioni: { id: string; numri: number; publikuar_me: string; demo: boolean } | null;
  nyjet: Nyja[];
  lidhjet: Lidhja[];
};

export type Pika = { id: string; x: number; y: number; lloji: LlojiINyjes };
export type SegmentiEcje = { lloji: 'ECI'; kati_id: string; kati: string; distanca_m: number; nyjet: Pika[] };
export type SegmentiKalim = {
  lloji: 'ASHENSOR' | 'SHKALLE' | 'KALIM_NDERTESE';
  distanca_m: number;
  nga_kati: string;
  deri_kati: string;
  deri_ndertesa: string | null;
};
export type Segmenti = SegmentiEcje | SegmentiKalim;

export type BurimiIVendit = 'MANUALE' | 'E_CAKTUAR' | 'QR';

export type RrugaOK = {
  gjendja: 'OK';
  menyra: MenyraERruges;
  versioni: { id: string; numri: number };
  demo: boolean;
  distanca_m: number;
  pikenisja: { lokacioni_id: string; emri: string; burimi: BurimiIVendit };
  destinacioni: { lokacioni_id: string; emri: string; udhezimet: string | null };
  segmentet: Segmenti[];
};
export type Rruga =
  | RrugaOK
  | { gjendja: 'KERKOHET_PIKENISJA' | 'PA_HARTE' | 'SHOQERIM' | 'SPITALE_TE_NDRYSHEM' }
  | { gjendja: 'PA_NYJE'; ana: 'NISJA' | 'DESTINACIONI' }
  | { gjendja: 'PA_RRUGE'; menyra: MenyraERruges };

async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimNgaServeri(error, 'Veprimi dështoi.');
  return data as T;
}

// ---------- Ndertuesi i hartes (vetem administratori) ----------

export const merrSpitalet = async () => (await rpc<SpitaliIHartes[]>('harta_spitalet')) ?? [];
export const merrVersionet = async (spitali: string) =>
  (await rpc<VersioniNeListe[]>('harta_versionet_lista', { p_spitali: spitali })) ?? [];
export const krijoDraftin = (spitali: string, shenimi?: string) =>
  rpc<string>('krijo_draftin', { p_spitali: spitali, p_shenimi: shenimi ?? null });
export const gjeneroGrafinDemo = (versioni: string) => rpc<number>('gjenero_grafin_demo', { p_versioni: versioni });

export async function merrVersionin(versioni: string): Promise<HartaEVersionit> {
  const h = await rpc<HartaEVersionit>('harta_e_versionit', { p_versioni: versioni });
  return { ...h, nyjet: h.nyjet.map(numratENyjes), lidhjet: h.lidhjet.map(numratELidhjes) };
}

export type TeDhenatENyjes = {
  x: number;
  y: number;
  emri: string | null;
  aksesueshme: boolean;
  qasja: Qasja;
  rolet: string[] | null;
};

export const shtoNyjen = (
  versioni: string,
  kati: string,
  lloji: LlojiINyjes,
  d: TeDhenatENyjes & { lokacioni: string | null }
) =>
  rpc<string>('shto_nyjen', {
    p_versioni: versioni,
    p_kati: kati,
    p_lloji: lloji,
    p_x: d.x,
    p_y: d.y,
    p_emri: d.emri,
    p_lokacioni: d.lokacioni,
    p_aksesueshme: d.aksesueshme,
    p_qasja: d.qasja,
    p_rolet: d.qasja === 'KUFIZUAR' ? d.rolet : null,
  });

export const ndryshoNyjen = (nyja: string, d: TeDhenatENyjes) =>
  rpc<null>('ndrysho_nyjen', {
    p_nyja: nyja,
    p_x: d.x,
    p_y: d.y,
    p_emri: d.emri,
    p_aksesueshme: d.aksesueshme,
    p_qasja: d.qasja,
    p_rolet: d.qasja === 'KUFIZUAR' ? d.rolet : null,
  });
export const fshiNyjen = (nyja: string) => rpc<null>('fshi_nyjen', { p_nyja: nyja });
export const shtoLidhjen = (nga: string, deri: string, lloji: LlojiILidhjes, distanca: number, aksesueshme: boolean) =>
  rpc<string>('shto_lidhjen', { p_nga: nga, p_deri: deri, p_lloji: lloji, p_distanca_m: distanca, p_aksesueshme: aksesueshme });
export const ndryshoLidhjen = (lidhja: string, distanca: number, aksesueshme: boolean) =>
  rpc<null>('ndrysho_lidhjen', { p_lidhja: lidhja, p_distanca_m: distanca, p_aksesueshme: aksesueshme });
export const fshiLidhjen = (lidhja: string) => rpc<null>('fshi_lidhjen', { p_lidhja: lidhja });
export const validoVersionin = (versioni: string) =>
  rpc<{ statusi: StatusiIVersionit; gabimet: Problemi[]; paralajmerimet: Problemi[] }>('valido_versionin', {
    p_versioni: versioni,
  });
export const publikoVersionin = (versioni: string) => rpc<null>('publiko_versionin', { p_versioni: versioni });
export const riktheVersionin = (versioni: string) => rpc<null>('rikthe_versionin', { p_versioni: versioni });

// ---------- Mbylljet e perkohshme (administratori, kryeinfermierja) ----------

export const vendosMbylljen = (objekti: string, arsyeja: string, deri: Date) =>
  rpc<string>('vendos_mbylljen', { p_objekti: objekti, p_arsyeja: arsyeja, p_deri: deri.toISOString() });
export const hiqMbylljen = (mbyllja: string) => rpc<null>('hiq_mbylljen', { p_mbyllja: mbyllja });

// ---------- Stafi dhe pacienti ----------

export async function merrHartenEKatit(kati: string): Promise<HartaEKatit> {
  const h = await rpc<HartaEKatit>('harta_e_katit', { p_kati: kati });
  return { ...h, nyjet: h.nyjet.map(numratENyjes), lidhjet: h.lidhjet.map(numratELidhjes) };
}

export const konfirmoVendndodhjen = (burimi: BurimiIVendit, p: { lokacioni?: string; kodi?: string } = {}) =>
  rpc<{ lokacioni_id: string; emri: string; burimi: BurimiIVendit; skadon_me: string }>('konfirmo_vendndodhjen', {
    p_burimi: burimi,
    p_lokacioni: p.lokacioni ?? null,
    p_kodi: p.kodi ?? null,
  });

export async function llogaritRrugen(deri: string, menyra: MenyraERruges, nga?: string | null): Promise<Rruga> {
  return normalizoRrugen(await rpc<Rruga>('llogarit_rrugen', { p_deri: deri, p_menyra: menyra, p_nga: nga ?? null }));
}

/** Rruga e nje ftese per marresin (pacientin): vetem hapat, pa koordinata. */
export async function rrugaEFteses(ftesa: string, menyra: MenyraERruges): Promise<Rruga> {
  return normalizoRrugen(await rpc<Rruga>('rruga_e_fteses', { p_ftesa: ftesa, p_menyra: menyra }));
}

// ---------- Ndihmesat e paster ----------

// numeric(5,2) mund te vije si tekst: kthehet ne numer.
function numratENyjes(n: Nyja): Nyja {
  return { ...n, x: Number(n.x), y: Number(n.y) };
}
function numratELidhjes(l: Lidhja): Lidhja {
  return l.distanca_m === undefined ? l : { ...l, distanca_m: Number(l.distanca_m) };
}

export function normalizoRrugen(r: Rruga): Rruga {
  if (r.gjendja !== 'OK') return r;
  return {
    ...r,
    distanca_m: Number(r.distanca_m),
    segmentet: r.segmentet.map((s) =>
      s.lloji === 'ECI'
        ? {
            ...s,
            distanca_m: Number(s.distanca_m),
            // Pacienti nuk merr koordinata: vetem hapat me tekst.
            nyjet: (s.nyjet ?? []).map((p) => ({ ...p, x: Number(p.x), y: Number(p.y) })),
          }
        : { ...s, distanca_m: Number(s.distanca_m) }
    ),
  };
}

/** Versioni ndryshohet vetem para publikimit. */
export const eshteIHapur = (s: StatusiIVersionit) => s === 'DRAFT' || s === 'VALIDIMI_DESHTOI' || s === 'E_VALIDUAR';

/** Vijat e rruges qe bien ne nje kat (nje ose me shume pjese, p.sh. kur rruga kthehet ne te njejtin kat). */
export function vijatEKatit(r: RrugaOK, kati: string): Pika[][] {
  return r.segmentet
    .filter((s): s is SegmentiEcje => s.lloji === 'ECI' && s.kati_id === kati && s.nyjet.length > 0)
    .map((s) => s.nyjet);
}

/** Katet e rruges sipas rendit, pa perseritje te njepasnjeshme. */
export function katetERruges(r: RrugaOK): { id: string; emri: string }[] {
  const lista: { id: string; emri: string }[] = [];
  for (const s of r.segmentet) {
    if (s.lloji !== 'ECI') continue;
    if (lista[lista.length - 1]?.id !== s.kati_id) lista.push({ id: s.kati_id, emri: s.kati });
  }
  return lista;
}

/** Metrat per njeriun: te rrumbullakuara, kurre 0 per nje hap qe ekziston. */
export const metrat = (m: number) => Math.max(1, Math.round(m));

/** Distanca e shkruar nga administratori ("12,5" ose "12.5"), ne kufijte e serverit. */
export function lexoDistancen(teksti: string): number | null {
  const v = Number(teksti.trim().replace(',', '.'));
  if (!Number.isFinite(v) || v < 0.1 || v > 5000) return null;
  return Math.round(v * 10) / 10;
}

export const kufizo = (v: number) => Math.max(0, Math.min(100, Math.round(v * 100) / 100));

/**
 * Lloji i lidhjes qe i pershtatet dy nyjeve: brenda katit korridor (ose dere te dhoma),
 * mes kateve ashensor/shkalle kur te dyja nyjet jane te tilla, perndryshe kalim ndertese.
 * Serveri e kontrollon perseri sipas ndertesave.
 */
export function llojiISugjeruar(a: Pick<Nyja, 'lloji' | 'kati_id'>, b: Pick<Nyja, 'lloji' | 'kati_id'>): LlojiILidhjes {
  if (a.kati_id === b.kati_id) return a.lloji === 'DHOME' || b.lloji === 'DHOME' ? 'DERE' : 'KORRIDOR';
  if (a.lloji === 'ASHENSOR' && b.lloji === 'ASHENSOR') return 'ASHENSOR';
  if (a.lloji === 'SHKALLE' && b.lloji === 'SHKALLE') return 'SHKALLE';
  return 'KALIM_NDERTESE';
}

export const lidhjetENyjes = <T extends Pick<Lidhja, 'nga_id' | 'deri_id'>>(lidhjet: readonly T[], nyja: string) =>
  lidhjet.filter((l) => l.nga_id === nyja || l.deri_id === nyja);

const PROBLEMET: Record<string, CelesiM5> = {
  PA_NYJE: 'm30_p_no_nodes',
  PA_HYRJE: 'm30_p_no_entrance',
  NYJE_E_PALIDHUR: 'm30_p_unconnected',
  VEND_I_PAVLEFSHEM: 'm30_p_bad_place',
  LIDHJE_E_PAVLEFSHME: 'm30_p_bad_edge',
  PA_RRUGE_PA_SHKALLE: 'm30_p_no_step_free',
  DHOMA_PA_NYJE: 'm30_p_rooms_missing',
  DISTANCA_DEMO: 'm30_p_demo_distances',
};
/** Celesi i tekstit per nje problem te kontrollit; kodet e panjohura shfaqen si jane. */
export const celesiIProblemit = (kodi: string): CelesiM5 | null => PROBLEMET[kodi] ?? null;

const GJENDJET: Record<Exclude<Rruga['gjendja'], 'OK'>, CelesiM5> = {
  KERKOHET_PIKENISJA: 'm30_r_need_start',
  PA_HARTE: 'm30_r_no_map',
  SHOQERIM: 'm30_r_escort',
  SPITALE_TE_NDRYSHEM: 'm30_r_other_hospital',
  PA_NYJE: 'm30_r_not_on_map',
  PA_RRUGE: 'm30_r_no_route',
};
export const celesiIGjendjes = (g: Exclude<Rruga['gjendja'], 'OK'>): CelesiM5 => GJENDJET[g];
