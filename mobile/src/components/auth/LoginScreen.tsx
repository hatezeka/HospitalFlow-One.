import { useMemo, useState } from 'react';

import { useGabimiIHyrjes, vendosGabiminEHyrjes } from './gabimiIHyrjes';
import {
  ActivityIndicator,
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
import { ngjyratERolit, useTema, type Ngjyrat, type RoliINgjyres, ZONA_E_PREKJES } from '@/tema/tema';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { Logo } from '@/components/Logo';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import { Ikona } from '@/components/Ikona';
import { arsyejaEGabimit, MESAZHI_I_GABIMIT } from './gabimet';
import { ROLET_E_HYRJES, ruajRolinEZgjedhur, type RoliIHyrjes } from './rolet';
import FaqjaHyrese from './FaqjaHyrese';


export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [roliHyrjes, setRoliHyrjes] = useState<RoliIHyrjes | null>(null);
  const { t } = useGjuha();
  const { c: baza, eErret } = useTema();
  // Pasi zgjidhet roli, ekrani merr ngjyren e tij (blu, teal ose qelibar).
  const c = useMemo(() => {
    const harta: Record<RoliIHyrjes, RoliINgjyres> = { infermiere: 'infermiere', mjek: 'mjek', staf: 'pastrim', admin: 'infermiere', pacient: 'infermiere' };
    return roliHyrjes ? { ...baza, ...ngjyratERolit(harta[roliHyrjes], eErret) } : baza;
  }, [baza, eErret, roliHyrjes]);
  const styles = useMemo(() => krijoStilet(c), [c]);

  const roliZgjedhur = ROLET_E_HYRJES.find((r) => r.value === roliHyrjes);
  const gabimi = useGabimiIHyrjes();
  // M22: faqja hyrese publike del e para; pas nje gabimi hyrjeje hapet direkt formulari.
  const [faqjaHyrese, setFaqjaHyrese] = useState(() => !gabimi);

  const handleSubmit = async () => {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      vendosGabiminEHyrjes(t('err_fill'));
      return;
    }

    setLoading(true);
    vendosGabiminEHyrjes(null);

    try {
      // Llogarite e stafit i krijon spitali; aplikacioni nuk ka regjistrim publik.
      if (roliHyrjes) ruajRolinEZgjedhur(roliHyrjes);
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) throw error;
    } catch (error) {
      // Pa error.message: vetem nje mesazh i perkthyer sipas arsyes.
      vendosGabiminEHyrjes(t(MESAZHI_I_GABIMIT[arsyejaEGabimit(error, false)]));
    } finally {
      setLoading(false);
    }
  };

  // Pacienti: llogari anonime pa te dhena personale. Roli PATIENT jepet nga
  // trigger-i i projektit; lidhja me shtratin behet me kodin e infermieres.
  const hyrjaEPacientit = async () => {
    setLoading(true);
    vendosGabiminEHyrjes(null);
    try {
      ruajRolinEZgjedhur('pacient');
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
    } catch (error) {
      const m = error instanceof Error ? error.message : '';
      vendosGabiminEHyrjes(
        /anonymous/i.test(m) ? t('m10_patient_disabled') : t(MESAZHI_I_GABIMIT[arsyejaEGabimit(error, false)])
      );
    } finally {
      setLoading(false);
    }
  };

  if (faqjaHyrese) {
    return (
      <FaqjaHyrese
        onKycu={() => setFaqjaHyrese(false)}
        onPacient={() => {
          setRoliHyrjes('pacient');
          setFaqjaHyrese(false);
        }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.inner}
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
              {t('login_subtitle')}
            </Text>
          </View>

          {!roliZgjedhur ? (
          <View style={styles.form}>
            <Text style={styles.formTitle}>{t('m5_choose_role')}</Text>
            <Text style={styles.roleSub}>{t('m5_choose_role_sub')}</Text>
            {ROLET_E_HYRJES.filter((r) => r.pershkrimi).map((r) => (
              <Pressable
                key={r.value}
                accessibilityRole="button"
                style={({ pressed }) => [styles.roleCard, pressed && styles.pressed]}
                onPress={() => setRoliHyrjes(r.value)}
              >
                <View style={styles.roleIcon}>
                  <Ikona emri={r.ikona} ngjyra={c.accent} madhesia={22} />
                </View>
                <View style={styles.roleTexts}>
                  <Text style={styles.roleName}>{t(r.emri)}</Text>
                  {r.pershkrimi ? <Text style={styles.roleDesc}>{t(r.pershkrimi)}</Text> : null}
                </View>
                <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={18} />
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              style={styles.staffLink}
              onPress={() => setRoliHyrjes('staf')}
            >
              <Ikona emri="staf" ngjyra={c.textMuted} madhesia={15} />
              <Text style={styles.staffText}>{t('m5_rl_staff')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.staffLink}
              onPress={() => setRoliHyrjes('admin')}
            >
              <Ikona emri="rregullime" ngjyra={c.textMuted} madhesia={15} />
              <Text style={styles.staffText}>{t('m22_rl_admin')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.staffLink}
              onPress={() => setRoliHyrjes('pacient')}
            >
              <Ikona emri="pacient" ngjyra={c.textMuted} madhesia={15} />
              <Text style={styles.staffText}>{t('m10_im_patient')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.staffLink}
              onPress={() => setFaqjaHyrese(true)}
            >
              <Ikona emri="prapa" ngjyra={c.textFaint} madhesia={14} />
              <Text style={[styles.staffText, { color: c.textFaint }]}>{t('m22_land_back')}</Text>
            </Pressable>
          </View>
          ) : (
          <View style={styles.form}>
            <View style={styles.roleChipRow}>
              <View style={styles.roleChip}>
                <Ikona emri={roliZgjedhur.ikona} ngjyra={c.accent} madhesia={15} />
                <Text style={styles.roleChipText}>{t(roliZgjedhur.emri)}</Text>
              </View>
              <Pressable
                hitSlop={12}
                disabled={loading}
                onPress={() => setRoliHyrjes(null)} style={ZONA_E_PREKJES}>
                <Text style={styles.showText}>{t('m5_change_role')}</Text>
              </Pressable>
            </View>
            {roliZgjedhur.value === 'pacient' ? (
              <>
                <Text style={styles.formTitle}>{t('m10_patient_intro_title')}</Text>
                <Text style={styles.roleSub}>{t('m10_patient_intro_body')}</Text>
              </>
            ) : (
            <>
            <Text style={styles.formTitle}>
              {t('m5_sign_in_as', { roli: t(roliZgjedhur.emri).toLowerCase() })}
            </Text>
            {roliZgjedhur.value === 'mjek' || roliZgjedhur.value === 'infermiere' ? (
              <Text style={styles.roleSub}>
                {t(roliZgjedhur.value === 'mjek' ? 'm22_login_note_doc' : 'm22_login_note_nurse')}
              </Text>
            ) : null}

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
                autoComplete="current-password"
                value={password}
                onChangeText={setPassword}
                editable={!loading}
              />
              <Pressable
                style={styles.showButton}
                onPress={() => setShowPassword((v) => !v)}
                hitSlop={12}
              >
                <Text style={styles.showText}>
                  {showPassword ? t('hide') : t('show')}
                </Text>
              </Pressable>
            </View>
            </>
            )}

            {gabimi ? (
              <View
                accessibilityRole="alert"
                style={{
                  flexDirection: 'row',
                  gap: 8,
                  padding: 12,
                  borderRadius: 12,
                  marginBottom: 12,
                  backgroundColor: c.dangerSoft,
                  borderWidth: 1,
                  borderColor: c.dangerBorder,
                }}
              >
                <Text style={{ color: c.danger, fontWeight: '700' }}>!</Text>
                <Text style={{ flex: 1, color: c.text, fontSize: 14, lineHeight: 19 }}>{gabimi}</Text>
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.button,
                pressed && styles.pressed,
                loading && styles.disabled,
              ]}
              onPress={() => void (roliZgjedhur.value === 'pacient' ? hyrjaEPacientit() : handleSubmit())}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={c.onAccent} />
              ) : (
                <Text style={styles.buttonText}>
                  {roliZgjedhur.value === 'pacient' ? t('m10_continue') : t('login_btn')}
                </Text>
              )}
            </Pressable>

          </View>
          )}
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
    // Native: experimental_backgroundImage; web: CSS backgroundImage.
    ...(Platform.OS === 'web'
      ? ({ backgroundImage: c.loginGradient } as object)
      : { experimental_backgroundImage: c.loginGradient }),
  },
  inner: {
    flex: 1,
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
    color: c.brandOne,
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
  roleSub: { fontSize: 14, color: c.textMuted, marginTop: -10, marginBottom: 16 },
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceAlt,
    marginBottom: 10,
  },
  roleIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: c.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTexts: { flex: 1 },
  roleName: { fontSize: 16, fontWeight: '700', color: c.text },
  roleDesc: { fontSize: 13, color: c.textMuted, marginTop: 2 },
  staffLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 10,
  },
  staffText: { fontSize: 14, color: c.textMuted, fontWeight: '600' },
  roleChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: c.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  roleChipText: { color: c.accent, fontWeight: '700', fontSize: 13 },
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
});
