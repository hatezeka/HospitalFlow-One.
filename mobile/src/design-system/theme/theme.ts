import type { ViewStyle } from 'react-native';

import { darkColors, lightColors, type SemanticColors } from '../tokens/semantic-colors';
import {
  iconSize,
  motion,
  radius,
  spacing,
  touchTarget,
  typography,
  type ElevationLevel,
} from '../tokens/scales';

export type ColorScheme = 'light' | 'dark';

/** What the user chose. `system` follows the operating-system appearance. */
export type ThemePreference = 'system' | 'light' | 'dark';
export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export type Theme = {
  readonly scheme: ColorScheme;
  readonly colors: SemanticColors;
  readonly spacing: typeof spacing;
  readonly radius: typeof radius;
  readonly typography: typeof typography;
  readonly iconSize: typeof iconSize;
  readonly touchTarget: typeof touchTarget;
  readonly motion: typeof motion;
  readonly elevation: (level: ElevationLevel) => ViewStyle;
};

function elevationFor(scheme: ColorScheme, colors: SemanticColors) {
  return (level: ElevationLevel): ViewStyle => {
    if (level === 'none') return {};
    // Dark surfaces express depth through lighter surfaces, so shadows stay subtle.
    const opacity = scheme === 'dark' ? 0.35 : level === 'low' ? 0.08 : 0.12;
    const blur = level === 'low' ? 4 : 10;
    return {
      shadowColor: colors.shadow,
      shadowOpacity: opacity,
      shadowRadius: blur,
      shadowOffset: { width: 0, height: level === 'low' ? 1 : 4 },
      elevation: level === 'low' ? 1 : 3,
    };
  };
}

export function createTheme(scheme: ColorScheme): Theme {
  const colors = scheme === 'dark' ? darkColors : lightColors;
  return {
    scheme,
    colors,
    spacing,
    radius,
    typography,
    iconSize,
    touchTarget,
    motion,
    elevation: elevationFor(scheme, colors),
  };
}

export const lightTheme = createTheme('light');
export const darkTheme = createTheme('dark');

/**
 * Resolve the effective scheme. When the OS reports no preference
 * (null/undefined/'unspecified'), light is used.
 */
export function resolveColorScheme(
  preference: ThemePreference,
  systemScheme: string | null | undefined,
): ColorScheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemScheme === 'dark' ? 'dark' : 'light';
}
