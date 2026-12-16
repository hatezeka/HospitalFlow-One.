import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

/**
 * MF-06: statusi i lidhjes. Pa lidhje, aplikacioni tregon banerin dhe butonat qe dergojne
 * veprime ne server bllokohen (asnje veprim nuk shfaqet i kryer pa konfirmimin e serverit).
 * Nuk ka radhe offline: veprimet klinike nuk ruhen ne pritje.
 */
const LidhjaContext = createContext<{ neLinje: boolean }>({ neLinje: true });

/**
 * I pastert, per testet: `isInternetReachable` null (ende e panjohur) nuk llogaritet si mungese.
 * Ne web vlen vetem `isConnected` (navigator.onLine): kontrolli HEAD te faqja mund te vonohet
 * ose te mos pergjigjet, dhe atehere aplikacioni do te bllokohej pa arsye.
 */
export function eshteNeLinje(
  g: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>,
  web: boolean = Platform.OS === 'web',
): boolean {
  if (web) return g.isConnected !== false;
  return g.isConnected !== false && g.isInternetReachable !== false;
}

export function LidhjaProvider({ children }: { children: ReactNode }) {
  const [neLinje, setNeLinje] = useState(true);
  useEffect(() => NetInfo.addEventListener((g) => setNeLinje(eshteNeLinje(g))), []);
  return <LidhjaContext.Provider value={{ neLinje }}>{children}</LidhjaContext.Provider>;
}

export function useLidhja() {
  return useContext(LidhjaContext);
}

/** Baneri lart kur mungon lidhja. */
export function BanneriILidhjes() {
  const { neLinje } = useLidhja();
  const { c } = useTema();
  const { t } = useGjuha();
  const insets = useSafeAreaInsets();
  if (neLinje) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      // Baneri informon, nuk bllokon: prekjet kalojne te butonat poshte tij (Dil, gjuha).
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 100,
        paddingTop: insets.top + 6,
        paddingBottom: 8,
        paddingHorizontal: 16,
        backgroundColor: c.warningSoft,
        borderBottomWidth: 2,
        borderBottomColor: c.warning,
      }}
    >
      <Text style={{ color: c.text, fontWeight: '700', fontSize: 13.5, textAlign: 'center' }}>{t('m20_offline_title')}</Text>
      <Text style={{ color: c.textMuted, fontSize: 12.5, textAlign: 'center' }}>{t('m20_offline_banner')}</Text>
    </View>
  );
}
