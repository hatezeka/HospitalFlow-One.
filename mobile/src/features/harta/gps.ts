import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';
import type { CelesiM5 } from '@/i18n/tekstiM5';

/**
 * M31: GPS vetem jashte, deri te hyrja e spitalit.
 * Brenda ndertesave GPS-i nuk eshte i besueshem (pa kat, gabim 10–50 m), prandaj perdoret
 * vetem per distancen dhe drejtimin deri te hyrja. Brenda, pikenisja mbetet QR ose me dore.
 * Vendndodhja e telefonit nuk dergohet ne server: krahasimi behet vetem ketu.
 */

export type HyrjaGps = {
  id: string;
  emri: string;
  ndertesa: string | null;
  spitali: string;
  lat: number;
  lng: number;
  saktesia_m: number;
  aksesueshme: boolean;
};

export type KoordinataEHyrjes = { nyja_id: string; lat: number; lng: number; saktesia_m: number; matur_me: string };

export type Pozicioni = { lat: number; lng: number; saktesia_m: number | null };

async function rpc<T>(emri: string, parametrat?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(emri, parametrat);
  if (error) throw gabimNgaServeri(error);
  return data as T;
}

const numer = (v: unknown) => (typeof v === 'number' ? v : Number(v));

export async function merrHyrjet(): Promise<HyrjaGps[]> {
  const rreshtat = (await rpc<HyrjaGps[] | null>('hyrjet_e_spitalit')) ?? [];
  return rreshtat.map((h) => ({ ...h, lat: numer(h.lat), lng: numer(h.lng), saktesia_m: numer(h.saktesia_m) }));
}

export async function merrKoordinatat(versioni: string): Promise<KoordinataEHyrjes[]> {
  const rreshtat = (await rpc<KoordinataEHyrjes[] | null>('koordinatat_e_hyrjeve', { p_versioni: versioni })) ?? [];
  return rreshtat.map((k) => ({ ...k, lat: numer(k.lat), lng: numer(k.lng), saktesia_m: numer(k.saktesia_m) }));
}

export const vendosGps = (nyja: string, p: Pozicioni) =>
  rpc<null>('vendos_gps_te_hyrjes', { p_nyja: nyja, p_lat: p.lat, p_lng: p.lng, p_saktesia_m: p.saktesia_m });
export const hiqGps = (nyja: string) => rpc<null>('hiq_gps_te_hyrjes', { p_nyja: nyja });

/** Matja e administratorit pranohet vetem deri ne kete pasaktesi (si ne server). */
export const SAKTESIA_MAKS_PER_MATJE = 50;
/** Mbi kete pasaktesi sinjali quhet i dobet (zakonisht brenda ndertese). */
export const SAKTESIA_E_DOBET = 40;
/** Mbi kete distance je larg spitalit: tregohet vetem distanca. */
export const LARG_M = 20000;

const R = 6371000;
const rad = (g: number) => (g * Math.PI) / 180;

/** Distanca ne metra midis dy pikave (haversine). */
export function distancaM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Drejtimi nga a te b, ne grade nga veriu (0–360, ne kahun e akrepave te ores). */
export function drejtimiGrade(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const PIKAT: CelesiM5[] = ['m31_n', 'm31_ne', 'm31_e', 'm31_se', 'm31_s', 'm31_sw', 'm31_w', 'm31_nw'];

/** Nje nga 8 drejtimet e busulles. */
export const piketEBusulles = (grade: number): CelesiM5 => PIKAT[Math.round((((grade % 360) + 360) % 360) / 45) % 8];

/** Kendi i shigjetes kur dihet kahu i telefonit (0 = perpara). */
export const kendiRelativ = (drejtimi: number, kahu: number) => (((drejtimi - kahu) % 360) + 360) % 360;

const RELATIVE: CelesiM5[] = ['m31_rel_ahead', 'm31_rel_right_ahead', 'm31_rel_right', 'm31_rel_right_back', 'm31_rel_back', 'm31_rel_left_back', 'm31_rel_left', 'm31_rel_left_ahead'];
export const drejtimiRelativ = (kendi: number): CelesiM5 => RELATIVE[Math.round((((kendi % 360) + 360) % 360) / 45) % 8];

/** Distanca e lexueshme: 10 m nen 1 km, pastaj km me nje shifer. */
export function distancaETekstit(m: number): { vlera: string; njesia: 'm' | 'km' } {
  if (m < 1000) return { vlera: String(Math.max(10, Math.round(m / 10) * 10)), njesia: 'm' };
  return { vlera: (Math.round(m / 100) / 10).toString(), njesia: 'km' };
}

export type GjendjaGps =
  | { lloji: 'PA_HYRJE' }
  | { lloji: 'I_DOBET'; saktesia_m: number }
  | { lloji: 'LARG'; hyrja: HyrjaGps; distanca_m: number }
  | { lloji: 'PRANE'; hyrja: HyrjaGps; distanca_m: number }
  | { lloji: 'NE_RRUGE'; hyrja: HyrjaGps; distanca_m: number; drejtimi: number };

/**
 * Zgjedh hyrjen dhe gjendjen. Kur kerkohet rruge pa shkalle zgjidhen vetem hyrjet e aksesueshme.
 * "Prane" kur distanca eshte brenda pasaktesise se te dyja matjeve (te pakten 25 m):
 * GPS-i nuk dallon me mire se kaq.
 */
export function gjendjaGps(
  poz: Pozicioni,
  hyrjet: readonly HyrjaGps[],
  opsione: { aksesueshme?: boolean; hyrja?: string | null } = {},
): GjendjaGps {
  let kandidatet = hyrjet.filter((h) => !opsione.aksesueshme || h.aksesueshme);
  if (opsione.hyrja) kandidatet = kandidatet.filter((h) => h.id === opsione.hyrja);
  if (kandidatet.length === 0) return { lloji: 'PA_HYRJE' };
  if (poz.saktesia_m != null && poz.saktesia_m > SAKTESIA_E_DOBET) return { lloji: 'I_DOBET', saktesia_m: poz.saktesia_m };
  const renditur = kandidatet
    .map((h) => ({ h, d: distancaM(poz, h) }))
    .sort((a, b) => a.d - b.d);
  const { h, d } = renditur[0];
  const pragu = Math.max(25, (poz.saktesia_m ?? 0) + h.saktesia_m);
  if (d <= pragu) return { lloji: 'PRANE', hyrja: h, distanca_m: d };
  if (d > LARG_M) return { lloji: 'LARG', hyrja: h, distanca_m: d };
  return { lloji: 'NE_RRUGE', hyrja: h, distanca_m: d, drejtimi: drejtimiGrade(poz, h) };
}

/** Lidhja per aplikacionin e hartave: vetem destinacioni (hyrja), jo vendndodhja jote. */
export function lidhjaEHartave(h: Pick<HyrjaGps, 'lat' | 'lng'>, platforma: string): string {
  const ll = `${h.lat},${h.lng}`;
  if (platforma === 'ios') return `https://maps.apple.com/?daddr=${ll}&dirflg=w`;
  return `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=walking`;
}
