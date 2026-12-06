import { ActivityIndicator, Pressable } from 'react-native';

import { useAppTheme } from '../theme/ThemeProvider';
import { Icon, type IconName } from './Icon';
import { usePressGuard, type PressHandler } from './use-press-guard';

export type IconButtonProps = {
  readonly icon: IconName;
  /** Required: an icon alone has no accessible name. */
  readonly accessibilityLabel: string;
  readonly onPress?: PressHandler;
  readonly disabled?: boolean;
  readonly accessibilityHint?: string;
  readonly testID?: string;
};

/** Square icon-only control with a 48×48 minimum touch target. */
export function IconButton({ icon, accessibilityLabel, onPress, disabled = false, accessibilityHint, testID }: IconButtonProps) {
  const theme = useAppTheme();
  const guard = usePressGuard(onPress, { cooldownMs: theme.motion.pressCooldownMs, disabled });
  const inactive = disabled || guard.pending;
  const color = disabled ? theme.colors.action.disabledFg : theme.colors.brand.primary;
  return (
    <Pressable
      testID={testID}
      onPress={guard.onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: guard.pending }}
      style={({ pressed }) => ({
        minWidth: theme.touchTarget.minimum,
        minHeight: theme.touchTarget.minimum,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radius.pill,
        backgroundColor: pressed ? theme.colors.action.secondaryBgPressed : 'transparent',
      })}>
      {guard.pending ? <ActivityIndicator size="small" color={color} /> : <Icon name={icon} size="lg" color={color} />}
    </Pressable>
  );
}
