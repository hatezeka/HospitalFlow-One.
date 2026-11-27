
import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';

import {
  ActivityIndicator,
  Alert,
  Platform,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import LoginScreen from '../components/auth/LoginScreen';
import NewRequestScreen from '../components/NewRequestScreen';
import { supabase } from '../../lib/supabase';
import { HF, Radius } from '@/constants/theme';
import KujdesiApp, { ROLET_E_KUJDESIT } from '../features/kujdesi/KujdesiApp';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import { merrRolin, type Roli } from '../features/kujdesi/api';

type Kerkesa = {
  id: string;
  dhoma: string;
  pershkrimi: string;
  prioriteti: string;
  statusi: string;
  created_at: string;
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
  const [duke_kryer, setDukeKryer] = useState<string | null>(null);
  const { t } = useGjuha();

  // Roli nga tabela user_roles: undefined = ende po lexohet, null = pa rol.
  const [roli, setRoli] = useState<Roli | null | undefined>(undefined);

  useEffect(() => {
    if (!session) {
      setRoli(undefined);
      return;
    }

    let aktiv = true;
    merrRolin(session.user.id)
      .then((r) => {
        if (aktiv) setRoli(r);
      })
      .catch((err) => {
        // Pa tabele user_roles ose pa rol: vazhdon me rrjedhen e pastrimit.
        console.error('Roli nuk u lexua:', err instanceof Error ? err.message : err);
        if (aktiv) setRoli(null);
      });

    return () => {
      aktiv = false;
    };
  }, [session]);

  const eshteRolKujdesi = !!roli && ROLET_E_KUJDESIT.includes(roli);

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
  const merrKerkesat = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const { data, error: supabaseError } = await supabase
        .from('kerkesat_pastrimit')
        .select(
          'id, dhoma, pershkrimi, prioriteti, statusi, created_at'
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
      setError(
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
    if (session && roli !== undefined && !eshteRolKujdesi) {
      void merrKerkesat();
    }
  }, [session, roli, eshteRolKujdesi, merrKerkesat]);

  // Dalja nga llogaria
  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error('Gabim gjate daljes:', error.message);
      return;
    }

    setSession(null);
    setShowNewRequest(false);
    setKerkesat([]);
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
  const dhomatEFundit = Array.from(
    new Set(kerkesat.map((k) => k.dhoma))
  ).slice(0, 4);

  const emri = emriIBukur(session?.user.email ?? '');

  // Kontrollimi i sesionit
  if (checkingAuth) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={HF.accent} />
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
          <ActivityIndicator size="large" color={HF.accent} />
          <Text style={styles.message}>{t('opening_panel')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Infermieri dhe mjeku: moduli Mjek & Infermier (M5)
  if (roli && eshteRolKujdesi) {
    return (
      <KujdesiApp
        roli={roli}
        userId={session.user.id}
        email={session.user.email ?? ''}
        onDil={() => void handleLogout()}
      />
    );
  }

  // Shfaq formularin per kerkese te re
  if (showNewRequest) {
    return (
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
    { value: 'aktive', label: t('filter_active'), ngjyra: HF.accent },
    { value: 'urgjente', label: t('filter_urgent'), ngjyra: HF.danger },
    { value: 'ne_pritje', label: t('filter_pending'), ngjyra: HF.warning },
    { value: 'kryer', label: t('filter_done'), ngjyra: HF.success },
    { value: 'te_gjitha', label: t('filter_all'), ngjyra: HF.textMuted },
  ];

  // Shenon kerkesen si te kryer (RLS lejon vetem pronarin). Pas konfirmimit
  // kerkesa largohet nga lista "Aktive" dhe ruhet te "Kryer".
  const shenoSiTeKryer = async (id: string) => {
    const poKonfirmon = await konfirmo(t('done_title'), t('done_body'), t('yes_done'), t('no'));
    if (!poKonfirmon) return;

    setDukeKryer(id);
    try {
      const { error: gabimi } = await supabase
        .from('kerkesat_pastrimit')
        .update({ statusi: 'perfunduar' })
        .eq('id', id);
      if (gabimi) throw new Error(gabimi.message);
      await merrKerkesat();
    } catch (err) {
      njofto(t('err_title'), err instanceof Error ? err.message : t('action_failed'));
    } finally {
      setDukeKryer(null);
    }
  };

  const koka = (
  <View style={styles.hero}>
    <SafeAreaView edges={['top']}>
      <View style={styles.heroTop}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{emri.slice(0, 2).toUpperCase() || 'HF'}</Text>
        </View>
        <View style={styles.heroActions}>
          <ZgjedhesiGjuhes />
          <Pressable
            style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed]}
            onPress={() => void handleLogout()}
          >
            <Text style={styles.logoutText}>{t('logout')}</Text>
          </Pressable>
        </View>
      </View>
      <Text style={styles.heroDate}>{dataESotme(t('days'), t('months'))}</Text>
      <Text style={styles.heroTitle} numberOfLines={1}>
        {pershendetja}
        {emri ? `, ${emri}` : ''}
      </Text>
    </SafeAreaView>
  </View>
  );

  const kokaELlistes = (
    <View>
      {koka}
      {/* Kartela "One Click": nje prekje hap formularin me llojin e zgjedhur */}
      <View style={styles.quickCard}>
        <Text style={styles.quickTitle}>{t('quick_title')}</Text>
        <Text style={styles.quickSub}>{t('quick_sub')}</Text>
        <View style={styles.quickGrid}>
          {LLOJET_E_SHPEJTA.map((l) => (
            <Pressable
              key={l.id}
              style={({ pressed }) => [styles.quickTile, pressed && styles.pressed]}
              onPress={() => hapKerkesen(l.id)}
            >
              <View style={[styles.quickIcon, { backgroundColor: l.bg }]}>
                <Text style={[styles.quickIconText, { color: l.fg }]}>{l.simboli}</Text>
              </View>
              <Text style={styles.quickLabel} numberOfLines={1}>
                {t(l.label)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Filtrat me numrat */}
      <View style={styles.filters}>
        {FILTRAT.map((f) => {
          const aktiv = filtri === f.value;
          return (
            <Pressable
              key={f.value}
              onPress={() => setFiltri(f.value)}
              style={[styles.filterChip, aktiv && styles.filterChipActive]}
            >
              <View style={[styles.filterDot, { backgroundColor: f.ngjyra }]} />
              <Text style={[styles.filterText, aktiv && styles.filterTextActive]}>
                {f.label}
              </Text>
              <Text style={[styles.filterCount, aktiv && styles.filterTextActive]}>
                {loading ? '–' : numrat[f.value]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.listHeader}>
        <Text style={styles.sectionTitle}>{t('requests')}</Text>
        <Pressable onPress={() => void merrKerkesat()} hitSlop={8}>
          <Text style={styles.refreshText}>{t('refresh')}</Text>
        </Pressable>
      </View>
    </View>
  );

  const renderGjendja = () => {
    if (loading) {
      return (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={HF.accent} />
          <Text style={styles.message}>{t('loading')}</Text>
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.stateBox}>
          <View style={[styles.stateIcon, { backgroundColor: HF.dangerSoft }]}>
            <Text style={[styles.stateIconText, { color: HF.danger }]}>!</Text>
          </View>
          <Text style={styles.stateTitle}>{t('error_title')}</Text>
          <Text style={styles.message}>{error}</Text>
          <Pressable
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
            onPress={() => void merrKerkesat()}
          >
            <Text style={styles.retryText}>{t('retry')}</Text>
          </Pressable>
        </View>
      );
    }

    return (
      <View style={styles.stateBox}>
        <View style={[styles.stateIcon, { backgroundColor: HF.accentSoft }]}>
          <Text style={[styles.stateIconText, { color: HF.accent }]}>✓</Text>
        </View>
        <Text style={styles.stateTitle}>{t('empty_title')}</Text>
        <Text style={styles.message}>
          {kerkesat.length === 0 ? t('empty_body') : t('empty_filter')}
        </Text>
      </View>
    );
  };

  // Ekrani kryesor
  return (
    <View style={styles.container}>
      <FlatList
        style={styles.body}
        data={loading || error ? [] : kerkesatEFiltruara}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={kokaELlistes}
        ListEmptyComponent={renderGjendja()}
        refreshing={false}
        onRefresh={() => void merrKerkesat()}
        renderItem={({ item }) => {
          const pamja = pamjaEKerkeses(item);
          const eLarte = item.prioriteti === 'larte';
          return (
            <View style={styles.card}>
              <View style={[styles.cardStripe, { backgroundColor: pamja.shiriti }]} />
              <View style={[styles.cardIcon, { backgroundColor: pamja.bg }]}>
                <Text style={[styles.cardIconText, { color: pamja.fg }]}>{pamja.simboli}</Text>
              </View>
              <View style={styles.cardBody}>
                <View style={styles.cardTop}>
                  <Text style={styles.room}>
                    {t('room')} {item.dhoma}
                  </Text>
                  <Text style={styles.time}>{kohaMePare(item.created_at, t)}</Text>
                </View>
                <Text style={styles.description} numberOfLines={2}>
                  {item.pershkrimi}
                </Text>
                <View style={styles.badges}>
                  <View style={[styles.badge, { backgroundColor: pamja.bg }]}>
                    <Text style={[styles.badgeText, { color: pamja.fg }]}>
                      {statusText(item.statusi)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: eLarte ? HF.dangerSoft : HF.background },
                    ]}
                  >
                    <Text
                      style={[styles.badgeText, { color: eLarte ? HF.danger : HF.textMuted }]}
                    >
                      {prioritetText(item.prioriteti)}
                    </Text>
                  </View>
                  <Text style={styles.dateSmall}>{oraEData(item.created_at)}</Text>
                </View>
                {item.statusi !== 'perfunduar' ? (
                  <Pressable
                    style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
                    onPress={() => void shenoSiTeKryer(item.id)}
                    disabled={duke_kryer === item.id}
                  >
                    {duke_kryer === item.id ? (
                      <ActivityIndicator size="small" color={HF.success} />
                    ) : (
                      <Text style={styles.doneButtonText}>{t('mark_done')}</Text>
                    )}
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        }}
      />

      <SafeAreaView edges={['bottom']} style={styles.fabWrap}>
        <Pressable
          style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
          onPress={() => hapKerkesen()}
        >
          <Text style={styles.fabText}>{t('new_request')}</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

type Filtri = 'aktive' | 'urgjente' | 'ne_pritje' | 'kryer' | 'te_gjitha';

// Alert me butona nuk punon ne web, prandaj ne web perdoret window.confirm.
function konfirmo(titulli: string, teksti: string, po: string, jo: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(`${titulli}

${teksti}`));
  }
  return new Promise((resolve) => {
    Alert.alert(titulli, teksti, [
      { text: jo, style: 'cancel', onPress: () => resolve(false) },
      { text: po, onPress: () => resolve(true) },
    ]);
  });
}

function njofto(titulli: string, teksti: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulli}

${teksti}`);
  } else {
    Alert.alert(titulli, teksti);
  }
}

// Butonat e shpejte; id perputhet me llojet te NewRequestScreen
const LLOJET_E_SHPEJTA = [
  { id: 'pastrim', label: 'type_cleaning', simboli: '✦', fg: HF.accent, bg: HF.accentSoft },
  { id: 'carcafe', label: 'type_sheets', simboli: '▭', fg: '#6B4FA0', bg: '#EFEAF8' },
  { id: 'derdhje', label: 'type_spill', simboli: '◍', fg: HF.warning, bg: HF.warningSoft },
  { id: 'mbeturina', label: 'type_trash', simboli: '⌫', fg: HF.success, bg: HF.successSoft },
] as const;

// Ngjyra, simboli dhe shiriti anesor per cdo kerkese
function pamjaEKerkeses(k: Kerkesa) {
  const shiriti =
    k.prioriteti === 'larte' ? HF.danger : k.prioriteti === 'normal' ? HF.accent : HF.border;
  if (k.statusi === 'perfunduar') {
    return { bg: HF.successSoft, fg: HF.success, simboli: '✓', shiriti: HF.success };
  }
  if (k.prioriteti === 'larte') {
    return { bg: HF.dangerSoft, fg: HF.danger, simboli: '!', shiriti };
  }
  if (k.statusi === 'ne_proces') {
    return { bg: HF.accentSoft, fg: HF.accent, simboli: '↻', shiriti };
  }
  return { bg: HF.warningSoft, fg: HF.warning, simboli: '…', shiriti };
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

function oraEData(dataISO: string) {
  const d = new Date(dataISO);
  if (Number.isNaN(d.getTime())) return '';
  const dy = (n: number) => String(n).padStart(2, '0');
  return `${dy(d.getDate())}.${dy(d.getMonth() + 1)} · ${dy(d.getHours())}:${dy(d.getMinutes())}`;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: HF.background,
  },
  hero: {
    marginHorizontal: -16,
    backgroundColor: HF.primary,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 70,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: HF.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  avatarText: {
    color: HF.onAccent,
    fontWeight: '700',
    fontSize: 15,
  },
  heroDate: {
    color: HF.primaryMuted,
    fontSize: 14,
    marginBottom: 4,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '800',
    lineHeight: 32,
  },
  logoutButton: {
    backgroundColor: HF.primarySoft,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  logoutText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 13,
  },
  body: {
    flex: 1,
  },
  list: {
    paddingHorizontal: 16,
    paddingBottom: 110,
  },
  quickCard: {
    marginTop: -52,
    backgroundColor: HF.surface,
    borderRadius: Radius.xl,
    padding: 18,
    shadowColor: HF.primary,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  quickTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: HF.text,
  },
  quickSub: {
    fontSize: 13,
    color: HF.textMuted,
    marginTop: 2,
    marginBottom: 14,
  },
  quickGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  quickTile: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
  },
  quickIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickIconText: {
    fontSize: 22,
    fontWeight: '700',
  },
  quickLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: HF.text,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: HF.surface,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: HF.border,
  },
  filterChipActive: {
    backgroundColor: HF.primary,
    borderColor: HF.primary,
  },
  filterDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  filterText: {
    fontSize: 13,
    fontWeight: '600',
    color: HF.text,
  },
  filterCount: {
    fontSize: 13,
    fontWeight: '700',
    color: HF.textMuted,
  },
  filterTextActive: {
    color: '#FFFFFF',
  },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: HF.text,
  },
  refreshText: {
    color: HF.accent,
    fontWeight: '600',
    fontSize: 14,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: HF.surface,
    padding: 14,
    paddingLeft: 18,
    borderRadius: Radius.lg,
    marginBottom: 10,
    overflow: 'hidden',
  },
  cardStripe: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 5,
  },
  cardIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardIconText: {
    fontSize: 20,
    fontWeight: '800',
  },
  cardBody: {
    flex: 1,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  room: {
    fontSize: 17,
    fontWeight: '700',
    color: HF.text,
  },
  time: {
    fontSize: 12,
    color: HF.textMuted,
    fontWeight: '600',
  },
  description: {
    fontSize: 14,
    color: HF.textMuted,
    marginTop: 2,
    lineHeight: 20,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  badge: {
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  doneButton: {
    alignSelf: 'flex-start',
    marginTop: 10,
    backgroundColor: HF.successSoft,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    minWidth: 96,
    alignItems: 'center',
  },
  doneButtonText: {
    color: HF.success,
    fontWeight: '700',
    fontSize: 13,
  },
  dateSmall: {
    fontSize: 11,
    color: HF.placeholder,
    marginLeft: 'auto',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateBox: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  stateIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  stateIconText: {
    fontSize: 26,
    fontWeight: '800',
  },
  stateTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: HF.text,
  },
  message: {
    fontSize: 15,
    color: HF.textMuted,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 21,
  },
  retryButton: {
    marginTop: 18,
    backgroundColor: HF.accent,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: Radius.md,
  },
  retryText: {
    color: HF.onAccent,
    fontWeight: '700',
    fontSize: 15,
  },
  fabWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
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
  fabText: {
    color: HF.onAccent,
    fontWeight: '700',
    fontSize: 16,
  },
  pressed: {
    opacity: 0.85,
  },
});
