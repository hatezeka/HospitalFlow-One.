import type { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { OPERATION_PRESENTATION, isInFlight, type OperationStatus } from '@/services/operations/operation-status';

import { useAppTheme } from '../../theme/ThemeProvider';
import type { FeedbackTone } from '../../tokens/semantic-colors';
import { AppText } from '../AppText';
import { Button } from '../Button';
import { Icon, type IconName } from '../Icon';
import { IconButton } from '../IconButton';
import { StatusBadge } from '../StatusBadge';

const TONE_ICON: Readonly<Record<FeedbackTone, IconName>> = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'info',
  neutral: 'neutral',
};

type BannerAction = { readonly label: string; readonly onPress: () => void | Promise<unknown>; readonly testID?: string };

// ---------------------------------------------------------------- ActionGroup

/**
 * Lays out related actions. `stacked` (default) gives every action the full
 * width, which keeps long translated labels readable on small screens.
 */
export function ActionGroup({ children, layout = 'stacked', testID }: {
  readonly children: ReactNode;
  readonly layout?: 'stacked' | 'inline';
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  return (
    <View
      testID={testID}
      style={layout === 'stacked' ? { gap: theme.spacing.sm } : { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
      {children}
    </View>
  );
}

// ---------------------------------------------------------------- Banner / inline

export type NotificationBannerProps = {
  readonly tone: FeedbackTone;
  readonly title: string;
  readonly message?: string;
  readonly actions?: readonly BannerAction[];
  readonly onDismiss?: () => void;
  readonly testID?: string;
};

/**
 * Persistent message at the top of a region. Errors and warnings are alerts
 * (announced immediately); other tones are polite status messages. Tone is
 * conveyed by icon, title text and colour together.
 */
export function NotificationBanner({ tone, title, message, actions, onDismiss, testID }: NotificationBannerProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const colors = theme.colors.feedback[tone];
  const urgent = tone === 'error' || tone === 'warning';
  return (
    <View
      testID={testID}
      accessibilityRole={urgent ? 'alert' : 'summary'}
      accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
      style={{
        flexDirection: 'row',
        gap: theme.spacing.md,
        padding: theme.spacing.md,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderLeftWidth: 4,
        borderColor: colors.border,
        backgroundColor: colors.bg,
      }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={TONE_ICON[tone]} size="lg" color={colors.fg} />
      </View>
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        <AppText variant="bodyStrong" tone={tone}>
          {title}
        </AppText>
        {message ? <AppText variant="body">{message}</AppText> : null}
        {actions && actions.length > 0 ? (
          <ActionGroup layout="inline">
            {actions.map((action) => (
              <Button key={action.label} variant="secondary" label={action.label} onPress={action.onPress} testID={action.testID} />
            ))}
          </ActionGroup>
        ) : null}
      </View>
      {onDismiss ? <IconButton icon="close" accessibilityLabel={t('feedback.dismiss')} onPress={onDismiss} testID={testID ? `${testID}-dismiss` : undefined} /> : null}
    </View>
  );
}

/** Compact one-line feedback next to the element it concerns. */
export function InlineMessage({ tone, message, testID }: { readonly tone: FeedbackTone; readonly message: string; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${t(`feedback.${tone}`)}: ${message}`}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', gap: theme.spacing.xs, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={TONE_ICON[tone]} size="sm" color={theme.colors.feedback[tone].fg} />
      </View>
      <AppText variant="caption" tone={tone} style={{ flexShrink: 1 }}>
        {message}
      </AppText>
    </View>
  );
}

/** Network-unavailable notice for a screen region (the full-screen variant is `OfflineState`). */
export function OfflineBanner({ onRetry, testID }: { readonly onRetry?: () => void | Promise<unknown>; readonly testID?: string }) {
  const { t } = useI18n();
  return (
    <NotificationBanner
      tone="warning"
      title={t('state.offline.title')}
      message={t('state.offline.body')}
      actions={onRetry ? [{ label: t('common.retry'), onPress: onRetry, testID: testID ? `${testID}-retry` : undefined }] : undefined}
      testID={testID}
    />
  );
}

// ---------------------------------------------------------------- Loading overlay

/**
 * Covers its parent region while a blocking step runs, so the region cannot
 * be operated twice. Place it as the last child of a relatively positioned View.
 */
export function LoadingOverlay({ visible, label, testID }: { readonly visible: boolean; readonly label?: string; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  if (!visible) return null;
  const text = label ?? t('common.loading');
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={text}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.sm,
        backgroundColor: theme.colors.background.canvas,
        opacity: 0.94,
        borderRadius: theme.radius.lg,
      }}>
      <ActivityIndicator size="large" color={theme.colors.brand.primary} />
      <AppText tone="secondary" align="center">
        {text}
      </AppText>
    </View>
  );
}

// ---------------------------------------------------------------- Operation feedback

export type OperationFeedbackProps = {
  readonly status: OperationStatus;
  /**
   * True only when repeating the request is known to be safe (idempotent, or
   * re-sent with the same Idempotency-Key). Retry is never automatic.
   */
  readonly retrySafe?: boolean;
  readonly onRetry?: () => void | Promise<unknown>;
  /** Re-reads the authoritative state (refresh). Offered for conflicts and unknown outcomes. */
  readonly onVerify?: () => void | Promise<unknown>;
  /** Optional caller-provided, already translated detail (e.g. from `toPresentableError`). */
  readonly detail?: string;
  /**
   * Optional badge label replacing the status default: a business-state refusal presented in the
   * `conflict` status must not read "Data has changed" (P16.08 INT-49). Never server text.
   */
  readonly labelKey?: TranslationKey;
  readonly testID?: string;
};

/**
 * Presents what the client knows about one operation, using the P16.01
 * client operation model. It never claims completion before `confirmed`,
 * never offers a blind retry for an unknown outcome, and never retries by
 * itself.
 */
export function OperationFeedback({ status, retrySafe = false, onRetry, onVerify, detail, labelKey, testID }: OperationFeedbackProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  if (status === 'idle') return null;
  const presentation = OPERATION_PRESENTATION[status];
  const body = detail ?? t(`operation.detail.${status}`);
  const canRetry = status === 'failed' && retrySafe && onRetry !== undefined;
  const canVerify = (status === 'outcomeUnknown' || status === 'conflict') && onVerify !== undefined;
  return (
    <View testID={testID} accessibilityLiveRegion={status === 'failed' || status === 'outcomeUnknown' ? 'assertive' : 'polite'} style={{ gap: theme.spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
        <StatusBadge kind="feedback" tone={presentation.tone} label={t(labelKey ?? presentation.labelKey)} testID={testID ? `${testID}-badge` : undefined} />
        {isInFlight(status) ? <ActivityIndicator size="small" color={theme.colors.brand.primary} accessibilityLabel={t('a11y.busy')} /> : null}
      </View>
      <AppText variant="body" tone="secondary">
        {body}
      </AppText>
      {canRetry ? <Button variant="secondary" icon="refresh" label={t('common.retry')} onPress={onRetry} testID={testID ? `${testID}-retry` : undefined} /> : null}
      {canVerify ? <Button variant="secondary" icon="refresh" label={t('operation.verifyState')} onPress={onVerify} testID={testID ? `${testID}-verify` : undefined} /> : null}
    </View>
  );
}
