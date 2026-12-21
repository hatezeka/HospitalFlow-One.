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
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { usePressGuard, type PressHandler } from '@/hooks/use-press-guard';
import { prekje } from '@/hooks/prekja';
import { useLidhja } from '@/providers/lidhja';
import { ZgjedhjaEKycjes } from '@/providers/kycja-zgjedhja';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useSesioni } from '@/providers/sesioni';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { PREKJA_MIN, TEKSTI, useTema, type Ngjyrat, type ZgjedhjaETemes, ZONA_E_PREKJES } from '@/tema/tema';

import type { Historia, StatusiKerkeses } from './api';
import { oraEData, useEtiketat } from './etiketat';

// Stilet e perbashketa ndryshojne me temen (light / dark).
function useS() {
  const { c } = useTema();
  return { c, s: useMemo(() => krijoS(c), [c]) };
}

/** Stilet e perbashketa per ekranet e modulit (sipas temes aktive). */
const TEMAT: { value: ZgjedhjaETemes; emri: CelesiM5; ikona: EmriIkones }[] = [
  { value: 'light', emri: 'm5_theme_light_s', ikona: 'diell' },
  { value: 'dark', emri: 'm5_theme_dark_s', ikona: 'hena' },
  { value: 'system', emri: 'm5_theme_system', ikona: 'pajisja' },
];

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
  const { s, c } = useS();
  const { t } = useGjuha();
  const [rregullimet, setRregullimet] = useState(false);
  return (
    <SafeAreaView edges={['top']} style={s.hero}>
      <View style={s.topBar}>
        <View style={s.brand}>
          <Logo size={30} />
          <Text style={s.brandText}>
            HospitalFlow <Text style={s.brandOne}>One</Text>
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [s.heroIconBtn, pressed && s.pressed]}
          onPress={() => setRregullimet(true)}
          accessibilityRole="button"
          accessibilityLabel={t('m5_settings')}
          hitSlop={12}
        >
          <Ikona emri="rregullime" ngjyra="#FFFFFF" madhesia={18} />
        </Pressable>
      </View>
      <Rregullimet
        hapur={rregullimet}
        onMbyll={() => setRregullimet(false)}
        roli={nentitulli}
        inicialet={inicialet}
        onDil={onDil}
      />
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

/** Gjuha dhe tema: perdoren ne Rregullimet dhe ne faqen Profili. */
export function ZgjedhjetEPerdoruesit() {
  const { s, c } = useS();
  const { t } = useGjuha();
  const { zgjedhja, vendos } = useTema();
  return (
    <>
    <Text style={s.settingsLabel}>{t('m5_language')}</Text>
    {/* Lista vertikale e gjuheve (lart-poshte, me kerkim), si te faqja e kyçjes. */}
    <ZgjedhesiGjuhes pamja="rresht" />

    <Text style={s.settingsLabel}>{t('m5_theme')}</Text>
    <View style={s.chips}>
      {TEMAT.map((tm) => {
        const aktiv = tm.value === zgjedhja;
        return (
          <Pressable
            key={tm.value}
            style={[s.chip, s.langChip, s.themeChip, aktiv && s.chipActive]}
            onPress={() => vendos(tm.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: aktiv }}
          >
            <Ikona emri={tm.ikona} ngjyra={aktiv ? c.primaryText : c.textMuted} madhesia={15} />
            <Text style={[s.chipText, aktiv && s.chipTextActive]}>{t(tm.emri)}</Text>
          </Pressable>
        );
      })}
    </View>
    <ZgjedhjaEKycjes />
    </>
  );
}

