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
import { HF, Radius } from '@/constants/theme';

export default function LoginScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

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
            <View style={styles.logoBadge}>
              <Text style={styles.logoBadgeText}>HF</Text>
            </View>
            <Text style={styles.logo}>HospitalFlow One</Text>
            <Text style={styles.subtitle}>
              {isSignup
                ? 'Krijo llogarinë tënde'
                : 'Dhoma e pastër, me një prekje'}
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.formTitle}>
              {isSignup ? 'Regjistrohu' : 'Identifikohu'}
            </Text>

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              placeholder="emri@spitali.com"
              placeholderTextColor={HF.placeholder}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              editable={!loading}
            />

            <Text style={styles.label}>Fjalëkalimi</Text>
            <View style={styles.passwordRow}>
              <TextInput
                style={[styles.input, styles.passwordInput]}
                placeholder="Shkruaj fjalëkalimin"
                placeholderTextColor={HF.placeholder}
                secureTextEntry={!showPassword}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                value={password}
                onChangeText={setPassword}
                editable={!loading}
              />
              <Pressable
                style={styles.showButton}
                onPress={() => setShowPassword((v) => !v)}
                hitSlop={8}
              >
                <Text style={styles.showText}>
                  {showPassword ? 'Fshih' : 'Shfaq'}
                </Text>
              </Pressable>
            </View>

            {isSignup && (
              <>
                <Text style={styles.label}>Konfirmo fjalëkalimin</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Përsërit fjalëkalimin"
                  placeholderTextColor={HF.placeholder}
                  secureTextEntry={!showPassword}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  editable={!loading}
                />
              </>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.button,
                pressed && styles.pressed,
                loading && styles.disabled,
              ]}
              onPress={() => void handleSubmit()}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={HF.onAccent} />
              ) : (
                <Text style={styles.buttonText}>
                  {isSignup ? 'Krijo llogarinë' : 'Hyr  →'}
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
              <Text style={styles.switchMuted}>
                {isSignup ? 'Ke llogari? ' : 'Nuk ke llogari? '}
                <Text style={styles.switchText}>
                  {isSignup ? 'Identifikohu' : 'Regjistrohu'}
                </Text>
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
    backgroundColor: HF.primary,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 22,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoBadge: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: HF.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoBadgeText: {
    color: HF.onAccent,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 1,
  },
  logo: {
    fontSize: 26,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 15,
    color: HF.primaryMuted,
    textAlign: 'center',
    marginTop: 6,
  },
  form: {
    backgroundColor: HF.surface,
    borderRadius: Radius.xl,
    padding: 22,
  },
  formTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: HF.text,
    marginBottom: 18,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: HF.textMuted,
    marginBottom: 6,
  },
  input: {
    backgroundColor: HF.background,
    borderRadius: Radius.md,
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    marginBottom: 16,
    color: HF.text,
  },
  passwordRow: {
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 70,
  },
  showButton: {
    position: 'absolute',
    right: 14,
    top: 14,
  },
  showText: {
    color: HF.accent,
    fontWeight: '600',
    fontSize: 14,
  },
  button: {
    backgroundColor: HF.accent,
    paddingVertical: 16,
    borderRadius: Radius.md,
    alignItems: 'center',
    marginTop: 6,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: HF.onAccent,
    fontSize: 16,
    fontWeight: '700',
  },
  switchButton: {
    paddingTop: 16,
    alignItems: 'center',
  },
  switchMuted: {
    color: HF.textMuted,
    fontSize: 14,
  },
  switchText: {
    color: HF.accent,
    fontWeight: '700',
  },
});
