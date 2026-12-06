import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import { useAppTheme } from '../theme/ThemeProvider';
import type { IconSizeToken } from '../tokens/scales';

const symbol = (ios: string, android: string) => ({ ios, android, web: android }) as SymbolViewProps['name'];

/** Central icon map: SF Symbols on iOS, Material Symbols on Android/web (via expo-symbols). */
export const ICONS = {
  success: symbol('checkmark.circle', 'check_circle'),
  warning: symbol('exclamationmark.triangle', 'warning'),
  error: symbol('xmark.octagon', 'error'),
  info: symbol('info.circle', 'info'),
  neutral: symbol('circle', 'radio_button_unchecked'),
  urgencyRoutine: symbol('minus.circle', 'do_not_disturb_on'),
  urgencyElevated: symbol('arrow.up.circle', 'arrow_circle_up'),
  urgencyUrgent: symbol('exclamationmark.circle', 'priority_high'),
  urgencyImmediate: symbol('bolt.circle', 'bolt'),
  offline: symbol('wifi.slash', 'wifi_off'),
  empty: symbol('tray', 'inbox'),
  refresh: symbol('arrow.clockwise', 'refresh'),
  add: symbol('plus', 'add'),
  close: symbol('xmark', 'close'),
  sun: symbol('sun.max', 'light_mode'),
  moon: symbol('moon', 'dark_mode'),
  language: symbol('globe', 'language'),
} as const;

export type IconName = keyof typeof ICONS;

type Props = {
  readonly name: IconName;
  readonly size?: IconSizeToken;
  readonly color?: string;
};

/**
 * Decorative icon. It is hidden from assistive technology: meaning must
 * always be carried by adjacent text or by the parent's accessibility label.
 */
export function Icon({ name, size = 'md', color }: Props) {
  const theme = useAppTheme();
  return (
    <SymbolView
      name={ICONS[name]}
      size={theme.iconSize[size]}
      tintColor={color ?? theme.colors.text.secondary}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID={`icon-${name}`}
    />
  );
}
