import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { Butoni, Etiketa, njofto } from '../kujdesi/ui';
import {
  distancaETekstit,
  drejtimiRelativ,
  gjendjaGps,
  kendiRelativ,
  lidhjaEHartave,
  merrHyrjet,
  piketEBusulles,
  type HyrjaGps,
  type Pozicioni,
} from './gps';

// Hyrjet ndryshojne vetem me publikimin e hartes: ruhen gjate sesionit.
let hyrjetERuajtura: HyrjaGps[] | null = null;

type Gjendja = 'NDALUR' | 'DUKE_NISUR' | 'AKTIV' | 'PA_LEJE' | 'PA_SHERBIM' | 'GABIM';

const ora = (d: number) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * M31: udhezimi me GPS vetem jashte, deri te hyrja e spitalit. GPS-i lexohet vetem pasi
 * perdoruesi e nis dhe e lejon, dhe ndalet kur ekrani mbyllet. Vendndodhja krahasohet ketu me
 * koordinatat e hyrjeve qe ka matur administratori; nuk dergohet ne server dhe nuk ruhet.
 * Brenda ndertese GPS-i nuk e di katin: aty pikenisja konfirmohet me QR ose me dore.
 */
export function UdhezimiGps({ aksesueshme = false }: { aksesueshme?: boolean }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [gjendja, setGjendja] = useState<Gjendja>('NDALUR');
  const [hyrjet, setHyrjet] = useState<HyrjaGps[]>(hyrjetERuajtura ?? []);
  const [zgjedhur, setZgjedhur] = useState<string | null>(null);
  const [poz, setPoz] = useState<(Pozicioni & { koha: number }) | null>(null);
  const [kahu, setKahu] = useState<number | null>(null);
  const abonimet = useRef<{ remove: () => void }[]>([]);

  const ndalo = () => {
    abonimet.current.forEach((a) => a.remove());
    abonimet.current = [];
    setPoz(null);
    setKahu(null);
    setGjendja('NDALUR');
  };

  // GPS-i nuk mbetet ndezur kur ekrani mbyllet.
  useEffect(() => () => abonimet.current.forEach((a) => a.remove()), []);

  const nis = async () => {
    setGjendja('DUKE_NISUR');
    try {
      const lista = await merrHyrjet();
      hyrjetERuajtura = lista;
      setHyrjet(lista);
      if (lista.length === 0) {
        setGjendja('NDALUR');
        njofto(t('m31_title'), t('m31_no_entrances'));
        return;
      }
      const leja = await Location.requestForegroundPermissionsAsync();
      if (leja.status !== 'granted') {
        setGjendja('PA_LEJE');
        return;
      }
      if (Platform.OS !== 'web' && !(await Location.hasServicesEnabledAsync())) {
        setGjendja('PA_SHERBIM');
        return;
      }
      const a = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 3, timeInterval: 3000 },
        (l) => setPoz({ lat: l.coords.latitude, lng: l.coords.longitude, saktesia_m: l.coords.accuracy ?? null, koha: l.timestamp }),
      );
      abonimet.current.push(a);
      // Kahu i telefonit (busulla) vetem ne telefon; ne web shigjeta tregon nga veriu.
      if (Platform.OS !== 'web') {
        try {
          const h = await Location.watchHeadingAsync((k) => {
            const v = k.trueHeading >= 0 ? k.trueHeading : k.magHeading;
            setKahu(k.accuracy > 0 && v >= 0 ? v : null);
          });
          abonimet.current.push(h);
        } catch {
          setKahu(null);
        }
      }
      setGjendja('AKTIV');
    } catch (e) {
      abonimet.current.forEach((x) => x.remove());
      abonimet.current = [];
      setGjendja('GABIM');
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
    }
  };

  const g = poz ? gjendjaGps(poz, hyrjet, { aksesueshme, hyrja: zgjedhur }) : null;
  const hyrja = g && g.lloji !== 'PA_HYRJE' && g.lloji !== 'I_DOBET' ? g.hyrja : null;
  const dist = g && 'distanca_m' in g ? distancaETekstit(g.distanca_m) : null;
  const shigjeta = g?.lloji === 'NE_RRUGE' ? (kahu != null ? kendiRelativ(g.drejtimi, kahu) : g.drejtimi) : null;

  return (
    <View style={[s.card, { gap: 10 }]}>
      <View style={s.row}>
        <Text style={[s.title, s.flex]}>{t('m31_title')}</Text>
        <Etiketa label={t('m31_outdoor')} fg={c.accent} bg={c.accentSoft} />
      </View>
      <Text style={s.faint}>{t('m31_intro')}</Text>

      {gjendja === 'NDALUR' || gjendja === 'DUKE_NISUR' || gjendja === 'GABIM' ? (
        <Butoni titulli={t('m31_start')} duke={gjendja === 'DUKE_NISUR'} onPress={() => void nis()} />
      ) : null}
      {gjendja === 'PA_LEJE' ? (
        <>
          <Text style={s.body}>{t('m31_denied')}</Text>
          <Butoni titulli={t('m31_retry')} lloji="dytesor" onPress={() => void nis()} />
        </>
      ) : null}
      {gjendja === 'PA_SHERBIM' ? (
        <>
          <Text style={s.body}>{t('m31_services_off')}</Text>
          <Butoni titulli={t('m31_retry')} lloji="dytesor" onPress={() => void nis()} />
        </>
      ) : null}

      {gjendja === 'AKTIV' ? (
        <>
          {hyrjet.length > 1 ? (
            <View style={s.wrap}>
              {[{ id: null as string | null, emri: t('m31_nearest') }, ...hyrjet.map((h) => ({ id: h.id as string | null, emri: h.emri }))].map((h) => (
                <Pressable
                  key={h.id ?? 'afert'}
                  onPress={() => setZgjedhur(h.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: zgjedhur === h.id }}
                  style={[s.chip, zgjedhur === h.id && s.chipOn]}
                >
                  <Text style={[s.chipText, zgjedhur === h.id && s.chipTextOn]}>{h.emri}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {!poz ? <Text style={s.body}>{t('m31_waiting')}</Text> : null}

          {hyrja ? (
            <Text style={[s.body, { fontWeight: '700' }]}>
              {hyrja.emri}
              {hyrja.ndertesa ? ` · ${hyrja.ndertesa}` : ''}
              {!hyrja.aksesueshme ? ` · ${t('m31_not_step_free')}` : ''}
            </Text>
          ) : null}

          {g?.lloji === 'NE_RRUGE' && dist && shigjeta != null ? (
            <View style={[s.row, { gap: 14 }]}>
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ fontSize: 34, color: c.accent, fontWeight: '700', transform: [{ rotate: `${Math.round(shigjeta)}deg` }] }}>↑</Text>
              </View>
              <View style={[s.flex, { gap: 2 }]}>
                <Text style={[s.title]}>{t('m31_distance', { vlera: dist.vlera, njesia: dist.njesia })}</Text>
                <Text style={s.body}>
                  {kahu != null
                    ? t(drejtimiRelativ(shigjeta))
                    : t('m31_towards', { drejtimi: t(piketEBusulles(g.drejtimi)) })}
                </Text>
                {kahu == null ? <Text style={s.faint}>{t('m31_arrow_north')}</Text> : null}
              </View>
            </View>
          ) : null}

          {g?.lloji === 'PRANE' ? <Text style={[s.body, { fontWeight: '700', color: c.success }]}>{t('m31_near')}</Text> : null}
          {g?.lloji === 'LARG' && dist ? <Text style={s.body}>{t('m31_far', { vlera: dist.vlera, njesia: dist.njesia })}</Text> : null}
          {g?.lloji === 'I_DOBET' ? <Text style={s.body}>{t('m31_weak', { m: Math.round(g.saktesia_m) })}</Text> : null}
          {g?.lloji === 'PA_HYRJE' ? <Text style={s.body}>{t(aksesueshme ? 'm31_no_step_free_entrance' : 'm31_no_entrances')}</Text> : null}

          {poz ? (
            <Text style={s.faint}>
              {t('m31_accuracy', { m: poz.saktesia_m != null ? Math.round(poz.saktesia_m) : '?', ora: ora(poz.koha) })}
            </Text>
          ) : null}

          {hyrja ? (
            <Pressable onPress={() => void Linking.openURL(lidhjaEHartave(hyrja, Platform.OS))} accessibilityRole="link">
              <Text style={s.link}>{t('m31_open_maps')}</Text>
            </Pressable>
          ) : null}
          <Butoni titulli={t('m31_stop')} lloji="dytesor" onPress={ndalo} />
        </>
      ) : null}
      <Text style={s.faint}>{t('m31_privacy')}</Text>
    </View>
  );
}
