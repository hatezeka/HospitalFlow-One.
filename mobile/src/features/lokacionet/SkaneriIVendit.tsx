import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { Butoni, KokaEDetajit, njofto } from '../kujdesi/ui';
import { useStiletEKarteles } from '../kartela/stilet';
import { hapatEUdhezimit, kodiIVendit, skanoVendin, type RezultatiISkanimit } from './api';

/**
 * Skaneri i QR-se ne deren e vendit (N2).
 * Kamera lexon vetem tekstin e kodit; asnje foto nuk ruhet ose dergohet.
 * Nese kamera nuk lejohet, kodi i shtypur nen QR punon njesoj.
 */
export function SkaneriIVendit({
  kodiFillestar,
  onArritje,
}: {
  /** Kod nga link-u `hospitalflow://vend/<kodi>` (p.sh. QR-ja u hap me kameren e telefonit). */
  kodiFillestar?: string;
  /** Thirret kur nje ftese u shenua e arritur, per te rifreskuar listat. */
  onArritje?: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [rezultati, setRezultati] = useState<RezultatiISkanimit | null>(null);
  const [duke, setDuke] = useState(false);
  // Kamera lexon disa here ne sekonde: vetem skanimi i pare dergohet.
  const zene = useRef(false);

  const kontrollo = async (lexuar: string) => {
    if (zene.current) return;
    const kodi = kodiIVendit(lexuar);
    if (!kodi) {
      njofto(t('m14_bad_code'));
      return;
    }
    zene.current = true;
    setDuke(true);
    try {
      const r = await skanoVendin(kodi);
      setRezultati(r);
      if (r.ok && r.verifikuar) onArritje?.();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
      zene.current = false;
    } finally {
      setDuke(false);
    }
  };

  const fillestar = useRef(kodiFillestar);
  useEffect(() => {
    if (fillestar.current) void kontrollo(fillestar.current);
    fillestar.current = undefined;
    // Vetem nje here, per kodin nga link-u.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const perseri = () => {
    setRezultati(null);
    zene.current = false;
  };

  if (rezultati) {
    return (
      <View style={s.card}>
        {!rezultati.ok ? (
          <Text style={s.title}>{t(rezultati.arsyeja === 'shume_tentativa' ? 'm14_too_many' : 'm14_unknown')}</Text>
        ) : (
          <>
            <View style={s.row}>
              <Ikona emri={rezultati.verifikuar ? 'kryer' : 'info'} ngjyra={rezultati.verifikuar ? c.success : c.accent} madhesia={20} />
              <Text style={[s.title, s.flex]}>
                {rezultati.verifikuar && rezultati.ftesa
                  ? t('m14_verified', { vendi: rezultati.ftesa.destinacioni })
                  : t('m14_you_are_at', { vendi: rezultati.vendi })}
              </Text>
            </View>
            {hapatEUdhezimit(rezultati.rruga).map((h, i) => (
              <Text key={`${h.lloji}-${i}`} style={s.faint}>
                {h.emri}
                {h.udhezimet ? ` — ${h.udhezimet}` : ''}
              </Text>
            ))}
            {!rezultati.verifikuar ? <Text style={s.muted}>{t('m14_no_invite')}</Text> : null}
            <Text style={s.faint}>{t('m14_honest')}</Text>
          </>
        )}
        <Butoni titulli={t('m14_again')} lloji="dytesor" onPress={perseri} />
      </View>
    );
  }

  return <LexuesiIQR duke={duke} onKod={(k) => void kontrollo(k)} />;
}

/**
 * Kamera + kodi i shtypur per QR-ne e vendit (N2), i perbashket per skanerin e ftesave dhe te dhomave (M17).
 * Kamera lexon vetem tekstin; asnje foto nuk ruhet ose dergohet.
 */
export function LexuesiIQR({ duke, onKod, udhezimi }: { duke: boolean; onKod: (teksti: string) => void; udhezimi?: string }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [leja, kerkoLejen] = useCameraPermissions();
  const [teksti, setTeksti] = useState('');
  return (
    <View style={s.card}>
      <Text style={s.muted}>{udhezimi ?? t('m14_scan_hint')}</Text>
      {leja === null ? (
        <ActivityIndicator color={c.accent} />
      ) : leja.granted ? (
        <View style={{ height: 260, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={duke ? undefined : (r: BarcodeScanningResult) => onKod(r.data)}
          />
        </View>
      ) : leja.canAskAgain ? (
        <Butoni titulli={t('m14_allow')} onPress={() => void kerkoLejen()} />
      ) : (
        <>
          <Text style={s.body}>{t('m14_denied')}</Text>
          <Butoni titulli={t('m14_settings')} lloji="dytesor" onPress={() => void Linking.openSettings()} />
        </>
      )}
      <TextInput
        style={s.input}
        value={teksti}
        onChangeText={setTeksti}
        placeholder={t('m14_code_ph')}
        placeholderTextColor={c.placeholder}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={60}
      />
      <Butoni titulli={t('m14_check')} lloji="dytesor" kerkonLidhje duke={duke} onPress={() => onKod(teksti)} />
    </View>
  );
}

/** Ekrani i stafit per skanimin (nga "Ftesat" ose nga link-u i vendit). */
export default function EkraniISkanerit({ kodiFillestar, onKthehu }: { kodiFillestar?: string; onKthehu: () => void }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m14_scan')} onKthehu={onKthehu} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <SkaneriIVendit kodiFillestar={kodiFillestar} />
      </ScrollView>
    </SafeAreaView>
  );
}
