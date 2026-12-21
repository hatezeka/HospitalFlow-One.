import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema, ZONA_E_PREKJES } from '@/tema/tema';

import { supabase } from '../../lib/supabase';
import { hiqPushin } from '@/features/njoftimet/push';
import { dilNgaLlogaria } from '@/session/dalja';

import { duhetKycur, KycjaContext } from './kycja-zgjedhja';
import { useSesioni } from './sesioni';

/**
 * MF-08: kycja me gisht/fytyre. Vetem shkyc aplikacionin ne kete telefon; nuk zevendeson
 * sesionin e serverit dhe nuk ruan asnje te dhene biometrike (i ben sistemi operativ).
 * Zgjedhje e perdoruesit, e fikur si parazgjedhje. Ne web nuk ekziston.
 */
const CELESI = 'hf_kycja_bio';
async function verifiko(mesazhi: string, anulo: string): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: mesazhi, cancelLabel: anulo });
  return r.success;
}

export function KycjaProvider({ children }: { children: ReactNode }) {
  const { session } = useSesioni();
  const { t } = useGjuha();
  const { c } = useTema();
  const [mbeshtetet, setMbeshtetet] = useState(false);
  const [aktive, setAktive] = useState(false);
  const [kycur, setKycur] = useState(false);
  const neSfond = useRef<number | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let gjalle = true;
    (async () => {
      const ka = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      const pref = (await SecureStore.getItemAsync(CELESI)) === '1';
      if (!gjalle) return;
      setMbeshtetet(ka);
      setAktive(ka && pref);
      // Hapja e aplikacionit me kycje te ndezur kerkon shkycje.
      if (ka && pref) setKycur(true);
    })().catch(() => undefined);
    return () => {
      gjalle = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (gjendja) => {
      if (gjendja === 'background') neSfond.current = Date.now();
      if (gjendja === 'active') {
        if (duhetKycur(aktive, neSfond.current, Date.now())) setKycur(true);
        neSfond.current = null;
      }
    });
    return () => sub.remove();
  }, [aktive]);

  const shkyc = useCallback(async () => {
    try {
      if (await verifiko(t('m20_bio_prompt'), t('m5_cancel'))) setKycur(false);
    } catch {
      // Gabim i sistemit: mbetet e kycur, perdoruesi mund te dale.
    }
  }, [t]);

  // Shkycja nis vetem me prekjen e "Shkyç": pa dritare biometrike te papritura gjate kalimeve.

  const ndrysho = useCallback(
    async (vlera: boolean) => {
      if (vlera && !(await verifiko(t('m20_bio_prompt'), t('m5_cancel')))) return;
      await SecureStore.setItemAsync(CELESI, vlera ? '1' : '0');
      setAktive(vlera);
    },
    [t],
  );

  return (
    <KycjaContext.Provider value={{ mbeshtetet, aktive, ndrysho }}>
      {children}
      {kycur && session ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 200,
            backgroundColor: c.background,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
            gap: 16,
          }}
        >
          <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: '800' }}>
            {t('m20_bio_locked')}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void shkyc()}
            style={{ backgroundColor: c.primary, paddingVertical: 14, paddingHorizontal: 28, borderRadius: 12 }}
          >
            <Text style={{ color: c.primaryText, fontWeight: '700', fontSize: 16 }}>{t('m20_bio_unlock')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setKycur(false);
              // UX-S0 (R-06): si "Dil" kudo tjeter: pajisja hiqet nga njoftimet para daljes,
              // qe nje telefon i perbashket te mos marre njoftimet e ketij perdoruesi.
              void hiqPushin()
                .catch(() => undefined)
                .then(() => dilNgaLlogaria(supabase.auth, () => undefined));
            }}
            hitSlop={12} style={ZONA_E_PREKJES}>
            <Text style={{ color: c.textMuted, fontSize: 14 }}>{t('logout')}</Text>
          </Pressable>
        </View>
      ) : null}
    </KycjaContext.Provider>
  );
}

