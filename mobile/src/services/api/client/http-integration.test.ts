/** @jest-environment ./tools/validation/node-fetch-environment.cjs */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createIdentityApi } from '@/services/identity/identity-api';

import { createApiClient } from './api-client';

describe('P16.10 typed client over loopback HTTP', () => {
  const id = '5e770000-0000-4000-8000-000000000001';
  let server: Server;
  let baseUrl: string;
  let paths: (string | undefined)[];
  let bearer: string | undefined;
  let scenario: 'profile' | 'redirect' | 'malformed';

  beforeAll(async () => {
    server = createServer((req, res) => {
      paths.push(req.url);
      bearer = req.headers.authorization;
      if (scenario === 'redirect') {
        res.writeHead(302, { location: '/unexpected' }).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Request-Id': id });
      res.end(scenario === 'profile' ? JSON.stringify({ profile: { id, displayName: 'Synthetic Profile', status: 'ACTIVE' } }) : 'not-json');
    });
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    baseUrl = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => { paths = []; scenario = 'profile'; });
  const fetch = (globalThis as unknown as { readonly integrationFetch: typeof globalThis.fetch }).integrationFetch;
  const api = () => createIdentityApi(createApiClient({
    baseUrl, fetch, getAccessToken: async () => 'fixture-token', createRequestId: () => id,
  }));

  it('sends the pinned profile operation and validates the HTTP response', async () => {
    expect(await api().getProfile()).toMatchObject({ ok: true, requestId: id, data: { profile: { id } } });
    expect(paths).toEqual(['/identity/profile']);
    expect(bearer).toBe('Bearer fixture-token');
  });

  it('refuses redirect targets and malformed success responses', async () => {
    scenario = 'redirect';
    expect(await api().getProfile()).toMatchObject({ ok: false, kind: 'network' });
    expect(paths).toHaveLength(1);
    scenario = 'malformed';
    expect(await api().getProfile()).toMatchObject({ ok: false, kind: 'invalidResponse' });
  });

  it('times out without sending when credential acquisition stalls', async () => {
    const client = createIdentityApi(createApiClient({
      baseUrl, fetch, timeoutMs: 25, getAccessToken: () => new Promise(() => undefined),
    }));
    expect(await client.getProfile()).toMatchObject({ ok: false, kind: 'timeout', outcomeUnknown: false });
    expect(paths).toHaveLength(0);
  });
});
