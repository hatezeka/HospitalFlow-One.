import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import { IKONAT } from '@/components/Ikona';
import { Radius } from '@/constants/theme';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema, type Ngjyrat } from '@/tema/tema';

import { merrKerkesat, type Kerkesa, type StatusiKerkeses } from './api';
import { useEtiketat } from './etiketat';
import type { SherbimiIZgjedhur } from './KujdesiApp';
import { DukeNgarkuar, Gabim, Hero, Kartela, useStilet } from './ui';

/** Sherbimet per dhomen ruhen si kerkesa me kategori `sherbime`. */
const SHERBIMET_E_DHOMES: { celesi: CelesiM5; ikona: SymbolViewProps['name'] }[] = [
  { celesi: 'm5_svc_pastrim', ikona: IKONAT.pastrim },
  { celesi: 'm5_svc_carcafe', ikona: IKONAT.carcafe },
  { celesi: 'm5_svc_derdhje', ikona: IKONAT.derdhje },
  { celesi: 'm5_svc_mbeturina', ikona: IKONAT.mbeturina },
];

/** Ndihma nga infermierja (pa koordinimin mjekesor, qe e ben stafi). */
const KATEGORITE_E_PACIENTIT = ['asistence', 'levizje', 'kujdes_personal', 'shqetesim', 'pajisje', 'tjeter'];

/** Hapat qe sheh pacienti: Derguar -> Pranuar -> Perfunduar. */
function hapiAktual(statusi: StatusiKerkeses): number {
  if (statusi === 'PENDING') return 0;
  if (statusi === 'COMPLETED') return 2;
  return 1;
}

