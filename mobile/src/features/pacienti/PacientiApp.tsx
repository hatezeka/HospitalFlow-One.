import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { TemaERolit, useTema, type Ngjyrat } from '@/tema/tema';

import { celesIRi } from '../kujdesi/api';
import { useEtiketat } from '../kujdesi/etiketat';
import { Butoni, Gabim, njofto } from '../kujdesi/ui';
import {
  anuloKerkesenTime,
  dergoKerkesen,
  eshteAktive,
  formatoKodin,
  GabimRrjeti,
  HAPAT,
  hapiIStatusit,
  kodiIPlote,
  lidhuMeKodin,
  merrKerkesatEMia,
  merrShtratinTim,
  renditKerkesat,
  type KerkesaEPacientit,
  type LlojiIPacientit,
  type ShtratiIm,
} from './api';

/** Statusi publik rifreskohet ne kete interval (pacienti nuk ka Realtime). */
const RIFRESKIMI_MS = 15000;

const BUTONAT: { lloji: LlojiIPacientit; ikona: EmriIkones }[] = [
  { lloji: 'ndihme', ikona: 'infermiere' },
  { lloji: 'uje', ikona: 'derdhje' },
  { lloji: 'levizje', ikona: 'sp_ortopedi' },
  { lloji: 'higjiene', ikona: 'sp_dermatologji' },
  { lloji: 'pastrim', ikona: 'pastrim' },
  { lloji: 'shqetesim', ikona: 'urgjent' },
];

/**
 * Aplikacioni i pacientit (M10), sipas modulit te pacientit ne branch-in e
 * Hates: pa emer, pa email; telefoni lidhet me shtratin me kodin e
 * infermieres dhe pacienti dergon kerkesa jo-klinike me nje prekje.
 * Nuk zevendeson butonin fizik te thirrjes.
 */
export default function PacientiApp({ onDil }: { onDil: () => void }) {
  return (
    <TemaERolit roli="infermiere">
      <Permbajtja onDil={onDil} />
    </TemaERolit>
  );
}

