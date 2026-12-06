import { darkTheme, lightTheme, resolveColorScheme, isThemePreference } from '../theme/theme';
import { CONTRAST_AA_NON_TEXT, CONTRAST_AA_TEXT, contrastRatio, relativeLuminance } from './contrast';
import { darkColors, lightColors, type SemanticColors } from './semantic-colors';
import { radius, spacing, touchTarget, typography } from './scales';

function leaves(obj: object, prefix = ''): [string, string][] {
  return Object.entries(obj).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value as object, `${prefix}${key}.`),
  );
}

describe('design tokens · structure', () => {
  it('light and dark themes define exactly the same semantic roles', () => {
    expect(leaves(darkColors).map(([k]) => k)).toEqual(leaves(lightColors).map(([k]) => k));
  });

  it('every semantic colour is a #RRGGBB value', () => {
    for (const [name, value] of [...leaves(lightColors), ...leaves(darkColors)]) {
      expect({ name, value }).toEqual({ name, value: expect.stringMatching(/^#[0-9A-F]{6}$/i) });
    }
  });

  it('spacing is a 4-point scale (2 allowed for hairline gaps)', () => {
    for (const [name, value] of Object.entries(spacing)) {
      expect({ name, ok: value === 2 || value % 4 === 0 }).toEqual({ name, ok: true });
    }
    const values = Object.values(spacing);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('radius and type scales are ordered and readable', () => {
    expect(radius.sm).toBeLessThan(radius.md);
    expect(radius.md).toBeLessThan(radius.lg);
    for (const [name, style] of Object.entries(typography)) {
      expect({ name, ok: style.lineHeight >= style.fontSize * 1.2 }).toEqual({ name, ok: true });
      expect(style.fontSize).toBeGreaterThanOrEqual(12);
    }
    expect(typography.body.fontSize).toBeGreaterThanOrEqual(16);
  });

  it('touch targets meet the 48 logical-pixel minimum', () => {
    expect(touchTarget.minimum).toBeGreaterThanOrEqual(48);
    expect(touchTarget.comfortable).toBeGreaterThan(touchTarget.minimum);
  });
});

describe.each([
  ['light', lightColors],
  ['dark', darkColors],
] as [string, SemanticColors][])('design tokens · WCAG AA contrast (%s)', (_scheme, c) => {
  const textPairs: [string, string, string][] = [
    ['text.primary/canvas', c.text.primary, c.background.canvas],
    ['text.primary/surface', c.text.primary, c.background.surface],
    ['text.secondary/surface', c.text.secondary, c.background.surface],
    ['text.secondary/canvas', c.text.secondary, c.background.canvas],
    ['text.tertiary/surface', c.text.tertiary, c.background.surface],
    ['text.link/surface', c.text.link, c.background.surface],
    ['onPrimary/primary', c.brand.onPrimary, c.brand.primary],
    ['onPrimary/primaryPressed', c.brand.onPrimary, c.brand.primaryPressed],
    ['onStructural/structural', c.brand.onStructural, c.brand.structural],
    ['secondaryFg/secondaryBg', c.action.secondaryFg, c.action.secondaryBg],
    ['onDestructive/destructive', c.action.onDestructive, c.action.destructive],
    ['disabledFg/disabledBg', c.action.disabledFg, c.action.disabledBg],
    ...Object.entries(c.feedback).map(([k, v]): [string, string, string] => [`feedback.${k}`, v.fg, v.bg]),
    ...Object.entries(c.urgency).map(([k, v]): [string, string, string] => [`urgency.${k}`, v.fg, v.bg]),
    ...Object.entries(c.feedback).map(([k, v]): [string, string, string] => [`feedback.${k} on surface`, v.fg, c.background.surface]),
  ];

  it.each(textPairs)('%s ≥ 4.5:1', (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(CONTRAST_AA_TEXT);
  });

  it.each([
    ['border.strong/surface', c.border.strong, c.background.surface],
    ['border.focus/surface', c.border.focus, c.background.surface],
    ['primary/canvas', c.brand.primary, c.background.canvas],
  ])('%s ≥ 3:1 (non-text UI)', (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(CONTRAST_AA_NON_TEXT);
  });

  it('urgency levels are visually distinct from each other', () => {
    const backgrounds = Object.values(c.urgency).map((u) => u.bg);
    expect(new Set(backgrounds).size).toBe(backgrounds.length);
  });
});

describe('contrast utility', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
  });
  it('rejects malformed colours', () => {
    expect(() => relativeLuminance('teal')).toThrow();
  });
});

describe('theme resolution', () => {
  it('explicit preference wins over the system appearance', () => {
    expect(resolveColorScheme('dark', 'light')).toBe('dark');
    expect(resolveColorScheme('light', 'dark')).toBe('light');
  });
  it('system preference follows the OS and defaults to light', () => {
    expect(resolveColorScheme('system', 'dark')).toBe('dark');
    expect(resolveColorScheme('system', 'light')).toBe('light');
    expect(resolveColorScheme('system', null)).toBe('light');
    expect(resolveColorScheme('system', 'unspecified')).toBe('light');
  });
  it('builds distinct light/dark themes from the same token scales', () => {
    expect(lightTheme.spacing).toBe(darkTheme.spacing);
    expect(lightTheme.typography).toBe(darkTheme.typography);
    expect(lightTheme.colors.background.canvas).not.toBe(darkTheme.colors.background.canvas);
    expect(lightTheme.elevation('none')).toEqual({});
    expect(darkTheme.elevation('medium')).toMatchObject({ elevation: 3 });
  });
  it('validates preference values', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('sepia')).toBe(false);
    expect(isThemePreference(undefined)).toBe(false);
  });
});
