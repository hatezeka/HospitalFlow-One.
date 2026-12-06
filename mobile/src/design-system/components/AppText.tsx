import { Text, type AccessibilityRole, type TextProps, type TextStyle } from 'react-native';

import { useAppTheme } from '../theme/ThemeProvider';
import type { FeedbackTone } from '../tokens/semantic-colors';
import type { TypographyVariant } from '../tokens/scales';

export type TextTone =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'inverse'
  | 'link'
  | 'disabled'
  | 'onPrimary'
  | FeedbackTone;

export type AppTextProps = Omit<TextProps, 'style'> & {
  readonly variant?: TypographyVariant;
  readonly tone?: TextTone;
  readonly align?: TextStyle['textAlign'];
  /** Layout-only overrides (margins, flex). Colours and type come from tokens. */
  readonly style?: Pick<TextStyle, 'marginTop' | 'marginBottom' | 'flexShrink' | 'flex'>;
  readonly accessibilityRole?: AccessibilityRole;
};

/**
 * Text primitive. Font scaling stays enabled (no `allowFontScaling={false}`);
 * callers must let text wrap rather than truncating critical information.
 */
export function AppText({ variant = 'body', tone = 'primary', align, style, ...rest }: AppTextProps) {
  const { colors, typography } = useAppTheme();
  const color = (() => {
    switch (tone) {
      case 'primary':
      case 'secondary':
      case 'tertiary':
      case 'inverse':
      case 'link':
      case 'disabled':
        return colors.text[tone];
      case 'onPrimary':
        return colors.brand.onPrimary;
      default:
        return colors.feedback[tone].fg;
    }
  })();
  return <Text {...rest} style={[typography[variant], { color, textAlign: align }, style]} />;
}