/** Rregullimet ne nje vend: profili, gjuha, tema dhe dalja. */
export function Rregullimet({
  hapur,
  onMbyll,
  roli,
  inicialet,
  onDil,
}: {
  hapur: boolean;
  onMbyll: () => void;
  roli: string;
  inicialet: string;
  onDil: () => void;
}) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const { session } = useSesioni();

  return (
    <Modal visible={hapur} transparent animationType="fade" onRequestClose={onMbyll}>
      <View style={s.modalBg}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onMbyll} />
        <View style={[s.modalCard, s.settingsCard]}>
          <View style={s.settingsHead}>
            <Text style={s.modalTitle}>{t('m5_settings')}</Text>
            <Pressable onPress={onMbyll} hitSlop={12} accessibilityLabel={t('m5_close')} style={ZONA_E_PREKJES}>
              <Ikona emri="anuluar" ngjyra={c.textMuted} madhesia={20} />
            </Pressable>
          </View>

          <Text style={s.settingsLabel}>{t('m5_profile')}</Text>
          <View style={s.profileRow}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{inicialet}</Text>
            </View>
            <View style={s.flex}>
              <Text style={s.profileEmail} numberOfLines={1}>
                {session?.user.email ?? ''}
              </Text>
              <Text style={s.muted}>{roli}</Text>
            </View>
          </View>

          <ZgjedhjetEPerdoruesit />

          <View style={{ marginTop: 18 }}>
            <Butoni
              titulli={t('logout')}
              kerkonLidhje={false}
              lloji="rrezik"
              onPress={() => {
                onMbyll();
                onDil();
              }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function Statistikat({
  te,
}: {
  te: { vlera: number | string; label: string; ngjyra: string; ikona?: EmriIkones }[];
}) {
  const { s } = useS();
  return (
    <View style={s.stats}>
      {te.map((t, i) => (
        <View key={t.label} style={[s.stat, i > 0 && s.statDivider]}>
          {t.ikona ? (
            <View style={[s.statIcon, { backgroundColor: `${t.ngjyra}1F` }]}>
              <Ikona emri={t.ikona} ngjyra={t.ngjyra} madhesia={15} />
            </View>
          ) : null}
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
    <Animated.View entering={FadeInDown.duration(260)}>
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, pressed && s.cardPressed]}
    >
      <View style={s.cardTop}>
        <View style={[s.cardIcon, { backgroundColor: bg }]}>
          <Ikona emri={ikona} ngjyra={fg} madhesia={17} />
        </View>
        <View style={s.flex}>
          <Text style={s.cardTitle} numberOfLines={1}>
            {titulli}
          </Text>
          <Text style={s.time}>{koha}</Text>
        </View>
        {urgjente ? (
          <View style={[s.urgentTag, { backgroundColor: c.danger }]}>
            <Ikona emri="urgjent" ngjyra={c.onDanger} madhesia={12} />
          </View>
        ) : null}
      </View>
      <Text style={s.cardSub} numberOfLines={2}>
        {nentitulli}
      </Text>
      <View style={s.cardFoot}>
        <View style={[s.badges, s.flex]}>{etiketat}</View>
        <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={16} />
      </View>
    </Pressable>
    </Animated.View>
  );
}

/**
 * UX-S0 (R-03): kontrolli i lidhjes per veprimet qe shkruajne ne server
 * dhe nuk kalojne nga `Butoni` (Switch, cipa, ndihmesit `veprim` te ekraneve).
 * Kthen `false` dhe e njofton perdoruesin kur nuk ka internet: veprimi nuk nis.
 */
export function useKontrolliILidhjes(): () => boolean {
  const { neLinje } = useLidhja();
  const { t } = useGjuha();
  return useCallback(() => {
    if (neLinje) return true;
    njofto(t('m20_offline_title'), t('m20_offline_body'));
    return false;
  }, [neLinje, t]);
}

/**
 * UX-S0 (R-01): gabim leximi brenda nje karte te Kreut. Karta nuk fshihet dhe nuk
 * shfaq "asgje" kur leximi deshton: perdoruesi e sheh gabimin dhe mund ta provoje perseri.
 */
export function GabimIKartes({ mesazhi, onProvo }: { mesazhi?: string | null; onProvo: () => void }) {
  const { c } = useTema();
  const { t } = useGjuha();
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Ikona emri="info" ngjyra={c.danger} madhesia={16} />
      <Text style={{ flex: 1, color: c.danger, fontSize: 14 }}>
        {t("m5_load_failed")}
        {mesazhi ? ` ${mesazhi}` : ""}
      </Text>
      <Pressable
        onPress={onProvo}
        accessibilityRole="button"
        hitSlop={12}
        style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
      >
        <Text style={{ color: c.accent, fontWeight: "700" }}>{t("m5_retry_btn")}</Text>
      </Pressable>
    </View>
  );
}

export function Butoni({
  titulli,
  onPress,
  lloji = 'kryesor',
  duke = false,
  kerkonLidhje = lloji !== 'dytesor',
}: {
  titulli: string;
  onPress: PressHandler;
  lloji?: 'kryesor' | 'dytesor' | 'rrezik';
  duke?: boolean;
  /** MF-06: pa lidhje, veprimi nuk nis (parazgjedhje per butonat kryesor dhe rrezik). */
  kerkonLidhje?: boolean;
}) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const { neLinje } = useLidhja();
  const meKontroll: PressHandler = () => {
    if (kerkonLidhje && !neLinje) {
      njofto(t('m20_offline_title'), t('m20_offline_body'));
      return;
    }
    prekje();
    return onPress();
  };
  // Mbrojtja nga shtypjet e shpejta te dyfishta (p.sh. dy here "Prano").
  const roja = usePressGuard(meKontroll, { cooldownMs: 600, disabled: duke });
  const zene = duke || roja.pending;
  const stili = lloji === 'kryesor' ? s.btnPrimary : lloji === 'rrezik' ? s.btnDanger : s.btnSecondary;
  const teksti =
    lloji === 'kryesor' ? s.btnPrimaryText : lloji === 'rrezik' ? s.btnDangerText : s.btnSecondaryText;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulli}
      accessibilityState={{ disabled: zene, busy: zene }}
      style={({ pressed }) => [s.btn, stili, (pressed || zene) && s.pressed]}
      onPress={roja.onPress}
      disabled={zene}
    >
      {zene ? (
        <ActivityIndicator color={lloji === 'kryesor' ? c.primaryText : c.accent} />
      ) : (
        <Text style={[s.btnText, teksti]}>{titulli}</Text>
      )}
    </Pressable>
  );
}

