import type { IncomingMessage } from 'node:http';
import { isNonNilUuid as isIdentityUuid } from '../../shared/identifier.js';
import { authenticationDenied } from './auth-errors.js';

export { isIdentityUuid };

const MAX_TOKEN_LENGTH = 8_192;
const BEARER = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const SUPABASE_ALGORITHMS = new Set(['HS256', 'ES256', 'RS256']);
export const SUPABASE_AUDIENCE = 'authenticated';

export function bearerToken(
  request: Pick<IncomingMessage, 'headers' | 'headersDistinct'>,
): string {
  const value = request.headers.authorization;
  if ((request.headersDistinct?.authorization?.length ?? 0) > 1) {
    throw authenticationDenied('AUTH_CREDENTIALS_MALFORMED');
  }
  if (value === undefined) {
    throw authenticationDenied('AUTH_CREDENTIALS_MISSING');
  }

  const match = typeof value === 'string' ? BEARER.exec(value) : null;
  if (!match || match[0] !== value || match[1].length > MAX_TOKEN_LENGTH) {
    throw authenticationDenied('AUTH_CREDENTIALS_MALFORMED');
  }
  return match[1];
}

function decodeObject(segment: string): Record<string, unknown> {
  // Node's base64url decoder accepts extra characters and noncanonical padding.
  const bytes = Buffer.from(segment, 'base64url');
  if (bytes.toString('base64url') !== segment) {
    throw authenticationDenied('AUTH_TOKEN_INVALID');
  }

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw authenticationDenied('AUTH_TOKEN_INVALID');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw authenticationDenied('AUTH_TOKEN_INVALID');
  }
  return value as Record<string, unknown>;
}

function numericDate(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function ensureUnexpired(expiresAt: number): void {
  if (Date.now() / 1_000 >= expiresAt) {
    throw authenticationDenied('AUTH_TOKEN_EXPIRED');
  }
}

/** Decode and restrict untrusted claims. Supabase Auth must verify the same token. */
export function accessTokenClaims(token: string, issuer: string) {
  const parts = token.split('.');
  if (
    token.length > MAX_TOKEN_LENGTH ||
    parts.length !== 3 ||
    parts.some((part) => !BASE64URL.test(part))
  ) {
    throw authenticationDenied('AUTH_TOKEN_INVALID');
  }

  const header = decodeObject(parts[0]);
  if (
    typeof header.alg !== 'string' ||
    !SUPABASE_ALGORITHMS.has(header.alg) ||
    header.crit !== undefined
  ) {
    throw authenticationDenied('AUTH_TOKEN_UNTRUSTED');
  }

  const { sub, iss, aud, exp, nbf, iat } = decodeObject(parts[1]);
  const audiences = typeof aud === 'string' ? [aud] : aud;
  if (
    !isIdentityUuid(sub) ||
    typeof iss !== 'string' ||
    !Array.isArray(audiences) ||
    audiences.length === 0 ||
    audiences.some(
      (audience: unknown) => typeof audience !== 'string' || !audience,
    ) ||
    !numericDate(exp) ||
    (nbf !== undefined && (!numericDate(nbf) || nbf >= exp)) ||
    (iat !== undefined && (!numericDate(iat) || iat >= exp))
  ) {
    throw authenticationDenied('AUTH_TOKEN_INVALID');
  }
  if (iss !== issuer || !audiences.includes(SUPABASE_AUDIENCE)) {
    throw authenticationDenied('AUTH_TOKEN_UNTRUSTED');
  }

  ensureUnexpired(exp);
  if (typeof nbf === 'number' && Date.now() / 1_000 < nbf) {
    throw authenticationDenied('AUTH_TOKEN_NOT_YET_VALID');
  }
  return { subject: sub.toLowerCase(), expiresAt: exp };
}
