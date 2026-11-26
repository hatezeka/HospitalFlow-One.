
import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';

import {
  ActivityIndicator,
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

  // Emrat e statuseve
  const statusText = (status: string) => {
    switch (status) {
      case 'ne_pritje':
        return 'Në pritje';
      case 'ne_proces':
        return 'Në proces';
      case 'perfunduar':
        return 'Përfunduar';
      default:
        return status;
    }
  };

  // Emrat e prioriteteve
  const prioritetText = (prioriteti: string) => {
    switch (prioriteti) {
      case 'ulet':
        return 'I ulët';
      case 'normal':
        return 'Normal';
      case 'larte':
        return 'I lartë';
      default:
        return prioriteti;
    }
  };

  // Numrat per kartelen e statistikave
  const urgjente = kerkesat.filter(
    (k) => k.prioriteti === 'larte' && k.statusi !== 'perfunduar'
  ).length;
  const nePritje = kerkesat.filter((k) => k.statusi === 'ne_pritje').length;
  const kryer = kerkesat.filter((k) => k.statusi === 'perfunduar').length;

  // Dhomat e fundit (pa perseritje) per zgjedhje te shpejte
  const dhomatEFundit = Array.from(
    new Set(kerkesat.map((k) => k.dhoma))
  ).slice(0, 4);

  const emri = session?.user.email?.split('@')[0] ?? '';

  // Kontrollimi i sesionit
  if (checkingAuth) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={HF.accent} />
          <Text style={styles.message}>
            Duke kontrolluar identifikimin...
          </Text>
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
          <Text style={styles.message}>Duke hapur panelin tënd...</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Infermieri, mjeku dhe pacienti: moduli Mjek & Infermier (M5)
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
        onCancel={() => setShowNewRequest(false)}
        onSuccess={() => {
          setShowNewRequest(false);
          void merrKerkesat();
        }}
      />
    );
  }

  const renderGjendja = () => {
    if (loading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={HF.accent} />
          <Text style={styles.message}>Duke marrë të dhënat...</Text>
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.center}>
          <View style={[styles.stateIcon, { backgroundColor: HF.dangerSoft }]}>
            <Text style={[styles.stateIconText, { color: HF.danger }]}>!</Text>
          </View>
          <Text style={styles.stateTitle}>Nuk u lexuan kërkesat</Text>
          <Text style={styles.message}>{error}</Text>
          <Pressable
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
            onPress={() => void merrKerkesat()}
          >
            <Text style={styles.retryText}>Provo përsëri</Text>
          </Pressable>
        </View>
      );
    }

    return (
      <FlatList
        data={kerkesat}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <Text style={styles.sectionTitle}>Kërkesat</Text>
            <Pressable onPress={() => void merrKerkesat()} hitSlop={8}>
              <Text style={styles.refreshText}>↻ Rifresko</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <View style={[styles.stateIcon, { backgroundColor: HF.accentSoft }]}>
              <Text style={[styles.stateIconText, { color: HF.accent }]}>✓</Text>
            </View>
            <Text style={styles.stateTitle}>Asnjë kërkesë ende</Text>
            <Text style={styles.message}>
              Shtyp “Kërkesë e re” për të regjistruar të parën.
            </Text>
          </View>
        }
        refreshing={false}
        onRefresh={() => void merrKerkesat()}
        renderItem={({ item }) => {
          const pamja = pamjaEKerkeses(item);
          const eLarte = item.prioriteti === 'larte';
          return (
            <View style={[styles.card, pamja.urgjente && styles.cardUrgent]}>
              <View style={[styles.cardIcon, { backgroundColor: pamja.bg }]}>
                <Text style={[styles.cardIconText, { color: pamja.fg }]}>
                  {pamja.simboli}
                </Text>
              </View>

              <View style={styles.cardBody}>
                <View style={styles.cardTop}>
                  <Text style={styles.room}>Dhoma {item.dhoma}</Text>
                  <Text style={styles.time}>{kohaMePare(item.created_at)}</Text>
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
                      style={[
                        styles.badgeText,
                        { color: eLarte ? HF.danger : HF.textMuted },
                      ]}
                    >
                      {prioritetText(item.prioriteti)}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          );
        }}
      />
    );
  };

  // Ekrani kryesor
  return (
    <View style={styles.container}>
      <View style={styles.hero}>
        <SafeAreaView edges={['top']}>
          <View style={styles.heroRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {emri.slice(0, 2).toUpperCase() || 'HF'}
              </Text>
            </View>
            <View style={styles.heroTextBox}>
              <Text style={styles.heroSmall}>HospitalFlow One</Text>
              <Text style={styles.heroTitle} numberOfLines={1}>
                Mirë se erdhe{emri ? `, ${emri}` : ''}
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed]}
              onPress={() => void handleLogout()}
            >
              <Text style={styles.logoutText}>Dil</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>

      <View style={styles.statsCard}>
        <View style={styles.stat}>
          <Text style={[styles.statNumber, { color: HF.danger }]}>
            {loading ? '–' : urgjente}
          </Text>
          <Text style={styles.statLabel}>Urgjente</Text>
        </View>
        <View style={[styles.stat, styles.statMiddle]}>
          <Text style={[styles.statNumber, { color: HF.warning }]}>
            {loading ? '–' : nePritje}
          </Text>
          <Text style={styles.statLabel}>Në pritje</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statNumber, { color: HF.success }]}>
            {loading ? '–' : kryer}
          </Text>
          <Text style={styles.statLabel}>Kryer</Text>
        </View>
      </View>

      <View style={styles.body}>{renderGjendja()}</View>

      <SafeAreaView edges={['bottom']} style={styles.fabWrap}>
        <Pressable
          style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
          onPress={() => setShowNewRequest(true)}
        >
          <Text style={styles.fabText}>＋  Kërkesë e re</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

