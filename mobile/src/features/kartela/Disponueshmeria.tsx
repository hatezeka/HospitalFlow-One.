import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { njofto } from '../kujdesi/ui';
import { merrDisponueshmerine, vendosDisponueshmerine, type Disponueshmeria } from './api';
import { useStiletEKarteles } from './stilet';

const STATUSET: Disponueshmeria[] = ['I_LIRE', 'I_ZENE', 'NE_PUSHIM', 'JASHTE_SHERBIMIT'];

/** Smart Availability: statusi qe personi e vendos vete. Nuk eshte vendndodhje. */
export function ZgjedhesiIDisponueshmerise() {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [statusi, setStatusi] = useState<Disponueshmeria | null>(null);
  const [zene, setZene] = useState(false);

  useEffect(() => {
    let aktiv = true;
    merrDisponueshmerine()
      .then((v) => {
        if (aktiv) setStatusi(v);
      })
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, []);

  const vendos = async (v: Disponueshmeria) => {
    if (zene || v === statusi) return;
    setZene(true);
    try {
      await vendosDisponueshmerine(v);
      setStatusi(v);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(false);
    }
  };

  return (
    <View style={s.card}>
      <Text style={s.title}>{t('m11_my_status')}</Text>
      <View style={s.wrap}>
        {STATUSET.map((v) => {
          const aktiv = v === statusi;
          return (
            <Pressable
              key={v}
              style={[s.chip, aktiv && s.chipOn]}
              onPress={() => void vendos(v)}
              accessibilityRole="button"
              accessibilityState={{ selected: aktiv, busy: zene }}
            >
              <Text style={[s.chipText, aktiv && s.chipTextOn]}>{t(`m11_av_${v}`)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={s.faint}>{t('m11_av_hint')}</Text>
    </View>
  );
}
