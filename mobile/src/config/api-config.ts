/**
 * Backend API base-URL configuration (P16.03, MOB-NAV-04 / MOB-NAV-06).
 *
 * Same fail-closed policy as `supabase-config.ts`: pure, never throws, never
 * contacts the network, no default URL. The published OpenAPI document has no
 * `servers` entry, so the deployment supplies the base URL through
 * EXPO_PUBLIC_HF1_API_BASE_URL. When it is missing or invalid, no API client is
 * created and the app presents "configuration unavailable".
 *
 * Issues name the variable and the problem only, never the configured value.
 */

export const API_BASE_URL_VAR = 'EXPO_PUBLIC_HF1_API_BASE_URL';

export type ApiConfigIssueCode =
  | 'missing'
  | 'malformed'
  | 'insecure-protocol'
  | 'unexpected-url-components'
  | 'placeholder';

export type ApiConfigIssue = { variable: typeof API_BASE_URL_VAR; code: ApiConfigIssueCode };

export type ApiConfig = {
  /** Absolute origin plus optional path prefix, without a trailing slash. */
  readonly baseUrl: string;
};

export type ApiConfigResult = { ok: true; config: ApiConfig } | { ok: false; issues: readonly ApiConfigIssue[] };

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '10.0.2.2']);
const RESERVED_SUFFIXES = ['.invalid', '.example', '.test', '.localhost'];
const RESERVED_HOSTS = new Set(['example.com', 'example.net', 'example.org']);

function isReservedHost(host: string): boolean {
  if (RESERVED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  return [...RESERVED_HOSTS].some((reserved) => host === reserved || host.endsWith(`.${reserved}`));
}

export function validateApiConfig(input: { baseUrl: string | undefined; isDev: boolean }): ApiConfigResult {
  const variable = API_BASE_URL_VAR;
  const fail = (code: ApiConfigIssueCode): ApiConfigResult => ({ ok: false, issues: [{ variable, code }] });
  const value = input.baseUrl?.trim();
  if (!value) return fail('missing');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fail('malformed');
  }
  const host = url.hostname.toLowerCase();
  if (!host) return fail('malformed');
  if (url.username || url.password || url.search || url.hash) return fail('unexpected-url-components');
  if (url.protocol === 'http:') {
    // Plain HTTP only for a local backend (incl. the Android emulator host) in development.
    if (!(input.isDev && LOOPBACK_HOSTS.has(host))) return fail('insecure-protocol');
  } else if (url.protocol !== 'https:') {
    return fail('insecure-protocol');
  }
  if (!input.isDev && (LOOPBACK_HOSTS.has(host) || isReservedHost(host))) {
    return fail('placeholder');
  }
  const path = url.pathname.replace(/\/+$/, '');
  return { ok: true, config: { baseUrl: `${url.protocol}//${url.host}${path}` } };
}

export function readApiConfig(): ApiConfigResult {
  return validateApiConfig({
    // Static member access so Expo inlines the value at build time.
    baseUrl: process.env.EXPO_PUBLIC_HF1_API_BASE_URL,
    isDev: typeof __DEV__ !== 'undefined' && __DEV__,
  });
}

export function describeApiConfigIssues(issues: readonly ApiConfigIssue[]): string {
  return issues.map((i) => `${i.variable}: ${i.code}`).join('; ');
}
