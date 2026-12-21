import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { prekje } from '@/hooks/prekja';
import { usePressGuard } from '@/hooks/use-press-guard';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { PREKJA_MIN, useTema, type Ngjyrat } from '@/tema/tema';

import { useKontrolliILidhjes } from '../kujdesi/ui';
import {
  ditaEJaves,
  euro,
  inicialet,
  mbetja,
  minutaPritje,
  oraLokale,
  shtoDite,
  veprimiKryesor,
  type StatusiIVizites,
  type VeprimiIVizites,
  type Vizita,
} from './api';

/** Pjeset vizuale te recepsionit: butona me ikone, dritare veprimi, karta e vizites. */

export function useStiletERecepsionit() {
  const { c } = useTema();
  return { c, s: useMemo(() => krijo(c), [c]) };
}

type Lloji = 'kryesor' | 'sukses' | 'dytesor' | 'rrezik';

export function ButoniMeIkone({
  titulli,
  ikona,
  lloji = 'dytesor',
  duke = false,
  joaktiv = false,
  shtrire = false,
  onPress,
}: {
  titulli: string;
  ikona?: EmriIkones;
  lloji?: Lloji;
  duke?: boolean;
  joaktiv?: boolean;
  shtrire?: boolean;
  onPress: () => void | Promise<unknown>;
}) {
  const { s, c } = useStiletERecepsionit();
  const roja = usePressGuard(
    () => {
      prekje();
      return onPress() as void | Promise<void>;
    },
    { cooldownMs: 500, disabled: duke || joaktiv }
  );
  const zene = duke || roja.pending;
  const [bg, fg, kufiri] =
    lloji === 'kryesor'
      ? [c.accent, c.onAccent, c.accent]
      : lloji === 'sukses'
        ? [c.success, c.onSuccess, c.success]
        : lloji === 'rrezik'
          ? [c.surface, c.danger, c.dangerBorder]
          : [c.surface, c.text, c.border];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulli}
      accessibilityState={{ disabled: zene || joaktiv, busy: zene }}
      disabled={zene || joaktiv}
      onPress={roja.onPress}
      style={({ pressed }) => [
        s.btn,
        shtrire && { flex: 1 },
        { backgroundColor: bg, borderColor: kufiri },
        (pressed || zene) && { opacity: 0.8 },
        joaktiv && { opacity: 0.45 },
      ]}
    >
      {zene ? <ActivityIndicator size="small" color={fg} /> : ikona ? <Ikona emri={ikona} ngjyra={fg} madhesia={18} /> : null}
      <Text style={[s.btnText, { color: fg }]} numberOfLines={1}>
        {titulli}
      </Text>
    </Pressable>
  );
}

