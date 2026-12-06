import {
  describeSupabaseConfigIssues,
  SUPABASE_ANON_KEY_VAR,
  SUPABASE_URL_VAR,
  SupabaseConfigError,
  validateSupabaseConfig,
} from './supabase-config';

// Synthetic, structurally plausible values. None of them belongs to a real project.
const URL_OK = 'https://synthetic-project.supabase.co';
const KEY_OK = 'sb_publishable_synthetic0000000000000000';

function jwtWithRole(role: string): string {
  const enc = (o: object) => globalThis.btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ role, iss: 'synthetic' })}.c2lnbmF0dXJl`;
}

const codes = (url: string | undefined, anonKey: string | undefined, isDev = false) => {
  const r = validateSupabaseConfig({ url, anonKey, isDev });
  return r.ok ? [] : r.issues.map((i) => `${i.variable}:${i.code}`);
};

describe('Supabase configuration validation (fail closed)', () => {
  it('accepts a complete HTTPS configuration and trims it', () => {
    const r = validateSupabaseConfig({ url: ` ${URL_OK} `, anonKey: ` ${KEY_OK}\n`, isDev: false });
    expect(r).toEqual({ ok: true, config: { url: URL_OK, anonKey: KEY_OK } });
  });

  it('accepts a legacy anon JWT key', () => {
    expect(codes(URL_OK, jwtWithRole('anon'))).toEqual([]);
  });

  it('reports every missing variable, including empty and blank values', () => {
    const both = [`${SUPABASE_URL_VAR}:missing`, `${SUPABASE_ANON_KEY_VAR}:missing`];
    expect(codes(undefined, undefined)).toEqual(both);
    expect(codes('', '')).toEqual(both);
    expect(codes('   ', '\n')).toEqual(both);
  });

  it('rejects malformed URLs and keys', () => {
    expect(codes('not a url', KEY_OK)).toEqual([`${SUPABASE_URL_VAR}:malformed`]);
    expect(codes(URL_OK, 'short')).toEqual([`${SUPABASE_ANON_KEY_VAR}:malformed`]);
    expect(codes(URL_OK, 'sb_publishable_has inner whitespace 000')).toEqual([
      `${SUPABASE_ANON_KEY_VAR}:malformed`,
    ]);
  });

  it('requires HTTPS outside a local development stack', () => {
    expect(codes('http://synthetic-project.supabase.co', KEY_OK, true)).toEqual([
      `${SUPABASE_URL_VAR}:insecure-protocol`,
    ]);
    expect(codes('ftp://synthetic-project.supabase.co', KEY_OK, true)).toEqual([
      `${SUPABASE_URL_VAR}:insecure-protocol`,
    ]);
    expect(codes('http://127.0.0.1:54321', KEY_OK, false)).toEqual([
      `${SUPABASE_URL_VAR}:insecure-protocol`,
    ]);
  });

  it('rejects credentials, query strings and fragments in the URL', () => {
    for (const url of [
      'https://user:pass@synthetic-project.supabase.co',
      'https://synthetic-project.supabase.co/?apikey=x',
      'https://synthetic-project.supabase.co/#token',
    ]) {
      expect(codes(url, KEY_OK)).toEqual([`${SUPABASE_URL_VAR}:unexpected-url-components`]);
    }
  });

  it('refuses placeholder keys in every build', () => {
    for (const key of ['placeholder', 'CHANGEME', 'your-anon-key', 'undefined']) {
      expect(codes(URL_OK, key, true)).toEqual([`${SUPABASE_ANON_KEY_VAR}:placeholder`]);
    }
  });

  it('refuses privileged keys in every build', () => {
    for (const isDev of [true, false]) {
      expect(codes(URL_OK, 'sb_secret_synthetic000000000000000000', isDev)).toEqual([
        `${SUPABASE_ANON_KEY_VAR}:privileged-key`,
      ]);
      expect(codes(URL_OK, jwtWithRole('service_role'), isDev)).toEqual([
        `${SUPABASE_ANON_KEY_VAR}:privileged-key`,
      ]);
    }
  });

  it('treats undecodable JWT-shaped keys as non-privileged opaque keys', () => {
    expect(codes(URL_OK, 'aaaaaaaaaa.%%%%%%%%%%.bbbbbbbbbb')).toEqual([]);
    expect(codes(URL_OK, `${globalThis.btoa('{}')}.${globalThis.btoa('[1]')}.signature00000000`)).toEqual([]);
  });

  describe('development and release separation', () => {
    it('allows a local HTTP stack and reserved hosts only in development', () => {
      expect(codes('http://127.0.0.1:54321', KEY_OK, true)).toEqual([]);
      expect(codes('http://localhost:54321', KEY_OK, true)).toEqual([]);
      expect(codes('https://supabase.invalid', KEY_OK, true)).toEqual([]);
    });

    it('rejects loopback and reserved placeholder hosts in release builds', () => {
      for (const url of [
        'https://localhost:54321',
        'https://supabase.invalid',
        'https://project.example',
        'https://project.test',
        'https://example.com',
      ]) {
        expect(codes(url, KEY_OK, false)).toEqual([`${SUPABASE_URL_VAR}:placeholder`]);
      }
    });
  });

  it('never includes configured values in issue descriptions or errors', () => {
    const secretish = 'sb_secret_DO_NOT_LEAK_0000000000000000';
    const url = 'https://leak-me:hunter2@synthetic-project.supabase.co';
    const r = validateSupabaseConfig({ url, anonKey: secretish, isDev: false });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const error = new SupabaseConfigError(r.issues);
    for (const text of [describeSupabaseConfigIssues(r.issues), error.message]) {
      expect(text).not.toMatch(/DO_NOT_LEAK|hunter2|leak-me|synthetic-project/);
    }
    expect(error.name).toBe('SupabaseConfigError');
    expect(error.issues).toEqual(r.issues);
  });
});
