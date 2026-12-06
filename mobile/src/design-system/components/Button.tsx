import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeProvider';
import { Icon, type IconName } from './Icon';
import { usePressGuard, type PressHandler } from './use-press-guard';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive';

export type ButtonProps = {
  /** Visible text; also the accessible name. */
  readonly label: string;
  readonly onPress?: PressHandler;
  readonly variant?: ButtonVariant;
  readonly disabled?: boolean;
  /** Externally controlled busy state (e.g. operation in flight). */
  readonly loading?: boolean;
  readonly accessibilityHint?: string;
  readonly icon?: IconName;
  readonly size?: 'default' | 'comfortable';
  readonly testID?: string;
};

/**
 * Button with built-in repeated-press protection and busy/disabled states.
 *
 * `destructive` is a visual and semantic variant only. High-impact actions
 * must still route through an explicit confirmation step (P16.02) and the
 * backend's authorization; this component never skips either.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  accessibilityHint,
  icon,
  size = 'default',
  testID,
}: ButtonProps) {
  const theme = useAppTheme();
  const { colors } = theme;
  const guard = usePressGuard(onPress, { cooldownMs: theme.motion.pressCooldownMs, disabled: disabled || loading });
  const busy = loading || guard.pending;
  const inactive = disabled || busy;

  const palette = {
    primary: { bg: colors.brand.primary, pressed: colors.brand.primaryPressed, fg: colors.brand.onPrimary, border: colors.brand.primary },
    secondary: { bg: colors.action.secondaryBg, pressed: colors.action.secondaryBgPressed, fg: colors.action.secondaryFg, border: colors.border.default },
    destructive: { bg: colors.action.destructive, pressed: colors.action.destructivePressed, fg: colors.action.onDestructive, border: colors.action.destructive },
  }[variant];
  const fg = disabled ? colors.action.disabledFg : palette.fg;

  return (
    <Pressable
      testID={testID}
      onPress={guard.onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy }}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: size === 'comfortable' ? theme.touchTarget.comfortable : theme.touchTarget.minimum,
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.radius.md,
          backgroundColor: disabled ? colors.action.disabledBg : pressed ? palette.pressed : palette.bg,
          borderColor: disabled ? colors.border.default : palette.border,
          opacity: busy ? 0.85 : 1,
        },
      ]}>
      <View style={[styles.content, { gap: theme.spacing.sm }]}>
        {busy ? (
          <ActivityIndicator size="small" color={fg} testID={testID ? `${testID}-busy` : undefined} />
        ) : icon ? (
          <Icon name={icon} size="md" color={fg} />
        ) : null}
        <Text style={[theme.typography.label, styles.label, { color: fg }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderWidth: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 1 },
  label: { flexShrink: 1, textAlign: 'center' },
});

type VariantProps = Omit<ButtonProps, 'variant'>;
export const PrimaryButton = (props: VariantProps) => <Button {...props} variant="primary" />;
export const SecondaryButton = (props: VariantProps) => <Button {...props} variant="secondary" />;
export const DestructiveButton = (props: VariantProps) => <Button {...props} variant="destructive" />;
