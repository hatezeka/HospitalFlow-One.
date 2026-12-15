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

/** Ku te hapet aplikacioni kur preket njoftimi: vetem ftesat kane ekran te vetin; id duhet te jete uuid. */
export function destinacioniINjoftimit(teDhenat: unknown): { ftesa: string } | null {
  if (!teDhenat || typeof teDhenat !== 'object') return null;
  const { lloji, id } = teDhenat as { lloji?: unknown; id?: unknown };
  if (lloji === 'ftesa' && typeof id === 'string' && eshteUuid(id)) return { ftesa: id.toLowerCase() };
  return null;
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

/** Thirret PARA `signOut()` (duhet sesioni qe serveri ta lejoje heqjen). */
export async function hiqPushin(): Promise<void> {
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
  if (destinacioni) router.navigate({ pathname: '/', params: destinacioni });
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
