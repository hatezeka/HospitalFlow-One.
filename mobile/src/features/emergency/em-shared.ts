/**
 * Pure helpers shared by the Ambulance, Emergency Dispatch and Emergency
 * Team areas (P16.07). No React, no network: presentation rules only.
 */

/** JSON with object keys in a canonical (sorted) order, so maps compare structurally. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/**
 * Same logical mutation ⇔ the same payload (canonical comparison). Only
 * then is an Idempotency-Key reused by `useIdempotentCommand`.
 */
export const samePayload = <A>(a: A, b: A): boolean => canonicalJson(a) === canonicalJson(b);

/** Short, upper-case reference from an identifier; never presented as a name. */
export const emRef = (id: string): string => id.slice(-8).toUpperCase();
