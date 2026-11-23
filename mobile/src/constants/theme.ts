/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#000000',
    background: '#ffffff',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#60646C',
  },
  dark: {
    text: '#ffffff',
    background: '#000000',
    backgroundElement: '#212225',
    backgroundSelected: '#2E3135',
    textSecondary: '#B0B4BA',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/**
 * Paleta e HospitalFlow One.
 * Ngjyra kryesore: #113855 (navy), theksi: #3276A9 (blu).
 * Te gjitha ekranet duhet t'i marrin ngjyrat nga ketu.
 */
export const HF = {
  primary: '#113855',
  primaryMuted: '#A9C3D9',
  primarySoft: '#1E4A6B',
  accent: '#3276A9',
  accentSoft: '#E3EEF7',
  onAccent: '#FFFFFF',

  background: '#EEF3F7',
  surface: '#FFFFFF',
  border: '#DCE5EC',
  text: '#0F2F47',
  textMuted: '#5E7487',
  placeholder: '#94A6B5',

  danger: '#A32D2D',
  dangerSoft: '#FCEBEB',
  dangerBorder: '#F2C4C4',
  warning: '#854F0B',
  warningSoft: '#FAEEDA',
  success: '#3B6D11',
  successSoft: '#EAF3DE',
} as const;

export const Radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
