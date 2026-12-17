import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useTema, type Ngjyrat } from '@/tema/tema';

/**
 * Seksionet poshte listes ne kryefaqe: pasqyra e numrave, aktiviteti i
 * fundit dhe hapat "si funksionon". Te gjitha llogariten nga te dhenat reale.
 */

function useS() {
  const { c } = useTema();
  return { c, s: useMemo(() => krijoS(c), [c]) };
}

export function Seksion({ titulli, ikona, children }: { titulli: string; ikona: EmriIkones; children: ReactNode }) {
  const { s, c } = useS();
  return (
    <Animated.View entering={FadeInDown.duration(280)} style={s.card}>
      <View style={s.head}>
        <View style={s.headIcon}>
          <Ikona emri={ikona} ngjyra={c.primary} madhesia={15} />
        </View>
        <Text style={s.title}>{titulli}</Text>
      </View>
      {children}
    </Animated.View>
  );
}

export function RreshtiIPasqyres({
  ikona,
  label,
  vlera,
  ngjyra,
}: {
  ikona: EmriIkones;
  label: string;
  vlera: string;
  ngjyra: string;
}) {
  const { s } = useS();
  return (
    <View style={s.row}>
      <View style={[s.rowIcon, { backgroundColor: `${ngjyra}1F` }]}>
        <Ikona emri={ikona} ngjyra={ngjyra} madhesia={15} />
      </View>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, { color: ngjyra }]}>{vlera}</Text>
    </View>
  );
}

/** Shirit progresi, p.sh. sa perqind e eskalimeve kane marre pergjigje. */
export function Progresi({ label, vlera }: { label: string; vlera: number }) {
  const { s, c } = useS();
  const p = Math.max(0, Math.min(1, vlera));
  return (
    <View style={s.progress}>
      <View style={s.progressTop}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={[s.rowValue, { color: c.success }]}>{Math.round(p * 100)}%</Text>
      </View>
      <View style={s.track}>
        <View style={[s.fill, { width: `${p * 100}%`, backgroundColor: c.success }]} />
      </View>
    </View>
  );
}