// Ngjyra, simboli dhe theksimi per cdo kerkese
function pamjaEKerkeses(k: Kerkesa) {
  if (k.statusi === 'perfunduar') {
    return { bg: HF.successSoft, fg: HF.success, simboli: '✓', urgjente: false };
  }
  if (k.prioriteti === 'larte') {
    return { bg: HF.dangerSoft, fg: HF.danger, simboli: '!', urgjente: true };
  }
  if (k.statusi === 'ne_proces') {
    return { bg: HF.accentSoft, fg: HF.accent, simboli: '↻', urgjente: false };
  }
  return { bg: HF.warningSoft, fg: HF.warning, simboli: '…', urgjente: false };
}

// Koha relative, p.sh. "10 min"
function kohaMePare(dataISO: string) {
  const ms = Date.now() - new Date(dataISO).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'tani';
  if (min < 60) return `${min} min`;
  const ore = Math.floor(min / 60);
  if (ore < 24) return `${ore} orë`;
  return `${Math.floor(ore / 24)} ditë`;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: HF.background,
  },
  hero: {
    backgroundColor: HF.primary,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 54,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: HF.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: HF.onAccent,
    fontWeight: '700',
    fontSize: 15,
  },
  heroTextBox: {
    flex: 1,
  },
  heroSmall: {
    color: HF.primaryMuted,
    fontSize: 13,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '700',
  },
  logoutButton: {
    backgroundColor: HF.primarySoft,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  logoutText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  statsCard: {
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
  stat: {
    flex: 1,
    alignItems: 'center',
  },
  statMiddle: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: HF.border,
  },
  statNumber: {
    fontSize: 24,
    fontWeight: '700',
  },
  statLabel: {
    fontSize: 13,
    color: HF.textMuted,
    marginTop: 2,
  },
  body: {
    flex: 1,
  },
  list: {
    padding: 16,
    paddingBottom: 110,
  },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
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
    gap: 12,
    backgroundColor: HF.surface,
    padding: 14,
    borderRadius: Radius.lg,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  cardUrgent: {
    borderColor: HF.dangerBorder,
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
  },
  description: {
    fontSize: 14,
    color: HF.textMuted,
    marginTop: 2,
    lineHeight: 20,
  },
  badges: {
    flexDirection: 'row',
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
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 40,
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
