import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { Butoni, njofto } from '../kujdesi/ui';
import { SAKTESIA_MAKS_PER_MATJE, hiqGps, merrKoordinatat, vendosGps, type KoordinataEHyrjes } from './gps';

/**
 * M31: administratori mat koordinatat e nje hyrjeje duke qendruar jashte, te hyrja reale.
 * Matja ruhet vetem ne draft (serveri e refuzon ne version te publikuar) dhe vetem kur
 * pasaktesia eshte deri ne 50 m. Asnje koordinate nuk shtypet me dore dhe asnje nuk sajohet.
 */
export function GpsIHyrjes({ versioni, nyja, iHapur }: { versioni: string; nyja: string; iHapur: boolean }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [k, setK] = useState<KoordinataEHyrjes | null>(null);
  const [duke, setDuke] = useState(false);

  const ngarko = useCallback(async () => {
    try {
      const lista = await merrKoordinatat(versioni);
      setK(lista.find((x) => x.nyja_id === nyja) ?? null);
    } catch (e) {
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
    }
  }, [versioni, nyja, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const mat = async () => {
    setDuke(true);
    try {
      const leja = await Location.requestForegroundPermissionsAsync();
      if (leja.status !== 'granted') {
        njofto(t('m31_b_gps'), t('m31_denied'));
        return;
      }
      const l = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      const saktesia = l.coords.accuracy;
      if (saktesia == null || saktesia > SAKTESIA_MAKS_PER_MATJE) {
        njofto(t('m31_b_gps'), t('m31_b_too_weak', { m: saktesia == null ? '?' : Math.round(saktesia) }));
        return;
      }
      await vendosGps(nyja, { lat: l.coords.latitude, lng: l.coords.longitude, saktesia_m: saktesia });
      njofto(t('m31_b_saved'));
      await ngarko();
    } catch (e) {
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  const hiq = async () => {
    setDuke(true);
    try {
      await hiqGps(nyja);
      await ngarko();
    } catch (e) {
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={s.title}>{t('m31_b_gps')}</Text>
      <Text style={s.body}>
        {k
          ? t('m31_b_gps_has', {
              lat: k.lat.toFixed(6),
              lng: k.lng.toFixed(6),
              m: Math.round(k.saktesia_m),
              data: new Date(k.matur_me).toLocaleString(),
            })
          : t('m31_b_gps_none')}
      </Text>
      {iHapur ? (
        <>
          <Butoni titulli={duke ? t('m31_b_measuring') : t('m31_b_measure')} duke={duke} onPress={() => void mat()} />
          {k ? <Butoni titulli={t('m31_b_remove')} lloji="rrezik" onPress={() => void hiq()} /> : null}
        </>
      ) : null}
      <Text style={s.faint}>{t('m31_b_note')}</Text>
    </View>
  );
}
