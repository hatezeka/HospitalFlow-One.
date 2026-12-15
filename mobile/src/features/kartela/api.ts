import { supabase } from '../../../lib/supabase';

/**
 * Kartela e pacientit dhe puna e infermieres (M11 / K1). Shkrimi vetem me RPC;
 * leximi i detyrave, mesazheve dhe matjeve me RLS (qe Realtime te funksionoje).
 * Aplikacioni dokumenton; nuk vlereson vlerat dhe nuk merr vendime klinike.
 */

export type Disponueshmeria = 'I_LIRE' | 'I_ZENE' | 'NE_PUSHIM';
export type StatusiIDetyres = 'KRIJUAR' | 'PRANUAR' | 'KRYER' | 'NUK_U_KRYE' | 'ANULUAR';
export type LlojiIDetyres = 'DETYRE' | 'KONTROLL';
export type PrioritetiIDetyres = 'ulet' | 'normal' | 'larte';

export type AnetariIEkipit = {
  stafi_id: string;
  emri: string | null;
  lloji: 'MJEK' | 'INFERMIERE';
  disponueshmeria: Disponueshmeria | null;
  perditesuar_me: string | null;
};

export type Kartela = {
  hospitalizimi_id: string;
  kodi: string;
  dhoma: string;
  shtrati: string | null;
  statusi: 'AKTIV' | 'MBYLLUR';
  hapur_me: string;
  ekipi: AnetariIEkipit[];
  kerkesa_te_hapura: number;
  detyra_te_hapura: number;
  mesazhe_pa_konfirmuar: number;
};

export type Detyra = {
  id: string;
  hospitalizimi_id: string;
  lloji: LlojiIDetyres;
  pershkrimi: string;
  prioriteti: PrioritetiIDetyres;
  afati: string | null;
  statusi: StatusiIDetyres;
  krijuar_nga: string;
  caktuar_te: string | null;
  pranuar_nga: string | null;
  mbyllur_me: string | null;
  shenimi_i_mbylljes: string | null;
  krijuar_me: string;
};

export type DetyraNeRadhe = Detyra & {
  dhoma: string;
  shtrati: string | null;
  kodi: string;
  krijuar_nga_emri: string | null;
};

export type Mesazhi = {
  id: string;
  hospitalizimi_id: string;
  derguesi_id: string;
  nga_mjeku: boolean;
  teksti: string;
  prioriteti: 'normal' | 'larte';
  krijuar_me: string;
  konfirmuar_nga: string | null;
  konfirmuar_me: string | null;
};

export type Matja = {
  id: string;
  matur_nga: string;
  matur_me: string;
  ta_sistolike: number | null;
  ta_diastolike: number | null;
  pulsi: number | null;
  temperatura: number | null;
  spo2: number | null;
  frymemarrja: number | null;
  shenimi: string | null;
};

export type KerkesaEKarteles = {
  id: string;
  kategoria: string;
  pershkrimi: string;
  statusi: string;
  prioriteti: string;
  burimi: 'STAF' | 'PACIENT';
  krijuar_me: string;
};

export type NgjarjaEHistorise = {
  koha: string;
  lloji: 'PRANIM' | 'SHKARKIM' | 'EKIPI' | 'KERKESE' | 'DETYRE' | 'MESAZH' | 'MATJE';
  statusi: string | null;
  teksti: string | null;
  aktori: string | null;
};

type ElementIListes = { id: string; dhoma: string; pershkrimi?: string; teksti?: string; statusi?: string; kategoria?: string; nga_mjeku?: boolean; afati?: string | null; prioriteti?: string; lloji?: string };

export type Permbledhja = {
  fillimi: string;
  mbarimi: string;
  pacientet: { hospitalizimi_id: string; kodi: string; dhoma: string; shtrati: string | null }[];
  detyra_te_kryera: number;
  kerkesa_te_kryera: number;
  matje: number;
  detyra_te_hapura: ElementIListes[];
  kerkesa_te_hapura: ElementIListes[];
  mesazhe_pa_konfirmuar: ElementIListes[];
};

export type Dorezimi = {
  id: string;
  dorezuar_nga: string;
  emri: string | null;
  fillimi: string;
  mbarimi: string;
  permbledhja: Permbledhja;
  shenimi: string | null;
  krijuar_me: string;
  eshte_imi: boolean;
};

async function rpc<T>(emri: string, parametrat: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw new Error(error.message || 'Veprimi dështoi.');
  return data as T;
}

