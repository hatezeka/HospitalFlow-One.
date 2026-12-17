import { NGJYRAT_DARK, NGJYRAT_LIGHT, ngjyratERolit, TEKSTI, PREKJA_MIN, type Ngjyrat } from './tema';

/** Raporti i kontrastit sipas WCAG 2.x (luminanca relative). */
function kontrasti(a: string, b: string): number {
  const L = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [L(a), L(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const temat: [string, Ngjyrat][] = [];
for (const [emri, baza, eErret] of [
  ['light', NGJYRAT_LIGHT, false],
  ['dark', NGJYRAT_DARK, true],
] as const) {
  temat.push([`${emri}/baze`, baza]);
  for (const roli of ['infermiere', 'mjek', 'pastrim'] as const) {
    temat.push([`${emri}/${roli}`, { ...baza, ...ngjyratERolit(roli, eErret) }]);
  }
}

describe('UX04: kontrasti i temave (WCAG AA)', () => {
  it.each(temat)('%s: teksti mbi sfond >= 4.5:1', (_emri, c) => {
    for (const sfondi of [c.background, c.surface, c.surfaceAlt]) {
      for (const teksti of [c.text, c.textMuted, c.textFaint, c.placeholder, c.accent, c.danger, c.warning, c.success, c.info]) {
        expect(kontrasti(teksti, sfondi)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(temat)('%s: etiketat dhe butonat >= 4.5:1', (_emri, c) => {
    expect(kontrasti(c.accent, c.accentSoft)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.danger, c.dangerSoft)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.warning, c.warningSoft)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.success, c.successSoft)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.info, c.infoSoft)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.onAccent, c.accent)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.primaryText, c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.onSuccess, c.success)).toBeGreaterThanOrEqual(4.5);
    expect(kontrasti(c.onDanger, c.danger)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(temat)('%s: kufiri i fushave te shkrimit >= 3:1', (_emri, c) => {
    for (const sfondi of [c.background, c.surface, c.surfaceAlt]) {
      expect(kontrasti(c.borderInput, sfondi)).toBeGreaterThanOrEqual(3);
    }
  });

  it('shkalla e tekstit nuk ka madhesi nen 12 dhe prekja eshte >= 44', () => {
    expect(Math.min(...Object.values(TEKSTI))).toBeGreaterThanOrEqual(12);
    expect(Object.values(TEKSTI).every(Number.isInteger)).toBe(true);
    expect(PREKJA_MIN).toBeGreaterThanOrEqual(44);
  });
});
