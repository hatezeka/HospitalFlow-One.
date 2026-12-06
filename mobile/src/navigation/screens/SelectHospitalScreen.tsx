import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Screen } from '@/design-system/components/Screen';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useI18n } from '@/localization/LocalizationProvider';
import { useSession, useSessionController } from '@/session/SessionProvider';

import { hospitalLabel } from '../hospital-label';
import { ScreenTitle, SignOutButton } from './shared';

/**
 * Hospital choice. Only memberships returned by GET /identity/hospitals are
 * listed; one press selects (One Click) and the server confirms the context
 * before anything else loads. The choice is not persisted across launches.
 */
export function SelectHospitalScreen() {
  const state = useSession();
  const controller = useSessionController();
  const { t } = useI18n();
  const theme = useAppTheme();
  if (state.status !== 'selectingHospital') return null;

  return (
    <Screen testID="screen-select-hospital">
      <ScreenTitle title={t('hospital.select.title')} subtitle={t('hospital.select.subtitle', { name: state.identity.profile.displayName })} />
      {state.notice === 'accessRevoked' ? (
        <NotificationBanner tone="warning" title={t('hospital.notice.accessRevoked')} testID="select-notice-revoked" />
      ) : null}
      {state.notice === 'contextInvalid' ? (
        <NotificationBanner tone="warning" title={t('hospital.notice.contextInvalid')} testID="select-notice-invalid" />
      ) : null}
      <View style={{ gap: theme.spacing.sm }} accessibilityRole="list">
        {state.memberships.map((m) => (
          <ListRow
            key={m.hospitalId}
            title={hospitalLabel(t, m)}
            meta={m.displayName ? undefined : t('hospital.reference', { id: m.hospitalId })}
            icon="bed"
            accessibilityHint={t('hospital.select.hint')}
            onPress={() => void controller.selectHospital(m.hospitalId)}
            testID={`select-hospital-${m.hospitalId}`}
          />
        ))}
      </View>
      <SignOutButton />
    </Screen>
  );
}