function Permbajtja({ onDil }: { onDil: () => void }) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c), [c]);
  const { t } = useGjuha();

  // undefined = duke lexuar, null = pa lidhje me shtrat
  const [shtrati, setShtrati] = useState<ShtratiIm | null | undefined>(undefined);
  const [gabim, setGabim] = useState<string | null>(null);

  const lexoShtratin = useCallback(async () => {
    setGabim(null);
    try {
      setShtrati(await merrShtratinTim());
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);

  useEffect(() => {
    void lexoShtratin();
  }, [lexoShtratin]);

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={s.topBar}>
        <View style={s.brand}>
          <Logo size={28} />
          <Text style={s.brandText}>
            HospitalFlow <Text style={s.brandOne}>One</Text>
          </Text>
        </View>
        <View style={s.topActions}>
          <ZgjedhesiGjuhes mbiSfondTeErret />
          <ButoniTemes mbiSfondTeErret />
          <Pressable
            onPress={onDil}
            accessibilityRole="button"
            accessibilityLabel={t('m10_sign_out')}
            hitSlop={8}
            style={({ pressed }) => [s.iconBtn, pressed && s.pressed]}
          >
            <Ikona emri="dil" ngjyra="#FFFFFF" madhesia={18} />
          </Pressable>
        </View>
      </View>

      <View style={s.body}>
        {gabim ? (
          <Gabim mesazhi={gabim} onProvo={() => void lexoShtratin()} />
        ) : shtrati === undefined ? (
          <View style={s.center}>
            <ActivityIndicator size="large" color={c.accent} />
          </View>
        ) : shtrati === null ? (
          <Lidhja onULidh={() => void lexoShtratin()} />
        ) : (
          <Paneli shtrati={shtrati} onUShkeput={() => setShtrati(null)} />
        )}
      </View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------
// Lidhja me kodin e infermieres
// ---------------------------------------------------------------

function Lidhja({ onULidh }: { onULidh: () => void }) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c), [c]);
  const { t } = useGjuha();
  const [kodi, setKodi] = useState('');
  const [duke, setDuke] = useState(false);
  const [mesazhi, setMesazhi] = useState<string | null>(null);

  const lidhu = async () => {
    if (!kodiIPlote(kodi)) return;
    setDuke(true);
    setMesazhi(null);
    try {
      const r = await lidhuMeKodin(kodi);
      if (r.ok) {
        onULidh();
        return;
      }
      setMesazhi(t(r.arsyeja === 'shume_tentativa' ? 'm10_code_too_many' : 'm10_code_invalid'));
      setKodi('');
    } catch (e) {
      setMesazhi(e instanceof Error ? e.message : t('m5_something_wrong'));
    } finally {
      setDuke(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.linkContent} keyboardShouldPersistTaps="handled">
        <View style={s.linkIcon}>
          <Ikona emri="carcafe" ngjyra={c.accent} madhesia={30} />
        </View>
        <Text style={s.title} accessibilityRole="header">
          {t('m10_link_title')}
        </Text>
        <Text style={s.mutedCenter}>{t('m10_link_body')}</Text>
        <TextInput
          style={s.codeInput}
          value={kodi}
          onChangeText={(v) => setKodi(formatoKodin(v))}
          placeholder="ABCD-EFGH"
          placeholderTextColor={c.placeholder}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={9}
          editable={!duke}
          onSubmitEditing={() => void lidhu()}
          accessibilityLabel={t('m10_link_title')}
        />
        {mesazhi ? (
          <Text style={s.error} accessibilityRole="alert">
            {mesazhi}
          </Text>
        ) : null}
        <Butoni titulli={t('m10_link_btn')} duke={duke} onPress={() => void lidhu()} />
        <Text style={s.emergencySmall}>{t('m10_emergency')}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------
// Paneli: kerkesat me nje prekje dhe statusi i tyre
// ---------------------------------------------------------------

function Paneli({ shtrati, onUShkeput }: { shtrati: ShtratiIm; onUShkeput: () => void }) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c), [c]);
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();

  const [kerkesat, setKerkesat] = useState<KerkesaEPacientit[]>([]);
  const [rifreskim, setRifreskim] = useState(false);
  const [dukeDerguar, setDukeDerguar] = useState<LlojiIPacientit | null>(null);
  const [deshtuar, setDeshtuar] = useState<LlojiIPacientit | null>(null);
  const [shenimi, setShenimi] = useState('');
  // Nje celes per cdo kerkese logjike: ruhet derisa serveri ta konfirmoje,
  // qe "Provo perseri" pas nje deshtimi rrjeti te mos e dyfishoje.
  const celesat = useRef<Partial<Record<LlojiIPacientit, string>>>({});

  const ngarko = useCallback(async () => {
    try {
      const [sh, k] = await Promise.all([merrShtratinTim(), merrKerkesatEMia()]);
      if (!sh) {
        // Pacienti u shkarkua ose lidhja u mbyll nga stafi.
        onUShkeput();
        return;
      }
      setKerkesat(k);
    } catch {
      // Rifreskim ne sfond: gabimi nuk e nderpret ekranin.
    } finally {
      setRifreskim(false);
    }
  }, [onUShkeput]);

  useEffect(() => {
    void ngarko();
    const intervali = setInterval(() => void ngarko(), RIFRESKIMI_MS);
    const abonimi = AppState.addEventListener('change', (gjendja) => {
      if (gjendja === 'active') void ngarko();
    });
    return () => {
      clearInterval(intervali);
      abonimi?.remove();
    };
  }, [ngarko]);

  const dergo = async (lloji: LlojiIPacientit) => {
    const celesi = celesat.current[lloji] ?? celesIRi();
    celesat.current[lloji] = celesi;
    setDukeDerguar(lloji);
    setDeshtuar(null);
    try {
      const r = await dergoKerkesen(lloji, shenimi.trim() || null, celesi);
      delete celesat.current[lloji];
      setShenimi('');
      njofto(t(r.ekzistonte ? 'm10_already' : 'm10_sent'));
      await ngarko();
    } catch (e) {
      if (e instanceof GabimRrjeti) {
        // Rezultati i panjohur: celesi mbetet per perseritjen.
        setDeshtuar(lloji);
      } else {
        delete celesat.current[lloji];
        njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
      }
    } finally {
      setDukeDerguar(null);
    }
  };

  const anulo = async (k: KerkesaEPacientit) => {
    try {
      await anuloKerkesenTime(k.id);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      await ngarko();
    }
  };

  const renditura = renditKerkesat(kerkesat);

  return (
    <ScrollView
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={rifreskim}
          onRefresh={() => {
            setRifreskim(true);
            void ngarko();
          }}
        />
      }
    >
      <View style={s.bedCard}>
        <View style={[s.bedIcon, { backgroundColor: c.accentSoft }]}>
          <Ikona emri="carcafe" ngjyra={c.accent} madhesia={22} />
        </View>
        <View style={s.flex}>
          <Text style={s.bedTitle}>
            {t('m10_room_n', { n: shtrati.dhoma })}
            {shtrati.shtrati ? ` · ${t('m10_bed_n', { n: shtrati.shtrati })}` : ''}
          </Text>
          {shtrati.infermierja ? <Text style={s.muted}>{t('m10_your_nurse', { emri: shtrati.infermierja })}</Text> : null}
          {shtrati.mjeku ? <Text style={s.muted}>{t('m10_your_doctor', { emri: shtrati.mjeku })}</Text> : null}
        </View>
      </View>

      <View style={s.emergency} accessibilityRole="alert">
        <Ikona emri="info" ngjyra={c.warning} madhesia={16} />
        <Text style={s.emergencyText}>{t('m10_emergency')}</Text>
      </View>

      <Text style={s.section}>{t('m10_what_need')}</Text>
      <View style={s.grid}>
        {BUTONAT.map((b) => {
          const duke = dukeDerguar === b.lloji;
          return (
            <Pressable
              key={b.lloji}
              style={({ pressed }) => [s.tile, (pressed || duke) && s.pressed]}
              onPress={() => void dergo(b.lloji)}
              disabled={dukeDerguar !== null}
              accessibilityRole="button"
              accessibilityLabel={t(`m10_t_${b.lloji}` as CelesiM5)}
              accessibilityState={{ busy: duke, disabled: dukeDerguar !== null }}
            >
              <View style={[s.tileIcon, { backgroundColor: c.accentSoft }]}>
                {duke ? (
                  <ActivityIndicator color={c.accent} />
                ) : (
                  <Ikona emri={b.ikona} ngjyra={c.accent} madhesia={26} />
                )}
              </View>
              <Text style={s.tileText}>{t(`m10_t_${b.lloji}` as CelesiM5)}</Text>
            </Pressable>
          );
        })}
      </View>

      {deshtuar ? (
        <View style={s.failed}>
          <Text style={s.failedText}>{t('m10_send_failed')}</Text>
          <Butoni titulli={t('m10_retry')} onPress={() => void dergo(deshtuar)} />
        </View>
      ) : null}

      <TextInput
        style={s.note}
        value={shenimi}
        onChangeText={setShenimi}
        placeholder={t('m10_note_ph')}
        placeholderTextColor={c.placeholder}
        maxLength={300}
        multiline
      />
      <Text style={s.hint}>{t('m10_note_hint')}</Text>

      <Text style={s.section}>{t('m10_my_requests')}</Text>
      {renditura.length === 0 ? (
        <Text style={s.muted}>{t('m10_no_requests')}</Text>
      ) : (
        renditura.map((k) => {
          const hapi = hapiIStatusit(k.statusi);
          const aktive = eshteAktive(k.statusi);
          return (
            <View key={k.id} style={[s.req, !aktive && s.reqDone]}>
              <View style={s.reqHead}>
                <Text style={s.reqTitle}>{t(`m10_t_${k.lloji}` as CelesiM5)}</Text>
                <Text style={s.hint}>{kohaMePare(k.krijuar_me)}</Text>
              </View>
              {k.shenimi ? <Text style={s.muted}>{k.shenimi}</Text> : null}
              {hapi < 0 ? (
                <Text style={[s.muted, { color: c.textFaint }]}>{t('m10_st_ANULUAR')}</Text>
              ) : (
                <View style={s.steps} accessibilityLabel={t(`m10_st_${k.statusi}` as CelesiM5)}>
                  {HAPAT.map((h, i) => (
                    <View key={h} style={s.step}>
                      <View style={[s.stepBar, { backgroundColor: i <= hapi ? c.accent : c.borderSoft }]} />
                      <Text style={[s.stepText, i <= hapi && { color: c.text, fontWeight: '700' }]}>
                        {t(`m10_st_${h}` as CelesiM5)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
              {k.infermierja && hapi >= 1 ? (
                <Text style={s.hint}>{t('m10_accepted_by', { emri: k.infermierja })}</Text>
              ) : null}
              {k.statusi === 'DERGUAR' ? (
                <Pressable onPress={() => void anulo(k)} accessibilityRole="button" hitSlop={8}>
                  <Text style={s.cancel}>{t('m10_cancel_req')}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.loginBg,
      ...(Platform.OS === 'web'
        ? ({ backgroundImage: c.loginGradient } as object)
        : { experimental_backgroundImage: c.loginGradient }),
    },
    flex: { flex: 1 },
    pressed: { opacity: 0.8 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 12,
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    brandText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
    brandOne: { fontWeight: '400' },
    topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    iconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.16)',
    },
    body: {
      flex: 1,
      backgroundColor: c.background,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      overflow: 'hidden',
    },
    content: { padding: 18, paddingBottom: 40, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
    linkContent: { padding: 24, gap: 14, alignItems: 'stretch', width: '100%', maxWidth: 420, alignSelf: 'center' },
    linkIcon: {
      alignSelf: 'center',
      width: 64,
      height: 64,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.accentSoft,
      marginTop: 12,
    },
    title: { color: c.text, fontSize: 22, fontWeight: '800', textAlign: 'center' },
    muted: { color: c.textMuted, fontSize: 14, lineHeight: 20 },
    mutedCenter: { color: c.textMuted, fontSize: 14.5, lineHeight: 21, textAlign: 'center' },
    hint: { color: c.textFaint, fontSize: 12.5 },
    error: { color: c.danger, fontSize: 14, textAlign: 'center' },
    codeInput: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: c.border,
      paddingVertical: 16,
      fontSize: 30,
      fontWeight: '800',
      letterSpacing: 4,
      textAlign: 'center',
      color: c.text,
    },
    emergencySmall: { color: c.textMuted, fontSize: 12.5, textAlign: 'center', lineHeight: 18, marginTop: 6 },
    bedCard: {
      flexDirection: 'row',
      gap: 12,
      alignItems: 'center',
      backgroundColor: c.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: c.borderSoft,
    },
    bedIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    bedTitle: { color: c.text, fontSize: 18, fontWeight: '800', marginBottom: 2 },
    emergency: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-start',
      backgroundColor: c.warningSoft,
      borderRadius: 12,
      padding: 12,
    },
    emergencyText: { flex: 1, color: c.text, fontSize: 13.5, lineHeight: 19 },
    section: { color: c.text, fontSize: 16, fontWeight: '800', marginTop: 6 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: {
      flexBasis: '47%',
      flexGrow: 1,
      minHeight: 112,
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    tileIcon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    tileText: { color: c.text, fontSize: 15, fontWeight: '700', textAlign: 'center' },
    failed: { backgroundColor: c.dangerSoft, borderRadius: 12, padding: 12, gap: 10 },
    failedText: { color: c.text, fontSize: 14 },
    note: {
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      padding: 12,
      minHeight: 56,
      fontSize: 15,
      color: c.text,
      textAlignVertical: 'top',
    },
    req: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      gap: 8,
    },
    reqDone: { opacity: 0.65 },
    reqHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    reqTitle: { color: c.text, fontSize: 15, fontWeight: '700' },
    steps: { flexDirection: 'row', gap: 6 },
    step: { flex: 1, gap: 4 },
    stepBar: { height: 5, borderRadius: 3 },
    stepText: { color: c.textMuted, fontSize: 12 },
    cancel: { color: c.danger, fontSize: 13.5, fontWeight: '700' },
  });
