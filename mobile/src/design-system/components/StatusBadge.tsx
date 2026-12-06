import { Text, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../theme/ThemeProvider';
import type { FeedbackTone, OperationalUrgency } from '../tokens/semantic-colors';
import { Icon, type IconName } from './Icon';

const FEEDBACK_ICON: Readonly<Record<FeedbackTone, IconName>> = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'info',
  neutral: 'neutral',
};

const URGENCY_ICON: Readonly<Record<OperationalUrgency, IconName>> = {
  routine: 'urgencyRoutine',
  elevated: 'urgencyElevated',
  urgent: 'urgencyUrgent',
  immediate: 'urgencyImmediate',
};

export type StatusBadgeProps =
  | { readonly kind: 'feedback'; readonly tone: FeedbackTone; readonly label: string; readonly testID?: string }
  | {
      readonly kind: 'urgency';
      readonly level: OperationalUrgency;
      /** Defaults to the translated urgency name. */
      readonly label?: string;
      readonly testID?: string;
    };

/**
 * Status indicator that never relies on colour alone: every badge has an
 * icon whose shape differs per state AND a visible text label, and is
 * announced as a single element ("Status: …" / "Operational urgency: …").
 *
 * Urgency is OPERATIONAL (how fast to act), not clinical triage.
 */
export function StatusBadge(props: StatusBadgeProps) {
  const theme = useAppTheme();
  const { t } = useI18n();

  const isUrgency = props.kind === 'urgency';
  const colors = isUrgency ? theme.colors.urgency[props.level] : theme.colors.feedback[props.tone];
  const icon = isUrgency ? URGENCY_ICON[props.level] : FEEDBACK_ICON[props.tone];
  const label = isUrgency ? (props.label ?? t(`urgency.${props.level}`)) : props.label;
  const a11yLabel = isUrgency ? t('a11y.urgency', { label }) : t('a11y.status', { label });

  return (
    <View
      testID={props.testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={a11yLabel}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: theme.spacing.xs,
        paddingVertical: theme.spacing.xs,
        paddingHorizontal: theme.spacing.sm,
        // `lg`, not `pill`: a pill radius turns multi-line (long or enlarged) labels into a clipping ellipse.
        borderRadius: theme.radius.lg,
        borderWidth: isUrgency && props.level === 'immediate' ? 2 : 1,
        borderColor: colors.border,
        backgroundColor: colors.bg,
        maxWidth: '100%',
      }}>
      <Icon name={icon} size="sm" color={colors.fg} />
      <ColoredLabel color={colors.fg} text={label} />
    </View>
  );
}

function ColoredLabel({ color, text }: { color: string; text: string }) {
  const { typography } = useAppTheme();
  // Badge colours are tone-specific tokens, so the token type style is applied directly.
  return <Text style={[typography.label, { color, flexShrink: 1 }]}>{text}</Text>;
}
