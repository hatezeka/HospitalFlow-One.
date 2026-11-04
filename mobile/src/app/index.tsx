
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
    if (session) {
      void merrKerkesat();
    }
  }, [session, merrKerkesat]);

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

  // Kontrollimi i sesionit
  if (checkingAuth) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#087F5B" />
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

  // Shfaq formularin per kerkese te re
  if (showNewRequest) {
    return (
      <NewRequestScreen
        onCancel={() => setShowNewRequest(false)}
        onSuccess={() => {
          setShowNewRequest(false);
          void merrKerkesat();
        }}
      />
    );
  }

  // Ekrani kryesor
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>HospitalFlow One</Text>

        <Pressable
          style={styles.logoutButton}
          onPress={() => void handleLogout()}
        >
          <Text style={styles.logoutText}>Dil nga llogaria</Text>
        </Pressable>

        <Text style={styles.subtitle}>
          Kërkesat për pastrimin e dhomave
        </Text>

        <Pressable
          style={[styles.button, styles.newRequestButton]}
          onPress={() => setShowNewRequest(true)}
        >
          <Text style={styles.buttonText}>
            + Kërkesë e re
          </Text>
        </Pressable>

        <Pressable
          style={styles.refreshButton}
          onPress={() => void merrKerkesat()}
          disabled={loading}
        >
          <Text style={styles.refreshButtonText}>
            {loading
              ? 'Duke ngarkuar...'
              : 'Rifresko kërkesat'}
          </Text>
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#087F5B" />

          <Text style={styles.message}>
            Duke marrë të dhënat...
          </Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.error}>
            Gabim: {error}
          </Text>

          <Pressable onPress={() => void merrKerkesat()}>
            <Text style={styles.retry}>
              Provo përsëri
            </Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={kerkesat}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <Text style={styles.count}>
              Gjithsej kërkesa: {kerkesat.length}
            </Text>
          }
          ListEmptyComponent={
            <Text style={styles.message}>
              Nuk ka kërkesa të regjistruara.
            </Text>
          }
          refreshing={false}
          onRefresh={() => void merrKerkesat()}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.room}>
                Dhoma {item.dhoma}
              </Text>

              <Text style={styles.description}>
                {item.pershkrimi}
              </Text>

              <View style={styles.detailsRow}>
                <Text style={styles.detail}>
                  Prioriteti: {prioritetText(item.prioriteti)}
                </Text>

                <Text style={styles.detail}>
                  Statusi: {statusText(item.statusi)}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F7F6',
  },

  logoutButton: {
    alignSelf: 'flex-end',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 10,
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
  },

  logoutText: {
    color: '#B91C1C',
    fontSize: 14,
    fontWeight: 'bold',
  },

  header: {
    backgroundColor: '#FFFFFF',
    padding: 22,
    paddingTop: 28,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },

  title: {
    fontSize: 27,
    fontWeight: 'bold',
    color: '#087F5B',
  },

  subtitle: {
    fontSize: 15,
    color: '#64748B',
    marginTop: 6,
    marginBottom: 18,
  },

  button: {
    backgroundColor: '#087F5B',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },

  newRequestButton: {
    marginBottom: 10,
  },

  buttonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 15,
  },

  refreshButton: {
    backgroundColor: '#E6F4EF',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },

  refreshButtonText: {
    color: '#087F5B',
    fontWeight: 'bold',
    fontSize: 15,
  },

  list: {
    padding: 16,
    paddingBottom: 36,
  },

  count: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 14,
    color: '#334155',
  },

  card: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },

  room: {
    fontSize: 19,
    fontWeight: 'bold',
    color: '#0F172A',
    marginBottom: 8,
  },

  description: {
    fontSize: 15,
    color: '#334155',
    marginBottom: 12,
  },

  detailsRow: {
    gap: 5,
  },

  detail: {
    fontSize: 14,
    color: '#475569',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },

  message: {
    fontSize: 15,
    color: '#64748B',
    marginTop: 12,
    textAlign: 'center',
  },

  error: {
    fontSize: 15,
    color: '#B91C1C',
    textAlign: 'center',
  },

  retry: {
    marginTop: 16,
    color: '#087F5B',
    fontWeight: 'bold',
  },
});
