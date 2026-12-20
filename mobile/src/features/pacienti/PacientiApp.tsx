import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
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
import { TemaERolit, useTema, type Ngjyrat, ZONA_E_PREKJES } from '@/tema/tema';

import { celesIRi } from '../kujdesi/api';
import {
  eshteEHapur,
  hapatEUdhezimit,
  hapFtesen,
  kerkoShoqerim,
  konfirmoFtesen,
  merrFtesatEMia,
  rrugaPaShkalle,
  shenjoArritjen,
  statusiEfektiv,
  statusiIShoqerimit,
  type Ftesa,
} from '../lokacionet/api';
import { htmlIDokumentit, printoDokumentin } from '../dokumentimi/printimi';
import { RrugaEFteses } from '../harta/RrugaEFteses';
import { KartaEKerkesesPerMjekun, KerkoMjekun } from './KerkoMjekun';
import { eshteEHapurPerMjekun, merrKerkesatPerMjekun, type KerkesaPerMjekun } from './apiMjeket';
import { VendiIUrgjences } from './VendiIUrgjences';
import { SkaneriIVendit } from '../lokacionet/SkaneriIVendit';
import { oraEData, useEtiketat } from '../kujdesi/etiketat';
import { Butoni, Gabim, njofto, useKonfirmim, useKontrolliILidhjes } from '../kujdesi/ui';
import { useLidhja } from '@/providers/lidhja';
import {
  kerkoNdihmeUrgjente,
  merrRaportetEMia,
  merrTerapiteEMia,
  pershkrimiIUrdhrit,
  type RaportiIPacientit,
  type TerapiaEPacientit,
} from '../dokumentimi/api';
import {
  anuloKerkesenTime,
  dergoKerkesen,
  eshteAktive,
  formatoKodin,
  GabimRrjeti,
  merrVizitatEMia,
  type VizitaEPacientit,
  HAPAT,
  hapiIStatusit,
  kodiIPlote,
  lexoAksesueshmerine,
  lexoNjoftimetEPara,
  lidhuMeKodin,
  LLOJET_E_THJESHTA,
  merrKerkesatEMia,
  merrNjoftimet,
  merrShtratinTim,
  numriIPalexuarave,
  renditKerkesat,
  ruajAksesueshmerine,
  ruajNjoftimetEPara,
  type KerkesaEPacientit,
  type NjoftimiIPacientit,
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
  { lloji: 'pyetje', ikona: 'info' },
];

/** Arsyet qe pacienti zgjedh para dergimit (pa vendime klinike; "Tjeter" lejon shenim te lire). */
const ARSYET: Record<LlojiIPacientit, CelesiM5[]> = {
  ndihme: ['m21_r_ndihme_1', 'm21_r_ndihme_2', 'm21_r_ndihme_3', 'm21_r_ndihme_4'],
  uje: ['m21_r_uje_1', 'm21_r_uje_2'],
  levizje: ['m21_r_levizje_1', 'm21_r_levizje_2', 'm21_r_levizje_3'],
  higjiene: ['m21_r_higjiene_1', 'm21_r_higjiene_2', 'm21_r_higjiene_3'],
  pastrim: ['m21_r_pastrim_1', 'm21_r_pastrim_2', 'm21_r_pastrim_3'],
  shqetesim: ['m21_r_shqetesim_1', 'm21_r_shqetesim_2', 'm21_r_shqetesim_3', 'm21_r_shqetesim_4'],
  // Pyetja eshte vete teksti: pa arsye te gatshme.
  pyetje: [],
};

/**
 * Aplikacioni i pacientit (M10), sipas modulit te pacientit ne branch-in e
 * Hates: pa emer, pa email; telefoni lidhet me shtratin me kodin e
 * infermieres dhe pacienti dergon kerkesa jo-klinike me nje prekje.
 * Nuk zevendeson butonin fizik te thirrjes.
 */
export default function PacientiApp({
  onDil,
  ftesaId,
  vendKodi,
  hapKerkesat,
}: {
  onDil: () => void;
  ftesaId?: string;
  vendKodi?: string;
  /** Njoftimi "Kërkesa u pranua/u krye" (A2) hap skeden e kerkesave. */
  hapKerkesat?: boolean;
}) {
  return (
    <TemaERolit roli="infermiere">
      <Permbajtja onDil={onDil} ftesaId={ftesaId} vendKodi={vendKodi} hapKerkesat={hapKerkesat} />
    </TemaERolit>
  );
}

function Permbajtja({
  onDil,
  ftesaId,
  vendKodi,
  hapKerkesat,
}: {
  onDil: () => void;
  ftesaId?: string;
  vendKodi?: string;
  hapKerkesat?: boolean;
}) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c), [c]);
  // Mënyra e aksesueshme ruhet vetem ne kete pajisje.
  const [aksesueshem, setAksesueshem] = useState(() => lexoAksesueshmerine());
  const ndryshoAksesueshmerine = (po: boolean) => {
    setAksesueshem(po);
    ruajAksesueshmerine(po);
  };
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
            hitSlop={12}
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
          <Paneli
            shtrati={shtrati}
            onUShkeput={() => setShtrati(null)}
            aksesueshem={aksesueshem}
            onAksesueshem={ndryshoAksesueshmerine}
            onDil={onDil}
            ftesaId={ftesaId}
            vendKodi={vendKodi}
            hapKerkesat={hapKerkesat}
          />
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
    if (!kodiIPlote(kodi)) {
      // Pa kete, butoni dukej sikur nuk bente asgje me kod te pambaruar.
      setMesazhi(t('m21_code_incomplete'));
      return;
    }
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
          onChangeText={(v) => {
            setKodi(formatoKodin(v));
            setMesazhi(null);
          }}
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
// Paneli: kater skeda (Kryefaqja, Kerkesat, Njoftimet, Profili)
// ---------------------------------------------------------------

