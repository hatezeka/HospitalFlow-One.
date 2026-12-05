import type { IncomingMessage } from 'node:http';
import { accessTokenClaims, bearerToken } from './access-token.js';

const id = 'cd902c61-bee9-4261-9902-67da788a39b3';
const issuer = 'http://127.0.0.1:54321/auth/v1';

function jwt(claims: Record<string, unknown> = {}, algorithm = 'HS256') {
  const payload = {
    sub: id,
    aud: 'authenticated',
    iss: issuer,
    exp: Math.floor(Date.now() / 1_000) + 60,
    ...claims,
  };
  return [
    JSON.stringify({ alg: algorithm }),
    JSON.stringify(payload),
    'fixture',
  ]
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.');
}

function headers(
  value?: string,
  duplicates?: string[],
): Pick<IncomingMessage, 'headers' | 'headersDistinct'> {
  return {
    headers: { authorization: value },
    headersDistinct: { authorization: duplicates },
  };
}

describe('bearer credentials', () => {
  it('accepts a case insensitive scheme separated by spaces', () => {
    const token = jwt();
    expect(bearerToken(headers('bEaReR   ' + token))).toBe(token);
  });

  it.each([
    'Bearer',
    'Bearer ',
    'Bearer\tabc',
    'Bearer first second',
    'Bearer first, Bearer second',
  ])('rejects a malformed Authorization field (%s)', (value) => {
    expect(() => bearerToken(headers(value))).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: 'AUTH_CREDENTIALS_MALFORMED',
        }),
      }),
    );
  });

  it('rejects an overlong token', () => {
    expect(() => bearerToken(headers('Bearer ' + 'x'.repeat(8193)))).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: 'AUTH_CREDENTIALS_MALFORMED',
        }),
      }),
    );
  });

  it('rejects duplicate headers even when the HTTP parser keeps the first', () => {
    expect(() =>
      bearerToken(headers('Bearer first', ['Bearer first', 'Bearer second'])),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: 'AUTH_CREDENTIALS_MALFORMED',
        }),
      }),
    );
  });
});

describe('Supabase access token constraints', () => {
  it('accepts the expected audience in an array and canonicalizes the subject', () => {
    const exp = Math.floor(Date.now() / 1000) + 50;
    expect(
      accessTokenClaims(
        jwt({ sub: id.toUpperCase(), aud: ['authenticated', 'other'], exp }),
        issuer,
      ),
    ).toEqual({ subject: id, expiresAt: exp });
  });

  it.each([
    [{ sub: '00000000-0000-0000-0000-000000000000' }],
    [{ sub: id + '\n' }],
    [{ aud: ['authenticated', 1] }],
    [{ exp: '9999999999' }],
    [{ exp: undefined }],
    [{ nbf: null }],
    [{ iat: 'time' }],
  ])('rejects malformed identity or temporal claims %#', (claims) => {
    expect(() => accessTokenClaims(jwt(claims), issuer)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'AUTH_TOKEN_INVALID' }),
      }),
    );
  });

  it('rejects an unsigned token and an unsupported algorithm', () => {
    const [header, body] = jwt({}, 'none').split('.');
    expect(() =>
      accessTokenClaims([header, body, ''].join('.'), issuer),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'AUTH_TOKEN_INVALID' }),
      }),
    );
    expect(() => accessTokenClaims(jwt({}, 'HS384'), issuer)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'AUTH_TOKEN_UNTRUSTED' }),
      }),
    );
  });
});
