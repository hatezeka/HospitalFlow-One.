/**
 * Hostname policy shared by the fail-closed configuration validators
 * (P16.04, MOB-PAT-18; closes the P16.03 Supabase reserved-subdomain gap).
 *
 * Scope: deciding whether a CONFIGURED base URL can be a real deployment.
 * This is not SSRF protection and not a network control; the server and the
 * platform remain responsible for what is reachable.
 *
 * Input is always `URL.hostname` from the WHATWG parser, which already
 * lower-cases names, decodes IDNA to ASCII, and canonicalises IPv4
 * (`127.1`, `0x7f.0.0.1` -> `127.0.0.1`) and IPv6 (`[0:0::1]` -> `[::1]`).
 */

/** RFC 2606 / RFC 6761 top-level names that can never be a real service. */
const RESERVED_TLDS = new Set(['invalid', 'example', 'test', 'localhost']);
/** RFC 2606 second-level documentation domains: the name and every subdomain. */
const RESERVED_DOMAINS = ['example.com', 'example.net', 'example.org'];

export type HostShape = { readonly ok: true; readonly host: string } | { readonly ok: false };

/**
 * Lower-cases and removes ONE trailing root dot (`example.com.` is the same
 * name as `example.com`). Rejects empty labels (`a..b`, `..`), which a
 * resolver would treat inconsistently.
 */
export function normalizeHostname(hostname: string): HostShape {
  let host = hostname.toLowerCase();
  if (host.startsWith('[')) return host.endsWith(']') && host.length > 2 ? { ok: true, host } : { ok: false };
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host === '' || host.split('.').some((label) => label === '')) return { ok: false };
  return { ok: true, host };
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** 127.0.0.0/8, `[::1]`, IPv4-mapped loopback and the `localhost` name tree. */
export function isLoopbackHost(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '[::1]') return true;
  const v4 = IPV4.exec(host);
  if (v4) return Number(v4[1]) === 127;
  // WHATWG serialises ::ffff:127.x.y.z as [::ffff:7fxx:yyzz].
  return /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host);
}

/** `0.0.0.0` and `[::]` are "any address", never a service location. */
export function isUnspecifiedHost(host: string): boolean {
  return host === '0.0.0.0' || host === '[::]';
}

/** Reserved TLDs (also as a bare single label) and the documentation domains with all subdomains. */
export function isReservedHost(host: string): boolean {
  if (host.startsWith('[') || IPV4.test(host)) return false;
  const labels = host.split('.');
  if (RESERVED_TLDS.has(labels[labels.length - 1])) return true;
  return RESERVED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** A release build may only point at a name or address that can be a real deployment. */
export function isPlaceholderForRelease(host: string): boolean {
  return isLoopbackHost(host) || isUnspecifiedHost(host) || isReservedHost(host);
}