export function Aktiviteti({
  elementet,
  bosh,
  onHap,
}: {
  elementet: { id: string; titulli: string; nentitulli: string; koha: string; ngjyra: string }[];
  bosh: string;
  onHap?: (id: string) => void;
}) {
  const { s } = useS();
  if (elementet.length === 0) return <Text style={s.muted}>{bosh}</Text>;
  return (
    <View>
      {elementet.map((e, i) => (
        <Pressable
          key={e.id}
          style={({ pressed }) => [s.tlRow, pressed && { opacity: 0.7 }]}
          disabled={!onHap}
          onPress={() => onHap?.(e.id)}
        >
          <View style={s.tlCol}>
            <View style={[s.tlDot, { backgroundColor: e.ngjyra }]} />
            {i < elementet.length - 1 ? <View style={s.tlLine} /> : null}
          </View>
          <View style={s.tlBody}>
            <View style={s.tlTop}>
              <Text style={s.tlTitle} numberOfLines={1}>
                {e.titulli}
              </Text>
              <Text style={s.tlTime}>{e.koha}</Text>
            </View>
            <Text style={s.muted} numberOfLines={1}>
              {e.nentitulli}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function Hapat({ hapat }: { hapat: string[] }) {
  const { s } = useS();
  return (
    <View style={{ gap: 10 }}>
      {hapat.map((h, i) => (
        <View key={h} style={s.step}>
          <View style={s.stepNum}>
            <Text style={s.stepNumText}>{i + 1}</Text>
          </View>
          <Text style={s.stepText}>{h}</Text>
        </View>
      ))}
    </View>
  );
}

export type HapiMeDetaje = {
  ikona: EmriIkones;
  titulli: string;
  pershkrimi: string;
  /** Etikete e vogel, p.sh. "Sipas nevojes". */
  etiketa?: string;
  ngjyra?: 'primary' | 'warning' | 'danger' | 'success' | 'info';
};

/**
 * "Si funksionon" si rrjedhe: ikona, titulli dhe pershkrimi i cdo hapi, te lidhura me vije.
 * Shenimi ne fund (opsional) per kufijte e aplikacionit.
 */
export function HapatMeDetaje({ hapat, shenimi }: { hapat: HapiMeDetaje[]; shenimi?: string }) {
  const { s, c } = useS();
  const ngjyrat = {
    primary: [c.primary, c.accentSoft],
    warning: [c.warning, c.warningSoft],
    danger: [c.danger, c.dangerSoft],
    success: [c.success, c.successSoft],
    info: [c.info, c.infoSoft],
  } as const;
  return (
    <View>
      {hapat.map((h, i) => {
        const [fg, bg] = ngjyrat[h.ngjyra ?? 'primary'];
        const iFundit = i === hapat.length - 1;
        return (
          <View key={h.titulli} style={s.flowRow} accessible accessibilityLabel={`${i + 1}. ${h.titulli}. ${h.pershkrimi}`}>
            <View style={s.flowRail}>
              <View style={[s.flowIcon, { backgroundColor: bg, borderColor: fg }]}>
                <Ikona emri={h.ikona} ngjyra={fg} madhesia={16} />
              </View>
              {iFundit ? null : <View style={s.flowLine} />}
            </View>
            <View style={[s.flowBody, iFundit && { paddingBottom: 0 }]}>
              <View style={s.flowHead}>
                <Text style={s.flowNum}>{i + 1}</Text>
                <Text style={s.flowTitle}>{h.titulli}</Text>
                {h.etiketa ? (
                  <View style={[s.flowTag, { backgroundColor: bg }]}>
                    <Text style={[s.flowTagText, { color: fg }]}>{h.etiketa}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={s.flowText}>{h.pershkrimi}</Text>
            </View>
          </View>
        );
      })}
      {shenimi ? (
        <View style={s.flowNote}>
          <Ikona emri="info" ngjyra={c.textMuted} madhesia={14} />
          <Text style={s.flowNoteText}>{shenimi}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Karte e madhe qe hap nje faqe tjeter (p.sh. "Orari im"). */
export function KartaEVeprimit({
  ikona,
  titulli,
  nentitulli,
  numri,
  onPress,
}: {
  ikona: EmriIkones;
  titulli: string;
  nentitulli: string;
  numri?: number;
  onPress: () => void;
}) {
  const { s, c } = useS();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulli}
      onPress={onPress}
      style={({ pressed }) => [s.action, pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }]}
    >
      <View style={[s.actionIcon, { backgroundColor: c.primary }]}>
        <Ikona emri={ikona} ngjyra={c.primaryText} madhesia={20} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.actionTitle}>{titulli}</Text>
        <Text style={s.muted} numberOfLines={1}>
          {nentitulli}
        </Text>
      </View>
      {numri ? (
        <View style={[s.badge, { backgroundColor: c.danger }]}>
          <Text style={s.badgeText}>{numri}</Text>
        </View>
      ) : null}
      <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={18} />
    </Pressable>
  );
}

/** Inicialet e emrit, pa "Dr.": "Dr. Besnik Krasniqi" -> "BK". */
export function inicialetE(emri: string, rezerve: string): string {
  const fjalet = emri.replace(/^Dr\.\s*/i, '').split(/\s+/).filter(Boolean);
  const r = fjalet.length > 1 ? fjalet[0][0] + fjalet[1][0] : (fjalet[0] ?? '').slice(0, 2);
  return r.toUpperCase() || rezerve;
}

/** Kohezgjatja ne minuta, ore ose dite. */
export function kohezgjatja(ms: number, njesite: { min: string; ore: string; dite: string }): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${Math.max(min, 1)} ${njesite.min}`;
  const ore = Math.round(min / 60);
  if (ore < 48) return `${ore} ${njesite.ore}`;
  return `${Math.round(ore / 24)} ${njesite.dite}`;
}

const krijoS = (c: Ngjyrat) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      marginTop: 12,
      shadowColor: c.shadow,
      shadowOpacity: 0.05,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    headIcon: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: c.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: { fontSize: 15, fontWeight: '700', color: c.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
    rowIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    rowLabel: { flex: 1, fontSize: 14, color: c.textMuted },
    rowValue: { fontSize: 15, fontWeight: '700' },
    progress: { marginTop: 8 },
    progressTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
    track: { height: 8, borderRadius: 4, backgroundColor: c.borderSoft, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4 },
    muted: { fontSize: 13, color: c.textMuted },
    tlRow: { flexDirection: 'row', gap: 10 },
    tlCol: { alignItems: 'center', width: 12 },
    tlDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
    tlLine: { flex: 1, width: 2, backgroundColor: c.borderSoft, marginVertical: 3 },
    tlBody: { flex: 1, paddingBottom: 12 },
    tlTop: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    tlTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: c.text },
    tlTime: { fontSize: 12, color: c.textFaint },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginHorizontal: 16,
      marginTop: 12,
      padding: 14,
      borderRadius: 18,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.borderSoft,
      shadowColor: c.shadow,
      shadowOpacity: 0.06,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 3 },
      elevation: 2,
    },
    actionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    actionTitle: { fontSize: 15.5, fontWeight: '700', color: c.text, marginBottom: 2 },
    badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
    badgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    stepNum: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNumText: { color: c.primaryText, fontSize: 12, fontWeight: '700' },
    stepText: { flex: 1, fontSize: 13.5, color: c.text, lineHeight: 19 },
    flowRow: { flexDirection: 'row', gap: 12 },
    flowRail: { alignItems: 'center', width: 34 },
    flowIcon: { width: 34, height: 34, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    flowLine: { flex: 1, width: 2, minHeight: 14, marginVertical: 4, borderRadius: 1, backgroundColor: c.borderSoft },
    flowBody: { flex: 1, paddingBottom: 16, gap: 3 },
    flowHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, minHeight: 34 },
    flowNum: { fontSize: 12, fontWeight: '800', color: c.textFaint },
    flowTitle: { fontSize: 15, fontWeight: '700', color: c.text },
    flowTag: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
    flowTagText: { fontSize: 11, fontWeight: '700' },
    flowText: { fontSize: 13.5, color: c.textMuted, lineHeight: 19 },
    flowNote: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-start',
      marginTop: 14,
      padding: 10,
      borderRadius: 12,
      backgroundColor: c.surfaceAlt,
    },
    flowNoteText: { flex: 1, fontSize: 12.5, color: c.textMuted, lineHeight: 18 },
  });