async function lexo<T>(tabela: string, hospitalizimi: string, renditja: string, rritese = false): Promise<T[]> {
  const { data, error } = await supabase
    .from(tabela)
    .select('*')
    .eq('hospitalizimi_id', hospitalizimi)
    .order(renditja, { ascending: rritese })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

export const merrKartelen = (h: string) => rpc<Kartela>('kartela_e_pacientit', { p_hospitalizimi: h });
export const merrDetyrat = (h: string) => lexo<Detyra>('detyrat_e_kujdesit', h, 'krijuar_me');
export const merrMesazhet = (h: string) => lexo<Mesazhi>('mesazhet_e_kujdesit', h, 'krijuar_me', true);
export const merrMatjet = (h: string) => lexo<Matja>('shenjat_vitale', h, 'matur_me');
export const merrKerkesat = async (h: string) =>
  (await rpc<KerkesaEKarteles[]>('kerkesat_e_hospitalizimit', { p_hospitalizimi: h })) ?? [];
export const merrHistorine = async (h: string) =>
  (await rpc<NgjarjaEHistorise[]>('historiku_i_pacientit', { p_hospitalizimi: h })) ?? [];
export const merrRadhen = async () => (await rpc<DetyraNeRadhe[]>('radha_e_detyrave')) ?? [];

export const krijoDetyren = (p: {
  hospitalizimi: string;
  pershkrimi: string;
  prioriteti: PrioritetiIDetyres;
  afati: string | null;
  lloji: LlojiIDetyres;
}) =>
  rpc<Detyra>('krijo_detyren', {
    p_hospitalizimi: p.hospitalizimi,
    p_pershkrimi: p.pershkrimi,
    p_prioriteti: p.prioriteti,
    p_afati: p.afati,
    p_lloji: p.lloji,
    p_caktuar_te: null,
  });
export const pranoDetyren = (id: string) => rpc<Detyra>('prano_detyren', { p_detyra: id });
export const mbyllDetyren = (id: string, kryer: boolean, shenim: string | null) =>
  rpc<Detyra>('mbyll_detyren', { p_detyra: id, p_kryer: kryer, p_shenim: shenim });
export const anuloDetyren = (id: string) => rpc<Detyra>('anulo_detyren', { p_detyra: id });

export const dergoMesazh = (h: string, teksti: string, iRendesishem: boolean) =>
  rpc<Mesazhi>('dergo_mesazh', { p_hospitalizimi: h, p_teksti: teksti, p_prioriteti: iRendesishem ? 'larte' : 'normal' });
export const konfirmoMesazhin = (id: string) => rpc<Mesazhi>('konfirmo_mesazhin', { p_mesazhi: id });

export const regjistroShenjat = (h: string, v: VleratEMatjes) =>
  rpc<Matja>('regjistro_shenjat', {
    p_hospitalizimi: h,
    p_ta_sistolike: v.ta_sistolike,
    p_ta_diastolike: v.ta_diastolike,
    p_pulsi: v.pulsi,
    p_temperatura: v.temperatura,
    p_spo2: v.spo2,
    p_frymemarrja: v.frymemarrja,
    p_shenimi: v.shenimi,
  });

export const vendosDisponueshmerine = (s: Disponueshmeria) => rpc<unknown>('vendos_disponueshmerine', { p_statusi: s });
export async function merrDisponueshmerine(): Promise<Disponueshmeria | null> {
  const r = await rpc<{ statusi: Disponueshmeria | null } | null>('disponueshmeria_ime');
  return r?.statusi ?? null;
}

export const merrDraftin = (fillimi: string) => rpc<Permbledhja>('draft_i_dorezimit', { p_fillimi: fillimi });
export const konfirmoDorezimin = (fillimi: string, shenimi: string | null) =>
  rpc<unknown>('konfirmo_dorezimin', { p_fillimi: fillimi, p_shenimi: shenimi });
export const merrDorezimet = async () => (await rpc<Dorezimi[]>('dorezimet_e_hapura')) ?? [];
export const pranoDorezimin = (id: string) => rpc<unknown>('prano_dorezimin', { p_dorezimi: id });

// ---------------------------------------------------------------
// Ndihmes te paster (te testuara)
// ---------------------------------------------------------------

const PESHA: Record<PrioritetiIDetyres, number> = { larte: 0, normal: 1, ulet: 2 };

export const eshteVonuar = (d: Pick<Detyra, 'afati' | 'statusi'>, tani: number) =>
  !!d.afati && (d.statusi === 'KRIJUAR' || d.statusi === 'PRANUAR') && new Date(d.afati).getTime() < tani;

/**
 * Radha e detyrave: te vonuarat lart, pastaj prioriteti i vendosur nga stafi,
 * afati me i afert (pa afat ne fund) dhe me e vjetra e para.
 */
export function renditRadhen<T extends Pick<Detyra, 'afati' | 'statusi' | 'prioriteti' | 'krijuar_me'>>(
  lista: readonly T[],
  tani: number
): T[] {
  const afati = (d: T) => (d.afati ? new Date(d.afati).getTime() : Number.POSITIVE_INFINITY);
  return [...lista].sort(
    (a, b) =>
      Number(eshteVonuar(b, tani)) - Number(eshteVonuar(a, tani)) ||
      PESHA[a.prioriteti] - PESHA[b.prioriteti] ||
      afati(a) - afati(b) ||
      a.krijuar_me.localeCompare(b.krijuar_me)
  );
}

export type VleratEMatjes = {
  ta_sistolike: number | null;
  ta_diastolike: number | null;
  pulsi: number | null;
  temperatura: number | null;
  spo2: number | null;
  frymemarrja: number | null;
  shenimi: string | null;
};

export type HyrjaEMatjes = Record<'ta_sistolike' | 'ta_diastolike' | 'pulsi' | 'temperatura' | 'spo2' | 'frymemarrja', string> & {
  shenimi: string;
};

export type GabimIMatjes = { lloji: 'err_one' } | { lloji: 'err_bp' } | { lloji: 'err_number'; fusha: keyof HyrjaEMatjes };

/**
 * Kthen vlerat numerike ose gabimin e pare. Kontrollon vetem formatin (numer,
 * cift i tensionit, te pakten nje vlere); kufijte fizike i kontrollon serveri.
 * Pranon presje dhjetore ("36,6").
 */
export function validoMatjen(h: HyrjaEMatjes): { ok: true; vlerat: VleratEMatjes } | { ok: false; gabimi: GabimIMatjes } {
  const fushat = ['ta_sistolike', 'ta_diastolike', 'pulsi', 'temperatura', 'spo2', 'frymemarrja'] as const;
  const vlerat: Partial<Record<(typeof fushat)[number], number | null>> = {};
  for (const f of fushat) {
    const tekst = h[f].trim().replace(',', '.');
    if (!tekst) {
      vlerat[f] = null;
      continue;
    }
    const n = Number(tekst);
    const lejoDhjetore = f === 'temperatura';
    if (!Number.isFinite(n) || (!lejoDhjetore && !Number.isInteger(n))) {
      return { ok: false, gabimi: { lloji: 'err_number', fusha: f } };
    }
    vlerat[f] = lejoDhjetore ? Math.round(n * 10) / 10 : n;
  }
  if ((vlerat.ta_sistolike === null) !== (vlerat.ta_diastolike === null)) {
    return { ok: false, gabimi: { lloji: 'err_bp' } };
  }
  if (fushat.every((f) => vlerat[f] === null)) return { ok: false, gabimi: { lloji: 'err_one' } };
  return {
    ok: true,
    vlerat: { ...(vlerat as Omit<VleratEMatjes, 'shenimi'>), shenimi: h.shenimi.trim() || null },
  };
}

/** Fillimi i nderrimit aktual: 07:00, 15:00 ose 23:00 (koha lokale). */
export function fillimiINderrimit(tani: Date): Date {
  const d = new Date(tani);
  const ora = d.getHours();
  const kufiri = ora >= 23 ? 23 : ora >= 15 ? 15 : ora >= 7 ? 7 : -1;
  if (kufiri === -1) {
    d.setDate(d.getDate() - 1);
    d.setHours(23, 0, 0, 0);
  } else {
    d.setHours(kufiri, 0, 0, 0);
  }
  return d;
}

/** Statusi i disponueshmerise vlen 12 ore; me i vjeter shfaqet "Pa status". */
export function disponueshmeriaAktuale(
  statusi: Disponueshmeria | null,
  perditesuar: string | null,
  tani: number
): Disponueshmeria | null {
  if (!statusi || !perditesuar) return null;
  return tani - new Date(perditesuar).getTime() > 12 * 3600 * 1000 ? null : statusi;
}
