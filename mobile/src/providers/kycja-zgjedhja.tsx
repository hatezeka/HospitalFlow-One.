import { createContext, useContext, useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

/** Konteksti i kycjes biometrike (pa varesi nga Supabase, qe ekranet ta perdorin lirshem). */
/** Pas sa kohe ne sfond kerkohet shkycja. */
export const PRITJA_NE_SFOND_MS = 30 * 1000;

export function duhetKycur(aktive: boolean, neSfondMe: number | null, tani: number): boolean {
  return aktive && neSfondMe !== null && tani - neSfondMe >= PRITJA_NE_SFOND_MS;
}

type Konteksti = {
  mbeshtetet: boolean;
  aktive: boolean;
  ndrysho: (aktive: boolean) => Promise<void>;
};

export const KycjaContext = createContext<Konteksti>({ mbeshtetet: false, aktive: false, ndrysho: async () => undefined });

export function useKycja() {
  return useContext(KycjaContext);
}

/** Rreshti te preferencat e profilit. */
export function ZgjedhjaEKycjes() {
  const { mbeshtetet, aktive, ndrysho } = useKycja();
  const { c } = useTema();
  const { t } = useGjuha();
  const [zene, setZene] = useState(false);
  if (!mbeshtetet) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: 14 }}>{t('m20_bio_title')}</Text>
        <Text style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 17 }}>{t('m20_bio_hint')}</Text>
      </View>
      <Switch
        value={aktive}
        disabled={zene}
        accessibilityLabel={t('m20_bio_title')}
        onValueChange={(v) => {
          setZene(true);
          void ndrysho(v).finally(() => setZene(false));
        }}
      />
    </View>
  );
}
