/**
 * Supabase Auth configuration validation (P16.01.01, MOB-STAB-06).
 *
 * Pure and side-effect free: it never contacts Supabase and never throws. The
 * client factory in `lib/supabase.ts` calls it lazily, at first use, so a
 * static web render or a build no longer needs authentication configuration
 * merely to evaluate modules. When the configuration is missing or invalid,
 * the caller must fail closed: no client is created, so no session can exist.
 *
 * Issues name the variable and the problem only, never the configured value.
 */

export const SUPABASE_URL_VAR = 'EXPO_PUBLIC_SUPABASE_URL';
export const SUPABASE_ANON_KEY_VAR = 'EXPO_PUBLIC_SUPABASE_ANON_KEY';

export type SupabaseConfigIssueCode =
  | 'missing'
  | 'malformed'
  | 'insecure-protocol'
  | 'unexpected-url-components'
  | 'placeholder'
  | 'privileged-key';

export type SupabaseConfigIssue = {
  variable: typeof SUPABASE_URL_VAR | typeof SUPABASE_ANON_KEY_VAR;
  code: SupabaseConfigIssueCode;
};

export type SupabaseConfig = { url: string; anonKey: string };

export type SupabaseConfigResult =
  | { ok: true; config: SupabaseConfig }
  | { ok: false; issues: readonly SupabaseConfigIssue[] };

export type SupabaseConfigInput = {
  url: string | undefined;
  anonKey: string | undefined;
  /** `__DEV__`. Release builds apply the stricter rules. */
  isDev: boolean;
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
/** RFC 2606 / RFC 6761 names that can never be a real project. */
const RESERVED_SUFFIXES = ['.invalid', '.example', '.test', '.localhost'];
const RESERVED_HOSTS = new Set(['example.com', 'example.net', 'example.org']);
const PLACEHOLDER_KEYS = new Set([
  'placeholder',
  'changeme',
  'change-me',
  'your-anon-key',
  'your_anon_key',
  'anon-key',
  'undefined',
  'null',
]);
const MIN_KEY_LENGTH = 20;

function isReservedHost(host: string): boolean {
  return RESERVED_HOSTS.has(host) || RESERVED_SUFFIXES.some((s) => host.endsWith(s));
}

function decodeJwtRole(key: string): string | undefined {
  const parts = key.split('.');
  if (parts.length !== 3) return undefined;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const payload: unknown = JSON.parse(globalThis.atob(padded));
    if (payload && typeof payload === 'object' && 'role' in payload) {
      const role = (payload as { role: unknown }).role;
      return typeof role === 'string' ? role : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function validateUrl(raw: string | undefined, isDev: boolean): SupabaseConfigIssue | undefined {
  const variable = SUPABASE_URL_VAR;
  const value = raw?.trim();
  if (!value) return { variable, code: 'missing' };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { variable, code: 'malformed' };
  }
  const host = url.hostname.toLowerCase();
  if (!host) return { variable, code: 'malformed' };
  if (url.username || url.password || url.search || url.hash) {
    return { variable, code: 'unexpected-url-components' };
  }
  if (url.protocol === 'http:') {
    // Plain HTTP only for a local Supabase stack in a development build.
    if (!(isDev && LOOPBACK_HOSTS.has(host))) return { variable, code: 'insecure-protocol' };
  } else if (url.protocol !== 'https:') {
    return { variable, code: 'insecure-protocol' };
  }
  if (!isDev && (LOOPBACK_HOSTS.has(host) || isReservedHost(host))) {
    return { variable, code: 'placeholder' };
  }
  return undefined;
}

function validateKey(raw: string | undefined): SupabaseConfigIssue | undefined {
  const variable = SUPABASE_ANON_KEY_VAR;
  const value = raw?.trim();
  if (!value) return { variable, code: 'missing' };
  if (PLACEHOLDER_KEYS.has(value.toLowerCase())) return { variable, code: 'placeholder' };
  if (/\s/.test(value) || value.length < MIN_KEY_LENGTH) return { variable, code: 'malformed' };
  // A secret or service-role key bypasses row-level security and must never be
  // shipped in a client bundle: refuse it even in development.
  if (value.startsWith('sb_secret_') || decodeJwtRole(value) === 'service_role') {
    return { variable, code: 'privileged-key' };
  }
  return undefined;
}

export function validateSupabaseConfig(input: SupabaseConfigInput): SupabaseConfigResult {
  const issues = [validateUrl(input.url, input.isDev), validateKey(input.anonKey)].filter(
    (issue): issue is SupabaseConfigIssue => issue !== undefined,
  );
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    config: { url: input.url!.trim(), anonKey: input.anonKey!.trim() },
  };
}

/** Safe, value-free description for logs and the configuration error screen. */
export function describeSupabaseConfigIssues(issues: readonly SupabaseConfigIssue[]): string {
  return issues.map((issue) => `${issue.variable}: ${issue.code}`).join('; ');
}

export class SupabaseConfigError extends Error {
  readonly issues: readonly SupabaseConfigIssue[];

  constructor(issues: readonly SupabaseConfigIssue[]) {
    super(`Authentication configuration is unavailable (${describeSupabaseConfigIssues(issues)}).`);
    this.name = 'SupabaseConfigError';
    this.issues = issues;
  }
}
