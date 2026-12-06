import type { TextStyle } from 'react-native';

/** 4-point spacing scale. Use these keys; never literal margins/paddings. */
export const spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;
export type SpacingToken = keyof typeof spacing;

export const radius = {
  none: 0,
  sm: 6,
  md: 10,
  lg: 14,
  pill: 999,
} as const;
export type RadiusToken = keyof typeof radius;

export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const satisfies Record<string, NonNullable<TextStyle['fontWeight']>>;
export type FontWeightToken = keyof typeof fontWeight;

type TypeStyle = {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: NonNullable<TextStyle['fontWeight']>;
  readonly letterSpacing?: number;
};

/**
 * Type scale. Sizes are base sizes: the OS font-scale setting multiplies them
 * (Dynamic Type / Android font size), so components must not set fixed
 * heights on text containers.
 */
export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: fontWeight.bold },
  title: { fontSize: 22, lineHeight: 28, fontWeight: fontWeight.bold },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: fontWeight.semibold },
  body: { fontSize: 16, lineHeight: 24, fontWeight: fontWeight.regular },
  bodyStrong: { fontSize: 16, lineHeight: 24, fontWeight: fontWeight.semibold },
  label: { fontSize: 15, lineHeight: 20, fontWeight: fontWeight.semibold },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: fontWeight.regular },
  overline: { fontSize: 12, lineHeight: 16, fontWeight: fontWeight.bold, letterSpacing: 0.6 },
} as const satisfies Record<string, TypeStyle>;
export type TypographyVariant = keyof typeof typography;

export const iconSize = {
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
} as const;
export type IconSizeToken = keyof typeof iconSize;

/**
 * Touch targets. 48 logical pixels is the minimum for anything tappable
 * (Material guidance; iOS HIG is 44pt). `comfortable` is used for the
 * primary action of a screen.
 */
export const touchTarget = {
  minimum: 48,
  comfortable: 56,
} as const;

/** Elevation is restrained: two levels only. */
export const elevationLevels = ['none', 'low', 'medium'] as const;
export type ElevationLevel = (typeof elevationLevels)[number];

export const motion = {
  /** Minimum gap between accepted presses of the same synchronous action. */
  pressCooldownMs: 600,
} as const;
