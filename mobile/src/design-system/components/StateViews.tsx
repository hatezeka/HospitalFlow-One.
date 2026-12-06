import type { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';

function StateFrame({ icon, iconColor, children, testID, role, live }: {
  icon?: IconName;
  iconColor?: string;
  children: ReactNode;
  testID?: string;
  role?: 'alert' | 'summary';
  live?: 'polite' | 'assertive';
}) {
  const theme = useAppTheme();
  return (
    <View
      testID={testID}
      accessibilityRole={role}
      accessibilityLiveRegion={live}
      style={{ alignItems: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.xl, paddingHorizontal: theme.spacing.lg }}>
      {icon ? <Icon name={icon} size="xl" color={iconColor} /> : null}
      {children}
    </View>
  );
}

/** Loading indicator with a visible, announced label. */
export function LoadingState({ label, testID }: { readonly label?: string; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const text = label ?? t('common.loading');
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={text}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
      style={{ alignItems: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.xl }}>
      <ActivityIndicator size="large" color={theme.colors.brand.primary} />
      <AppText tone="secondary" align="center">
        {text}
      </AppText>
    </View>
  );
}

type Action = { readonly label: string; readonly onPress: () => void | Promise<unknown> };

export function EmptyState({ title, body, action, testID }: {
  readonly title?: string;
  readonly body?: string;
  readonly action?: Action;
  readonly testID?: string;
}) {
  const { t } = useI18n();
  return (
    <StateFrame icon="empty" testID={testID}>
      <AppText variant="heading" align="center" accessibilityRole="header">
        {title ?? t('state.empty.title')}
      </AppText>
      <AppText tone="secondary" align="center">
        {body ?? t('state.empty.body')}
      </AppText>
      {action ? <Button variant="secondary" label={action.label} onPress={action.onPress} /> : null}
    </StateFrame>
  );
}

/**
 * Error state. Shows a translated message chosen by the caller (see
 * `toPresentableError`) and, when available, the server request id for
 * support. Raw server messages and stack traces are never displayed.
 */
export function ErrorState({ title, message, requestId, onRetry, testID }: {
  readonly title?: string;
  readonly message?: string;
  readonly requestId?: string | null;
  readonly onRetry?: () => void | Promise<unknown>;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <StateFrame icon="error" iconColor={theme.colors.feedback.error.fg} testID={testID} role="alert" live="assertive">
      <AppText variant="heading" align="center" accessibilityRole="header">
        {title ?? t('state.error.title')}
      </AppText>
      <AppText tone="secondary" align="center">
        {message ?? t('state.error.body')}
      </AppText>
      {requestId ? (
        <AppText variant="caption" tone="tertiary" align="center" selectable>
          {t('state.error.reference', { requestId })}
        </AppText>
      ) : null}
      {onRetry ? <Button variant="primary" label={t('common.retry')} onPress={onRetry} icon="refresh" /> : null}
    </StateFrame>
  );
}

/**
 * Offline state. States explicitly that unsent work is NOT completed.
 */
export function OfflineState({ onRetry, testID }: { readonly onRetry?: () => void | Promise<unknown>; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <StateFrame icon="offline" iconColor={theme.colors.feedback.warning.fg} testID={testID} role="alert" live="polite">
      <AppText variant="heading" align="center" accessibilityRole="header">
        {t('state.offline.title')}
      </AppText>
      <AppText tone="secondary" align="center">
        {t('state.offline.body')}
      </AppText>
      {onRetry ? <Button variant="secondary" label={t('common.retry')} onPress={onRetry} icon="refresh" /> : null}
    </StateFrame>
  );
}
