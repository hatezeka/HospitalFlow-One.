/**
 * Reserved-host correction (P16.04, MOB-PAT-18, scenario I). Pure validators:
 * no network, no Supabase project contacted. All hosts are synthetic.
 */
import { validateApiConfig } from './api-config';
import { isLoopbackHost, isPlaceholderForRelease, isReservedHost, normalizeHostname } from './host-policy';
import { validateSupabaseConfig } from './supabase-config';

const KEY = 'sb_publishable_synthetic0000000000000000';
const supabase = (url: string, isDev = false) => validateSupabaseConfig({ url, anonKey: KEY, isDev });
const supabaseUrlIssue = (url: string, isDev = false) => {
  const r = supabase(url, isDev);
  return r.ok ? null : r.issues.find((i) => i.variable === 'EXPO_PUBLIC_SUPABASE_URL')?.code ?? null;
};
const apiIssue = (baseUrl: string, isDev = false) => {
  const r = validateApiConfig({ baseUrl, isDev });
  return r.ok ? null : r.issues[0].code;
};

describe('host policy', () => {
  it('normalises case and one trailing root dot, and rejects empty labels', () => {
    expect(normalizeHostname('Synthetic.Supabase.CO.')).toEqual({ ok: true, host: 'synthetic.supabase.co' });
    expect(normalizeHostname('a..b')).toEqual({ ok: false });
    expect(normalizeHostname('example.com..')).toEqual({ ok: false });
    expect(normalizeHostname('.')).toEqual({ ok: false });
    expect(normalizeHostname('[::1]')).toEqual({ ok: true, host: '[::1]' });
  });

  it.each([
    'example.com',
    'example.net',
    'example.org',
    'project.example.com',
    'a.b.example.org',
    'anything.invalid',
    'invalid',
    'svc.test',
    'svc.example',
    'app.localhost',
  ])('%s is reserved', (host) => expect(isReservedHost(host)).toBe(true));

  it.each(['example.com.au', 'notexample.com', 'attest.io', 'synthetic.supabase.co', 'testing.example-health.org', '127.0.0.1', '[::1]'])(
    '%s is not reserved',
    (host) => expect(isReservedHost(host)).toBe(false),
  );

  it('recognises IPv4 and IPv6 loopback forms after WHATWG canonicalisation', () => {
    for (const raw of ['http://127.0.0.1', 'http://127.1', 'http://0x7f.0.0.1', 'http://127.255.0.9', 'http://[::1]', 'http://[0:0:0:0:0:0:0:1]', 'http://[::ffff:127.0.0.1]', 'http://LOCALHOST.']) {
      const shape = normalizeHostname(new URL(raw).hostname);
      expect(shape.ok && isLoopbackHost(shape.host)).toBe(true);
    }
    expect(isLoopbackHost('128.0.0.1')).toBe(false);
    expect(isPlaceholderForRelease('0.0.0.0')).toBe(true);
    expect(isPlaceholderForRelease('[::]')).toBe(true);
  });
});

describe('Supabase URL validation (corrected gap)', () => {
  it.each([
    'https://example.com',
    'https://project.example.com',
    'https://Project.EXAMPLE.com',
    'https://project.example.com.',
    'https://sub.domain.example.org',
    'https://project.invalid',
    'https://project.test.',
    'https://127.0.0.1',
    'https://127.0.0.2',
    'https://[::1]',
    'https://[::ffff:127.0.0.1]',
    'https://localhost.',
    'https://0.0.0.0',
  ])('release build rejects %s as a placeholder', (url) => expect(supabaseUrlIssue(url)).toBe('placeholder'));

  it.each(['https://', 'not a url', 'https://a..b.supabase.co', 'https://synthetic.supabase.co..'])('rejects malformed %s', (url) =>
    expect(supabaseUrlIssue(url)).toBe('malformed'),
  );

  it('keeps the existing development exceptions and nothing more', () => {
    expect(supabaseUrlIssue('http://localhost:54321', true)).toBeNull();
    expect(supabaseUrlIssue('http://LOCALHOST.:54321', true)).toBeNull();
    expect(supabaseUrlIssue('http://127.0.0.1:54321', true)).toBeNull();
    expect(supabaseUrlIssue('http://[::1]:54321', true)).toBeNull();
    // Not a loopback exception that existed before: still refused over HTTP.
    expect(supabaseUrlIssue('http://10.0.2.2:54321', true)).toBe('insecure-protocol');
    expect(supabaseUrlIssue('http://synthetic.supabase.co', true)).toBe('insecure-protocol');
    // The same loopback hosts are refused in a release build.
    expect(supabaseUrlIssue('http://localhost:54321')).toBe('insecure-protocol');
    expect(supabaseUrlIssue('https://localhost:54321')).toBe('placeholder');
  });

  it('accepts intended HTTPS project URLs unchanged, including a trailing root dot', () => {
    expect(supabase('https://synthetic-project.supabase.co')).toEqual({
      ok: true,
      config: { url: 'https://synthetic-project.supabase.co', anonKey: KEY },
    });
    expect(supabaseUrlIssue('https://auth.hospital-synthetic.al.')).toBeNull();
    expect(supabaseUrlIssue('https://SYNTHETIC-project.Supabase.co')).toBeNull();
  });

  it('still refuses secret and service-role keys whatever the URL', () => {
    const r = validateSupabaseConfig({ url: 'https://synthetic-project.supabase.co', anonKey: 'sb_secret_synthetic000000000000000000', isDev: true });
    expect(r).toEqual({ ok: false, issues: [{ variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY', code: 'privileged-key' }] });
  });
});

describe('API base URL validation (same policy)', () => {
  it('rejects reserved names with case and trailing-dot variants, and emulator or loopback hosts in release', () => {
    expect(apiIssue('https://API.Example.COM.')).toBe('placeholder');
    expect(apiIssue('https://api.hf1.test')).toBe('placeholder');
    expect(apiIssue('https://10.0.2.2')).toBe('placeholder');
    expect(apiIssue('https://127.1')).toBe('placeholder');
    expect(apiIssue('https://a..b')).toBe('malformed');
  });

  it('keeps the development loopback and emulator exceptions', () => {
    expect(apiIssue('http://10.0.2.2:3000', true)).toBeNull();
    expect(apiIssue('http://localhost:3000', true)).toBeNull();
    expect(apiIssue('http://127.0.0.2:3000', true)).toBe('insecure-protocol');
  });

  it('returns a canonical base URL without the root dot', () => {
    expect(validateApiConfig({ baseUrl: 'https://API.hf1.synthetic.:8443/api/', isDev: false })).toEqual({
      ok: true,
      config: { baseUrl: 'https://api.hf1.synthetic:8443/api' },
    });
  });
});
