import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Screen } from '@/design-system/components/Screen';
import { EmptyState, ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { useSession, useSessionController } from '@/session/SessionProvider';

import { BrandMark, ScreenTitle, SignOutButton } from './shared';

const PROFILE_KEY: Readonly<Record<'missing' | 'disabled' | 'conflict', TranslationKey>> = {
  missing: 'session.profile.missing',
  disabled: 'session.profile.disabled',
  conflict: 'session.profile.conflict',
};

/**
 * Every state between "signed out" and "hospital ready": restoring,
 * verifying identity, profile unavailable, identity error, no hospital
 * access, loading or failing hospital context, and configuration
 * unavailable. Nothing protected is rendered here.
 */
export function SessionGateScreen({ configIssues }: { readonly configIssues?: string }) {
  const state = useSession();
  const controller = useSessionController();
  const { t } = useI18n();
  const theme = useAppTheme();

  const body = (() => {
    switch (state.status) {
      case 'configUnavailable':
        return (
          <View style={{ gap: theme.spacing.md }} testID="gate-config-unavailable">
            <ScreenTitle title={t('auth.configUnavailable.title')} subtitle={t('auth.configUnavailable.body')} />
            {configIssues ? (
              <AppText variant="caption" tone="secondary" selectable>
                {configIssues}
              </AppText>
            ) : null}
          </View>
        );
      case 'profileUnavailable':
        return (
          <View style={{ gap: theme.spacing.md }} testID={`gate-profile-${state.reason}`}>
            <NotificationBanner tone="warning" title={t('session.profile.title')} message={t(PROFILE_KEY[state.reason])} />
            <SignOutButton />
          </View>
        );
      case 'identityError':
        return (
          <View style={{ gap: theme.spacing.md }} testID="gate-identity-error">
            <ErrorState message={t(state.error.messageKey)} requestId={state.error.requestId} onRetry={() => controller.retry()} />
            <SignOutButton />
          </View>
        );
      case 'noHospitalAccess':
        return (
          <View style={{ gap: theme.spacing.md }} testID="gate-no-hospital">
            {state.notice === 'accessRevoked' ? (
              <NotificationBanner tone="warning" title={t('hospital.notice.accessRevoked')} />
            ) : null}
            <EmptyState title={t('hospital.none.title')} body={t('hospital.none.body')} />
            <SignOutButton />
          </View>
        );
      case 'contextError':
        return (
          <View style={{ gap: theme.spacing.md }} testID="gate-context-error">
            <ErrorState
              title={t('hospital.contextError.title')}
              message={t(state.error.messageKey)}
              requestId={state.error.requestId}
              onRetry={() => controller.retry()}
            />
            {state.memberships.length > 1 ? (
              <SecondaryButton label={t('nav.switchHospital')} onPress={() => controller.chooseAnotherHospital()} testID="gate-choose-hospital" />
            ) : null}
            <SignOutButton />
          </View>
        );
      case 'loadingContext':
        return <LoadingState label={t('session.loadingContext')} testID="gate-loading-context" />;
      case 'loadingIdentity':
        return <LoadingState label={t('session.loadingIdentity')} testID="gate-loading-identity" />;
      default:
        // restoring, and the instant before navigation leaves this screen
        return <LoadingState label={t('session.restoring')} testID="gate-restoring" />;
    }
  })();

  return (
    <Screen testID="screen-session">
      <View style={{ alignItems: 'center' }}>
        <BrandMark size={40} />
      </View>
      {body}
    </Screen>
  );
}
