import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { PAMJA_E_STATUSIT } from '../dhomat/DhomatMeStatus';
import { SkemaEKatit } from '../dhomat/SkemaEKatit';
import { merrDhomat, merrSkemen, type DhomaMeStatus } from '../dhomat/api';
import { vijatEKatit, type RrugaOK } from '../harta/api';
import { RrugaNeHarte } from '../harta/RrugaNeHarte';
import { UdhezimiGps } from '../harta/UdhezimiGps';
import { useStiletEKarteles } from '../kartela/stilet';
import { GabimIKartes, KokaEDetajit } from '../kujdesi/ui';
import { gjejDhomen, hapatEUdhezimit, merrLokacionet, rrugaNgaLista, rrugaPaShkalle, type Lokacioni } from './api';
import { katiIDhomes, vendiNeSkeme, type VendiNeSkeme } from './orientimi';

const NIVELI: Partial<Record<Lokacioni['lloji'], CelesiM5>> = {
  NDERTESA: 'm23_lv_building',
  KATI: 'm23_lv_floor',
  REPARTI: 'm23_lv_ward',
  DHOMA: 'm23_lv_room',
  SHTRATI: 'm23_lv_bed',
};

/**
 * Orientimi (skeda e infermieres dhe kryeinfermieres): skema DEMO e spitalit dhe rruga deri te
 * nje dhome. Rruga vjen nga hierarkia e vendeve dhe udhezimet e shkruara nga stafi; vendi ne
 * skeme vjen nga pozicionet e ruajtura. Pa gjurmim: aplikacioni nuk di ku ndodhesh ti.
 * M30: kur spitali ka harte te publikuar, rruga llogaritet ne server nga nje pikenisje e
 * zgjedhur me dore ose e konfirmuar me QR dhe vizatohet mbi skemen e katit.
 */
