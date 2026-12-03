import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { useTema, type Ngjyrat } from '@/tema/tema';

import type { Historia } from './api';
import { oraEData, useEtiketat } from './etiketat';

// Stilet e perbashketa ndryshojne me temen (light / dark).
function useS() {
  const { c } = useTema();
  return { c, s: useMemo(() => krijoS(c), [c]) };
}

/** Stilet e perbashketa per ekranet e modulit (sipas temes aktive). */
export function useStilet() {
  const { c } = useTema();
  return useMemo(() => krijoStilet(c), [c]);
}

// ---------------------------------------------------------------
// Koka: shiriti lart (logo, gjuha, tema, dil) + pershendetja
// ---------------------------------------------------------------

export function Hero({
  nentitulli,
  titulli,
  inicialet,
  onDil,
}: {
  nentitulli: string;
  titulli: string;
  inicialet: string;
  onDil: () => void;
}) {
  const { s } = useS();
  const { t } = useGjuha();
  return (
    <SafeAreaView edges={['top']} style={s.hero}>
      <View style={s.topBar}>
        <View style={s.brand}>
          <Logo size={30} />
          <Text style={s.brandText}>HospitalFlow</Text>
        </View>
        <View style={s.actions}>
          <ZgjedhesiGjuhes />
          <ButoniTemes />
          <Pressable
            style={({ pressed }) => [s.ghost, pressed && s.pressed]}
            onPress={onDil}
          >
            <Text style={s.ghostText}>{t('logout')}</Text>
          </Pressable>
        </View>
      </View>
      <View style={s.greetRow}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>{inicialet}</Text>
        </View>
        <View style={s.flex}>
          <Text style={s.heroSmall}>{nentitulli}</Text>
          <Text style={s.heroTitle} numberOfLines={2}>
            {titulli}
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

export function Statistikat({
  te,
}: {
  te: { vlera: number | string; label: string; ngjyra: string }[];
}) {
  const { s, c } = useS();
  return (
    <View style={s.stats}>
      {te.map((t) => (
        <View key={t.label} style={s.stat}>
          <Text style={s.statLabel} numberOfLines={1}>
            {t.label}
          </Text>
          <Text style={[s.statNumber, { color: t.ngjyra === c.accent ? c.text : t.ngjyra }]}>
            {t.vlera}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------
// Skedat (segment)
// ---------------------------------------------------------------

export function Skedat<T extends string>({
  vlera,
  opsionet,
  onNdrysho,
}: {
  vlera: T;
  opsionet: { value: T; label: string }[];
  onNdrysho: (v: T) => void;
}) {
  const { s } = useS();
  return (
    <View style={s.segmentWrap}>
      <View style={s.segment}>
        {opsionet.map((o) => {
          const aktiv = o.value === vlera;
          return (
            <Pressable
              key={o.value}
              style={[s.segmentItem, aktiv && s.segmentActive]}
              onPress={() => onNdrysho(o.value)}
            >
              <Text style={[s.segmentText, aktiv && s.segmentActiveText]} numberOfLines={1}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------
// Kartela, etiketa, butona
// ---------------------------------------------------------------

export function Etiketa({ label, fg, bg }: { label: string; fg: string; bg: string }) {
  const { s } = useS();
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <View style={[s.badgeDot, { backgroundColor: fg }]} />
      <Text style={[s.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function Kartela({
  ikona,
  fg,
  bg,
  titulli,
  nentitulli,
  koha,
  urgjente,
  etiketat,
  onPress,
}: {
  ikona: EmriIkones;
  fg: string;
  bg: string;
  titulli: string;
  nentitulli: string;
  koha: string;
  urgjente?: boolean;
  etiketat?: ReactNode;
  onPress?: () => void;
}) {
  const { s, c } = useS();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, urgjente && { borderColor: c.dangerBorder }, pressed && s.pressed]}
    >
      <View style={[s.cardStripe, { backgroundColor: fg }]} />
      <View style={[s.cardIcon, { backgroundColor: bg }]}>
        <Ikona emri={ikona} ngjyra={fg} madhesia={18} />
      </View>
      <View style={s.flex}>
        <View style={s.cardTop}>
          <Text style={s.cardTitle} numberOfLines={1}>
            {titulli}
          </Text>
          <Text style={s.time}>{koha}</Text>
        </View>
        <Text style={s.cardSub} numberOfLines={2}>
          {nentitulli}
        </Text>
        {etiketat ? <View style={s.badges}>{etiketat}</View> : null}
      </View>
      <Text style={s.chevron}>›</Text>
    </Pressable>
  );
}

export function Butoni({
  titulli,
  onPress,
  lloji = 'kryesor',
  duke = false,
}: {
  titulli: string;
  onPress: () => void;
  lloji?: 'kryesor' | 'dytesor' | 'rrezik';
  duke?: boolean;
}) {
  const { s, c } = useS();
  const stili = lloji === 'kryesor' ? s.btnPrimary : lloji === 'rrezik' ? s.btnDanger : s.btnSecondary;
  const teksti =
    lloji === 'kryesor' ? s.btnPrimaryText : lloji === 'rrezik' ? s.btnDangerText : s.btnSecondaryText;

  return (
    <Pressable
      style={({ pressed }) => [s.btn, stili, (pressed || duke) && s.pressed]}
      onPress={onPress}
      disabled={duke}
    >
      {duke ? (
        <ActivityIndicator color={lloji === 'kryesor' ? c.primaryText : c.accent} />
      ) : (
        <Text style={[s.btnText, teksti]}>{titulli}</Text>
      )}
    </Pressable>
  );
}

export function ButoniPoshte({ titulli, onPress }: { titulli: string; onPress: () => void }) {
  const { s } = useS();
  return (
    <SafeAreaView edges={['bottom']} style={s.fabWrap}>
      <Pressable style={({ pressed }) => [s.fab, pressed && s.pressed]} onPress={onPress}>
        <Text style={s.fabText}>{titulli}</Text>
      </Pressable>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------
// Gjendjet: Loading, Error, Empty
// ---------------------------------------------------------------

export function DukeNgarkuar({ teksti }: { teksti?: string }) {
  const { s, c } = useS();
  const { t } = useGjuha();
  return (
    <View style={s.center}>
      <ActivityIndicator size="large" color={c.accent} />
      <Text style={s.message}>{teksti ?? t('loading')}</Text>
    </View>
  );
}

export function Gabim({ mesazhi, onProvo }: { mesazhi: string; onProvo: () => void }) {
  const { s, c } = useS();
  const { t } = useGjuha();
  return (
    <View style={s.center}>
      <View style={[s.stateIcon, { backgroundColor: c.dangerSoft }]}>
        <Text style={[s.stateIconText, { color: c.danger }]}>!</Text>
      </View>
      <Text style={s.stateTitle}>{t('m5_something_wrong')}</Text>
      <Text style={s.message}>{mesazhi}</Text>
      <View style={s.retryWrap}>
        <Butoni titulli={t('m5_retry_btn')} onPress={onProvo} />
      </View>
    </View>
  );
}

export function Bosh({ titulli, teksti }: { titulli: string; teksti: string }) {
  const { s } = useS();
  return (
    <View style={s.emptyBox}>
      <Text style={s.stateTitle}>{titulli}</Text>
      <Text style={s.message}>{teksti}</Text>
    </View>
  );
}

// ---------------------------------------------------------------
// Ekrani i detajeve: koka me shigjete, seksionet, historia
// ---------------------------------------------------------------

export function KokaEDetajit({ titulli, onKthehu }: { titulli: string; onKthehu: () => void }) {
  const { s, c } = useS();
  return (
    <View style={s.topBarDetail}>
      <Pressable
        style={({ pressed }) => [s.backButton, pressed && s.pressed]}
        onPress={onKthehu}
        hitSlop={8}
      >
        <Ikona emri="prapa" ngjyra={c.text} madhesia={18} />
      </Pressable>
      <Text style={s.topTitle} numberOfLines={1}>
        {titulli}
      </Text>
      <ButoniTemes />
    </View>
  );
}

export function Seksioni({ titulli, children }: { titulli: string; children: ReactNode }) {
  const { s } = useS();
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{titulli}</Text>
      <View style={s.sectionBody}>{children}</View>
    </View>
  );
}

export function Rreshti({ label, vlera }: { label: string; vlera: string }) {
  const { s } = useS();
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{vlera}</Text>
    </View>
  );
}

export function Historiku({
  historia,
  emrat,
}: {
  historia: Historia[];
  emrat: Record<string, string>;
}) {
  const { s } = useS();
  const { t } = useGjuha();
  const { emriIStatusit } = useEtiketat();
  if (historia.length === 0) {
    return <Text style={s.muted}>{t('m5_no_history')}</Text>;
  }

  return (
    <View>
      {historia.map((h, i) => (
        <View key={h.id} style={s.timelineRow}>
          <View style={s.timelineDotCol}>
            <View style={s.timelineDot} />
            {i < historia.length - 1 ? <View style={s.timelineLine} /> : null}
          </View>
          <View style={s.flex}>
            <Text style={s.timelineTitle}>{h.shenim ?? emriIStatusit(h.statusi_ri)}</Text>
            <Text style={s.timelineMeta}>
              {oraEData(h.ndodhur_me)}
              {emrat[h.aktori_id] ? ` · ${emrat[h.aktori_id]}` : ''}
              {h.statusi_vjeter && h.statusi_vjeter !== h.statusi_ri
                ? ` · ${emriIStatusit(h.statusi_vjeter)} → ${emriIStatusit(h.statusi_ri)}`
                : ''}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export function Zgjedhjet<T extends string>({
  vlera,
  opsionet,
  onNdrysho,
}: {
  vlera: T | null;
  opsionet: readonly { value: T; label: string }[];
  onNdrysho: (v: T) => void;
}) {
  const { s } = useS();
  return (
    <View style={s.chips}>
      {opsionet.map((o) => {
        const aktiv = o.value === vlera;
        return (
          <Pressable
            key={o.value}
            style={[s.chip, aktiv && s.chipActive]}
            onPress={() => onNdrysho(o.value)}
          >
            <Text style={[s.chipText, aktiv && s.chipTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------
// Njoftimet dhe konfirmimet
// ---------------------------------------------------------------

/** Mesazh i shkurte. Ne web Alert i React Native nuk shfaqet. */
export function njofto(titulli: string, mesazhi = '') {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(mesazhi ? `${titulli}

${mesazhi}` : titulli);
  } else {
    Alert.alert(titulli, mesazhi);
  }
}

type Pyetja = { titulli: string; teksti: string; po: string; jo: string };

/**
 * Dritare konfirmimi brenda aplikacionit (punon njesoj ne telefon dhe ne web).
 * `pyet(...)` kthen true nese perdoruesi konfirmon. `dritarja` vendoset ne ekran.
 */
export function useKonfirmim() {
  const { s } = useS();
  const [pyetja, setPyetja] = useState<Pyetja | null>(null);
  const zgjidh = useRef<((po: boolean) => void) | null>(null);

  const pyet = useCallback(
    (p: Pyetja) =>
      new Promise<boolean>((resolve) => {
        zgjidh.current = resolve;
        setPyetja(p);
      }),
    []
  );

  const mbyll = (po: boolean) => {
    zgjidh.current?.(po);
    zgjidh.current = null;
    setPyetja(null);
  };

  const dritarja = (
    <Modal visible={pyetja !== null} transparent animationType="fade" onRequestClose={() => mbyll(false)}>
      <View style={s.modalBg}>
        <View style={s.modalCard}>
          <Text style={s.modalTitle}>{pyetja?.titulli}</Text>
          <Text style={s.modalText}>{pyetja?.teksti}</Text>
          <View style={s.modalActions}>
            <View style={s.flex}>
              <Butoni titulli={pyetja?.jo ?? ''} lloji="dytesor" onPress={() => mbyll(false)} />
            </View>
            <View style={s.flex}>
              <Butoni titulli={pyetja?.po ?? ''} onPress={() => mbyll(true)} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );

  return { pyet, dritarja };
}

// ---------------------------------------------------------------
// Stilet
// ---------------------------------------------------------------

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    list: { padding: 16, paddingBottom: 110 },
    scroll: { padding: 16, paddingBottom: 40 },
    label: { fontSize: 13, fontWeight: '600', color: c.textMuted, marginBottom: 8, marginTop: 10 },
    input: {
      backgroundColor: c.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      padding: 13,
      fontSize: 16,
      color: c.text,
    },
    textArea: { minHeight: 90, textAlignVertical: 'top' },
    muted: { color: c.textMuted, fontSize: 14, lineHeight: 20 },
    body: { color: c.text, fontSize: 15, lineHeight: 22 },
    gap: { height: 10 },
  });

const krijoS = (c: Ngjyrat) =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { opacity: 0.85 },

    // Koka
    hero: {
      backgroundColor: c.background,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 4,
    },
    topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    brandText: { color: c.text, fontSize: 15, fontWeight: '700' },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    ghost: {
      height: 34,
      justifyContent: 'center',
      paddingHorizontal: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    ghostText: { color: c.text, fontSize: 13, fontWeight: '600' },
    greetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { color: c.accent, fontWeight: '700', fontSize: 15 },
    heroSmall: { color: c.textFaint, fontSize: 13 },
    heroTitle: { color: c.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },

    // Numrat
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, marginBottom: 6 },
    stat: {
      flexGrow: 1,
      flexBasis: 140,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    statLabel: { color: c.textFaint, fontSize: 12, fontWeight: '500' },
    statNumber: { fontSize: 24, fontWeight: '700', marginTop: 2, letterSpacing: -0.5 },

    // Skedat
    segmentWrap: { paddingHorizontal: 16, marginTop: 10 },
    segment: {
      flexDirection: 'row',
      backgroundColor: c.surfaceAlt,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      padding: 3,
      gap: 3,
    },
    segmentItem: { flex: 1, paddingVertical: 8, borderRadius: 7, alignItems: 'center' },
    segmentActive: {
      backgroundColor: c.surface,
      shadowColor: c.shadow,
      shadowOpacity: 0.08,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    segmentText: { fontSize: 13, fontWeight: '600', color: c.textMuted },
    segmentActiveText: { color: c.text },

    // Kartela
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: c.surface,
      padding: 14,
      paddingLeft: 18,
      borderRadius: 12,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: c.border,
      overflow: 'hidden',
    },
    cardStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
    cardIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    cardIconText: { fontSize: 17, fontWeight: '800' },
    cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
    cardTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: c.text },
    cardSub: { fontSize: 14, color: c.textMuted, marginTop: 2, lineHeight: 20 },
    chevron: { color: c.textFaint, fontSize: 22, fontWeight: '400' },
    time: { fontSize: 12, color: c.textFaint, fontWeight: '500' },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 3,
      paddingHorizontal: 9,
      borderRadius: 999,
    },
    badgeDot: { width: 6, height: 6, borderRadius: 3 },
    badgeText: { fontSize: 12, fontWeight: '600' },

    // Butonat
    btn: { paddingVertical: 14, borderRadius: 10, alignItems: 'center' },
    btnPrimary: { backgroundColor: c.primary },
    btnSecondary: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    btnDanger: { backgroundColor: c.dangerSoft, borderWidth: 1, borderColor: c.dangerBorder },
    btnText: { fontSize: 15, fontWeight: '700' },
    btnPrimaryText: { color: c.primaryText },
    btnSecondaryText: { color: c.text },
    btnDangerText: { color: c.danger },
    fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 14 },
    fab: {
      backgroundColor: c.primary,
      paddingVertical: 15,
      borderRadius: 12,
      alignItems: 'center',
      shadowColor: c.shadow,
      shadowOpacity: 0.2,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 5,
    },
    fabText: { color: c.primaryText, fontWeight: '700', fontSize: 15 },

    // Gjendjet
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    emptyBox: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24 },
    stateIcon: {
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    stateIconText: { fontSize: 24, fontWeight: '800' },
    stateTitle: { fontSize: 16, fontWeight: '700', color: c.text },
    message: { fontSize: 14, color: c.textMuted, marginTop: 6, textAlign: 'center', lineHeight: 20 },
    retryWrap: { marginTop: 18, minWidth: 180 },

    // Detajet
    topBarDetail: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 6,
    },
    backButton: {
      width: 38,
      height: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backText: { fontSize: 18, color: c.text, fontWeight: '700' },
    topTitle: { flex: 1, fontSize: 19, fontWeight: '700', color: c.text },
    section: { marginBottom: 14 },
    sectionTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: c.textFaint,
      marginBottom: 6,
      marginLeft: 2,
      letterSpacing: 0.4,
    },
    sectionBody: {
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      padding: 14,
    },
    row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, gap: 12 },
    rowLabel: { color: c.textMuted, fontSize: 14 },
    rowValue: { color: c.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
    muted: { color: c.textMuted, fontSize: 14 },
    timelineRow: { flexDirection: 'row', gap: 10 },
    timelineDotCol: { alignItems: 'center', width: 14 },
    timelineDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent, marginTop: 5 },
    timelineLine: { flex: 1, width: 2, backgroundColor: c.border, marginVertical: 2 },
    timelineTitle: { color: c.text, fontSize: 14, fontWeight: '600' },
    timelineMeta: { color: c.textFaint, fontSize: 12, marginBottom: 12, marginTop: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 9,
      paddingHorizontal: 13,
      borderRadius: 999,
    },
    chipActive: { backgroundColor: c.primary, borderColor: c.primary },
    chipText: { color: c.text, fontSize: 14, fontWeight: '600' },
    chipTextActive: { color: c.primaryText },

    // Dritarja e konfirmimit
    modalBg: {
      flex: 1,
      backgroundColor: 'rgba(5, 15, 25, 0.55)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    modalCard: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: c.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      padding: 20,
    },
    modalTitle: { fontSize: 18, fontWeight: '700', color: c.text },
    modalText: { fontSize: 14, color: c.textMuted, marginTop: 8, lineHeight: 20 },
    modalActions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  });
