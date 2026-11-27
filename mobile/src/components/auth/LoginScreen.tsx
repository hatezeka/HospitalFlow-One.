import { useMemo, useState } from 'react';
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
import { Radius } from '@/constants/theme';
import { useTema, type Ngjyrat } from '@/tema/tema';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { Logo } from '@/components/Logo';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';

export default function LoginScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { t } = useGjuha();
  const { c } = useTema();
  const styles = useMemo(() => krijoStilet(c), [c]);

  const isSignup = mode === 'signup';

  const handleSubmit = async () => {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      Alert.alert(t('err_title'), t('err_fill'));
      return;
    }

    if (isSignup && password.length < 6) {
      Alert.alert(t('err_title'), t('err_min'));
      return;
    }

    if (isSignup && password !== confirmPassword) {
      Alert.alert(t('err_title'), t('err_match'));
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
          Alert.alert(t('success_title'), t('account_created'));
        } else {
          Alert.alert(t('check_email_title'), t('check_email_body'));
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
        t('err_title'),
        error instanceof Error ? error.message : t('action_failed')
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
          <View style={styles.langRow}>
            <ZgjedhesiGjuhes mbiSfondTeErret />
            <ButoniTemes mbiSfondTeErret />
          </View>

          <View style={styles.header}>
            <View style={styles.logoWrap}>
              <Logo size={68} />
            </View>
            <Text style={styles.logo}>
              HospitalFlow <Text style={styles.logoOne}>One</Text>
            </Text>
            <Text style={styles.subtitle}>
              {isSignup ? t('signup_subtitle') : t('login_subtitle')}
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.formTitle}>
              {isSignup ? t('signup_title') : t('login_title')}
            </Text>

            <Text style={styles.label}>{t('email')}</Text>
            <TextInput
              style={styles.input}
              placeholder="emri@spitali.com"
              placeholderTextColor={c.placeholder}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              editable={!loading}
            />

            <Text style={styles.label}>{t('password')}</Text>
            <View style={styles.passwordRow}>
              <TextInput
                style={[styles.input, styles.passwordInput]}
                placeholder={t('password_ph')}
                placeholderTextColor={c.placeholder}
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
                  {showPassword ? t('hide') : t('show')}
                </Text>
              </Pressable>
            </View>

            {isSignup && (
              <>
                <Text style={styles.label}>{t('confirm_password')}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t('confirm_ph')}
                  placeholderTextColor={c.placeholder}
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
                <ActivityIndicator color={c.onAccent} />
              ) : (
                <Text style={styles.buttonText}>
                  {isSignup ? t('signup_btn') : t('login_btn')}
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
                {isSignup ? t('have_account') : t('no_account')}
                <Text style={styles.switchText}>
                  {isSignup ? t('login_title') : t('signup_title')}
                </Text>
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.loginBg,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 22,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  langRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 6,
    marginBottom: 12,
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoOne: {
    color: '#9FE1CB',
  },
  logoWrap: {
    marginBottom: 14,
  },
  logoBadge: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: c.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoBadgeText: {
    color: c.onAccent,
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
    color: '#A9C3D9',
    textAlign: 'center',
    marginTop: 6,
  },
  form: {
    backgroundColor: c.surface,
    borderRadius: Radius.xl,
    padding: 22,
  },
  formTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: c.text,
    marginBottom: 18,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: c.textMuted,
    marginBottom: 6,
  },
  input: {
    backgroundColor: c.background,
    borderRadius: Radius.md,
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    marginBottom: 16,
    color: c.text,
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
    color: c.accent,
    fontWeight: '600',
    fontSize: 14,
  },
  button: {
    backgroundColor: c.accent,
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
    color: c.onAccent,
    fontSize: 16,
    fontWeight: '700',
  },
  switchButton: {
    paddingTop: 16,
    alignItems: 'center',
  },
  switchMuted: {
    color: c.textMuted,
    fontSize: 14,
  },
  switchText: {
    color: c.accent,
    fontWeight: '700',
  },
});