type Skeda = 'kreu' | 'kerkesat' | 'njoftimet' | 'profili';

function Paneli({
  shtrati,
  onUShkeput,
  aksesueshem,
  onAksesueshem,
  onDil,
  ftesaId,
  vendKodi,
  hapKerkesat,
}: {
  shtrati: ShtratiIm;
  onUShkeput: () => void;
  aksesueshem: boolean;
  onAksesueshem: (po: boolean) => void;
  onDil: () => void;
  ftesaId?: string;
  vendKodi?: string;
  hapKerkesat?: boolean;
}) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c, aksesueshem), [c, aksesueshem]);
  const { t } = useGjuha();
  const kaLidhje = useKontrolliILidhjes();
  const { neLinje } = useLidhja();
  const { kohaMePare } = useEtiketat();

  const [skeda, setSkeda] = useState<Skeda>(hapKerkesat ? 'kerkesat' : 'kreu');
  const [kerkesat, setKerkesat] = useState<KerkesaEPacientit[]>([]);
  const [njoftimet, setNjoftimet] = useState<NjoftimiIPacientit[]>([]);
  const [ftesat, setFtesat] = useState<Ftesa[]>([]);
  // Ftesa e hapur ne detaje (edhe nga link-u).
  const [ftesaEHapur, setFtesaEHapur] = useState<string | null>(ftesaId ?? null);
  // QR e vendit e hapur me kameren e telefonit (N2).
  const [vendiNgaLinku, setVendiNgaLinku] = useState<string | null>(vendKodi ?? null);
  const [koha, setKoha] = useState(() => Date.now());
  // Koha kur pacienti pa njoftimet heren e fundit (ruhet ne pajisje).
  const [pareMe, setPareMe] = useState<string | null>(() => lexoNjoftimetEPara());
  const [eRejaPas, setERejaPas] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);
  const [dukeDerguar, setDukeDerguar] = useState<LlojiIPacientit | null>(null);
  const [deshtuar, setDeshtuar] = useState<{ lloji: LlojiIPacientit; shenimi: string | null } | null>(null);
  // Konfirmimi shfaqet ne ekran (jo ne dritare): nje prekje = kerkesa u dergua, pa hapa te tjere.
  const [derguar, setDerguar] = useState<{ lloji: LlojiIPacientit; ekzistonte: boolean } | null>(null);
  // Hapi i ndermjetem: butoni hap dritaren, pacienti zgjedh arsyen dhe pastaj shtyp "Dergo".
  const [zgjedhja, setZgjedhja] = useState<LlojiIPacientit | null>(null);
  const [arsyeja, setArsyeja] = useState<CelesiM5 | null>(null);
  const [paArsye, setPaArsye] = useState(false);
  const [refuzuar, setRefuzuar] = useState<string | null>(null);
  useEffect(() => {
    if (!derguar) return;
    const kohematesi = setTimeout(() => setDerguar(null), 8000);
    return () => clearTimeout(kohematesi);
  }, [derguar]);
  const [shenimi, setShenimi] = useState('');
  const [dukeUrgjent, setDukeUrgjent] = useState(false);
  const [raportet, setRaportet] = useState<RaportiIPacientit[]>([]);
  const [terapite, setTerapite] = useState<TerapiaEPacientit[]>([]);
  const [vizitat, setVizitat] = useState<VizitaEPacientit[]>([]);
  // M34: kerkesat per mjekun dhe ekrani "Kërko mjekun".
  const [perMjekun, setPerMjekun] = useState<KerkesaPerMjekun[]>([]);
  const [kerkoMjekunHapur, setKerkoMjekunHapur] = useState(false);
  const { pyet, dritarja } = useKonfirmim();
  // Nje celes per cdo kerkese logjike: ruhet derisa serveri ta konfirmoje,
  // qe "Provo perseri" pas nje deshtimi rrjeti te mos e dyfishoje.
  const celesat = useRef<Partial<Record<LlojiIPacientit, string>>>({});
  const skedaRef = useRef<Skeda>('kreu');

  const shenoSiTePara = useCallback(() => {
    const tani = new Date().toISOString();
    setPareMe(tani);
    ruajNjoftimetEPara(tani);
  }, []);

  const ngarko = useCallback(async () => {
    try {
      const [sh, k, n, f, r, te, vz, pm] = await Promise.all([
        merrShtratinTim(),
        merrKerkesatEMia(),
        merrNjoftimet().catch(() => [] as NjoftimiIPacientit[]),
        merrFtesatEMia().catch(() => [] as Ftesa[]),
        merrRaportetEMia().catch(() => [] as RaportiIPacientit[]),
        merrTerapiteEMia().catch(() => [] as TerapiaEPacientit[]),
        merrVizitatEMia().catch(() => [] as VizitaEPacientit[]),
        // null = leximi deshtoi: lista e fundit mbetet ne ekran.
        merrKerkesatPerMjekun().catch(() => null),
      ]);
      if (!sh) {
        // Pacienti u shkarkua ose lidhja u mbyll nga stafi.
        onUShkeput();
        return;
      }
      setKerkesat(k);
      setNjoftimet(n);
      setFtesat(f);
      setRaportet(r);
      setTerapite(te);
      setVizitat(vz);
      if (pm) setPerMjekun(pm);
      setKoha(Date.now());
      if (skedaRef.current === 'njoftimet') shenoSiTePara();
    } catch {
      // Rifreskim ne sfond: gabimi nuk e nderpret ekranin.
    } finally {
      setRifreskim(false);
    }
  }, [onUShkeput, shenoSiTePara]);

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

  const hapSkeden = (sk: Skeda) => {
    if (sk === 'njoftimet' && skedaRef.current !== 'njoftimet') {
      // Njoftimet pas shikimit te fundit theksohen nje here.
      setERejaPas(pareMe);
      shenoSiTePara();
    }
    skedaRef.current = sk;
    setSkeda(sk);
    setFtesaEHapur(null);
    setVendiNgaLinku(null);
    setKerkoMjekunHapur(false);
  };

  const hapZgjedhjen = (lloji: LlojiIPacientit) => {
    setZgjedhja(lloji);
    setArsyeja(null);
    setShenimi('');
    setPaArsye(false);
    setDerguar(null);
    setRefuzuar(null);
  };

  const dergoZgjedhjen = () => {
    if (!zgjedhja) return;
    if (zgjedhja === 'pyetje') {
      if (shenimi.trim().length < 3) {
        setPaArsye(true);
        return;
      }
      setZgjedhja(null);
      void dergo('pyetje', shenimi.trim());
      return;
    }
    if (!arsyeja) {
      setPaArsye(true);
      return;
    }
    const teksti = arsyeja === 'm21_req_other' ? '' : t(arsyeja);
    const shenimiFinal = [teksti, shenimi.trim()].filter(Boolean).join('. ') || null;
    const lloji = zgjedhja;
    setZgjedhja(null);
    void dergo(lloji, shenimiFinal);
  };

  const dergo = async (lloji: LlojiIPacientit, shenimiFinal: string | null) => {
    const celesi = celesat.current[lloji] ?? celesIRi();
    celesat.current[lloji] = celesi;
    setDukeDerguar(lloji);
    setDeshtuar(null);
    setDerguar(null);
    setRefuzuar(null);
    try {
      const r = await dergoKerkesen(lloji, shenimiFinal, celesi);
      delete celesat.current[lloji];
      setShenimi('');
      setDerguar({ lloji, ekzistonte: r.ekzistonte });
      await ngarko();
    } catch (e) {
      if (e instanceof GabimRrjeti) {
        // Rezultati i panjohur: celesi mbetet per perseritjen.
        setDeshtuar({ lloji, shenimi: shenimiFinal });
      } else {
        delete celesat.current[lloji];
        // P.sh. "Ke 5 kerkesa te hapura": arsyeja shfaqet aty ku u prek butoni.
        setRefuzuar(e instanceof Error && e.message ? e.message : t('m5_something_wrong'));
      }
    } finally {
      setDukeDerguar(null);
    }
  };

  // V-4: nje kerkese urgjente per te gjitha infermieret; nuk zevendeson zilen e shtratit ose 112.
  const kerkoUrgjent = async () => {
    // Pa lidhje kerkesa nuk dergohet; paralajmerimi per zilen dhe 112 shfaqet gjithmone.
    if (!neLinje) {
      njofto(t('m20_offline_title'), t('m15_urgent_warn'));
      return;
    }
    const po = await pyet({ titulli: t('m15_urgent_q'), teksti: t('m15_urgent_body'), po: t('m15_send'), jo: t('m5_no') });
    if (!po) return;
    setDukeUrgjent(true);
    try {
      const r = await kerkoNdihmeUrgjente();
      njofto(t(r.ekzistonte ? 'm25_urgent_exists' : 'm15_urgent_sent'), t('m15_urgent_warn'));
    } catch (e) {
      njofto(t('m5_something_wrong'), `${e instanceof Error ? e.message : ''}\n${t('m15_urgent_warn')}`);
    } finally {
      setDukeUrgjent(false);
      await ngarko();
    }
  };

  const anulo = async (k: KerkesaEPacientit) => {
    if (!kaLidhje()) return; // UX-S0 (R-03)
    try {
      await anuloKerkesenTime(k.id);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      await ngarko();
    }
  };

  const renditura = renditKerkesat(kerkesat);
  const ftesatEHapura = ftesat.filter((f) => eshteEHapur(statusiEfektiv(f, koha)));
  const aktive = renditura.filter((k) => eshteAktive(k.statusi));
  const urgjenteAktive = kerkesat.find((k) => k.lloji === 'urgjent' && eshteAktive(k.statusi));
  const paLexuara = numriIPalexuarave(njoftimet, pareMe);
  const butonat = aksesueshem ? BUTONAT.filter((b) => LLOJET_E_THJESHTA.includes(b.lloji)) : BUTONAT;

  const perMjekunHapur = perMjekun.filter((k) => eshteEHapurPerMjekun(k.statusi));
  const perMjekunKarta = (k: KerkesaPerMjekun) => (
    <KartaEKerkesesPerMjekun key={k.id} k={k} aksesueshem={aksesueshem} onNdryshim={ngarko} />
  );

  // M34: te kush shkoi kerkesa, derisa ta marre dikush (pastaj del emri i atij qe e pranoi).
  const drejtimi = (k: KerkesaEPacientit): string | null => {
    if (k.statusi !== 'DERGUAR') return null;
    if (k.drejtuar_per === 'PERSONI' && k.drejtuar_emri) return t('m34_to_person', { emri: k.drejtuar_emri });
    if (k.drejtuar_per === 'FUSHA' && k.drejtuar_fusha)
      return t('m34_to_field', { fusha: t(`m6_sp_${k.drejtuar_fusha}` as CelesiM5) });
    return k.drejtuar_per === 'TE_GJITHE' ? t('m34_to_all') : null;
  };

  const kartaEKerkeses = (k: KerkesaEPacientit) => {
    const hapi = hapiIStatusit(k.statusi);
    return (
      <View key={k.id} style={[s.req, !eshteAktive(k.statusi) && s.reqDone]}>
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
        {drejtimi(k) ? <Text style={s.hint}>{drejtimi(k)}</Text> : null}
        {k.infermierja && hapi >= 1 ? <Text style={s.hint}>{t('m10_accepted_by', { emri: k.infermierja })}</Text> : null}
        {k.pergjigjja ? (
          <View style={{ gap: 2, marginTop: 4 }} accessibilityLabel={`${t('m29_q_reply')}: ${k.pergjigjja}`}>
            <Text style={[s.hint, { fontWeight: '700' }]}>
              {t('m29_q_reply')}
              {k.pergjigjur_me ? ` · ${kohaMePare(k.pergjigjur_me)}` : ''}
            </Text>
            <Text style={s.muted}>{k.pergjigjja}</Text>
          </View>
        ) : null}
        {k.statusi === 'DERGUAR' ? (
          <Pressable onPress={() => void anulo(k)} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
            <Text style={s.cancel}>{t('m10_cancel_req')}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  const vendi = `${t('m10_room_n', { n: shtrati.dhoma })}${shtrati.shtrati ? ` · ${t('m10_bed_n', { n: shtrati.shtrati })}` : ''}`;
  const emergjenca = (
    <View style={s.emergency} accessibilityRole="alert">
      <Ikona emri="info" ngjyra={c.warning} madhesia={16} />
      <Text style={s.emergencyText}>{t('m10_emergency')}</Text>
    </View>
  );

  const kreu = (
    <>
      <View style={s.bedCard}>
        <View style={[s.bedIcon, { backgroundColor: c.accentSoft }]}>
          <Ikona emri="carcafe" ngjyra={c.accent} madhesia={22} />
        </View>
        <View style={s.flex}>
          <Text style={s.bedTitle}>{vendi}</Text>
          {shtrati.infermierja ? <Text style={s.muted}>{t('m10_your_nurse', { emri: shtrati.infermierja })}</Text> : null}
          {shtrati.mjeku ? <Text style={s.muted}>{t('m10_your_doctor', { emri: shtrati.mjeku })}</Text> : null}
        </View>
      </View>

      {ftesatEHapura.length > 0 ? (
        <View style={[s.req, s.notifNew]}>
          <Text style={s.section}>{t('m13_where_go')}</Text>
          {ftesatEHapura.map((f) => (
            <Pressable
              key={f.id}
              onPress={() => setFtesaEHapur(f.id)}
              accessibilityRole="button"
              style={({ pressed }) => [s.reqHead, pressed && s.pressed]}
            >
              <View style={s.flex}>
                <Text style={s.reqTitle}>{f.destinacioni}</Text>
                <Text style={s.muted}>
                  {t(`m13_q_${f.qellimi}`)}
                  {f.ora_e_takimit ? ` · ${t('m13_at', { ora: oraEData(f.ora_e_takimit) })}` : ''}
                </Text>
              </View>
              <Ikona emri="perpara" ngjyra={c.accent} madhesia={aksesueshem ? 26 : 20} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={[s.req, { borderColor: c.danger, gap: 8 }]}>
        {urgjenteAktive ? (
          // UX-S0 (R-02): teksti ndjek statusin e konfirmuar nga serveri; "pranoi" vetem pas pranimit.
          <Text style={[s.reqTitle, { color: c.danger }]} accessibilityRole="alert">
            {t(urgjenteAktive.statusi === 'DERGUAR' ? 'm25_urgent_waiting' : 'm25_urgent_accepted')}
          </Text>
        ) : (
          <Pressable
            onPress={() => void kerkoUrgjent()}
            disabled={dukeUrgjent}
            accessibilityRole="button"
            accessibilityLabel={`${t('m15_urgent_btn')}. ${t('m15_urgent_warn')}`}
            style={({ pressed }) => [
              { backgroundColor: c.danger, borderRadius: 14, paddingVertical: aksesueshem ? 20 : 15, alignItems: 'center' },
              (pressed || dukeUrgjent) && s.pressed,
            ]}
          >
            <Text style={{ color: c.onDanger, fontSize: aksesueshem ? 20 : 17, fontWeight: '800' }}>{t('m15_urgent_btn')}</Text>
          </Pressable>
        )}
        {/* M32: pacienti qe nuk eshte ne shtrat e konfirmon vendin me QR. */}
        {urgjenteAktive ? <VendiIUrgjences key={urgjenteAktive.id} /> : null}
        <Text style={s.muted}>{t('m15_urgent_warn')}</Text>
      </View>
      {dritarja}

      {emergjenca}

      <Pressable
        onPress={() => setKerkoMjekunHapur(true)}
        accessibilityRole="button"
        style={({ pressed }) => [s.bedCard, { borderColor: c.accent }, pressed && s.pressed]}
      >
        <View style={[s.bedIcon, { backgroundColor: c.accentSoft }]}>
          <Ikona emri="mjeku" ngjyra={c.accent} madhesia={aksesueshem ? 28 : 22} />
        </View>
        <Text style={[s.reqTitle, s.flex]}>{t('m34_find_doctor')}</Text>
        <Ikona emri="perpara" ngjyra={c.accent} madhesia={aksesueshem ? 26 : 20} />
      </Pressable>

      <Text style={s.section}>{t('m10_what_need')}</Text>
      {derguar ? (
        <View style={s.sent} accessibilityLiveRegion="polite" accessibilityRole="alert">
          <Ikona emri="kryer" ngjyra={c.success} madhesia={22} />
          <Text style={s.sentText}>
            <Text style={s.sentTitle}>{t(`m10_t_${derguar.lloji}` as CelesiM5)}: </Text>
            {t(derguar.ekzistonte ? 'm10_already' : 'm10_sent')}
          </Text>
        </View>
      ) : null}
      {refuzuar ? (
        <View style={s.failed} accessibilityLiveRegion="polite" accessibilityRole="alert">
          <Text style={s.failedText}>{refuzuar}</Text>
        </View>
      ) : null}
      <View style={s.grid}>
        {butonat.map((b) => {
          const duke = dukeDerguar === b.lloji;
          return (
            <Pressable
              key={b.lloji}
              style={({ pressed }) => [s.tile, (pressed || duke) && s.pressed]}
              onPress={() => hapZgjedhjen(b.lloji)}
              disabled={dukeDerguar !== null}
              accessibilityRole="button"
              accessibilityLabel={t(`m10_t_${b.lloji}` as CelesiM5)}
              accessibilityState={{ busy: duke, disabled: dukeDerguar !== null }}
            >
              <View style={[s.tileIcon, { backgroundColor: c.accentSoft }]}>
                {duke ? <ActivityIndicator color={c.accent} /> : <Ikona emri={b.ikona} ngjyra={c.accent} madhesia={aksesueshem ? 34 : 26} />}
              </View>
              <Text style={s.tileText}>{t(`m10_t_${b.lloji}` as CelesiM5)}</Text>
            </Pressable>
          );
        })}
      </View>

      {deshtuar ? (
        <View style={s.failed}>
          <Text style={s.failedText}>{t('m10_send_failed')}</Text>
          <Butoni titulli={t('m10_retry')} onPress={() => void dergo(deshtuar.lloji, deshtuar.shenimi)} />
        </View>
      ) : null}

      <Modal visible={zgjedhja !== null} transparent animationType="slide" onRequestClose={() => setZgjedhja(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.sheetBg}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setZgjedhja(null)} accessibilityLabel={t('m5_cancel')} />
          {zgjedhja ? (
            <View style={s.sheet}>
              <Text style={s.sheetTitle}>{t(`m10_t_${zgjedhja}` as CelesiM5)}</Text>
              {zgjedhja === 'pyetje' ? <Text style={s.sheetLabel}>{t('m29_q_hint')}</Text> : null}
              {zgjedhja === 'pyetje' ? null : <Text style={s.sheetLabel}>{t('m21_req_pick')}</Text>}
              <View style={s.reasons}>
                {(zgjedhja === 'pyetje' ? [] : [...ARSYET[zgjedhja], 'm21_req_other' as CelesiM5]).map((k) => {
                  const aktiv = arsyeja === k;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => {
                        setArsyeja(k);
                        setPaArsye(false);
                      }}
                      style={[s.reason, aktiv && s.reasonOn]}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: aktiv }}
                    >
                      <Text style={[s.reasonText, aktiv && s.reasonTextOn]}>{t(k)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {paArsye ? (
                <Text style={s.reasonMissing}>{t(zgjedhja === 'pyetje' ? 'm29_q_need_text' : 'm21_req_need_reason')}</Text>
              ) : null}
              {!aksesueshem ? (
                <>
                  <TextInput
                    style={s.note}
                    value={shenimi}
                    onChangeText={setShenimi}
                    placeholder={t('m10_note_ph')}
                    placeholderTextColor={c.placeholder}
                    maxLength={200}
                    multiline
                  />
                  <Text style={s.hint}>{t('m10_note_hint')}</Text>
                </>
              ) : null}
              <View style={s.sheetActions}>
                <View style={s.flex}>
                  <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setZgjedhja(null)} />
                </View>
                <View style={s.flex}>
                  <Butoni titulli={t('m15_send')} onPress={dergoZgjedhjen} />
                </View>
              </View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>

      {perMjekunHapur.map(perMjekunKarta)}
      {aktive.length > 0 ? (
        <>
          <View style={s.reqHead}>
            <Text style={s.section}>{t('m12_active_requests')}</Text>
            <Pressable onPress={() => hapSkeden('kerkesat')} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
              <Text style={s.link}>{t('m12_see_all')}</Text>
            </Pressable>
          </View>
          {aktive.slice(0, 2).map(kartaEKerkeses)}
        </>
      ) : null}
    </>
  );

  const listaEKerkesave = (
    <>
      <Text style={s.section}>{t('m10_my_requests')}</Text>
      {renditura.length === 0 ? <Text style={s.muted}>{t('m10_no_requests')}</Text> : renditura.map(kartaEKerkeses)}
      {perMjekun.length > 0 ? <Text style={s.section}>{t('m34_doctor_requests')}</Text> : null}
      {perMjekun.map(perMjekunKarta)}
    </>
  );

  const kufiriIRi = eRejaPas ? new Date(eRejaPas).getTime() : 0;
  const listaENjoftimeve = (
    <>
      <Text style={s.section}>{t('m12_tab_notifications')}</Text>
      {njoftimet.length === 0 ? <Text style={s.muted}>{t('m12_notif_none')}</Text> : null}
      {njoftimet.map((n) => {
        const iRi = new Date(n.ndodhur_me).getTime() > kufiriIRi;
        return (
          <View key={n.id} style={[s.req, iRi && s.notifNew]}>
            <View style={s.reqHead}>
              <Text style={s.reqTitle}>{t(`m10_t_${n.lloji}` as CelesiM5)}</Text>
              <Text style={s.hint}>{kohaMePare(n.ndodhur_me)}</Text>
            </View>
            <Text style={s.muted}>{t(`m12_notif_${n.statusi}`, { emri: n.nga ?? t('m12_staff') })}</Text>
          </View>
        );
      })}
    </>
  );

  const profili = (
    <>
      <View style={s.req}>
        <Text style={s.section}>{t('m12_my_stay')}</Text>
        <Text style={s.bedTitle}>{vendi}</Text>
        {shtrati.infermierja ? <Text style={s.muted}>{t('m10_your_nurse', { emri: shtrati.infermierja })}</Text> : null}
        {shtrati.mjeku ? <Text style={s.muted}>{t('m10_your_doctor', { emri: shtrati.mjeku })}</Text> : null}
      </View>
      <View style={s.req}>
        <Text style={s.section}>{t('m15_my_docs')}</Text>
        {vizitat.map((v) => (
          <View key={v.id} style={{ gap: 4, marginTop: 6 }}>
            <Text style={s.reqTitle}>{t('m20_visit', { ora: oraEData(v.fillon_me) })}</Text>
            <Text style={s.muted}>
              {v.mjeku ? t('m15_by_doctor', { emri: v.mjeku }) : ''}
              {v.mjeku ? ' · ' : ''}
              {t(v.statusi === 'ACCEPTED' ? 'm20_visit_confirmed' : 'm20_visit_requested')}
            </Text>
          </View>
        ))}
        {raportet.length === 0 && terapite.length === 0 ? <Text style={s.muted}>{t('m15_nothing_shared')}</Text> : null}
        {raportet.map((r) => (
          <View key={r.id} style={{ gap: 4, marginTop: 6 }}>
            <Text style={s.reqTitle}>
              {t('m15_reports')}
              {r.konfirmuar_me ? ` · ${oraEData(r.konfirmuar_me)}` : ''}
            </Text>
            {r.diagnoza ? <Text style={s.muted}>{`${t('m15_diag_f')}: ${r.diagnoza}`}</Text> : null}
            {r.plani ? <Text style={s.muted}>{`${t('m15_plan_f')}: ${r.plani}`}</Text> : null}
            {r.mjeku ? <Text style={s.muted}>{t('m15_by_doctor', { emri: r.mjeku })}</Text> : null}
            <Butoni
              titulli={t('m20_print')}
              lloji="dytesor"
              onPress={() =>
                printoDokumentin(
                  htmlIDokumentit({
                    titulli: t('m15_reports'),
                    fushat: [
                      { emri: t('m15_history_f'), vlera: r.anamneza },
                      { emri: t('m15_exam_f'), vlera: r.ekzaminimi },
                      { emri: t('m15_diag_f'), vlera: r.diagnoza },
                      { emri: t('m15_plan_f'), vlera: r.plani },
                    ],
                    nenshkrimi: r.mjeku ? t('m15_by_doctor', { emri: r.mjeku }) : '',
                    shenimi: t('m20_print_demo'),
                  }),
                ).catch((e: unknown) => njofto(t('m5_something_wrong'), e instanceof Error ? e.message : ''))
              }
            />
          </View>
        ))}
        {terapite.map((u) => (
          <View key={u.id} style={{ gap: 4, marginTop: 6 }}>
            <Text style={s.reqTitle}>{pershkrimiIUrdhrit(u)}</Text>
            <Text style={s.muted}>
              {u.cdo_ore ? t('m15_every_n', { n: u.cdo_ore }) : t('m15_once')}
              {u.statusi === 'NDERPRERE' ? ` · ${t('m15_stopped')}` : ''}
              {u.udhezimet ? ` · ${u.udhezimet}` : ''}
            </Text>
          </View>
        ))}
        {raportet.length > 0 || terapite.length > 0 ? <Text style={s.muted}>{t('m15_patient_hint')}</Text> : null}
      </View>
      <View style={[s.req, s.switchRow]}>
        <View style={s.flex}>
          <Text style={s.reqTitle}>{t('m12_a11y')}</Text>
          <Text style={s.muted}>{t('m12_a11y_body')}</Text>
        </View>
        <Switch
          value={aksesueshem}
          onValueChange={onAksesueshem}
          accessibilityLabel={t('m12_a11y')}
          trackColor={{ true: c.accent, false: c.border }}
        />
      </View>
      {emergjenca}
      {/* "Dil" nuk kerkon lidhje: dalja punon edhe kur telefoni mendon se s'ka internet. */}
      <Butoni titulli={t('m10_sign_out')} lloji="rrezik" kerkonLidhje={false} onPress={onDil} />
    </>
  );

  const SKEDAT: { celesi: Skeda; label: CelesiM5; ikona: EmriIkones; numri?: number }[] = [
    { celesi: 'kreu', label: 'm12_tab_home', ikona: 'shtepi' },
    { celesi: 'kerkesat', label: 'm12_tab_requests', ikona: 'historia', numri: aktive.length + perMjekunHapur.length },
    { celesi: 'njoftimet', label: 'm12_tab_notifications', ikona: 'pergjigje', numri: skeda === 'njoftimet' ? 0 : paLexuara },
    { celesi: 'profili', label: 'm12_tab_profile', ikona: 'pacient' },
  ];

  return (
    <View style={s.flex}>
      <ScrollView
        style={s.flex}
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
        {vendiNgaLinku ? (
          <>
            <Pressable onPress={() => setVendiNgaLinku(null)} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
              <Text style={s.link}>‹ {t('m11_back')}</Text>
            </Pressable>
            <SkaneriIVendit kodiFillestar={vendiNgaLinku} onArritje={() => void ngarko()} />
          </>
        ) : ftesaEHapur ? (
          <FtesaEPacientit
            key={ftesaEHapur}
            id={ftesaEHapur}
            aksesueshem={aksesueshem}
            onMbyll={() => {
              setFtesaEHapur(null);
              void ngarko();
            }}
          />
        ) : kerkoMjekunHapur ? (
          <KerkoMjekun
            kerkesat={perMjekun}
            aksesueshem={aksesueshem}
            onKthehu={() => setKerkoMjekunHapur(false)}
            onNdryshim={ngarko}
            paralajmerimi={emergjenca}
          />
        ) : (
          { kreu, kerkesat: listaEKerkesave, njoftimet: listaENjoftimeve, profili }[skeda]
        )}
      </ScrollView>
      <View style={s.tabBar} accessibilityRole="tablist">
        {SKEDAT.map((x) => {
          const aktiv = skeda === x.celesi;
          return (
            <Pressable
              key={x.celesi}
              style={s.tab}
              onPress={() => hapSkeden(x.celesi)}
              accessibilityRole="tab"
              accessibilityState={{ selected: aktiv }}
              accessibilityLabel={`${t(x.label)}${x.numri ? ` (${x.numri})` : ''}`}
            >
              <View>
                <Ikona emri={x.ikona} ngjyra={aktiv ? c.accent : c.textMuted} madhesia={aksesueshem ? 26 : 22} />
                {x.numri ? (
                  <View style={s.badge}>
                    <Text style={s.badgeText}>{x.numri > 9 ? '9+' : x.numri}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[s.tabText, aktiv && { color: c.accent }]} numberOfLines={1}>
                {t(x.label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------
// Ftesa: ku duhet te shkoje pacienti (N1). Pa harte, pa GPS.
// ---------------------------------------------------------------

function FtesaEPacientit({ id, aksesueshem, onMbyll }: { id: string; aksesueshem: boolean; onMbyll: () => void }) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c, aksesueshem), [c, aksesueshem]);
  const { t } = useGjuha();
  const [ftesa, setFtesa] = useState<Ftesa | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);
  const [skano, setSkano] = useState(false);

  useEffect(() => {
    let aktiv = true;
    // Hapja e shenon ftesen "te pare"; per ftese te huaj/te skaduar serveri thote "nuk u gjet".
    hapFtesen(id)
      .then((f) => {
        if (aktiv) setFtesa(f);
      })
      .catch((e: unknown) => {
        if (aktiv) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      });
    return () => {
      aktiv = false;
    };
  }, [id, t]);

  const kaLidhje = useKontrolliILidhjes();
  const veprim = async (emri: string, fn: () => Promise<unknown>) => {
    if (!kaLidhje()) return; // UX-S0 (R-03): pa internet veprimi nuk nis
    setZene(emri);
    try {
      await fn();
      setFtesa(await hapFtesen(id));
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
    }
  };

  const mbrapa = (
    <Pressable onPress={onMbyll} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
      <Text style={s.link}>‹ {t('m11_back')}</Text>
    </Pressable>
  );

  if (gabim) {
    return (
      <>
        {mbrapa}
        <Text style={s.muted}>{gabim}</Text>
      </>
    );
  }
  if (!ftesa) {
    return <ActivityIndicator color={c.accent} />;
  }

  const hapur = eshteEHapur(ftesa.statusi);
  const shoqerimi = statusiIShoqerimit(ftesa.shoqerimi_statusi);
  return (
    <>
      {mbrapa}
      <View style={s.req}>
        <Text style={s.hint}>{t('m13_invitation')}</Text>
        <Text style={s.bedTitle}>{ftesa.destinacioni}</Text>
        <Text style={s.muted}>
          {t(`m13_q_${ftesa.qellimi}`)}
          {ftesa.ora_e_takimit ? ` · ${t('m13_at', { ora: oraEData(ftesa.ora_e_takimit) })}` : ''}
        </Text>
        {ftesa.derguesi ? <Text style={s.muted}>{t('m13_from', { emri: ftesa.derguesi })}</Text> : null}
        {ftesa.shenimi ? <Text style={s.reqTitle}>{ftesa.shenimi}</Text> : null}
      </View>

      {ftesa.kerkon_shoqerim ? (
        <View style={s.emergency}>
          <Ikona emri="infermiere" ngjyra={c.warning} madhesia={18} />
          <View style={s.flex}>
            {/* UX-S0 (R-02): "do te vije dikush" vetem pasi stafi e ka pranuar shoqerimin. */}
            {shoqerimi !== 'PERFUNDUAR' ? (
              <Text style={s.emergencyText}>
                {t(
                  shoqerimi === 'ANULUAR'
                    ? 'm25_escort_cancelled'
                    : shoqerimi === 'PRANUAR' || shoqerimi === 'NE_PROCES'
                      ? 'm13_escort_coming'
                      : 'm25_escort_waiting',
                )}
              </Text>
            ) : null}
            {shoqerimi ? (
              <Text style={s.hint}>{t('m13_escort_status', { statusi: t(`m10_st_${shoqerimi}`) })}</Text>
            ) : null}
          </View>
        </View>
      ) : hapur ? (
        <View style={s.req}>
          <Text style={s.section}>{t('m13_steps')}</Text>
          {hapatEUdhezimit(ftesa.rruga).map((h, i) => (
            <View key={`${h.lloji}-${i}`} style={{ gap: 2 }}>
              <Text style={s.reqTitle}>
                {i + 1}. {h.emri}
              </Text>
              {h.udhezimet ? <Text style={s.muted}>{h.udhezimet}</Text> : null}
            </View>
          ))}
          <Text style={s.hint}>{rrugaPaShkalle(ftesa.rruga) ? `♿ ${t('m13_step_free')}` : t('m13_has_steps')}</Text>
          {/* M30: hapat e rruges nga harta e publikuar, kur spitali ka harte. */}
          <RrugaEFteses ftesa={id} />
        </View>
      ) : null}

      {ftesa.statusi === 'ARRITUR' ? (
        <Text style={s.muted}>
          ✓ {t('m13_arrived_done')}
          {ftesa.menyra_e_arritjes === 'QR_E_VERIFIKUAR' ? ` (${t('m14_by_qr')})` : ''}
        </Text>
      ) : null}
      {hapur ? (
        <>
          {ftesa.statusi !== 'KONFIRMUAR' ? (
            <Butoni titulli={t('m13_confirm')} lloji="dytesor" kerkonLidhje duke={zene === 'k'} onPress={() => void veprim('k', () => konfirmoFtesen(id))} />
          ) : null}
          {!ftesa.kerkon_shoqerim ? (
            <Butoni titulli={t('m13_need_escort')} lloji="dytesor" kerkonLidhje duke={zene === 's'} onPress={() => void veprim('s', () => kerkoShoqerim(id))} />
          ) : null}
          {skano ? (
            <SkaneriIVendit
              onArritje={() => {
                setSkano(false);
                void hapFtesen(id).then(setFtesa, () => undefined);
              }}
            />
          ) : (
            <Butoni titulli={t('m14_scan')} lloji="dytesor" onPress={() => setSkano(true)} />
          )}
          <Butoni titulli={t('m13_arrived_btn')} duke={zene === 'a'} onPress={() => void veprim('a', () => shenjoArritjen(id))} />
        </>
      ) : null}
    </>
  );
}

const krijoStilet = (c: Ngjyrat, a11y = false) => {
  // Menyra e aksesueshme: tekst +30 %, kontrast me i larte, kufij me te trashe.
  const f = (n: number) => (a11y ? Math.round(n * 1.3) : n);
  const kufiri = a11y ? c.text : c.borderSoft;
  const iZbehur = a11y ? c.text : c.textMuted;
  return StyleSheet.create({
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
    brandText: { color: '#FFFFFF', fontSize: f(16), fontWeight: '700' },
    brandOne: { fontWeight: '400' },
    topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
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
    title: { color: c.text, fontSize: f(22), fontWeight: '800', textAlign: 'center' },
    muted: { color: iZbehur, fontSize: f(14), lineHeight: 20 },
    mutedCenter: { color: c.textMuted, fontSize: f(14.5), lineHeight: 21, textAlign: 'center' },
    hint: { color: c.textFaint, fontSize: f(12.5) },
    error: { color: c.danger, fontSize: f(14), textAlign: 'center' },
    codeInput: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: c.border,
      paddingVertical: 16,
      fontSize: f(30),
      fontWeight: '800',
      letterSpacing: 4,
      textAlign: 'center',
      color: c.text,
    },
    emergencySmall: { color: c.textMuted, fontSize: f(12.5), textAlign: 'center', lineHeight: 18, marginTop: 6 },
    bedCard: {
      flexDirection: 'row',
      gap: 12,
      alignItems: 'center',
      backgroundColor: c.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: a11y ? 2 : 1,
      borderColor: kufiri,
    },
    bedIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    bedTitle: { color: c.text, fontSize: f(18), fontWeight: '800', marginBottom: 2 },
    emergency: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'flex-start',
      backgroundColor: c.warningSoft,
      borderRadius: 12,
      padding: 12,
    },
    emergencyText: { flex: 1, color: c.text, fontSize: f(13.5), lineHeight: 19 },
    section: { color: c.text, fontSize: f(16), fontWeight: '800', marginTop: 6 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: {
      flexBasis: a11y ? '100%' : '47%',
      flexGrow: 1,
      minHeight: a11y ? 150 : 112,
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: a11y ? 2 : 1,
      borderColor: kufiri,
      padding: 14,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    tileIcon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    tileText: { color: c.text, fontSize: f(15), fontWeight: '700', textAlign: 'center' },
    failed: { backgroundColor: c.dangerSoft, borderRadius: 12, padding: 12, gap: 10 },
    sent: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.successSoft, borderRadius: 12, padding: 12 },
    sentText: { flex: 1, color: c.text, fontSize: f(14.5) },
    sentTitle: { fontWeight: '700' },
    sheetBg: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
    sheet: {
      backgroundColor: c.background,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 18,
      paddingBottom: 28,
      gap: 12,
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
    },
    sheetTitle: { color: c.text, fontSize: f(19), fontWeight: '800' },
    sheetLabel: { color: c.textMuted, fontSize: f(14), fontWeight: '600' },
    reasons: { gap: 8 },
    reason: {
      borderWidth: a11y ? 2 : 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: a11y ? 16 : 12,
      paddingHorizontal: 14,
    },
    reasonOn: { borderColor: c.accent, backgroundColor: c.accentSoft },
    reasonText: { color: c.text, fontSize: f(15.5) },
    reasonTextOn: { color: c.accent, fontWeight: '700' },
    reasonMissing: { color: c.danger, fontSize: f(14) },
    sheetActions: { flexDirection: 'row', gap: 10 },
    failedText: { color: c.text, fontSize: f(14) },
    note: {
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: a11y ? 2 : 1,
      borderColor: c.border,
      padding: 12,
      minHeight: 56,
      fontSize: f(15),
      color: c.text,
      textAlignVertical: 'top',
    },
    req: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: a11y ? 2 : 1,
      borderColor: kufiri,
      padding: 14,
      gap: 8,
    },
    reqDone: { opacity: 0.65 },
    reqHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    reqTitle: { color: c.text, fontSize: f(15), fontWeight: '700' },
    steps: { flexDirection: 'row', gap: 6 },
    step: { flex: 1, gap: 4 },
    stepBar: { height: 5, borderRadius: 3 },
    stepText: { color: c.textMuted, fontSize: f(12) },
    cancel: { color: c.danger, fontSize: f(13.5), fontWeight: '700' },
    link: { color: c.accent, fontSize: f(14), fontWeight: '700' },
    notifNew: { borderColor: c.accent, backgroundColor: c.accentSoft },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    tabBar: {
      flexDirection: 'row',
      borderTopWidth: a11y ? 2 : 1,
      borderTopColor: kufiri,
      backgroundColor: c.surface,
      paddingTop: 6,
      paddingBottom: 8,
    },
    tab: { flex: 1, alignItems: 'center', gap: 3, minHeight: a11y ? 60 : 50, justifyContent: 'center' },
    tabText: { color: iZbehur, fontSize: f(11.5), fontWeight: '700' },
    badge: {
      position: 'absolute',
      top: -5,
      right: -10,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      backgroundColor: c.danger,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { color: c.onDanger, fontSize: 12, fontWeight: '800' },
  });
};
