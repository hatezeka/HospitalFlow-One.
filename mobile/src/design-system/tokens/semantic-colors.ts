import { palette } from './palette';

/** A foreground/background/border triple used by status-like surfaces. */
export type ToneColors = {
  readonly fg: string;
  readonly bg: string;
  readonly border: string;
};

export type FeedbackTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

/**
 * Operational urgency of a coordination item (how quickly staff should act).
 *
 * This is a presentation scale only. It is NOT a clinical triage
 * classification and must never be derived from, or displayed as, a triage
 * category. Backend lifecycle or priority codes are mapped to it explicitly
 * by the feature that owns them.
 */
export type OperationalUrgency = 'routine' | 'elevated' | 'urgent' | 'immediate';

export type SemanticColors = {
  readonly brand: {
    /** Teal: primary interaction colour (buttons, links, focus). */
    readonly primary: string;
    readonly primaryPressed: string;
    readonly onPrimary: string;
    /** Deep navy: structural elements (headers, navigation chrome). */
    readonly structural: string;
    readonly onStructural: string;
  };
  readonly background: {
    readonly canvas: string;
    readonly surface: string;
    readonly surfaceRaised: string;
    readonly surfaceSunken: string;
  };
  readonly text: {
    readonly primary: string;
    readonly secondary: string;
    readonly tertiary: string;
    readonly inverse: string;
    readonly link: string;
    readonly disabled: string;
  };
  readonly border: {
    readonly subtle: string;
    readonly default: string;
    /** Input outlines and other UI boundaries that need 3:1 contrast. */
    readonly strong: string;
    readonly focus: string;
  };
  readonly action: {
    readonly secondaryBg: string;
    readonly secondaryBgPressed: string;
    readonly secondaryFg: string;
    readonly destructive: string;
    readonly destructivePressed: string;
    readonly onDestructive: string;
    readonly disabledBg: string;
    readonly disabledFg: string;
  };
  readonly feedback: Readonly<Record<FeedbackTone, ToneColors>>;
  readonly urgency: Readonly<Record<OperationalUrgency, ToneColors>>;
  readonly shadow: string;
};

export const lightColors: SemanticColors = {
  brand: {
    primary: palette.teal[700],
    primaryPressed: palette.teal[800],
    onPrimary: palette.neutral[0],
    structural: palette.navy[900],
    onStructural: palette.neutral[0],
  },
  background: {
    canvas: palette.neutral[25],
    surface: palette.neutral[0],
    surfaceRaised: palette.neutral[0],
    surfaceSunken: palette.neutral[50],
  },
  text: {
    primary: palette.neutral[900],
    secondary: palette.neutral[600],
    tertiary: palette.neutral[500],
    inverse: palette.neutral[0],
    link: palette.teal[800],
    disabled: palette.neutral[500],
  },
  border: {
    subtle: palette.neutral[100],
    default: palette.neutral[200],
    strong: palette.neutral[400],
    focus: palette.teal[700],
  },
  action: {
    secondaryBg: palette.teal[100],
    secondaryBgPressed: palette.teal[200],
    secondaryFg: palette.teal[900],
    destructive: palette.red[700],
    destructivePressed: palette.red[800],
    onDestructive: palette.neutral[0],
    disabledBg: palette.neutral[100],
    disabledFg: palette.neutral[600],
  },
  feedback: {
    success: { fg: palette.green[800], bg: palette.green[100], border: palette.green[700] },
    warning: { fg: palette.amber[800], bg: palette.amber[100], border: palette.amber[700] },
    error: { fg: palette.red[800], bg: palette.red[100], border: palette.red[700] },
    info: { fg: palette.blue[800], bg: palette.blue[100], border: palette.blue[700] },
    neutral: { fg: palette.neutral[700], bg: palette.neutral[50], border: palette.neutral[400] },
  },
  urgency: {
    routine: { fg: palette.neutral[700], bg: palette.neutral[50], border: palette.neutral[400] },
    elevated: { fg: palette.amber[800], bg: palette.amber[100], border: palette.amber[700] },
    urgent: { fg: palette.orange[800], bg: palette.orange[100], border: palette.orange[800] },
    immediate: { fg: palette.neutral[0], bg: palette.red[700], border: palette.red[800] },
  },
  shadow: palette.navy[950],
};

export const darkColors: SemanticColors = {
  brand: {
    primary: palette.teal[300],
    primaryPressed: palette.teal[200],
    onPrimary: palette.navy[950],
    structural: palette.night[800],
    onStructural: palette.neutral[25],
  },
  background: {
    canvas: palette.night[950],
    surface: palette.night[900],
    surfaceRaised: palette.night[800],
    surfaceSunken: palette.night[950],
  },
  text: {
    primary: palette.neutral[25],
    secondary: palette.neutral[200],
    tertiary: palette.neutral[300],
    inverse: palette.navy[950],
    link: palette.teal[300],
    disabled: palette.neutral[400],
  },
  border: {
    subtle: palette.night[700],
    default: palette.night[600],
    strong: palette.neutral[400],
    focus: palette.teal[300],
  },
  action: {
    secondaryBg: palette.night[700],
    secondaryBgPressed: palette.night[600],
    secondaryFg: palette.teal[200],
    destructive: palette.red[300],
    destructivePressed: palette.red[100],
    onDestructive: palette.navy[950],
    disabledBg: palette.night[700],
    disabledFg: palette.neutral[300],
  },
  feedback: {
    success: { fg: palette.green[300], bg: palette.green.dark, border: palette.green[300] },
    warning: { fg: palette.amber[300], bg: palette.amber.dark, border: palette.amber[300] },
    error: { fg: palette.red[300], bg: palette.red.dark, border: palette.red[300] },
    info: { fg: palette.blue[300], bg: palette.blue.dark, border: palette.blue[300] },
    neutral: { fg: palette.neutral[200], bg: palette.night[800], border: palette.neutral[400] },
  },
  urgency: {
    routine: { fg: palette.neutral[200], bg: palette.night[800], border: palette.neutral[400] },
    elevated: { fg: palette.amber[300], bg: palette.amber.dark, border: palette.amber[300] },
    urgent: { fg: palette.orange[300], bg: palette.orange.dark, border: palette.orange[300] },
    immediate: { fg: palette.navy[950], bg: palette.red[300], border: palette.red[100] },
  },
  shadow: palette.black,
};
