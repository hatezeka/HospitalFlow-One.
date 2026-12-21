import { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { PREKJA_MIN, TEKSTI, useTema, type Ngjyrat } from '@/tema/tema';

/** Stilet e perbashketa te ekraneve te kartelës, radhes dhe dorezimit. */
export function useStiletEKarteles() {
  const { c } = useTema();
  return { c, s: useMemo(() => krijo(c), [c]) };
}

const krijo = (c: Ngjyrat) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, paddingBottom: 110, gap: 12 },
    flex: { flex: 1 },
    row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    gap: { height: 8 },
    muted: { color: c.textMuted, fontSize: TEKSTI.dytesor, lineHeight: 20 },
    faint: { color: c.textFaint, fontSize: TEKSTI.ndihmes, lineHeight: 18 },
    body: { color: c.text, fontSize: TEKSTI.trup, lineHeight: 21 },
    title: { color: c.text, fontSize: TEKSTI.titull, fontWeight: '700' },
    bigTitle: { color: c.text, fontSize: 19, fontWeight: '800' },
    section: { color: c.text, fontSize: 15, fontWeight: '800', marginTop: 6 },
    card: {
      backgroundColor: c.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      gap: 8,
    },
    cardDone: { opacity: 0.6 },
    cardUrgent: { borderColor: c.danger },
    icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft },
    label: { fontSize: TEKSTI.ndihmes, fontWeight: '600', color: c.textMuted, marginBottom: 4, marginTop: 6 },
    input: {
      backgroundColor: c.background,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.borderInput,
      padding: 11,
      minHeight: PREKJA_MIN,
      fontSize: TEKSTI.titull,
      color: c.text,
    },
    textArea: { minHeight: 70, textAlignVertical: 'top' },
    chip: {
      minHeight: PREKJA_MIN,
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    chipOn: { backgroundColor: c.accent, borderColor: c.accent },
    chipText: { color: c.text, fontSize: TEKSTI.dytesor, fontWeight: '600' },
    chipTextOn: { color: c.onAccent },
    actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
    stat: { flexBasis: '47%', flexGrow: 1, backgroundColor: c.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: c.borderSoft },
    statNum: { color: c.text, fontSize: 24, fontWeight: '800' },
    bubble: { maxWidth: '86%', borderRadius: 14, padding: 11, gap: 4, borderWidth: 1 },
    bubbleMine: { alignSelf: 'flex-end', backgroundColor: c.accentSoft, borderColor: c.accentSoft },
    bubbleOther: { alignSelf: 'flex-start', backgroundColor: c.surface, borderColor: c.borderSoft },
    // Lidhjet me tekst e marrin zonen 44 px nga hitSlop={12} i Pressable-it (tekst ~20 + 2×12).
    link: { color: c.accent, fontSize: TEKSTI.dytesor, fontWeight: '700' },
    danger: { color: c.danger, fontSize: TEKSTI.dytesor, fontWeight: '700' },
    /** Pressable i nje lidhjeje me tekst: zona 44 px edhe ne web. */
    lidhja: { minHeight: PREKJA_MIN, justifyContent: 'center' },
    line: { height: 1, backgroundColor: c.borderSoft, marginVertical: 2 },
  });
