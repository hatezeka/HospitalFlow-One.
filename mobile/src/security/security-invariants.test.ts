/**
 * Cross-cutting presentation-security invariants (MOB-STAB-10, MOB-STAB-13).
 * Static source checks complement the release-bundle inspection.
 */
import fs from 'node:fs';
import path from 'node:path';

import { createSyntheticIdentityGateway, SYNTHETIC_PROFILES } from '@/fixtures/synthetic/identity-fixtures';
import { PREFERENCE_STORAGE_KEYS } from '@/preferences/preference-store';

const ROOT = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');
const isTest = (f: string) => /\.test\.tsx?$/.test(f) || f.includes('/test-utils/');
const productionFiles = [...sourceFiles(path.join(ROOT, 'src')), ...sourceFiles(path.join(ROOT, 'lib'))]
  .map(rel)
  .filter((f) => !isTest(f));
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('synthetic identities stay synthetic', () => {
  it('only the fixtures and the dev showcase reference synthetic fixtures', () => {
    const importers = productionFiles.filter((f) =>
      /(from|require\()\s*['"][^'"]*fixtures\/synthetic/.test(read(f)),
    );
    // Exact list: both files are part of the dev-only showcase (loaded only behind __DEV__).
    expect(importers.sort()).toEqual(['src/features/dev-showcase/ComponentShowcaseSections.tsx', 'src/features/dev-showcase/DesignSystemShowcase.tsx']);
  });

  it('the dev showcase route loads only behind __DEV__', () => {
    const route = read('src/app/dev/design-system.tsx');
    expect(route).toMatch(/__DEV__\s*\?/);
    expect(read('src/app/dev/_layout.tsx')).toMatch(/SHOWCASE_ENABLED/);
  });

  it('fixtures are labelled, use the reserved synthetic id prefix and are not an API gateway', () => {
    for (const id of Object.keys(SYNTHETIC_PROFILES) as (keyof typeof SYNTHETIC_PROFILES)[]) {
      expect(createSyntheticIdentityGateway(id).kind).toBe('synthetic-fixture');
    }
    const ids = read('src/fixtures/synthetic/identity-fixtures.ts').match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
    );
    expect(ids?.length).toBeGreaterThan(0);
    for (const id of ids ?? []) expect(id.startsWith('5e000000-')).toBe(true);
  });
});

describe('authentication configuration has no insecure defaults', () => {
  it('ships no hardcoded Supabase URL, key or fallback client', () => {
    for (const f of ['lib/supabase.ts', 'src/config/supabase-config.ts']) {
      const src = read(f);
      expect(src).not.toMatch(/https:\/\/[a-z0-9-]+\.supabase\.co/);
      expect(src).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
      expect(src).not.toMatch(/sb_publishable_[A-Za-z0-9]/);
      expect(src).not.toMatch(/\?\?\s*['"`]|\|\|\s*['"`]/);
    }
  });

  it('presentation layers never talk to Supabase directly', () => {
    const presentation = productionFiles.filter((f) =>
      /^src\/(access|design-system|localization|preferences|features|services|app-shell)\//.test(f),
    );
    expect(presentation.length).toBeGreaterThan(20);
    for (const f of presentation) {
      expect(read(f)).not.toMatch(/(from|require\()\s*['"][^'"]*supabase/i);
    }
  });
});

describe('presentation preferences hold no personal data', () => {
  it('persists only the theme and locale keys', () => {
    expect([...PREFERENCE_STORAGE_KEYS].sort()).toEqual(['hf1.pref.locale', 'hf1.pref.theme']);
  });
});