/** Dritare veprimi: nga poshte ne telefon, ne mes ne tablet dhe laptop. */
export function Dritarja({
  hapur,
  titulli,
  nentitulli,
  onMbyll,
  children,
  fundi,
}: {
  hapur: boolean;
  titulli: string;
  nentitulli?: string;
  onMbyll: () => void;
  children: ReactNode;
  fundi?: ReactNode;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { width, height } = useWindowDimensions();
  const gjere = width >= 700;
  return (
    <Modal visible={hapur} transparent animationType={gjere ? 'fade' : 'slide'} onRequestClose={onMbyll}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[s.sfondi, gjere && { justifyContent: 'center', alignItems: 'center' }]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onMbyll} accessibilityLabel={t('m5_close')} />
        <View accessibilityViewIsModal style={[s.fleta, { maxHeight: height * 0.9 }, gjere && s.fletaGjere]}>
          <View style={s.fletaKoka}>
            <View style={{ flex: 1 }}>
              <Text style={s.fletaTitulli} accessibilityRole="header">
                {titulli}
              </Text>
              {nentitulli ? <Text style={s.muted}>{nentitulli}</Text> : null}
            </View>
            <Pressable onPress={onMbyll} accessibilityRole="button" accessibilityLabel={t('m5_close')} style={s.mbyll}>
              <Ikona emri="anuluar" ngjyra={c.textMuted} madhesia={20} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.fletaTrupi}>
            {children}
          </ScrollView>
          {fundi ? <View style={s.fletaFundi}>{fundi}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Fusha({ label, gabim, ...input }: { label: string; gabim?: string | null } & TextInputProps) {
  const { s, c } = useStiletERecepsionit();
  return (
    <View style={{ gap: 6, flexGrow: 1, minWidth: 200 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.placeholder}
        {...input}
        style={[s.input, !!gabim && { borderColor: c.danger }]}
      />
      {gabim ? (
        <Text style={{ color: c.danger, fontSize: 13 }} accessibilityRole="alert">
          {gabim}
        </Text>
      ) : null}
    </View>
  );
}

export function Cipi({
  label,
  nen,
  aktiv,
  joaktiv = false,
  onPress,
}: {
  label: string;
  nen?: string;
  aktiv: boolean;
  joaktiv?: boolean;
  onPress: () => void;
}) {
  const { s, c } = useStiletERecepsionit();
  return (
    <Pressable
      onPress={onPress}
      disabled={joaktiv}
      accessibilityRole="button"
      accessibilityState={{ selected: aktiv, disabled: joaktiv }}
      style={({ pressed }) => [
        s.cipi,
        aktiv && { backgroundColor: c.accent, borderColor: c.accent },
        joaktiv && { backgroundColor: c.surfaceAlt, borderColor: c.borderSoft },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Text
        style={[
          s.cipiText,
          aktiv && { color: c.onAccent },
          joaktiv && { color: c.textFaint, textDecorationLine: 'line-through', fontWeight: '500' },
        ]}
      >
        {label}
      </Text>
      {nen ? <Text style={[s.cipiNen, aktiv && { color: c.onAccent }]}>{nen}</Text> : null}
    </Pressable>
  );
}

export function Avatari({ emri, madhesia = 40 }: { emri: string; madhesia?: number }) {
  const { c } = useTema();
  return (
    <View
      style={{
        width: madhesia,
        height: madhesia,
        borderRadius: madhesia / 2,
        backgroundColor: c.accentSoft,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: c.accent, fontWeight: '800', fontSize: madhesia * 0.36 }}>{inicialet(emri)}</Text>
    </View>
  );
}

const DITET: CelesiM5[] = ['m33_d0', 'm33_d1', 'm33_d2', 'm33_d3', 'm33_d4', 'm33_d5', 'm33_d6'];

/** "E hënë 21.12" */
export function useEmriIDites() {
  const { t } = useGjuha();
  return (data: string, sot?: string) =>
    data === sot ? t('m33_today') : `${t(DITET[ditaEJaves(data)])} ${data.slice(8, 10)}.${data.slice(5, 7)}`;
}

/** Shiriti i diteve: 14 dite nga fillimi i dhene, me prekje. */
export function ShiritiIDiteve({
  nga,
  sot,
  vlera,
  onNdrysho,
}: {
  nga: string;
  sot: string;
  vlera: string;
  onNdrysho: (d: string) => void;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
      {Array.from({ length: 14 }, (_, i) => shtoDite(nga, i)).map((d) => {
        const aktiv = d === vlera;
        return (
          <Pressable
            key={d}
            onPress={() => onNdrysho(d)}
            accessibilityRole="button"
            accessibilityState={{ selected: aktiv }}
            accessibilityLabel={`${t(DITET[ditaEJaves(d)])} ${d.slice(8, 10)}.${d.slice(5, 7)}`}
            style={[s.dita, aktiv && { backgroundColor: c.accent, borderColor: c.accent }]}
          >
            <Text style={[s.ditaEmri, aktiv && { color: c.onAccent }]}>{d === sot ? t('m33_today') : t(`m33_dd${ditaEJaves(d)}` as CelesiM5)}</Text>
            <Text style={[s.ditaNr, aktiv && { color: c.onAccent }]}>{Number(d.slice(8, 10))}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function useNgjyraEStatusit() {
  const { c } = useTema();
  return (st: StatusiIVizites): { fg: string; bg: string } =>
    st === 'NE_PRITJE'
      ? { fg: c.warning, bg: c.warningSoft }
      : st === 'NE_VIZITE'
        ? { fg: c.info, bg: c.infoSoft }
        : st === 'PERFUNDUAR'
          ? { fg: c.success, bg: c.successSoft }
          : st === 'E_CAKTUAR'
            ? { fg: c.accent, bg: c.accentSoft }
            : { fg: c.textMuted, bg: c.surfaceAlt };
}

export function StatusiIVizitesEtiketa({ statusi }: { statusi: StatusiIVizites }) {
  const { t } = useGjuha();
  const { fg, bg } = useNgjyraEStatusit()(statusi);
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{t(`m33_st_${statusi}` as CelesiM5)}</Text>
    </View>
  );
}

/** Ora aktuale qe rifreskohet cdo 30 sekonda (koha e pritjes). */
export function useTani(): number {
  const [tani, setTani] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setTani(Date.now()), 30000);
    return () => clearInterval(i);
  }, []);
  return tani;
}

const IKONA_E_VEPRIMIT: Record<VeprimiIVizites | 'PAGUAJ', EmriIkones> = {
  MBERRITI: 'pranuar',
  FILLO: 'mjeku',
  PERFUNDO: 'kryer',
  PAGUAJ: 'arka',
  NUK_ERDHI: 'anuluar',
  ANULO: 'anuluar',
};

export function KartaEVizites({
  v,
  sot,
  tani,
  dukeId,
  onHap,
  onVeprim,
}: {
  v: Vizita;
  sot: string;
  tani: number;
  dukeId: string | null;
  onHap: () => void;
  onVeprim: (veprimi: VeprimiIVizites | 'PAGUAJ') => void | Promise<unknown>;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const kaLidhje = useKontrolliILidhjes();
  const { fg } = useNgjyraEStatusit()(v.statusi);
  const kryesor = veprimiKryesor(v, sot);
  const pritja = v.statusi === 'NE_PRITJE' ? minutaPritje(v.mberriti_me, tani) : 0;
  const detyrimi = mbetja(v);
  return (
    <View style={[s.karta, { borderLeftColor: fg }]}>
      <Pressable
        onPress={onHap}
        accessibilityRole="button"
        accessibilityLabel={`${v.klienti}, ${t(`m33_st_${v.statusi}` as CelesiM5)}`}
        style={({ pressed }) => [{ gap: 8 }, pressed && { opacity: 0.75 }]}
      >
        <View style={s.rreshti}>
          <View style={[s.ora, { backgroundColor: c.surfaceAlt }]}>
            <Text style={s.oraText}>{v.radha_nr && v.statusi !== 'E_CAKTUAR' ? `#${v.radha_nr}` : oraLokale(v.fillon_me)}</Text>
          </View>
          <Text style={[s.emri, { flex: 1 }]} numberOfLines={2}>
            {v.klienti}
          </Text>
        </View>
        <Text style={s.muted} numberOfLines={2}>
          {v.mjeku} · {v.sherbimi}
        </Text>
        {v.statusi === 'NE_PRITJE' || (v.statusi === 'PERFUNDUAR' && detyrimi > 0) || v.pa_termin ? (
          <View style={s.mbeshtjell}>
            {v.statusi === 'NE_PRITJE' ? (
              <Text style={[s.metrika, { color: pritja >= 30 ? c.danger : c.textMuted }]}>{t('m33_waiting_min', { n: pritja })}</Text>
            ) : null}
            {v.pa_termin ? <Text style={s.metrika}>{t('m33_walk_in')}</Text> : null}
            {v.statusi === 'PERFUNDUAR' && detyrimi > 0 ? (
              <Text style={[s.metrika, { color: c.danger, fontWeight: '700' }]}>{euro(detyrimi)}</Text>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      {kryesor ? (
        <ButoniMeIkone
          titulli={t(`m33_do_${kryesor}` as CelesiM5)}
          ikona={IKONA_E_VEPRIMIT[kryesor]}
          lloji={kryesor === 'MBERRITI' || kryesor === 'PERFUNDO' ? 'sukses' : 'kryesor'}
          duke={dukeId === v.id}
          onPress={() => (kaLidhje() ? onVeprim(kryesor) : undefined)}
        />
      ) : null}
    </View>
  );
}

const krijo = (c: Ngjyrat) =>
  StyleSheet.create({
    ekrani: { flex: 1, backgroundColor: c.background },
    permbajtja: { padding: 16, paddingBottom: 120, gap: 14 },
    rreshti: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    mbeshtjell: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    muted: { color: c.textMuted, fontSize: 14, lineHeight: 20 },
    titull: { color: c.text, fontSize: 17, fontWeight: '800' },
    emri: { color: c.text, fontSize: 16, fontWeight: '700' },
    label: { color: c.textMuted, fontSize: 13, fontWeight: '600' },
    input: {
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.borderInput,
      paddingHorizontal: 14,
      minHeight: 48,
      fontSize: 16,
      color: c.text,
    },
    blloku: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 16, gap: 12 },
    btn: {
      minHeight: PREKJA_MIN,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 14,
      borderRadius: 12,
      borderWidth: 1,
      flexShrink: 1,
    },
    btnText: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
    karta: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      borderLeftWidth: 4,
      padding: 12,
      gap: 10,
    },
    ora: { minWidth: 48, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 8, alignItems: 'center' },
    oraText: { color: c.text, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
    metrika: { color: c.textMuted, fontSize: 13, fontWeight: '600' },
    cipi: {
      minHeight: PREKJA_MIN,
      minWidth: 64,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 6,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    cipiText: { color: c.text, fontSize: 14, fontWeight: '700' },
    cipiNen: { color: c.textMuted, fontSize: 12 },
    dita: {
      width: 58,
      minHeight: 60,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    ditaEmri: { color: c.textMuted, fontSize: 12, fontWeight: '600' },
    ditaNr: { color: c.text, fontSize: 18, fontWeight: '800' },
    sfondi: { flex: 1, backgroundColor: 'rgba(8,16,28,0.5)', justifyContent: 'flex-end' },
    fleta: {
      backgroundColor: c.background,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      width: '100%',
      overflow: 'hidden',
    },
    fletaGjere: { maxWidth: 620, borderRadius: 22 },
    fletaKoka: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingLeft: 20,
      paddingRight: 10,
      paddingVertical: 12,
      backgroundColor: c.surface,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    fletaTitulli: { color: c.text, fontSize: 19, fontWeight: '800' },
    fletaTrupi: { padding: 20, gap: 16 },
    fletaFundi: {
      flexDirection: 'row',
      gap: 10,
      padding: 16,
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    mbyll: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  });
