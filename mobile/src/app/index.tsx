
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';

import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  FlatList,
  Pressable,
  ScrollView,
  useWindowDimensions,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import LoginScreen from '../components/auth/LoginScreen';
import NewRequestScreen from '../components/NewRequestScreen';
import { supabase } from '../../lib/supabase';
import KujdesiApp, { ROLET_E_KUJDESIT } from '../features/kujdesi/KujdesiApp';
import PacientiApp from '../features/pacienti/PacientiApp';
import { dilNgaLlogaria } from '../session/dalja';
import { eshteUuid, gjejDhomen, kodiIVendit, rrugaNgaLista, rrugaPaShkalle } from '../features/lokacionet/api';
import { useLokacionet } from '../features/lokacionet/useLokacionet';
import { useLocalSearchParams } from 'expo-router';
import { ROLET_E_HYRJES, merrDhePastroRolin, perputhet } from '../components/auth/rolet';
import { vendosGabiminEHyrjes } from '../components/auth/gabimiIHyrjes';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import type { CelesiTekstit } from '@/i18n/teksti';
import { TemaERolit, ngjyratERolit, useTema, type Ngjyrat, ZONA_E_PREKJES } from '@/tema/tema';
import { merrProfilin } from '../features/kujdesi/api';
import { inicialetE } from '../features/kujdesi/Pasqyra';
import { Rregullimet, useKontrolliILidhjes } from '../features/kujdesi/ui';
import { FaqjaEProfilit, PasqyraEPastrimit, ShiritiPoshte } from '../features/kujdesi/FaqetEPasqyres';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { Ikona, type EmriIkones } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { merrRolin, type Roli } from '../features/kujdesi/api';
import { filloPastrimin, merrPastrimin, perfundoPastrimin, veprimiIPastruesit } from '../features/dokumentimi/api';
import { leshoPastrimin } from '../features/dhomat/api';
import { useNdryshimeLive } from '../features/kujdesi/useNdryshimeLive';
import DhomatMeStatus from '../features/dhomat/DhomatMeStatus';
import AdminApp from '../features/admin/AdminApp';
import RecepsioniApp from '../features/recepsioni/RecepsioniApp';
import BarnatorjaApp from '../features/barnatorja/BarnatorjaApp';
import { hapjaNgaParametrat, hiqPushin, usePushNjoftimet } from '../features/njoftimet/push';
import { licencaLejon, merrLicencenTime, odaERolit, shfaqDaten, type LicencaIme } from '../features/licencat/api';
import { merrLlogarineTime } from '../features/admin/api';

type Kerkesa = {
  id: string;
  dhoma: string;
  pershkrimi: string;
  prioriteti: string;
  statusi: string;
  created_at: string;
  /** M15: PASTRUES = kerkese personale (J6); PACIENT/STAF = radha e perbashket. */
  burimi?: string;
  marre_nga?: string | null;
  /** M16: pastruesi shtypi "Fillo pastrimin". */
  filluar_me?: string | null;
};

