import { useEffect, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useGjuha } from '@/i18n/gjuha';

import { Butoni, DukeNgarkuar, Gabim, KokaEDetajit } from '../kujdesi/ui';
import { useStiletEKarteles } from '../kartela/stilet';
import { linkuIVendit, merrLokacionet, pasardhesit, type Lokacioni } from './api';
import { ZgjedhesiIVendit } from './ZgjedhesiIVendit';

const MAKS = 100;

/**
 * Etiketat QR per dyert (N2): zgjidhet nje ndertese, kat, repart ose dhome
 * dhe shfaqen etiketat per te dhe per gjithe vendet brenda tij.
 * QR-ja mbart vetem `hospitalflow://vend/<kodi_publik>`; emri shkruhet poshte per njerezit.
 * Printimi behet nga versioni web (shfletuesi); ne telefon etiketat vetem shfaqen.
 */
export default function EtiketatQR({ onKthehu }: { onKthehu?: () => void }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lokacionet, setLokacionet] = useState<Lokacioni[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [provo, setProvo] = useState(0);
  const [vendi, setVendi] = useState<string | null>(null);

  useEffect(() => {
    let aktiv = true;
    merrLokacionet()
      .then((l) => {
        if (!aktiv) return;
        setLokacionet(l);
        setGabim(null);
      })
      .catch((e: unknown) => {
        if (aktiv) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      });
    return () => {
      aktiv = false;
    };
  }, [provo, t]);

  const etiketat = lokacionet && vendi ? pasardhesit(lokacionet, vendi).filter((l) => l.kodi_publik) : [];

  const permbajtja = gabim ? (
    <Gabim mesazhi={gabim} onProvo={() => setProvo((n) => n + 1)} />
  ) : lokacionet === null ? (
    <DukeNgarkuar />
  ) : (
    <ScrollView contentContainerStyle={s.content}>
      <View style={s.card}>
        <Text style={s.label}>{t('m14_labels_for')}</Text>
        <ZgjedhesiIVendit lokacionet={lokacionet} vlera={vendi} onZgjidh={setVendi} />
        <Text style={s.faint}>{t('m14_labels_hint')}</Text>
        {etiketat.length > 0 && Platform.OS === 'web' ? (
          <Butoni titulli={t('m14_print', { n: Math.min(etiketat.length, MAKS) })} onPress={() => window.print()} />
        ) : etiketat.length > 0 ? (
          <Text style={s.muted}>{t('m14_print_web')}</Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {etiketat.slice(0, MAKS).map((l) => (
          <Etiketa key={l.id} lokacioni={l} rruga={rrugaEShkurter(lokacionet, l)} />
        ))}
      </View>
      {etiketat.length > MAKS ? <Text style={s.muted}>{t('m14_too_many_labels', { n: MAKS })}</Text> : null}
    </ScrollView>
  );

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m14_labels')} onKthehu={onKthehu} />
      {permbajtja}
    </SafeAreaView>
  );
}

/** "Ndërtesa A · Kati 1 · Interno" (pa spitalin dhe pa vete vendin). */
function rrugaEShkurter(lista: readonly Lokacioni[], l: Lokacioni): string {
  const pjeset: string[] = [];
  let p = lista.find((x) => x.id === l.prind_id);
  while (p && p.lloji !== 'SPITALI') {
    pjeset.unshift(p.emri);
    p = lista.find((x) => x.id === p?.prind_id);
  }
  return pjeset.join(' · ');
}

/** Nje etikete: gjithmone e bardhe me QR te zi, qe te lexohet edhe e printuar. */
function Etiketa({ lokacioni, rruga }: { lokacioni: Lokacioni; rruga: string }) {
  const kodi = lokacioni.kodi_publik ?? '';
  return (
    <View
      style={{ width: 180, padding: 12, gap: 6, alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#C9CED6', borderWidth: 1, borderRadius: 10 }}
      accessibilityLabel={`${lokacioni.emri} ${kodi}`}
    >
      <QRCode value={linkuIVendit(kodi)} size={132} ecl="M" color="#000000" backgroundColor="#FFFFFF" />
      <Text style={{ color: '#000000', fontSize: 15, fontWeight: '700', textAlign: 'center' }}>{lokacioni.emri}</Text>
      {rruga ? <Text style={{ color: '#333333', fontSize: 12, textAlign: 'center' }}>{rruga}</Text> : null}
      <Text style={{ color: '#000000', fontSize: 13, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 1 }}>{kodi}</Text>
    </View>
  );
}