/** Pacienti: zgjedh nje sherbim te spitalit dhe ndjek kerkesat e veta. */
export default function PacientiHome({
  userId,
  emri,
  onHap,
  onZgjidhSherbimin,
  onDil,
}: {
  userId: string;
  emri: string;
  onHap: (kerkesaId: string) => void;
  onZgjidhSherbimin: (s: SherbimiIZgjedhur) => void;
  onDil: () => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiKerkeses, emriIKategorise, kategorite, kohaMePare } = useEtiketat();
  const stilet = useStilet();
  const s = useMemo(() => krijoS(c), [c]);
  const [kerkesat, setKerkesat] = useState<Kerkesa[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    setDuke(true);
    setGabim(null);
    try {
      const te = await merrKerkesat();
      setKerkesat(te.filter((k) => k.krijuar_nga === userId));
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const ndihma = kategorite.filter((k) => KATEGORITE_E_PACIENTIT.includes(k.value));
  const hapat = [t('m5_step_sent'), t('m5_step_accepted'), t('m5_step_done')];

  const Pllaka = ({
    ikona,
    titulli,
    onPress,
  }: {
    ikona: SymbolViewProps['name'];
    titulli: string;
    onPress: () => void;
  }) => (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [s.tile, pressed && s.pressed]}
      onPress={onPress}
    >
      <View style={s.tileIcon}>
        <SymbolView name={ikona} size={20} tintColor={c.accent} weight="medium" />
      </View>
      <Text style={s.tileText}>{titulli}</Text>
    </Pressable>
  );

  const koka = (
    <View>
      <Text style={s.h1}>{t('m5_services')}</Text>
      <Text style={s.sub}>{t('m5_services_sub')}</Text>

      <Text style={s.group}>{t('m5_grp_room')}</Text>
      <View style={s.grid}>
        {SHERBIMET_E_DHOMES.map((sh) => (
          <Pllaka
            key={sh.celesi}
            ikona={sh.ikona}
            titulli={t(sh.celesi)}
            onPress={() =>
              onZgjidhSherbimin({ kategoria: 'sherbime', pershkrimi: t(sh.celesi), titulli: t(sh.celesi) })
            }
          />
        ))}
      </View>

      <Text style={s.group}>{t('m5_grp_care')}</Text>
      <View style={s.grid}>
        {ndihma.map((k) => (
          <Pllaka
            key={k.value}
            ikona={k.ikona}
            titulli={k.label}
            onPress={() => onZgjidhSherbimin({ kategoria: k.value, pershkrimi: '', titulli: k.label })}
          />
        ))}
      </View>

      <Text style={[s.h1, { marginTop: 22 }]}>{t('m5_my_requests')}</Text>
    </View>
  );

  return (
    <View style={stilet.container}>
      <Hero
        nentitulli={t('m5_role_patient')}
        titulli={t('m5_welcome', { emri })}
        inicialet={emri.slice(0, 2).toUpperCase() || 'PA'}
        onDil={onDil}
      />

      <FlatList
        data={duke || gabim ? [] : kerkesat}
        keyExtractor={(k) => k.id}
        contentContainerStyle={[stilet.list, { paddingBottom: 32 }]}
        refreshing={false}
        onRefresh={() => void ngarko()}
        ListHeaderComponent={koka}
        ListEmptyComponent={
          duke ? (
            <DukeNgarkuar />
          ) : gabim ? (
            <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
          ) : (
            <Text style={s.empty}>{t('m5_patient_empty')}</Text>
          )
        }
        renderItem={({ item }) => {
          const p = statusiKerkeses(c)[item.statusi];
          const anuluar = item.statusi === 'CANCELLED';
          const hapi = hapiAktual(item.statusi);
          const titulli =
            item.kategoria === 'sherbime' ? item.pershkrimi : emriIKategorise(item.kategoria);
          return (
            <Kartela
              ikona={p.ikona}
              fg={p.fg}
              bg={p.bg}
              titulli={titulli}
              nentitulli={`${t('m5_room_n', { n: item.dhoma })}${item.shtrati ? ` · ${item.shtrati}` : ''}`}
              koha={kohaMePare(item.krijuar_me)}
              onPress={() => onHap(item.id)}
              etiketat={
                anuluar ? (
                  <Text style={[s.stepText, { color: c.textMuted }]}>{p.label}</Text>
                ) : (
                  <View style={s.steps} accessibilityLabel={hapat[hapi]}>
                    {hapat.map((h, i) => {
                      const bere = i <= hapi;
                      return (
                        <View key={h} style={s.step}>
                          <View style={[s.dot, bere && { backgroundColor: c.success, borderColor: c.success }]} />
                          <Text style={[s.stepText, bere && { color: c.text }]}>{h}</Text>
                          {i < hapat.length - 1 ? (
                            <View style={[s.line, i < hapi && { backgroundColor: c.success }]} />
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                )
              }
            />
          );
        }}
      />
    </View>
  );
}

const krijoS = (c: Ngjyrat) =>
  StyleSheet.create({
    h1: { fontSize: 18, fontWeight: '700', color: c.text, marginTop: 4 },
    sub: { fontSize: 13, color: c.textMuted, marginTop: 4, marginBottom: 4 },
    group: {
      fontSize: 12,
      fontWeight: '700',
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: 14,
      marginBottom: 8,
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: {
      flexBasis: '30%',
      flexGrow: 1,
      backgroundColor: c.surface,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: c.border,
      padding: 10,
      gap: 8,
      alignItems: 'flex-start',
    },
    tileIcon: {
      width: 34,
      height: 34,
      borderRadius: 9,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileText: { alignSelf: 'stretch', fontSize: 13, fontWeight: '600', color: c.text },
    pressed: { opacity: 0.85 },
    empty: { color: c.textMuted, fontSize: 14, paddingVertical: 16, textAlign: 'center' },
    steps: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
    step: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    dot: {
      width: 9,
      height: 9,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: c.textFaint,
    },
    stepText: { fontSize: 12, fontWeight: '600', color: c.textFaint },
    line: { width: 14, height: 2, backgroundColor: c.border, marginHorizontal: 4 },
  });
