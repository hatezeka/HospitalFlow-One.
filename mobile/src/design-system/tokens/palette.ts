/**
 * Raw palette — the ONLY place where literal colour values live.
 *
 * Screens and components must never import this file directly. They consume
 * the semantic roles in `semantic-colors.ts` through `useTheme()`, so that a
 * colour decision is made once and stays consistent in light and dark mode.
 */
export const palette = {
  navy: {
    950: '#071A2E',
    900: '#0B2540',
    800: '#12355B',
    700: '#1C4A78',
    300: '#9DB7D3',
    100: '#E3ECF5',
  },
  teal: {
    900: '#064747',
    800: '#085A5A',
    700: '#0A6767',
    600: '#0E7C7B',
    400: '#3FB5AE',
    300: '#6FCFC8',
    200: '#A7E3DE',
    100: '#DDF3F1',
  },
  neutral: {
    0: '#FFFFFF',
    25: '#F7F9FA',
    50: '#F0F3F5',
    100: '#E2E8EC',
    200: '#C9D3DA',
    300: '#A9B6C0',
    400: '#8292A0',
    500: '#5D6E7C',
    600: '#46576A',
    700: '#334354',
    800: '#1F2C39',
    900: '#111C27',
  },
  night: {
    950: '#08111B',
    900: '#0C1824',
    800: '#122130',
    700: '#1A2C3E',
    600: '#24394E',
    500: '#3A5168',
  },
  green: { 800: '#0F5A36', 700: '#146C43', 300: '#7BD7A4', 100: '#E2F5EA', dark: '#0F2C1F' },
  amber: { 800: '#7A4300', 700: '#8F5100', 300: '#F4C762', 100: '#FFF3D4', dark: '#30240A' },
  orange: { 800: '#8E3A0B', 300: '#F8A872', 100: '#FDEBDD', dark: '#3A1E0E' },
  red: { 800: '#8C1D18', 700: '#B3261E', 600: '#C9372C', 300: '#F4A09A', 100: '#FDE8E6', dark: '#3B1513' },
  blue: { 800: '#174A8F', 700: '#1D5FB8', 300: '#93BDF3', 100: '#E5EFFB', dark: '#13294A' },
  black: '#000000',
} as const;
