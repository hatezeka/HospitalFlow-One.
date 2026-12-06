import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton } from '@/design-system/components/Button';
import { Card } from '@/design-system/components/Card';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Screen } from '@/design-system/components/Screen';
import { TextField } from '@/design-system/components/TextField';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { SignInFailure } from '@/session/auth-gateway';
import type { SignedOutReason } from '@/session/session-controller';
import { useSession, useSessionController } from '@/session/SessionProvider';

import { BrandMark, PreferenceControls } from './shared';

const FAILURE_KEY: Readonly<Record<SignInFailure, TranslationKey>> = {
  invalidCredentials: 'signIn.error.invalidCredentials',
  rateLimited: 'signIn.error.rateLimited',
  unavailable: 'signIn.error.unavailable',
  configUnavailable: 'auth.configUnavailable.body',
};

const NOTICE_KEY: Partial<Readonly<Record<SignedOutReason, TranslationKey>>> = {
  expired: 'signIn.notice.expired',
  inactivity: 'signIn.notice.inactivity',
  userChanged: 'signIn.notice.expired',
};

/**
 * Sign-in (adapted from the existing LoginScreen: e-mail + password through
 * Supabase Auth). Registration and role selection are NOT offered: the
 * published contract has no profile-provisioning operation, and roles are
 * never chosen by the client. Provider error text is never shown.
 */
export function SignInScreen() {
  const controller = useSessionController();
  const state = useSession();
  const { t } = useI18n();
  const theme = useAppTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [failure, setFailure] = useState<SignInFailure | null>(null);
  const [busy, setBusy] = useState(false);

  const reason = state.status === 'signedOut' ? state.reason : 'none';
  const noticeKey = NOTICE_KEY[reason];

  async function submit() {
    const next = {
      email: /^\S+@\S+\.\S+$/.test(email.trim()) ? undefined : t('signIn.email.invalid'),
      password: password.length > 0 ? undefined : t('signIn.password.required'),
    };
    setErrors(next);
    setFailure(null);
    if (next.email || next.password) return;
    setBusy(true);
    const result = await controller.signIn(email, password);
    setBusy(false);
    if (!result.ok) setFailure(result.reason);
    else setPassword('');
  }

  return (
    <Screen testID="screen-sign-in">
      <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
        <BrandMark />
        <AppText variant="title" accessibilityRole="header" align="center">
          {t('common.appName')}
        </AppText>
        <AppText tone="secondary" align="center">
          {t('signIn.subtitle')}
        </AppText>
      </View>
      {noticeKey ? <NotificationBanner tone="info" title={t(noticeKey)} testID="sign-in-notice" /> : null}
      {failure ? <NotificationBanner tone="error" title={t(FAILURE_KEY[failure])} testID="sign-in-error" /> : null}
      <Card>
        <View style={{ gap: theme.spacing.md }}>
          <TextField
            label={t('signIn.email.label')}
            value={email}
            onChangeText={setEmail}
            errorText={errors.email}
            required
            keyboardType="email-address"
            inputMode="email"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            returnKeyType="next"
            testID="sign-in-email"
          />
          <TextField
            label={t('signIn.password.label')}
            value={password}
            onChangeText={setPassword}
            errorText={errors.password}
            required
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            testID="sign-in-password"
          />
          <PrimaryButton label={t('signIn.submit')} onPress={submit} loading={busy} testID="sign-in-submit" />
        </View>
      </Card>
      <AppText tone="secondary" variant="caption">
        {t('signIn.noRegistration')}
      </AppText>
      <PreferenceControls />
    </Screen>
  );
}
