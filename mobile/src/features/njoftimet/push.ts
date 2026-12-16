import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { router } from 'expo-router';

import { supabase } from '../../../lib/supabase';
import { eshteUuid } from '../lokacionet/api';

/**
 * N3: njoftimet push permes Expo Push Service.
 *
 * - Token-i regjistrohet ne Supabase (`regjistro_pajisjen`) vetem pasi roli eshte lexuar,
 *   dhe hiqet para daljes (`hiq_pajisjen`): pajisja e perbashket nuk merr njoftimet e
 *   perdoruesit te meparshem.
 * - Njoftimet i dergon funksioni `dergo-njoftimet` ne server; teksti eshte i pergjithshem
 *   (pa emra, kode pacientesh, dhoma ose te dhena klinike) sepse shfaqet ne lock screen.
 * - Pa `extra.eas.projectId` (pa `eas init`) dhe ne web asgje nuk regjistrohet.
 * - Push nuk zevendeson zilen e shtratit ose sistemin e thirrjeve: njoftimi mund te vonohet.
 */

let tokeniIm: string | null = null;
let konfiguruar = false;
const tePerpunuara = new Set<string>();

export type RezultatiIPushit = 'regjistruar' | 'web' | 'pa_projekt' | 'pa_leje' | 'gabim';

export function projectIdIEAS(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

/**
 * Ekrani qe hapet nga njoftimi ose nga link-u (A2). Mban vetem llojin dhe nje id opake:
 * ekrani e lexon perseri nga serveri, ku RLS/RPC vendos nese perdoruesi ka qasje.
 */
export type Hapja =
  | { lloji: 'kerkese'; id: string }
  | { lloji: 'eskalim'; id: string }
  | { lloji: 'detyrat' }
  | { lloji: 'kerkesat_e_mia' }
  | { lloji: 'pastrim' }
  | { lloji: 'dhomat' };

const ME_ID = ['kerkese', 'eskalim'] as const;
const PA_ID = ['detyrat', 'kerkesat_e_mia', 'pastrim', 'dhomat'] as const;
/** Llojet qe dergon serveri (M15/M16) → ekrani ne aplikacion. */
const NGA_SERVERI: Record<string, Hapja['lloji']> = {
  kerkese: 'kerkese',
  eskalim: 'eskalim',
  detyre: 'detyrat',
  kerkesa_ime: 'kerkesat_e_mia',
  pastrim: 'pastrim',
  dhomat: 'dhomat',
};

/** Lexon parametrat e URL-se `?hap=...&id=...`; cdo vlere tjeter injorohet. */
export function hapjaNgaParametrat(hap: unknown, id?: unknown): Hapja | null {
  if (typeof hap !== 'string') return null;
  if ((ME_ID as readonly string[]).includes(hap)) {
    return typeof id === 'string' && eshteUuid(id)
      ? ({ lloji: hap as (typeof ME_ID)[number], id: id.toLowerCase() } as Hapja)
      : null;
  }
  return (PA_ID as readonly string[]).includes(hap) ? ({ lloji: hap } as Hapja) : null;
}

/** Ku te hapet aplikacioni kur preket njoftimi: parametrat e URL-se, ose null. */
export function destinacioniINjoftimit(teDhenat: unknown): Record<string, string> | null {
  if (!teDhenat || typeof teDhenat !== 'object') return null;
  const { lloji, id } = teDhenat as { lloji?: unknown; id?: unknown };
  if (typeof lloji !== 'string') return null;
  if (lloji === 'ftesa') return typeof id === 'string' && eshteUuid(id) ? { ftesa: id.toLowerCase() } : null;
  const hap = Object.prototype.hasOwnProperty.call(NGA_SERVERI, lloji) ? NGA_SERVERI[lloji] : undefined;
  const hapja = hap ? hapjaNgaParametrat(hap, id) : null;
  if (!hapja) return null;
  return 'id' in hapja ? { hap: hapja.lloji, id: hapja.id } : { hap: hapja.lloji };
}

function konfiguro() {
  if (konfiguruar || Platform.OS === 'web') return;
  konfiguruar = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function krijoKanalet() {
  if (Platform.OS !== 'android') return;
  // PRIVATE: ne lock screen te mbrojtur shfaqet vetem emri i aplikacionit.
  await Notifications.setNotificationChannelAsync('kerkesat', {
    name: 'Kërkesat dhe detyrat',
    importance: AndroidImportance.DEFAULT,
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
  });
  await Notifications.setNotificationChannelAsync('urgjente', {
    name: 'Ndihmë urgjente',
    importance: AndroidImportance.MAX,
    vibrationPattern: [0, 400, 200, 400],
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
  });
}

/** Token-i i kesaj pajisjeje pa e pyetur perdoruesin (vetem nese leja eshte dhene me pare). */
async function tokeniIPajisjes(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const projectId = projectIdIEAS();
  if (!projectId) return null;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return null;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null;
  }
}

export async function regjistroPushin(): Promise<RezultatiIPushit> {
  if (Platform.OS === 'web') return 'web';
  const projectId = projectIdIEAS();
  if (!projectId) return 'pa_projekt';
  try {
    konfiguro();
    await krijoKanalet();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return 'pa_leje';
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    const { error } = await supabase.rpc('regjistro_pajisjen', { p_token: data, p_platforma: Platform.OS });
    if (error) return 'gabim';
    tokeniIm = data;
    return 'regjistruar';
  } catch {
    // Emulator pa Google Play, pa rrjet, etj.: aplikacioni punon edhe pa push.
    return 'gabim';
  }
}

/** Sa pret dalja per heqjen e pajisjes para se te vazhdoje gjithsesi. */
const AFATI_I_HEQJES_MS = 3000;

/**
 * Thirret PARA `signOut()` (duhet sesioni qe serveri ta lejoje heqjen).
 * Nuk pret me shume se 3 sekonda: pa rrjet ose pa Firebase token-i mund te mos vije kurre,
 * dhe atehere butoni "Dil" dukej sikur nuk bente asgje.
 */
export async function hiqPushin(): Promise<void> {
  await Promise.race([hiqPajisjen(), new Promise<void>((zgjidh) => setTimeout(zgjidh, AFATI_I_HEQJES_MS))]);
}

async function hiqPajisjen(): Promise<void> {
  const tokeni = tokeniIm ?? (await tokeniIPajisjes());
  tokeniIm = null;
  if (!tokeni) return;
  try {
    await supabase.rpc('hiq_pajisjen', { p_token: tokeni });
  } catch {
    // Pa rrjet: token-i kalon te perdoruesi tjeter kur ai hyn ne kete pajisje.
  }
}

function hapNjoftimin(pergjigja: Notifications.NotificationResponse | null) {
  if (!pergjigja) return;
  const id = pergjigja.notification.request.identifier;
  if (tePerpunuara.has(id)) return;
  tePerpunuara.add(id);
  const destinacioni = destinacioniINjoftimit(pergjigja.notification.request.content.data);
  // `n`: e njejta kerkese e prekur dy here e rihap ekranin.
  if (destinacioni) router.navigate({ pathname: '/', params: { ...destinacioni, n: String(Date.now()) } });
}

/** Regjistron pajisjen kur dihet perdoruesi me rol; prekja e njoftimit hap ekranin perkates. */
export function usePushNjoftimet(userId: string | null) {
  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    void regjistroPushin();
  }, [userId]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    konfiguro();
    void Notifications.getLastNotificationResponseAsync().then(hapNjoftimin, () => undefined);
    const abonimi = Notifications.addNotificationResponseReceivedListener(hapNjoftimin);
    return () => abonimi.remove();
  }, []);
}