export function ButoniPoshte({ titulli, onPress }: { titulli: string; onPress: PressHandler }) {
  const { s } = useS();
  const roja = usePressGuard(onPress, { cooldownMs: 600 });
  return (
    <SafeAreaView edges={['bottom']} style={s.fabWrap}>
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [s.fab, pressed && s.pressed]}
        onPress={roja.onPress}
      >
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
        {/* Rileximi lejohet edhe pa lidhje: thjesht tregon gabimin perseri (UX-S0). */}
        <Butoni titulli={t('m5_retry_btn')} onPress={onProvo} kerkonLidhje={false} />
      </View>
    </View>
  );
}

export function Bosh({ titulli, teksti }: { titulli: string; teksti?: string }) {
  const { s } = useS();
  return (
    <View style={s.emptyBox}>
      <Text style={s.stateTitle}>{titulli}</Text>
      {teksti ? <Text style={s.message}>{teksti}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------
// Ekrani i detajeve: koka me shigjete, seksionet, historia
// ---------------------------------------------------------------

export function KokaEDetajit({ titulli, onKthehu }: { titulli: string; onKthehu?: () => void }) {
  const { s } = useS();
  const { t } = useGjuha();
  return (
    <SafeAreaView edges={['top']} style={s.topBarDetail}>
      {onKthehu ? (
        <Pressable
          style={({ pressed }) => [s.heroIconBtn, pressed && s.pressed]}
          onPress={onKthehu}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={t('m33_back')}
        >
          <Ikona emri="prapa" ngjyra="#FFFFFF" madhesia={18} />
        </Pressable>
      ) : null}
      <Text style={s.topTitle} numberOfLines={1}>
        {titulli}
      </Text>
      <ButoniTemes mbiSfondTeErret />
    </SafeAreaView>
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

const HAPI_I_STATUSIT: Record<StatusiKerkeses, number> = {
  PENDING: 1,
  ACCEPTED: 1,
  IN_PROGRESS: 1,
  ESCALATED: 2,
  DOCTOR_RESPONDED: 3,
  FOLLOW_UP: 3,
  COMPLETED: 4,
  CANCELLED: 4,
};

/**
 * Rrjedha Kerkese -> Infermierja -> Mjeku -> Pergjigje -> Mbyllur,
 * me hapin aktual dhe cfare duhet bere me tej.
 */
export function Rrjedha({
  statusi,
  uEskalua,
  hapiTjeter,
}: {
  statusi: StatusiKerkeses;
  uEskalua: boolean;
  hapiTjeter: string;
}) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const aktual = HAPI_I_STATUSIT[statusi];
  const hapat = [
    t('m5_flow_created'),
    t('m5_flow_nurse'),
    t('m5_flow_doctor'),
    t('m5_flow_reply'),
    t('m5_flow_done'),
  ];

  return (
    <View style={s.flowBox}>
      <View style={s.flowRow}>
        {hapat.map((h, i) => {
          // Pa eskalim, hapat e mjekut anashkalohen kur kerkesa mbyllet.
          const anashkaluar = !uEskalua && aktual === 4 && (i === 2 || i === 3);
          const bere = i < aktual || (aktual === 4 && i === 4);
          const tani = i === aktual && aktual !== 4;
          const ngjyra = anashkaluar ? c.textFaint : bere ? c.success : tani ? c.accent : c.textFaint;
          return (
            <View key={h} style={s.flowStep}>
              <View style={s.flowDotRow}>
                <View style={[s.flowLine, { opacity: i === 0 ? 0 : 1 }, i <= aktual && !anashkaluar && { backgroundColor: c.success }]} />
                <View
                  style={[
                    s.flowDot,
                    { borderColor: ngjyra },
                    (bere || tani) && !anashkaluar && { backgroundColor: ngjyra },
                  ]}
                />
                <View
                  style={[
                    s.flowLine,
                    { opacity: i === hapat.length - 1 ? 0 : 1 },
                    i < aktual && !anashkaluar && { backgroundColor: c.success },
                  ]}
                />
              </View>
              <Text
                style={[s.flowText, { color: ngjyra }, tani && { fontWeight: '800' }]}
                numberOfLines={1}
              >
                {h}
              </Text>
            </View>
          );
        })}
      </View>
      <View style={s.flowNext}>
        <Text style={s.flowNextLabel}>{t('m5_next')}</Text>
        <Text style={s.flowNextText}>{hapiTjeter}</Text>
      </View>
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
      borderColor: c.borderInput,
      padding: 13,
      minHeight: PREKJA_MIN,
      fontSize: TEKSTI.titull,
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
    // Koka me te njejtin gradient si ekrani i hyrjes.
    hero: {
      backgroundColor: c.loginBg,
      ...(Platform.OS === 'web'
        ? ({ backgroundImage: c.loginGradient } as object)
        : { experimental_backgroundImage: c.loginGradient }),
      paddingHorizontal: 18,
      paddingTop: 12,
      paddingBottom: 46,
      borderBottomLeftRadius: 28,
      borderBottomRightRadius: 28,
    },
    topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    brandText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
    brandOne: { color: c.brandOne },
    heroIconBtn: {
      width: PREKJA_MIN,
      height: PREKJA_MIN,
      borderRadius: PREKJA_MIN / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.14)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.22)',
    },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    ghost: {
      minHeight: PREKJA_MIN,
      justifyContent: 'center',
      paddingHorizontal: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    ghostText: { color: c.text, fontSize: 13, fontWeight: '600' },
    greetRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    avatar: {
      width: 50,
      height: 50,
      borderRadius: 25,
      backgroundColor: 'rgba(255,255,255,0.16)',
      borderWidth: 1.5,
      borderColor: 'rgba(255,255,255,0.35)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
    heroSmall: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontWeight: '500' },
    heroTitle: { color: '#FFFFFF', fontSize: 23, fontWeight: '700', letterSpacing: -0.4, marginTop: 2 },

    // Numrat: nje karte e vetme qe hyn mbi koke
    stats: {
      flexDirection: 'row',
      marginHorizontal: 16,
      marginTop: -30,
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 14,
      shadowColor: c.shadow,
      shadowOpacity: 0.1,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 4,
    },
    stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    statDivider: { borderLeftWidth: 1, borderLeftColor: c.borderSoft },
    statIcon: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
    },
    statLabel: { color: c.textMuted, fontSize: TEKSTI.vogel, fontWeight: '600', marginTop: 1 },
    statNumber: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },

    // Skedat
    segmentWrap: { paddingHorizontal: 16, marginTop: 16 },
    segment: { flexDirection: 'row', gap: 8 },
    segmentItem: {
      flex: 1,
      minHeight: PREKJA_MIN,
      justifyContent: 'center',
      paddingVertical: 9,
      borderRadius: 999,
      alignItems: 'center',
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    segmentActive: { backgroundColor: c.primary, borderColor: c.primary },
    segmentText: { fontSize: 13, fontWeight: '600', color: c.textMuted },
    segmentActiveText: { color: c.primaryText },

    // Kartela
    card: {
      backgroundColor: c.surface,
      paddingHorizontal: 14,
      paddingTop: 13,
      paddingBottom: 11,
      borderRadius: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    cardPressed: { backgroundColor: c.background },
    cardIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    cardFoot: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 10,
      paddingTop: 9,
      borderTopWidth: 1,
      borderTopColor: c.borderSoft,
    },
    urgentTag: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
    cardIconText: { fontSize: 17, fontWeight: '800' },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
    cardTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: c.text },
    cardSub: { fontSize: 14, color: c.textMuted, marginTop: 9, lineHeight: 20 },
    chevron: { color: c.textFaint, fontSize: 22, fontWeight: '400' },
    time: { fontSize: 12, color: c.textFaint, fontWeight: '500' },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 3,
      paddingHorizontal: 9,
      borderRadius: 999,
    },
    badgeDot: { width: 6, height: 6, borderRadius: 2 },
    badgeText: { fontSize: 12, fontWeight: '600' },

    // Butonat
    // paddingHorizontal + textAlign: teksti i gjate (p.sh. "Konfirmo dhe nenshkruaj") kalon ne dy rreshta
    // i qendruar, pa prekur skajet e butonit.
    btn: { paddingVertical: 15, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
    btnPrimary: { backgroundColor: c.primary },
    btnSecondary: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    btnDanger: { backgroundColor: c.dangerSoft, borderWidth: 1, borderColor: c.dangerBorder },
    btnText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
    btnPrimaryText: { color: c.primaryText },
    btnSecondaryText: { color: c.text },
    btnDangerText: { color: c.danger },
    fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 14 },
    fab: {
      backgroundColor: c.primary,
      paddingVertical: 16,
      borderRadius: 999,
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
      paddingTop: 14,
      paddingBottom: 18,
      backgroundColor: c.loginBg,
      ...(Platform.OS === 'web'
        ? ({ backgroundImage: c.loginGradient } as object)
        : { experimental_backgroundImage: c.loginGradient }),
      borderBottomLeftRadius: 24,
      borderBottomRightRadius: 24,
    },
    backButton: {
      width: PREKJA_MIN,
      height: PREKJA_MIN,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backText: { fontSize: 18, color: c.text, fontWeight: '700' },
    topTitle: { flex: 1, fontSize: 19, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.2 },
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
      minHeight: PREKJA_MIN,
      justifyContent: 'center',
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

    // Rrjedha
    flowBox: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 12,
      paddingHorizontal: 8,
      marginBottom: 14,
    },
    flowRow: { flexDirection: 'row' },
    flowStep: { flex: 1, alignItems: 'center' },
    flowDotRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
    flowLine: { flex: 1, height: 2, backgroundColor: c.border },
    flowDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
    flowText: { fontSize: 12, fontWeight: '600', marginTop: 5 },
    flowNext: {
      marginTop: 12,
      marginHorizontal: 6,
      padding: 10,
      borderRadius: 10,
      backgroundColor: c.accentSoft,
    },
    flowNextLabel: { fontSize: 12, fontWeight: '800', color: c.accent, textTransform: 'uppercase', letterSpacing: 0.5 },
    flowNextText: { fontSize: 14, color: c.text, marginTop: 3, lineHeight: 19 },

    // Rregullimet
    gearBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    settingsCard: { maxWidth: 440 },
    settingsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    settingsLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: 18,
      marginBottom: 8,
    },
    profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    profileEmail: { color: c.text, fontSize: 15, fontWeight: '600' },
    langChip: { paddingVertical: 6, paddingHorizontal: 10 },
    themeChip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    themeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 18,
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: c.surfaceAlt,
      borderWidth: 1,
      borderColor: c.border,
    },
    switchTrack: {
      width: 44,
      height: 26,
      borderRadius: 13,
      backgroundColor: c.border,
      padding: 3,
      justifyContent: 'center',
    },
    switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
  });
