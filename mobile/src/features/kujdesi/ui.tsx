import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HF, Radius } from '@/constants/theme';

import type { Historia } from './api';
import { emriIStatusit, oraEData } from './etiketat';

// ---------------------------------------------------------------
// Koka navy (si te kryefaqja ekzistuese)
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
  return (
    <View style={s.hero}>
      <SafeAreaView edges={['top']}>
        <View style={s.heroRow}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>{inicialet}</Text>
          </View>
          <View style={s.flex}>
            <Text style={s.heroSmall}>{nentitulli}</Text>
            <Text style={s.heroTitle} numberOfLines={1}>
              {titulli}
            </Text>
          </View>
          <Pressable
            style={({ pressed }) => [s.logoutButton, pressed && s.pressed]}
            onPress={onDil}
          >
            <Text style={s.logoutText}>Dil</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

export function Statistikat({
  te,
}: {
  te: { vlera: number | string; label: string; ngjyra: string }[];
}) {
  return (
    <View style={s.stats}>
      {te.map((t, i) => (
        <View key={t.label} style={[s.stat, i > 0 && s.statBorder]}>
          <Text style={[s.statNumber, { color: t.ngjyra }]}>{t.vlera}</Text>
          <Text style={s.statLabel} numberOfLines={1}>
            {t.label}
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
  return (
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
  );
}

// ---------------------------------------------------------------
// Kartela, etiketa, butona
// ---------------------------------------------------------------

export function Etiketa({ label, fg, bg }: { label: string; fg: string; bg: string }) {
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function Kartela({
  simboli,
  fg,
  bg,
  titulli,
  nentitulli,
  koha,
  urgjente,
  etiketat,
  onPress,
}: {
  simboli: string;
  fg: string;
  bg: string;
  titulli: string;
  nentitulli: string;
  koha: string;
  urgjente?: boolean;
  etiketat?: ReactNode;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, urgjente && s.cardUrgent, pressed && s.pressed]}
    >
      <View style={[s.cardIcon, { backgroundColor: bg }]}>
        <Text style={[s.cardIconText, { color: fg }]}>{simboli}</Text>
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
  const stili =
    lloji === 'kryesor' ? s.btnPrimary : lloji === 'rrezik' ? s.btnDanger : s.btnSecondary;
  const teksti =
    lloji === 'kryesor'
      ? s.btnPrimaryText
      : lloji === 'rrezik'
        ? s.btnDangerText
        : s.btnSecondaryText;

  return (
    <Pressable
      style={({ pressed }) => [s.btn, stili, (pressed || duke) && s.pressed]}
      onPress={onPress}
      disabled={duke}
    >
      {duke ? (
        <ActivityIndicator color={lloji === 'kryesor' ? HF.onAccent : HF.accent} />
      ) : (
        <Text style={[s.btnText, teksti]}>{titulli}</Text>
      )}
    </Pressable>
  );
}

export function ButoniPoshte({ titulli, onPress }: { titulli: string; onPress: () => void }) {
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

export function DukeNgarkuar({ teksti = 'Duke marrë të dhënat...' }: { teksti?: string }) {
  return (
    <View style={s.center}>
      <ActivityIndicator size="large" color={HF.accent} />
      <Text style={s.message}>{teksti}</Text>
    </View>
  );
}

export function Gabim({ mesazhi, onProvo }: { mesazhi: string; onProvo: () => void }) {
  return (
    <View style={s.center}>
      <View style={[s.stateIcon, { backgroundColor: HF.dangerSoft }]}>
        <Text style={[s.stateIconText, { color: HF.danger }]}>!</Text>
      </View>
      <Text style={s.stateTitle}>Diçka nuk shkoi mirë</Text>
      <Text style={s.message}>{mesazhi}</Text>
      <View style={s.retryWrap}>
        <Butoni titulli="Provo përsëri" onPress={onProvo} />
      </View>
    </View>
  );
}

export function Bosh({ titulli, teksti }: { titulli: string; teksti: string }) {
  return (
    <View style={s.emptyBox}>
      <View style={[s.stateIcon, { backgroundColor: HF.accentSoft }]}>
        <Text style={[s.stateIconText, { color: HF.accent }]}>✓</Text>
      </View>
      <Text style={s.stateTitle}>{titulli}</Text>
      <Text style={s.message}>{teksti}</Text>
    </View>
  );
}

// ---------------------------------------------------------------
// Ekrani i detajeve: koka me shigjete, seksionet, historia
// ---------------------------------------------------------------

export function KokaEDetajit({ titulli, onKthehu }: { titulli: string; onKthehu: () => void }) {
  return (
    <View style={s.topBar}>
      <Pressable
        style={({ pressed }) => [s.backButton, pressed && s.pressed]}
        onPress={onKthehu}
        hitSlop={8}
      >
        <Text style={s.backText}>←</Text>
      </Pressable>
      <Text style={s.topTitle} numberOfLines={1}>
        {titulli}
      </Text>
    </View>
  );
}

export function Seksioni({ titulli, children }: { titulli: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{titulli}</Text>
      <View style={s.sectionBody}>{children}</View>
    </View>
  );
}

export function Rreshti({ label, vlera }: { label: string; vlera: string }) {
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
  if (historia.length === 0) {
    return <Text style={s.muted}>Nuk ka histori ende.</Text>;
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
            <Text style={s.timelineTitle}>
              {h.shenim ?? emriIStatusit(h.statusi_ri)}
            </Text>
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

export const stilet = StyleSheet.create({
  container: { flex: 1, backgroundColor: HF.background },
  list: { padding: 16, paddingBottom: 110 },
  scroll: { padding: 16, paddingBottom: 40 },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: HF.textMuted,
    marginBottom: 8,
    marginTop: 10,
  },
  input: {
    backgroundColor: HF.surface,
    borderRadius: Radius.md,
    padding: 14,
    fontSize: 16,
    color: HF.text,
  },
  textArea: { minHeight: 90, textAlignVertical: 'top' },
  muted: { color: HF.textMuted, fontSize: 14, lineHeight: 20 },
  body: { color: HF.text, fontSize: 15, lineHeight: 22 },
  gap: { height: 10 },
});

const s = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  hero: {
    backgroundColor: HF.primary,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 54,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: HF.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: HF.onAccent, fontWeight: '700', fontSize: 15 },
  heroSmall: { color: HF.primaryMuted, fontSize: 13 },
  heroTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '700' },
  logoutButton: {
    backgroundColor: HF.primarySoft,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  logoutText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  stats: {
    flexDirection: 'row',
    backgroundColor: HF.surface,
    marginHorizontal: 16,
    marginTop: -38,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    shadowColor: HF.primary,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statBorder: { borderLeftWidth: 1, borderColor: HF.border },
  statNumber: { fontSize: 22, fontWeight: '700' },
  statLabel: { fontSize: 12, color: HF.textMuted, marginTop: 2 },
  segment: {
    flexDirection: 'row',
    backgroundColor: HF.surface,
    borderRadius: Radius.md,
    padding: 4,
    gap: 4,
    marginHorizontal: 16,
    marginTop: 14,
  },
  segmentItem: { flex: 1, paddingVertical: 10, borderRadius: Radius.sm, alignItems: 'center' },
  segmentActive: { backgroundColor: HF.accentSoft },
  segmentText: { fontSize: 13, fontWeight: '600', color: HF.textMuted },
  segmentActiveText: { color: HF.accent },
  card: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: HF.surface,
    padding: 14,
    borderRadius: Radius.lg,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  cardUrgent: { borderColor: HF.dangerBorder },
  cardIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardIconText: { fontSize: 20, fontWeight: '800' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: HF.text },
  cardSub: { fontSize: 14, color: HF.textMuted, marginTop: 2, lineHeight: 20 },
  time: { fontSize: 12, color: HF.textMuted },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  badge: { paddingVertical: 3, paddingHorizontal: 10, borderRadius: Radius.pill },
  badgeText: { fontSize: 12, fontWeight: '600' },
  btn: { paddingVertical: 15, borderRadius: Radius.lg, alignItems: 'center' },
  btnPrimary: { backgroundColor: HF.accent },
  btnSecondary: { backgroundColor: HF.accentSoft },
  btnDanger: { backgroundColor: HF.dangerSoft },
  btnText: { fontSize: 16, fontWeight: '700' },
  btnPrimaryText: { color: HF.onAccent },
  btnSecondaryText: { color: HF.accent },
  btnDangerText: { color: HF.danger },
  fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 14 },
  fab: {
    backgroundColor: HF.accent,
    paddingVertical: 17,
    borderRadius: Radius.lg,
    alignItems: 'center',
    shadowColor: HF.primary,
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  fabText: { color: HF.onAccent, fontWeight: '700', fontSize: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyBox: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24 },
  stateIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  stateIconText: { fontSize: 26, fontWeight: '800' },
  stateTitle: { fontSize: 17, fontWeight: '700', color: HF.text },
  message: { fontSize: 15, color: HF.textMuted, marginTop: 6, textAlign: 'center', lineHeight: 21 },
  retryWrap: { marginTop: 18, minWidth: 180 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    backgroundColor: HF.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { fontSize: 20, color: HF.text, fontWeight: '700' },
  topTitle: { flex: 1, fontSize: 20, fontWeight: '700', color: HF.text },
  section: { marginBottom: 14 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: HF.textMuted, marginBottom: 6, marginLeft: 4 },
  sectionBody: { backgroundColor: HF.surface, borderRadius: Radius.lg, padding: 14 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, gap: 12 },
  rowLabel: { color: HF.textMuted, fontSize: 14 },
  rowValue: { color: HF.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  muted: { color: HF.textMuted, fontSize: 14 },
  timelineRow: { flexDirection: 'row', gap: 10 },
  timelineDotCol: { alignItems: 'center', width: 14 },
  timelineDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: HF.accent, marginTop: 5 },
  timelineLine: { flex: 1, width: 2, backgroundColor: HF.border, marginVertical: 2 },
  timelineTitle: { color: HF.text, fontSize: 14, fontWeight: '600' },
  timelineMeta: { color: HF.textMuted, fontSize: 12, marginBottom: 12, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: HF.surface, paddingVertical: 10, paddingHorizontal: 14, borderRadius: Radius.pill },
  chipActive: { backgroundColor: HF.primary },
  chipText: { color: HF.text, fontSize: 14, fontWeight: '600' },
  chipTextActive: { color: '#FFFFFF' },
});