export function OrientimiDemo({
  kodiFillestar = null,
  onKthehu,
}: {
  /** "Hap ne harte" nga nje kerkese: kodi i dhomes qe zgjidhet sapo lexohen vendet. */
  kodiFillestar?: string | null;
  onKthehu?: () => void;
} = {}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [dhomat, setDhomat] = useState<DhomaMeStatus[]>([]);
  const [vendet, setVendet] = useState<Lokacioni[]>([]);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);
  const [kerkimi, setKerkimi] = useState('');
  const [zgjedhur, setZgjedhurVet] = useState<string | null>(null);
  const [rrugaOK, setRrugaOK] = useState<RrugaOK | null>(null);
  const [katiShfaqur, setKatiShfaqur] = useState<string | null>(null);
  const [katiRruges, setKatiRruges] = useState<string | null>(null);
  const setZgjedhur = (id: string | null) => {
    setZgjedhurVet(id);
    setKatiRruges(null);
  };
  const vijat = useMemo(
    () => (rrugaOK && katiShfaqur ? vijatEKatit(rrugaOK, katiShfaqur) : []),
    [rrugaOK, katiShfaqur]
  );
  const [paRezultat, setPaRezultat] = useState(false);
  const [vendi, setVendi] = useState<VendiNeSkeme | null>(null);

  const ngarko = useCallback(async () => {
    try {
      const [d, l] = await Promise.all([merrDhomat(), merrLokacionet()]);
      setDhomat(d);
      setVendet(l);
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  // Kodi i dhomes nga kerkesa zgjidhet me te njejtin rregull si kerkimi (nje dhome e vetme aktive).
  useEffect(() => {
    if (!kodiFillestar || vendet.length === 0) return;
    const d = gjejDhomen(vendet, kodiFillestar);
    if (d) setZgjedhurVet((x) => x ?? d.id);
  }, [vendet, kodiFillestar]);

  const dhoma = useMemo(() => vendet.find((l) => l.id === zgjedhur && l.lloji === 'DHOMA') ?? null, [vendet, zgjedhur]);
  const kati = useMemo(() => (dhoma ? katiIDhomes(vendet, dhoma) : null), [vendet, dhoma]);
  const rruga = useMemo(() => (dhoma ? hapatEUdhezimit(rrugaNgaLista(vendet, dhoma)) : []), [vendet, dhoma]);
  const statusi = dhomat.find((d) => d.id === zgjedhur)?.statusi ?? null;

  // Vendi ne skeme lexohet nga pozicionet e ruajtura te katit te dhomes.
  useEffect(() => {
    if (!zgjedhur || !kati) {
      setVendi(null);
      return;
    }
    let aktiv = true;
    merrSkemen(kati)
      .then((sk) => aktiv && setVendi(vendiNeSkeme(sk, zgjedhur)))
      .catch(() => aktiv && setVendi(null));
    return () => {
      aktiv = false;
    };
  }, [zgjedhur, kati]);

  const kerko = () => {
    const gjetur = gjejDhomen(vendet, kerkimi);
    setZgjedhur(gjetur?.id ?? null);
    setPaRezultat(kerkimi.trim() !== '' && !gjetur);
  };

  return (
    <SafeAreaView edges={['left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m29_map_title')} onKthehu={onKthehu} />
      <ScrollView
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={rifreskim}
            onRefresh={async () => {
              setRifreskim(true);
              await ngarko();
              setRifreskim(false);
            }}
          />
        }
      >
        {gabim ? <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} /> : null}

        {/* Kerkimi i dhomes */}
        <View style={s.card}>
          <Text style={s.title}>{t('m29_map_find')}</Text>
          <View style={[s.row, { gap: 8 }]}>
            <TextInput
              value={kerkimi}
              onChangeText={setKerkimi}
              onSubmitEditing={kerko}
              placeholder={t('m29_map_find_ph')}
              placeholderTextColor={c.textFaint}
              accessibilityLabel={t('m29_map_find')}
              returnKeyType="search"
              autoCapitalize="none"
              style={[s.body, s.flex, { borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, color: c.text }]}
            />
            <Pressable
              onPress={kerko}
              accessibilityRole="button"
              accessibilityLabel={t('m29_map_find')}
              style={({ pressed }) => [{ minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }, pressed && { opacity: 0.8 }]}
            >
              <Ikona emri="kerko" ngjyra="#fff" madhesia={18} />
            </Pressable>
          </View>
          {paRezultat ? <Text style={s.muted}>{t('m29_map_not_found')}</Text> : null}
          <Text style={s.faint}>{t('m29_map_tap_hint')}</Text>
        </View>

        {/* Skema e katit (DEMO kur pozicionet nuk jane reale) */}
        <SkemaEKatit dhomat={dhomat} onZgjidh={(id) => { setZgjedhur(id); setPaRezultat(false); }} zgjedhur={zgjedhur}
          katiIKerkuar={katiRruges ?? kati}
          vijat={vijat}
          onKati={setKatiShfaqur}
        />

        {/* Rruga deri te dhoma */}
        {dhoma ? (
          <View style={s.card}>
            <View style={s.row}>
              <Ikona emri="harta" ngjyra={c.accent} madhesia={18} />
              <Text style={[s.title, s.flex]}>{t('m29_map_route', { dhoma: dhoma.emri })}</Text>
            </View>
            {statusi ? (
              <Text style={s.muted}>
                {t('m29_map_status')}: {t(PAMJA_E_STATUSIT[statusi].celesi)}
              </Text>
            ) : null}
            {rruga.map((h, i) => (
              <View key={h.id} style={[s.row, { alignItems: 'flex-start', gap: 10 }]}>
                <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>{i + 1}</Text>
                </View>
                <View style={[s.flex, { gap: 2 }]}>
                  <Text style={s.body}>
                    {NIVELI[h.lloji] ? `${t(NIVELI[h.lloji]!)}: ` : ''}
                    <Text style={{ fontWeight: '700' }}>{h.emri}</Text>
                  </Text>
                  <Text style={s.faint}>{h.udhezimet ?? t('m29_map_no_directions')}</Text>
                </View>
              </View>
            ))}
            {vendi ? (
              <Text style={s.body}>
                {t(vendi.ana === 'SIPER' ? 'm29_map_side_top' : 'm29_map_side_bottom', { radha: vendi.radha, gjithsej: vendi.gjithsej })}
                {vendi.demo ? ` (${t('m18_plan_demo')})` : ''}
              </Text>
            ) : (
              <Text style={s.faint}>{t('m29_map_no_position')}</Text>
            )}
            <Text style={s.faint}>{rrugaPaShkalle(rruga) ? `♿ ${t('m13_step_free')}` : t('m29_map_stairs_unknown')}</Text>
          </View>
        ) : null}

        {dhoma ? <RrugaNeHarte deri={dhoma} vendet={vendet} onRruga={setRrugaOK} onShfaqKatin={setKatiRruges} /> : null}
        {/* M31: GPS vetem jashte, deri te hyrja. */}
        <UdhezimiGps />

        <View style={[s.card, { backgroundColor: c.warningSoft, borderColor: c.warningSoft }]}>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <Ikona emri="info" ngjyra={c.warning} madhesia={16} />
            <Text style={[s.body, s.flex]}>{t('m29_map_note')}</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
