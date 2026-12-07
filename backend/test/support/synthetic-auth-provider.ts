import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import {
  createServer as createHttpsServer,
  type ServerOptions,
} from 'node:https';

export function signSyntheticAccessToken(
  issuer: string,
  subject: string,
  key: Buffer,
  claims: Record<string, unknown> = {},
  algorithm = 'HS256',
) {
  const now = Math.floor(Date.now() / 1000);
  const content = [
    { alg: algorithm, typ: 'JWT' },
    {
      iss: issuer,
      aud: 'authenticated',
      sub: subject,
      iat: now - 1,
      exp: now + 60,
      ...claims,
    },
  ]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');
  return (
    content +
    '.' +
    createHmac('sha256', key).update(content).digest('base64url')
  );
}

export function syntheticAuthJson(
  response: ServerResponse,
  status: number,
  body: object,
) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

export function syntheticUserEndpoint(
  request: IncomingMessage,
  response: ServerResponse,
  apiKey: string,
  key: Buffer,
  emailFor: (subject: string) => string | undefined,
  diagnostic: string,
) {
  if (
    request.method !== 'GET' ||
    request.url !== '/auth/v1/user' ||
    request.headers.apikey !== apiKey
  ) {
    syntheticAuthJson(response, 404, {});
    return;
  }
  const [header, payload, signature] =
    request.headers.authorization?.match(/^Bearer (.+)$/)?.[1].split('.') ?? [];
  const expected = createHmac('sha256', key)
    .update([header, payload].join('.'))
    .digest();
  const submitted = Buffer.from(signature ?? '', 'base64url');
  if (
    submitted.length !== expected.length ||
    !timingSafeEqual(submitted, expected)
  ) {
    syntheticAuthJson(response, 401, {
      error_code: 'bad_jwt',
      msg: diagnostic,
    });
    return;
  }

  const { sub } = JSON.parse(
    Buffer.from(payload, 'base64url').toString('utf8'),
  ) as { sub: string };
  syntheticAuthJson(response, 200, {
    id: sub,
    email: emailFor(sub),
    app_metadata: { role: 'irrelevant-test-role' },
    user_metadata: {
      hospitalId: 'irrelevant-test-hospital',
      role: 'SUPER_ADMIN',
    },
  });
}

export async function startSyntheticAuthProvider(tls?: ServerOptions) {
  const key = randomBytes(32);
  const apiKey = 'sb_publishable_' + randomBytes(12).toString('hex');
  const revoked = new Set<string>();
  const reply = (req: IncomingMessage, res: ServerResponse) => {
    if (revoked.has(req.headers.authorization ?? '')) {
      syntheticAuthJson(res, 401, { error_code: 'session_not_found', msg: 'Revoked synthetic session' });
      return;
    }
    syntheticUserEndpoint(
      req,
      res,
      apiKey,
      key,
      () => 'synthetic@example.test',
      'synthetic provider detail',
    );
  };
  const server = tls ? createHttpsServer(tls, reply) : createServer(reply);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (
    !address ||
    typeof address === 'string' ||
    address.address !== '127.0.0.1'
  ) {
    server.close();
    throw new Error('Expected a synthetic loopback provider.');
  }
  const origin = (tls ? 'https://' : 'http://') + '127.0.0.1:' + address.port;
  const issuer = origin + '/auth/v1';
  return {
    config: { SUPABASE_URL: origin, SUPABASE_PUBLISHABLE_KEY: apiKey },
    issuer,
    revoke: (token: string) => revoked.add('Bearer ' + token),
    token: (subject: string, claims?: Record<string, unknown>) =>
      signSyntheticAccessToken(issuer, subject, key, claims),
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}