export default function HomeScreen() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [kerkesat, setKerkesat] = useState<Kerkesa[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showNewRequest, setShowNewRequest] = useState(false);
  const [llojiFillestar, setLlojiFillestar] = useState<string | undefined>();
  const [filtri, setFiltri] = useState<Filtri>('aktive');
  const [dukeKryer, setDukeKryer] = useState<string | null>(null);
  const [perTuKryer, setPerTuKryer] = useState<Kerkesa | null>(null);
  const { c: bazaC, eErret } = useTema();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const eGjere = width >= 900;
  const { t } = useGjuha();
  // Struktura e spitalit per rrugen deri te dhoma (N1); pa perputhje, asgje nuk ndryshon.
  const lokacionet = useLokacionet();
  // Ftesa nga link-u (N1): vetem nje uuid; cdo vlere tjeter injorohet.
  const { ftesa, vend, hap, id: hapId, n: hapN } = useLocalSearchParams<{
    ftesa?: string;
    vend?: string;
    hap?: string;
    id?: string;
    n?: string;
  }>();
  // Ekrani nga njoftimi (A2): vetem lloj i njohur dhe id uuid; qasjen e vendos serveri kur ekrani lexohet.
  const hapja = hapjaNgaParametrat(hap, hapId) ?? undefined;
  const celesiIHapjes = `${ftesa ?? ''}|${vend ?? ''}|${hap ?? ''}|${hapId ?? ''}|${hapN ?? ''}`;
  const ftesaId = eshteUuid(ftesa) ? ftesa : undefined;
  // QR e vendit (N2): vetem kod LK-XXXXXXXX.
  const vendKodi = kodiIVendit(vend) ?? undefined;

  // Roli nga tabela user_roles: undefined = ende po lexohet, null = pa rol.
  const [roli, setRoli] = useState<Roli | null | undefined>(undefined);
  // true kur roli nuk u lexua (p.sh. pa rrjet); ndryshe nga "pa rol".
  const [gabimNeRol, setGabimNeRol] = useState(false);
  const [provaERolit, setProvaERolit] = useState(0);
  // M22: licenca nga Oda per mjeket dhe infermieret (null = roli nuk e kerkon).
  const [licenca, setLicenca] = useState<LicencaIme | null>(null);
  // M23: llogaria e stafit e caktivizuar nga administratori (serveri e zbaton).
  const [llogaria, setLlogaria] = useState<{ aktive: boolean; arsyeja: string | null } | null>(null);

  useEffect(() => {
    if (!session) {
      setRoli(undefined);
      setGabimNeRol(false);
      return;
    }

    let aktiv = true;
    setGabimNeRol(false);
    merrRolin(session.user.id)
      .then(async (r) => {
        if (!aktiv) return;
        // Roli i zgjedhur ne ekranin e hyrjes duhet te perputhet me llogarine.
        const zgjedhur = merrDhePastroRolin();
        if (zgjedhur && !perputhet(zgjedhur, r)) {
          const emri = ROLET_E_HYRJES.find((x) => x.value === zgjedhur)?.emri;
          vendosGabiminEHyrjes(`${t('m5_wrong_role')}. ${t('m5_wrong_role_body', { roli: emri ? t(emri) : '' })}`);
          await supabase.auth.signOut();
          return;
        }
        // M22: mjeku dhe infermierja hapin panelin vetem me licence te vlefshme (serveri e zbaton).
        const [l, ll] = await Promise.all([
          odaERolit(r) ? merrLicencenTime() : Promise.resolve(null),
          r && r !== 'PATIENT' ? merrLlogarineTime() : Promise.resolve(null),
        ]);
        if (!aktiv) return;
        setLicenca(l);
        setLlogaria(ll);
        setRoli(r);
      })
      .catch((err) => {
        // Roli nuk u lexua: asnje panel nuk hapet derisa leximi te kete sukses.
        console.error('Roli nuk u lexua:', err instanceof Error ? err.message : err);
        if (aktiv) {
          setGabimNeRol(true);
          setRoli(null);
        }
      });

    return () => {
      aktiv = false;
    };
  }, [session, provaERolit]);

  // N3: pajisja regjistrohet per push vetem pasi roli u lexua me sukses.
  const paLicence = !!roli && !!odaERolit(roli) && (!licenca || !licencaLejon(licenca.statusi));
  const caktivizuar = !!roli && llogaria?.aktive === false;
  usePushNjoftimet(session && roli && !paLicence && !caktivizuar ? session.user.id : null);
  // UX-S0 (R-03): veprimet e pastruesit nuk nisin pa internet.
  const kaLidhje = useKontrolliILidhjes();

  const eshteRolKujdesi = !!roli && ROLET_E_KUJDESIT.includes(roli);
  // Paneli i pastrimit hapet vetem per rolet e stafit qe e perdorin. Llogarite
  // pa rol ose me rolin PATIENT (qe trigger-i i projektit ua jep llogarive te
  // reja) nuk kane qasje: aplikacioni eshte vetem per personelin.
  // M22: administratori ka panelin e vet (AdminApp) dhe nuk vjen deri ketu.
  const kaQasjeNePastrim = roli === 'CLEANER';

  // Paneli i pastrimit merr ngjyren qelibar (si mjeku teal dhe infermierja blu).
  const ePastrimit = !!session && kaQasjeNePastrim;
  const c = useMemo(
    () => (ePastrimit ? { ...bazaC, ...ngjyratERolit('pastrim', eErret) } : bazaC),
    [ePastrimit, bazaC, eErret]
  );
  const styles = useMemo(() => krijoStilet(c), [c]);

  // Emri i plote nga profili (M6), p.sh. "Drita Morina".
  const [emriProfilit, setEmriProfilit] = useState<string | null>(null);
  const [rregullimet, setRregullimet] = useState(false);
  // Faqja e zgjedhur ne shiritin poshte te personelit te pastrimit.
  const [skedaPastrimit, setSkedaPastrimit] = useState(() => (hapja?.lloji === 'dhomat' || vendKodi ? 'dhomat' : 'kreu'));
  // Njoftim i ri ndersa aplikacioni eshte hapur: pastruesi kalon te radha ose te dhomat.
  const [hapjaEFundit, setHapjaEFundit] = useState(celesiIHapjes);
  if (hapjaEFundit !== celesiIHapjes) {
    setHapjaEFundit(celesiIHapjes);
    if (hapja?.lloji === 'dhomat' || vendKodi) setSkedaPastrimit('dhomat');
    else if (hapja?.lloji === 'pastrim') setSkedaPastrimit('kreu');
  }
  useEffect(() => {
    if (!session) {
      setEmriProfilit(null);
      return;
    }
    let aktiv = true;
    void merrProfilin().then((p) => {
      if (aktiv) setEmriProfilit(p ? `${p.emri} ${p.mbiemri}` : null);
    });
    return () => {
      aktiv = false;
    };
  }, [session]);

  // Kontrollimi i autentikimit
  useEffect(() => {
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        if (active) {
          setSession(newSession);
          setCheckingAuth(false);

          if (!newSession) {
            setShowNewRequest(false);
            setKerkesat([]);
          }
        }
      }
    );

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;

        if (error) {
          console.error(
            'Gabim gjate kontrollit te sesionit:',
            error.message
          );
        }

        setSession(data.session);
        setCheckingAuth(false);
      })
      .catch((err) => {
        console.error('Gabim gjate autentikimit:', err);

        if (active) {
          setCheckingAuth(false);
        }
      });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Leximi i kerkesave nga Supabase
  // heshtur (rifreskim live): pa spinner dhe pa e zevendesuar listen me gabim.
  const merrKerkesat = useCallback(async (heshtur = false) => {
    if (!heshtur) setLoading(true);
    if (!heshtur) setError(null);

    try {
      const { data, error: supabaseError } = await supabase
        .from('kerkesat_pastrimit')
        .select(
          'id, dhoma, pershkrimi, prioriteti, statusi, created_at, burimi, marre_nga, filluar_me'
        )
        .order('created_at', { ascending: false });

      if (supabaseError) {
        console.error(
          'SUPABASE DATABASE ERROR:',
          JSON.stringify(supabaseError)
        );
        throw new Error(supabaseError.message);
      }

      setKerkesat(data ?? []);
    } catch (err) {
      if (!heshtur) setError(
        err instanceof Error
          ? err.message
          : 'Nuk u arrit lidhja me databazen.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Leximi pas identifikimit
  useEffect(() => {
    // Kerkesat e pastrimit lexohen vetem per rolet qe e perdorin kete ekran.
    if (session && kaQasjeNePastrim) {
      void merrKerkesat();
    }
    // celesiIHapjes: njoftimi i prekur e rilexon radhen.
  }, [session, kaQasjeNePastrim, merrKerkesat, celesiIHapjes]);

  // A6 (M17): radha e perbashket rifreskohet vete kur nje koleg e merr, e leshon ose e kryen nje pastrim.
  useNdryshimeLive([{ tabela: 'kerkesat_pastrimit' }], () => void merrKerkesat(true), !!session && kaQasjeNePastrim);

  // Dalja nga llogaria
  const handleLogout = async () => {
    // Pajisja hiqet para daljes, qe telefoni i perbashket te mos marre njoftimet e ketij perdoruesi.
    await hiqPushin().catch(() => undefined);
    // Me afat: pa rrjet ose kur serveri vonohet, sesioni hiqet te pajisja dhe ekrani i hyrjes del gjithsesi.
    await dilNgaLlogaria(supabase.auth, () => {
      setSession(null);
      setShowNewRequest(false);
      setKerkesat([]);
    });
  };

  // Tekstet e statusit dhe prioritetit sipas gjuhes se zgjedhur
  const statusText = (status: string) => {
    switch (status) {
      case 'ne_pritje':
        return t('status_ne_pritje');
      case 'ne_proces':
        return t('status_ne_proces');
      case 'perfunduar':
        return t('status_perfunduar');
      default:
        return status;
    }
  };

  const prioritetText = (prioriteti: string) => {
    switch (prioriteti) {
      case 'ulet':
        return t('prio_ulet');
      case 'normal':
        return t('prio_normal');
      case 'larte':
        return t('prio_larte');
      default:
        return prioriteti;
    }
  };

  // Numrat per filtrat (llogariten nga te dhenat reale)
  const eshteUrgjente = (k: Kerkesa) => k.prioriteti === 'larte' && k.statusi !== 'perfunduar';
  const numrat: Record<Filtri, number> = {
    aktive: kerkesat.filter((k) => k.statusi !== 'perfunduar').length,
    te_gjitha: kerkesat.length,
    urgjente: kerkesat.filter(eshteUrgjente).length,
    ne_pritje: kerkesat.filter((k) => k.statusi === 'ne_pritje').length,
    kryer: kerkesat.filter((k) => k.statusi === 'perfunduar').length,
  };

  const kerkesatEFiltruara = kerkesat.filter((k) =>
    filtri === 'aktive'
      ? k.statusi !== 'perfunduar'
      : filtri === 'urgjente'
        ? eshteUrgjente(k)
        : filtri === 'ne_pritje'
          ? k.statusi === 'ne_pritje'
          : filtri === 'kryer'
            ? k.statusi === 'perfunduar'
            : true
  );

  // Dhomat e fundit (pa perseritje) per zgjedhje te shpejte
  const dhomatEFundit = Array.from(new Set(kerkesat.map((k) => k.dhoma))).slice(0, 4);

  const emri = emriProfilit ?? emriIBukur(session?.user.email ?? '');

  // Kontrollimi i sesionit
  if (checkingAuth) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.accent} />
          <Text style={styles.message}>{t('checking_auth')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Shfaq Login nese nuk ka sesion
  if (!session) {
    return <LoginScreen />;
  }

  // Duke lexuar rolin
  if (roli === undefined) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.accent} />
          <Text style={styles.message}>{t('opening_panel')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  // M23: llogaria e caktivizuar nga administratori nuk hap asnje panel.
  if (caktivizuar) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <Text style={styles.noAccessTitle} accessibilityRole="header">
            {t('m23_deact_title')}
          </Text>
          <Text style={styles.message}>{t('m23_deact_body', { arsyeja: llogaria?.arsyeja ?? '—' })}</Text>
          <Pressable
            style={[styles.ghostButton, styles.retry]}
            onPress={() => {
              setRoli(undefined);
              setProvaERolit((n) => n + 1);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{t('m22_lic_check_again')}</Text>
          </Pressable>
          <Pressable
            style={[styles.ghostButton, styles.retry]}
            onPress={() => void handleLogout()}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{t('m6_no_access_sign_out')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // M22: pa licence te vlefshme nga Oda, mjeku dhe infermierja nuk hyjne.
  if (paLicence) {
    const skaduar = licenca?.statusi === 'SKADUAR';
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <Text style={styles.noAccessTitle} accessibilityRole="header">
            {t(skaduar ? 'm22_lic_expired_title' : 'm22_lic_missing_title')}
          </Text>
          <Text style={styles.message}>
            {t(roli === 'DOCTOR' ? 'm22_lic_body_doctor' : 'm22_lic_body_nurse')}
          </Text>
          {skaduar && licenca?.vlen_deri ? (
            <Text style={styles.message}>
              {t('m22_lic_expired_body', { numri: licenca.numri ?? '', data: shfaqDaten(licenca.vlen_deri) })}
            </Text>
          ) : null}
          <Pressable
            style={[styles.ghostButton, styles.retry]}
            onPress={() => {
              setRoli(undefined);
              setProvaERolit((n) => n + 1);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{t('m22_lic_check_again')}</Text>
          </Pressable>
          <Pressable
            style={[styles.ghostButton, styles.retry]}
            onPress={() => void handleLogout()}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{t('m6_no_access_sign_out')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // Infermieri dhe mjeku: moduli Mjek & Infermier (M5)
  if (roli && eshteRolKujdesi) {
    return (
      <KujdesiApp
        key={celesiIHapjes}
        roli={roli}
        userId={session.user.id}
        email={session.user.email ?? ''}
        onDil={() => void handleLogout()}
        ftesaId={ftesaId}
        vendKodi={vendKodi}
        hapja={hapja}
      />
    );
  }

  // M22: administratori ka panelin e vet (pasqyra e spitalit, stafi, licencat, dhomat, cilesimet).
  if (roli === 'ADMIN') {
    return (
      <AdminApp
        key={celesiIHapjes}
        emri={emri}
        onDil={() => void handleLogout()}
        kodiQR={vendKodi}
        hapDhomat={hapja?.lloji === 'dhomat'}
      />
    );
  }

  // M33: recepsionisti (regjistrimi, terminet, pritorja, arka); pa asnje te dhene klinike.
  if (roli === 'RECEPTIONIST') {
    return <RecepsioniApp emri={emri} onDil={() => void handleLogout()} />;
  }

  // M35: barnatorja e spitalit (urdhrat e terapise, stoku DEMO); pa kartela dhe pa diagnoza.
  if (roli === 'PHARMACIST') {
    return <BarnatorjaApp emri={emri} onDil={() => void handleLogout()} />;
  }

  // Pacienti (M10): vetem panelin e vet; lidhja me shtratin verifikohet ne server.
  if (roli === 'PATIENT') {
    return (
      <PacientiApp
        key={celesiIHapjes}
        onDil={() => void handleLogout()}
        ftesaId={ftesaId}
        vendKodi={vendKodi}
        hapKerkesat={hapja?.lloji === 'kerkesat_e_mia'}
      />
    );
  }

  // Pa rol te stafit: nuk hapet asnje panel (fail closed).
  if (!kaQasjeNePastrim) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <Text style={styles.noAccessTitle} accessibilityRole="header">
            {gabimNeRol ? t('m5_load_failed') : t('m6_no_access_title')}
          </Text>
          <Text style={styles.message}>
            {gabimNeRol ? t('m5_try_again') : t('m6_no_access_body')}
          </Text>
          {gabimNeRol && (
            <Pressable
              style={[styles.ghostButton, styles.retry]}
              onPress={() => {
                setRoli(undefined);
                setProvaERolit((n) => n + 1);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.ghostButtonText}>{t('m5_retry_btn')}</Text>
            </Pressable>
          )}
          <Pressable
            style={[styles.ghostButton, styles.retry]}
            onPress={() => void handleLogout()}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{t('m6_no_access_sign_out')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // Shfaq formularin per kerkese te re
  if (showNewRequest) {
    return (
      <TemaERolit roli="pastrim">
      <NewRequestScreen
        dhomatEFundit={dhomatEFundit}
        llojiFillestar={llojiFillestar}
        onCancel={() => {
          setShowNewRequest(false);
          setLlojiFillestar(undefined);
        }}
        onSuccess={() => {
          setShowNewRequest(false);
          setLlojiFillestar(undefined);
          void merrKerkesat();
        }}
      />
      </TemaERolit>
    );
  }

  const hapKerkesen = (lloji?: string) => {
    setLlojiFillestar(lloji);
    setShowNewRequest(true);
  };

  const ora = new Date().getHours();
  const pershendetja =
    ora < 12 ? t('greeting_morning') : ora < 18 ? t('greeting_afternoon') : t('greeting_evening');

  const FILTRAT: { value: Filtri; label: string; ngjyra: string }[] = [
    { value: 'aktive', label: t('filter_active'), ngjyra: c.accent },
    { value: 'urgjente', label: t('filter_urgent'), ngjyra: c.danger },
    { value: 'ne_pritje', label: t('filter_pending'), ngjyra: c.warning },
    { value: 'kryer', label: t('filter_done'), ngjyra: c.success },
    { value: 'te_gjitha', label: t('filter_all'), ngjyra: c.textFaint },
  ];

  const LLOJET_E_SHPEJTA: { id: EmriIkones; label: CelesiTekstit; ngjyra: string }[] = [
    { id: 'pastrim', label: 'type_cleaning', ngjyra: c.accent },
    { id: 'carcafe', label: 'type_sheets', ngjyra: c.info },
    { id: 'derdhje', label: 'type_spill', ngjyra: c.warning },
    { id: 'mbeturina', label: 'type_trash', ngjyra: c.success },
  ];

  // Shenon kerkesen si te kryer (RLS lejon vetem pronarin). Pas konfirmimit
  // kerkesa largohet nga lista "Aktive" dhe ruhet te "Kryer".
  // Ndryshon statusin e kerkeses (RLS lejon vetem pronarin):
  // "perfunduar" e largon nga lista Aktive, "ne_pritje" e kthen mbrapsht.
  const ndryshoStatusin = async (id: string, statusiIRi: 'perfunduar' | 'ne_pritje') => {
    if (!kaLidhje()) return; // UX-S0 (R-03)
    setPerTuKryer(null);
    setDukeKryer(id);
    try {
      const { error: gabimi } = await supabase
        .from('kerkesat_pastrimit')
        .update({ statusi: statusiIRi })
        .eq('id', id);
      if (gabimi) throw new Error(gabimi.message);
      await merrKerkesat();
    } catch (err) {
      njofto(t('err_title'), err instanceof Error ? err.message : t('action_failed'));
    } finally {
      setDukeKryer(null);
    }
  };

  // Radha e perbashket (V-2): marrja dhe kryerja vetem me RPC; serveri refuzon nese e mori dikush tjeter.
  const veprimPerbashket = async (id: string, fn: () => Promise<unknown>) => {
    if (!kaLidhje()) return; // UX-S0 (R-03)
    setPerTuKryer(null);
    setDukeKryer(id);
    try {
      await fn();
    } catch (err) {
      njofto(t('err_title'), err instanceof Error ? err.message : t('action_failed'));
    } finally {
      setDukeKryer(null);
      await merrKerkesat();
    }
  };
  const konfirmoKryerjen = (k: Kerkesa) =>
    veprimiIPastruesit(k, session.user.id) === 'kryeje'
      ? veprimPerbashket(k.id, () => perfundoPastrimin(k.id))
      : ndryshoStatusin(k.id, 'perfunduar');

  // Dritarja e konfirmimit brenda aplikacionit (punon njesoj ne telefon dhe web).
  const dritarjaEKonfirmimit = (
    <Modal
      visible={perTuKryer !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setPerTuKryer(null)}
    >
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setPerTuKryer(null)} />
        <View style={styles.modalCard}>
          <View style={styles.modalIcon}>
            <Text style={styles.modalIconText}>✓</Text>
          </View>
          <Text style={styles.modalTitle}>{t('done_title')}</Text>
          {perTuKryer ? (
            <Text style={styles.modalRoom}>
              {t('room')} {perTuKryer.dhoma} · {perTuKryer.pershkrimi}
            </Text>
          ) : null}
          <Text style={styles.modalBody}>{t('done_body')}</Text>
          <View style={styles.modalActions}>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.ghostButton, styles.modalButton, pressed && styles.pressed]}
              onPress={() => setPerTuKryer(null)}
            >
              <Text style={styles.ghostButtonText}>{t('no')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.successButton, styles.modalButton, pressed && styles.pressed]}
              onPress={() => perTuKryer && void konfirmoKryerjen(perTuKryer)}
            >
              <Text style={styles.successButtonText}>{t('yes_done')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );

  const pamjaEStatusit = (k: Kerkesa) => {
    if (k.statusi === 'perfunduar') return { fg: c.success, bg: c.successSoft };
    if (k.prioriteti === 'larte') return { fg: c.danger, bg: c.dangerSoft };
    if (k.statusi === 'ne_proces') return { fg: c.info, bg: c.infoSoft };
    return { fg: c.warning, bg: c.warningSoft };
  };

  // ------------------------------------------------------------
  // Pjeset e perbashketa (telefon + laptop)
  // ------------------------------------------------------------

  const pershendetjaTekst = (
    <View style={styles.flex}>
      <Text style={styles.date}>{dataESotme(t('days'), t('months'))}</Text>
      <Text style={styles.greeting} numberOfLines={eGjere ? 1 : 2}>
        {pershendetja}
        {emri ? `, ${emri}` : ''}
      </Text>
    </View>
  );

  const kokaETitullit = eGjere ? (
    <View style={styles.titleRow}>
      {pershendetjaTekst}
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        onPress={() => hapKerkesen()}
      >
        <Text style={styles.primaryButtonText}>{t('new_request')}</Text>
      </Pressable>
    </View>
  ) : (
    <View style={[styles.mobileHeader, styles.heroBg, { paddingTop: insets.top + 12 }]}>
      <View style={styles.mobileTopBar}>
        <View style={[styles.brand, styles.brandMobile]}>
          <Logo size={30} />
          <Text style={[styles.brandText, styles.heroText]}>
            HospitalFlow <Text style={{ color: c.brandOne }}>One</Text>
          </Text>
        </View>
        {/* Njesoj si te mjeku dhe infermierja: nje buton rregullimesh. */}
        <Pressable
          style={({ pressed }) => [styles.heroIconBtn, pressed && styles.pressed]}
          onPress={() => setRregullimet(true)}
          accessibilityRole="button"
          accessibilityLabel={t('m5_settings')}
          hitSlop={12}
        >
          <Ikona emri="rregullime" ngjyra="#FFFFFF" madhesia={18} />
        </Pressable>
      </View>
      <TemaERolit roli="pastrim">
        <Rregullimet
          hapur={rregullimet}
          onMbyll={() => setRregullimet(false)}
          roli={t('m5_rl_staff')}
          inicialet={inicialetE(emri, 'HF')}
          onDil={() => void handleLogout()}
        />
      </TemaERolit>
      <View style={styles.heroGreet}>
        <View style={styles.heroAvatar}>
          <Text style={styles.heroAvatarText}>{inicialetE(emri, 'HF')}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={[styles.date, styles.heroMuted]}>
            {t('m5_rl_staff')} · {dataESotme(t('days'), t('months'))}
          </Text>
          <Text style={[styles.greeting, styles.heroText]} numberOfLines={2}>
            {pershendetja}
            {emri ? `, ${emri}` : ''}
          </Text>
        </View>
      </View>
    </View>
  );

  const kpi = (
    <View style={styles.kpis}>
      {FILTRAT.slice(0, 4).map((f) => (
        <Pressable
          accessibilityRole="button"
          key={f.value}
          onPress={() => setFiltri(f.value)}
          style={[styles.kpi, filtri === f.value && { borderColor: f.ngjyra }]}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>
            {f.label}
          </Text>
          <Text style={[styles.kpiValue, { color: f.value === 'aktive' ? c.text : f.ngjyra }]}>
            {loading ? '–' : numrat[f.value]}
          </Text>
        </Pressable>
      ))}
    </View>
  );

  const veprimeTeShpejta = (
    <View style={styles.quick}>
      <Text style={styles.sectionLabel}>{t('quick_title')}</Text>
      <View style={styles.quickRow}>
        {LLOJET_E_SHPEJTA.map((l) => (
          <Pressable
            key={l.id}
            style={({ pressed }) => [styles.quickButton, pressed && styles.pressed]}
            onPress={() => hapKerkesen(l.id)}
            accessibilityRole="button"
            accessibilityLabel={t(l.label)}
          >
            <View style={styles.quickIcon}>
              <Ikona emri={l.id} ngjyra={c.accent} madhesia={17} />
            </View>
            <Text style={styles.quickText} numberOfLines={1}>
              {t(l.label)}
            </Text>
            <Text style={styles.quickPlus}>+</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  const filtrat = (
    <View style={styles.tabsRow}>
      <View style={styles.tabs}>
        {FILTRAT.map((f) => {
          const aktiv = filtri === f.value;
          return (
            <Pressable
              accessibilityRole="button"
              key={f.value}
              onPress={() => setFiltri(f.value)}
              style={[styles.tab, aktiv && styles.tabActive]}
            >
              <Text style={[styles.tabText, aktiv && styles.tabTextActive]}>
                {f.label} <Text style={styles.tabCount}>{loading ? '' : numrat[f.value]}</Text>
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable accessibilityRole="button" onPress={() => void merrKerkesat()} hitSlop={12} style={ZONA_E_PREKJES}>
        <Text style={styles.refreshText}>{t('refresh')}</Text>
      </Pressable>
    </View>
  );

  const gjendja = () => {
    if (loading) {
      return (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={c.accent} />
          <Text style={styles.message}>{t('loading')}</Text>
        </View>
      );
    }
    if (error) {
      return (
        <View style={styles.stateBox}>
          <Text style={styles.stateTitle}>{t('error_title')}</Text>
          <Text style={styles.message}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.primaryButton, styles.retry, pressed && styles.pressed]}
            onPress={() => void merrKerkesat()}
          >
            <Text style={styles.primaryButtonText}>{t('retry')}</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.stateBox}>
        <Text style={styles.stateTitle}>{t('empty_title')}</Text>
        <Text style={styles.message}>
          {kerkesat.length === 0 ? t('empty_body') : t('empty_filter')}
        </Text>
      </View>
    );
  };

  const butoniKryer = (item: Kerkesa) => {
    const v = veprimiIPastruesit(item, session.user.id);
    if (v === 'merre') {
      return (
        <Pressable
          style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
          onPress={() => void veprimPerbashket(item.id, () => merrPastrimin(item.id))}
          disabled={dukeKryer === item.id}
          accessibilityRole="button"
        >
          {dukeKryer === item.id ? (
            <ActivityIndicator size="small" color={c.accent} />
          ) : (
            <Text style={[styles.doneButtonText, { color: c.accent }]}>{t('m15_take')}</Text>
          )}
        </Pressable>
      );
    }
    if (v === 'fillo') {
      return (
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Pressable
            style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
            onPress={() => void veprimPerbashket(item.id, () => filloPastrimin(item.id))}
            disabled={dukeKryer === item.id}
            accessibilityRole="button"
          >
            {dukeKryer === item.id ? (
              <ActivityIndicator size="small" color={c.accent} />
            ) : (
              <Text style={[styles.doneButtonText, { color: c.accent }]}>{t('m16_start')}</Text>
            )}
          </Pressable>
          {butoniLesho(item)}
        </View>
      );
    }
    if (v === 'e_marre') return <Text style={styles.timeCell}>{t('m15_taken_other')}</Text>;
    if (v === 'asnje') return null;
    if (v === 'kryeje') {
      return (
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          {butoniPersonal(item)}
          {butoniLesho(item)}
        </View>
      );
    }
    return butoniPersonal(item);
  };

  // M17 (A5): pastruesi qe e mori e kthen ne radhe, qe ta marre nje koleg.
  const butoniLesho = (item: Kerkesa) => (
    <Pressable
      onPress={() => void veprimPerbashket(item.id, () => leshoPastrimin(item.id))}
      disabled={dukeKryer === item.id}
      accessibilityRole="button"
      hitSlop={12} style={ZONA_E_PREKJES}>
      <Text style={{ color: c.textMuted, fontSize: 13, fontWeight: '600' }}>{t('m17_release')}</Text>
    </Pressable>
  );

  // Burimi i kerkeses ne radhen e perbashket (pa emer pacienti).
  const burimiIKerkeses = (item: Kerkesa) =>
    item.burimi === 'PACIENT' || item.burimi === 'STAF' ? (
      <Text style={{ color: c.info, fontSize: 13, fontWeight: '600' }}>
        {item.burimi === 'PACIENT' ? t('m15_from_patient') : t('m15_from_staff')}
      </Text>
    ) : null;

  const butoniPersonal = (item: Kerkesa) =>
    item.statusi !== 'perfunduar' ? (
      <Pressable
        style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
        onPress={() => setPerTuKryer(item)}
        disabled={dukeKryer === item.id}
        accessibilityRole="button"
      >
        {dukeKryer === item.id ? (
          <ActivityIndicator size="small" color={c.success} />
        ) : (
          <Text style={styles.doneButtonText}>{t('mark_done')}</Text>
        )}
      </Pressable>
    ) : (
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
        onPress={() => void ndryshoStatusin(item.id, 'ne_pritje')}
        disabled={dukeKryer === item.id}
      >
        {dukeKryer === item.id ? (
          <ActivityIndicator size="small" color={c.textMuted} />
        ) : (
          <Text style={styles.reopenButtonText}>{t('reopen')}</Text>
        )}
      </Pressable>
    );

  // "Si të shkoj?": rruga me tekst deri te dhoma e kerkeses, vetem kur dhoma njihet ne strukture.
  const udhezimi = (item: Kerkesa) => {
    const dhoma = gjejDhomen(lokacionet, item.dhoma);
    if (!dhoma) return null;
    const rruga = rrugaNgaLista(lokacionet, dhoma);
    const hapat = rruga
      .map((l, i) => `${i + 1}. ${l.emri}${l.udhezimet ? ` — ${l.udhezimet}` : ''}`)
      .concat(rrugaPaShkalle(rruga) ? [] : [t('m13_has_steps')])
      .join('\n');
    return (
      <Pressable
        onPress={() => njofto(t('m13_route_to', { dhoma: item.dhoma }), hapat)}
        accessibilityRole="button"
        accessibilityLabel={`${t('m13_how_to_get')} ${item.dhoma}`}
        hitSlop={12} style={ZONA_E_PREKJES}>
        <Text style={{ color: c.accent, fontSize: 13, fontWeight: '600' }}>{t('m13_how_to_get')}</Text>
      </Pressable>
    );
  };

  const statusi = (item: Kerkesa) => {
    const p = pamjaEStatusit(item);
    return (
      <View style={[styles.pill, { backgroundColor: p.bg }]}>
        <View style={[styles.pillDot, { backgroundColor: p.fg }]} />
        <Text style={[styles.pillText, { color: p.fg }]}>{statusText(item.statusi)}</Text>
      </View>
    );
  };

  const prioriteti = (item: Kerkesa) => (
    <Text
      style={[
        styles.prio,
        { color: item.prioriteti === 'larte' ? c.danger : c.textMuted },
      ]}
    >
      {prioritetText(item.prioriteti)}
    </Text>
  );

  const lista = loading || error ? [] : kerkesatEFiltruara;

  // ------------------------------------------------------------
  // Laptop: menu anesore + tabele
  // ------------------------------------------------------------
  if (eGjere) {
    return (
      <View style={[styles.container, styles.desktop]}>
        <View style={styles.sidebar}>
          <View style={styles.brand}>
            <Logo size={32} />
            <Text style={styles.brandText}>HospitalFlow</Text>
          </View>
          {[
            { celesi: 'kreu', label: t('nav_requests'), numri: loading ? '' : String(numrat.aktive) },
            { celesi: 'dhomat', label: t('m16_tab_rooms') },
          ].map((x) => {
            // 'pasqyra' dhe 'profili' (vetem telefon) ne laptop shfaqen si kerkesat.
            const aktiv = x.celesi === 'kreu' ? !SKEDAT_E_LAPTOPIT.includes(skedaPastrimit) : skedaPastrimit === x.celesi;
            return (
              <Pressable
                key={x.celesi}
                style={[styles.navItem, aktiv && styles.navItemActive]}
                onPress={() => setSkedaPastrimit(x.celesi)}
                accessibilityRole="button"
              >
                <View style={[styles.navDot, { backgroundColor: c.accent }]} />
                <Text style={[styles.navText, aktiv && styles.navTextActive]}>{x.label}</Text>
                {'numri' in x ? <Text style={styles.navCount}>{x.numri}</Text> : null}
              </Pressable>
            );
          })}
          <View style={styles.flex} />
          <View style={styles.sidebarFooter}>
            <View style={styles.headerActions}>
              <ZgjedhesiGjuhes />
              <ButoniTemes />
            </View>
            <View style={styles.userRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{emri.slice(0, 2).toUpperCase() || 'HF'}</Text>
              </View>
              <Text style={styles.userName} numberOfLines={1}>
                {emri}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => void handleLogout()} hitSlop={12} style={ZONA_E_PREKJES}>
                <Text style={styles.logoutLink}>{t('logout')}</Text>
              </Pressable>
            </View>
          </View>
        </View>

        {skedaPastrimit === 'dhomat' ? (
          <View style={styles.flex}>
            <TemaERolit roli="pastrim">
              <DhomatMeStatus
              pastruesi
              kodiQR={vendKodi}
            />
            </TemaERolit>
          </View>
        ) : (
          <>
            {dritarjaEKonfirmimit}
            <ScrollView style={styles.flex} contentContainerStyle={styles.desktopMain}>
              {kokaETitullit}
          {kpi}
          {veprimeTeShpejta}
          {filtrat}

          <View style={styles.table}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colRoom]}>{t('room')}</Text>
              <Text style={[styles.th, styles.colDesc]}>{t('description')}</Text>
              <Text style={[styles.th, styles.colStatus]}>{t('col_status')}</Text>
              <Text style={[styles.th, styles.colPrio]}>{t('priority')}</Text>
              <Text style={[styles.th, styles.colTime]}>{t('col_time')}</Text>
              <View style={styles.colAction} />
            </View>
            {lista.length === 0
              ? gjendja()
              : lista.map((item, i) => (
                  <View key={item.id} style={[styles.tr, i < lista.length - 1 && styles.trBorder]}>
                    <View style={styles.colRoom}>
                      <Text style={[styles.td, styles.roomCell]}>{item.dhoma}</Text>
                      {udhezimi(item)}
                      {burimiIKerkeses(item)}
                    </View>
                    <Text style={[styles.td, styles.colDesc]} numberOfLines={1}>
                      {item.pershkrimi}
                    </Text>
                    <View style={styles.colStatus}>{statusi(item)}</View>
                    <View style={styles.colPrio}>{prioriteti(item)}</View>
                    <Text style={[styles.td, styles.colTime, styles.timeCell]}>
                      {kohaMePare(item.created_at, t)}
                    </Text>
                    <View style={styles.colAction}>{butoniKryer(item)}</View>
                  </View>
                ))}
          </View>
            </ScrollView>
          </>
        )}
      </View>
    );
  }

  // ------------------------------------------------------------
  // Telefon: liste kompakte
  // ------------------------------------------------------------
  // Dhomat me me shume kerkesa (te dhena reale).
  const sipasDhomes = Object.entries(
    kerkesat.reduce<Record<string, number>>((acc, k) => {
      acc[k.dhoma] = (acc[k.dhoma] ?? 0) + 1;
      return acc;
    }, {})
  )
    .map(([dhoma, n]) => ({ dhoma, n }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 5);

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <View style={styles.flex}>
        {skedaPastrimit === 'dhomat' ? (
          <TemaERolit roli="pastrim">
            <DhomatMeStatus
              pastruesi
              kodiQR={vendKodi}
            />
          </TemaERolit>
        ) : skedaPastrimit === 'pasqyra' ? (
          <TemaERolit roli="pastrim">
            <PasqyraEPastrimit numrat={numrat} dhomat={sipasDhomes} />
          </TemaERolit>
        ) : skedaPastrimit === 'profili' ? (
          <TemaERolit roli="pastrim">
            <FaqjaEProfilit
              emri={emri}
              roli={t('m5_rl_staff')}
              inicialet={inicialetE(emri, 'HF')}
              onDil={() => void handleLogout()}
            />
          </TemaERolit>
        ) : (
          <>
          {dritarjaEKonfirmimit}
          <FlatList
            data={lista}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.mobileList}
            ListHeaderComponent={
              <View>
                {kokaETitullit}
                {kpi}
                {veprimeTeShpejta}
                {filtrat}
              </View>
            }
            ListEmptyComponent={gjendja()}
            refreshing={false}
            onRefresh={() => void merrKerkesat()}
            renderItem={({ item }) => (
              <View style={styles.mobileRow}>
                <View style={styles.mobileRowTop}>
                  <Text style={styles.roomCell}>
                    {t('room')} {item.dhoma}
                  </Text>
                  <Text style={styles.timeCell}>{kohaMePare(item.created_at, t)}</Text>
                </View>
                <Text style={styles.mobileDesc} numberOfLines={2}>
                  {item.pershkrimi}
                </Text>
                {/* Etiketat kalojne ne rresht te ri kur s'kane vend; butoni ka rreshtin e vet, qe te mos dale nga karta. */}
                <View style={styles.mobileMeta}>
                  <View>{statusi(item)}</View>
                  {prioriteti(item)}
                  {udhezimi(item)}
                  {burimiIKerkeses(item)}
                </View>
                <View style={styles.mobileAction}>{butoniKryer(item)}</View>
              </View>
            )}
          />

          <View style={styles.fabWrap}>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
              onPress={() => hapKerkesen()}
            >
              <Text style={styles.primaryButtonText}>{t('new_request')}</Text>
            </Pressable>
          </View>
          </>
        )}
      </View>
      <TemaERolit roli="pastrim">
        <ShiritiPoshte
          aktive={skedaPastrimit}
          onZgjidh={(k) => {
            setSkedaPastrimit(k);
            // Pas punes te dhomat, radha lexohet perseri.
            if (k === 'kreu') void merrKerkesat();
          }}
          skedat={[
            { celesi: 'kreu', label: t('m6_tab_home'), ikona: 'shtepi' },
            { celesi: 'dhomat', label: t('m16_tab_rooms'), ikona: 'carcafe' },
            { celesi: 'pasqyra', label: t('m6_tab_overview'), ikona: 'grafik' },
            { celesi: 'profili', label: t('m6_tab_profile'), ikona: 'pacient' },
          ]}
        />
      </TemaERolit>
    </SafeAreaView>
  );
}

type Filtri = 'aktive' | 'urgjente' | 'ne_pritje' | 'kryer' | 'te_gjitha';

// Faqet qe kane ekran te vetin ne laptop; te tjerat shfaqin tabelen e kerkesave.
const SKEDAT_E_LAPTOPIT = ['dhomat'];

// Ne web perdoret window.alert per gabimet; ne telefon Alert.
function njofto(titulli: string, teksti: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulli}\n\n${teksti}`);
  } else {
    Alert.alert(titulli, teksti);
  }
}

// "erza.zejnullahu@umib.net" -> "Erza"
function emriIBukur(email: string) {
  const pjesa = email.split('@')[0]?.split(/[._-]/)[0] ?? '';
  return pjesa ? pjesa.charAt(0).toUpperCase() + pjesa.slice(1) : '';
}

function dataESotme(ditet: string, muajt: string) {
  const d = new Date();
  const dita = ditet.split(',')[d.getDay()];
  const muaji = muajt.split(',')[d.getMonth()];
  return `${dita}, ${d.getDate()} ${muaji}`;
}

// Koha relative, p.sh. "10 min"
function kohaMePare(
  dataISO: string,
  t: (k: 'ago_now' | 'ago_min' | 'ago_h' | 'ago_d', v?: Record<string, number>) => string
) {
  const ms = Date.now() - new Date(dataISO).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return t('ago_now');
  if (min < 60) return t('ago_min', { n: min });
  const ore = Math.floor(min / 60);
  if (ore < 24) return t('ago_h', { n: ore });
  return t('ago_d', { n: Math.floor(ore / 24) });
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { opacity: 0.85 },
    container: { flex: 1, backgroundColor: c.background },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    message: { fontSize: 14, color: c.textMuted, marginTop: 6, textAlign: 'center', lineHeight: 20 },

    // Laptop
    desktop: { flexDirection: 'row' },
    sidebar: {
      width: 230,
      backgroundColor: c.sidebar,
      borderRightWidth: 1,
      borderRightColor: c.border,
      paddingHorizontal: 14,
      paddingVertical: 18,
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 22, paddingHorizontal: 6 },
    brandMark: {
      width: 28,
      height: 28,
      borderRadius: 8,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandMarkText: { color: c.primaryText, fontSize: 12, fontWeight: '800' },
    brandText: { color: c.text, fontSize: 15, fontWeight: '700' },
    navItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      paddingVertical: 9,
      paddingHorizontal: 10,
      borderRadius: 8,
    },
    navItemActive: { backgroundColor: c.accentSoft },
    navDot: { width: 7, height: 7, borderRadius: 4 },
    navText: { flex: 1, color: c.textMuted, fontSize: 14, fontWeight: '500' },
    navTextActive: { color: c.text, fontWeight: '600' },
    navCount: { color: c.textFaint, fontSize: 12, fontWeight: '600' },
    sidebarFooter: { gap: 14, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 14 },
    userRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    avatar: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { color: c.accent, fontSize: 12, fontWeight: '700' },
    userName: { flex: 1, color: c.text, fontSize: 13, fontWeight: '600' },
    logoutLink: { color: c.textMuted, fontSize: 13, fontWeight: '600' },
    desktopMain: { padding: 28, paddingBottom: 48, maxWidth: 1180, width: '100%' },

    // Koka
    mobileHeader: { marginBottom: 16, gap: 14 },
    heroBg: {
      backgroundColor: c.loginBg,
      ...(Platform.OS === 'web'
        ? ({ backgroundImage: c.loginGradient } as object)
        : { experimental_backgroundImage: c.loginGradient }),
      marginHorizontal: -16,
      marginTop: -16,
      paddingHorizontal: 16,
      paddingBottom: 24,
      borderBottomLeftRadius: 28,
      borderBottomRightRadius: 28,
    },
    heroText: { color: '#FFFFFF' },
    heroIconBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.14)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.25)',
    },
    heroGreet: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    heroAvatar: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.16)',
      borderWidth: 1.5,
      borderColor: 'rgba(255,255,255,0.4)',
    },
    heroAvatarText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
    heroMuted: { color: 'rgba(255,255,255,0.72)' },
    mobileTopBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    brandMobile: { marginBottom: 0, paddingHorizontal: 0 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
    date: { color: c.textFaint, fontSize: 13, marginBottom: 2 },
    greeting: { color: c.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    primaryButton: {
      backgroundColor: c.primary,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 10,
      alignItems: 'center',
    },
    primaryButtonText: { color: c.primaryText, fontSize: 14, fontWeight: '700' },
    ghostButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    ghostButtonText: { color: c.text, fontSize: 13, fontWeight: '600' },
    retry: { marginTop: 16 },
    noAccessTitle: { fontSize: 18, fontWeight: '700', color: c.text, textAlign: 'center' },

    // KPI
    kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
    kpi: {
      flexGrow: 1,
      flexBasis: 140,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    kpiLabel: { color: c.textFaint, fontSize: 12, fontWeight: '500' },
    kpiValue: { fontSize: 24, fontWeight: '700', marginTop: 2, letterSpacing: -0.5 },

    // Veprime te shpejta
    quick: { marginBottom: 18 },
    sectionLabel: { color: c.textMuted, fontSize: 13, fontWeight: '600', marginBottom: 8 },
    quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    quickButton: {
      flexGrow: 1,
      flexBasis: 140,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingVertical: 11,
      paddingHorizontal: 9,
    },
    quickIcon: {
      width: 30,
      height: 30,
      borderRadius: 8,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickText: { flex: 1, color: c.text, fontSize: 14, fontWeight: '600' },
    quickPlus: { color: c.textFaint, fontSize: 16, fontWeight: '600' },

    // Filtrat
    tabsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      marginBottom: 10,
      flexWrap: 'wrap',
    },
    tabs: {
      flexShrink: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      backgroundColor: c.surfaceAlt,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      padding: 3,
    },
    tab: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 7 },
    tabActive: { backgroundColor: c.surface, shadowColor: c.shadow, shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    tabText: { color: c.textMuted, fontSize: 13, fontWeight: '600' },
    tabTextActive: { color: c.text },
    tabCount: { color: c.textFaint, fontWeight: '500' },
    refreshText: { color: c.accent, fontSize: 13, fontWeight: '600' },

    // Tabela (laptop)
    table: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 12, overflow: 'hidden' },
    tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16, gap: 12 },
    trBorder: { borderBottomWidth: 1, borderBottomColor: c.borderSoft },
    thead: { backgroundColor: c.surfaceAlt, borderBottomWidth: 1, borderBottomColor: c.border, paddingVertical: 9 },
    th: { color: c.textFaint, fontSize: 12, fontWeight: '600' },
    td: { color: c.textMuted, fontSize: 14 },
    colRoom: { width: 110 },
    colDesc: { flex: 1 },
    colStatus: { width: 130 },
    colPrio: { width: 90 },
    colTime: { width: 70 },
    colAction: { width: 110, alignItems: 'flex-end' },
    roomCell: { color: c.text, fontSize: 15, fontWeight: '700' },
    timeCell: { color: c.textFaint, fontSize: 12, fontWeight: '500' },

    // Etiketat
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      paddingVertical: 3,
      paddingHorizontal: 9,
      borderRadius: 999,
    },
    pillDot: { width: 6, height: 6, borderRadius: 3 },
    pillText: { fontSize: 12, fontWeight: '600' },
    prio: { fontSize: 13, fontWeight: '500' },
    doneButton: {
      paddingVertical: 6,
      paddingHorizontal: 11,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      minWidth: 84,
      alignItems: 'center',
    },
    doneButtonText: { color: c.success, fontSize: 12, fontWeight: '700' },
    reopenButtonText: { color: c.textMuted, fontSize: 12, fontWeight: '700' },

    // Telefon
    mobileList: { padding: 16, paddingBottom: 110 },
    mobileRow: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 14,
      marginBottom: 10,
    },
    mobileRowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    mobileDesc: { color: c.textMuted, fontSize: 14, marginTop: 2, lineHeight: 20 },
    mobileMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, rowGap: 6, marginTop: 10 },
    mobileAction: { alignItems: 'flex-end', marginTop: 8 },
    fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 14 },
    fab: {
      backgroundColor: c.primary,
      paddingVertical: 15,
      borderRadius: 999,
      alignItems: 'center',
      shadowColor: c.shadow,
      shadowOpacity: 0.2,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 5,
    },

    // Dritarja e konfirmimit
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(8, 20, 33, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    modalCard: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: c.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      padding: 22,
      alignItems: 'center',
    },
    modalIcon: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: c.successSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    modalIconText: { color: c.success, fontSize: 22, fontWeight: '800' },
    modalTitle: { color: c.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
    modalRoom: { color: c.text, fontSize: 14, fontWeight: '600', marginTop: 8, textAlign: 'center' },
    modalBody: { color: c.textMuted, fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: 'center' },
    modalActions: { flexDirection: 'row', gap: 10, marginTop: 20, alignSelf: 'stretch' },
    modalButton: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
    successButton: { backgroundColor: c.success, borderRadius: 10 },
    successButtonText: { color: c.onSuccess, fontSize: 14, fontWeight: '700' },

    // Gjendjet
    stateBox: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24 },
    stateTitle: { color: c.text, fontSize: 16, fontWeight: '700' },
  });
