import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../../lib/supabase';

export default function LoginScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const isSignup = mode === 'signup';

  const handleSubmit = async () => {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      Alert.alert('Gabim', 'Plotëso emailin dhe fjalëkalimin.');
      return;
    }

    if (isSignup && password.length < 6) {
      Alert.alert('Gabim', 'Fjalëkalimi duhet të ketë të paktën 6 karaktere.');
      return;
    }

    if (isSignup && password !== confirmPassword) {
      Alert.alert('Gabim', 'Fjalëkalimet nuk përputhen.');
      return;
    }

    setLoading(true);

    try {
      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
        });

        if (error) throw error;

        if (data.session) {
          Alert.alert('Sukses', 'Llogaria u krijua me sukses!');
        } else {
          Alert.alert(
            'Kontrollo emailin',
            'Nëse regjistrimi u pranua, kontrollo emailin për konfirmim para hyrjes.'
          );
          setMode('login');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) throw error;
      }
    } catch (error) {
      Alert.alert(
        'Gabim',
        error instanceof Error ? error.message : 'Veprimi dështoi.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={styles.logo}>HospitalFlow One</Text>
            <Text style={styles.subtitle}>
              {isSignup
                ? 'Krijo llogarinë tënde'
                : 'Identifikohu për të menaxhuar kërkesat e pastrimit'}
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              placeholder="Shkruaj emailin"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              editable={!loading}
            />

            <Text style={styles.label}>Fjalëkalimi</Text>
            <TextInput
              style={styles.input}
              placeholder="Shkruaj fjalëkalimin"
              secureTextEntry
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={password}
              onChangeText={setPassword}
              editable={!loading}
            />

            {isSignup && (
              <>
                <Text style={styles.label}>Konfirmo fjalëkalimin</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Përsërit fjalëkalimin"
                  secureTextEntry
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  editable={!loading}
                />
              </>
            )}

            <Pressable
              style={[styles.button, loading && styles.disabled]}
              onPress={() => void handleSubmit()}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.buttonText}>
                  {isSignup ? 'Regjistrohu' : 'Identifikohu'}
                </Text>
              )}
            </Pressable>

            <Pressable
              style={styles.switchButton}
              disabled={loading}
              onPress={() => {
                setMode(isSignup ? 'login' : 'signup');
                setConfirmPassword('');
              }}
            >
              <Text style={styles.switchText}>
                {isSignup
                  ? 'Ke llogari? Identifikohu'
                  : 'Nuk ke llogari? Regjistrohu'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F7F6',
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 36,
  },
  logo: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#087F5B',
  },
  subtitle: {
    fontSize: 15,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 12,
  },
  form: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    marginBottom: 20,
    color: '#0F172A',
  },
  button: {
    backgroundColor: '#087F5B',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  disabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  switchButton: {
    padding: 16,
    alignItems: 'center',
  },
  switchText: {
    color: '#087F5B',
    fontSize: 15,
    fontWeight: '600',
  },
});
