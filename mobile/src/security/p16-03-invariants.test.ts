/**
 * P16.03 presentation-security invariants (MOB-NAV-11/17/18). Static checks
 * over production source (tests and test utilities excluded); comments are
 * stripped so documentation of a prohibition never counts as a use.
 */
import fs from 'node:fs';
import path from 'node:path';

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
const production = [...sourceFiles(path.join(ROOT, 'src')), ...sourceFiles(path.join(ROOT, 'lib'))].map(rel).filter((f) => !isTest(f));
const code = (f: string) =>
  fs
    .readFileSync(path.join(ROOT, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
const importsOf = (f: string) => [...code(f).matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);

const routes = production.filter((f) => f.startsWith('src/app/'));
const p1603 = production.filter((f) => /^src\/(session|navigation|services|app)\//.test(f) || f === 'lib/supabase.ts');

describe('legacy Supabase data access is not expanded', () => {
  it('direct table / RPC access exists only in the two legacy MVP files', () => {
    const users = production.filter((f) => /\.from\(\s*['"`]|\.rpc\(|kerkesat_pastrimit|user_roles|\bservice_requests\b(?!\.created\b)/.test(code(f)));
    expect(users.sort()).toEqual(['src/components/NewRequestScreen.tsx', 'src/legacy/LegacyCleaningRequestsScreen.tsx']);
  });

  it('no route reaches the legacy screens', () => {
    for (const f of routes) {
      for (const spec of importsOf(f)) {
        expect(spec).not.toMatch(/legacy|NewRequestScreen|components\/auth\/LoginScreen/);
      }
    }
  });

  it('only the auth gateway, the client factory and legacy code import Supabase', () => {
    const importers = production.filter((f) => importsOf(f).some((s) => /supabase/i.test(s) && !s.includes('supabase-config') && !s.includes('supabase-auth-gateway')));
    expect(importers.sort()).toEqual([
      'lib/supabase.ts',
      'src/components/NewRequestScreen.tsx',
      'src/components/auth/LoginScreen.tsx',
      'src/legacy/LegacyCleaningRequestsScreen.tsx',
      'src/session/runtime-services.ts',
      'src/session/supabase-auth-gateway.ts',
    ]);
  });

  it('identity never comes from provider metadata or client role tables', () => {
    for (const f of production) expect(code(f)).not.toMatch(/user_metadata|app_metadata|\.role\b\s*===|isAdmin|ADMIN'/);
  });
});

describe('P16.03 privacy and release isolation', () => {
  it('session, API and navigation code never logs (no token or identity in logs)', () => {
    for (const f of p1603) expect(code(f)).not.toMatch(/console\.(log|info|warn|error|debug)/);
  });

  it('production session wiring cannot select a synthetic gateway or fixture', () => {
    for (const f of [...p1603, 'src/app/_layout.tsx']) {
      expect(importsOf(f).some((s) => /fixtures|synthetic|test-utils/.test(s))).toBe(false);
    }
  });

  it('the hospital selection and tokens are never written to the preference store', () => {
    for (const f of production.filter((p) => p.startsWith('src/session/') || p.startsWith('src/navigation/'))) {
      expect(importsOf(f).some((s) => s.includes('preference-store'))).toBe(false);
    }
  });

  it('the API client sends no cookies and never caches responses', () => {
    const client = code('src/services/api/client/api-client.ts');
    expect(client).toMatch(/credentials:\s*'omit'/);
    expect(client).toMatch(/cache:\s*'no-store'/);
    // Exactly one network call per request and no loop around it: no automatic retry.
    expect(client.match(/doFetch\(/g)).toHaveLength(1);
    expect(client).not.toMatch(/\bwhile\s*\(|for\s*\(\s*let\s+attempt/);
  });

  it('the dev showcase stays behind SHOWCASE_ENABLED in the root navigator', () => {
    const layout = code('src/app/_layout.tsx');
    expect(layout).toMatch(/useState\(\(\) => SHOWCASE_ENABLED && pathname\.startsWith\('\/dev'\)\)/);
    expect(layout).toMatch(/<Stack\.Protected guard=\{devRequested\}>\s*<Stack\.Screen name="dev" \/>/);
  });

  it('no hardcoded API origin or credential in the configuration modules', () => {
    for (const f of ['src/config/api-config.ts', 'src/session/runtime-services.ts']) {
      const src = code(f);
      expect(src).not.toMatch(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
      expect(src).not.toMatch(/\?\?\s*['"`]|\|\|\s*['"`]/);
    }
  });
});
