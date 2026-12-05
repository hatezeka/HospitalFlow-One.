import { randomBytes } from 'node:crypto';
import { validateIdentitySyncConfig } from './identity-sync-config.js';

const eventKey = randomBytes(32).toString('base64url');
const settings = {
  NODE_ENV: 'test',
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  TEST_IDENTITY_SYNC_DATABASE_URL:
    'postgresql://hospitalflow_identity_sync:placeholder@127.0.0.1/profile_test',
  IDENTITY_SYNC_EVENT_KEY: eventKey,
};

describe('identity synchronization configuration', () => {
  it('uses the dedicated test connection without requiring the application runtime database', () => {
    const config = validateIdentitySyncConfig(settings);
    expect(config.databaseTls).toBe(false);
    expect(new URL(config.databaseUrl).username).toBe(
      'hospitalflow_identity_sync',
    );
    expect(config.eventKey.length).toBe(32);
  });

  it('does not fall back to runtime or migration credentials', () => {
    expect(() =>
      validateIdentitySyncConfig({
        ...settings,
        TEST_IDENTITY_SYNC_DATABASE_URL: undefined,
        TEST_DATABASE_URL: settings.TEST_IDENTITY_SYNC_DATABASE_URL,
        MIGRATION_DATABASE_URL: settings.TEST_IDENTITY_SYNC_DATABASE_URL,
      }),
    ).toThrow('TEST_IDENTITY_SYNC_DATABASE_URL');
  });

  it.each([
    'postgresql://hospitalflow_runtime:placeholder@127.0.0.1/profile_test',
    'postgresql://hospitalflow_identity_sync@127.0.0.1/profile_test',
    'postgresql://hospitalflow_identity_sync:placeholder@external.invalid/profile_test',
    'postgresql://hospitalflow_identity_sync:placeholder@127.0.0.1/profile_test?options=fixture',
  ])(
    'rejects a wrong principal, incomplete or non-isolated test connection %#',
    (databaseUrl) => {
      const load = () =>
        validateIdentitySyncConfig({
          ...settings,
          TEST_IDENTITY_SYNC_DATABASE_URL: databaseUrl,
        });
      expect(load).toThrow('TEST_IDENTITY_SYNC_DATABASE_URL');
      expect(load).not.toThrow('placeholder');
    },
  );

  it('requires an independent 32-byte canonical event key', () => {
    const load = () =>
      validateIdentitySyncConfig({
        ...settings,
        IDENTITY_SYNC_EVENT_KEY: 'private-fixture',
      });
    expect(load).toThrow('IDENTITY_SYNC_EVENT_KEY');
    expect(load).not.toThrow('private-fixture');
  });

  it('requires a distinct configured key for the optional revocation source', () => {
    expect(() =>
      validateIdentitySyncConfig({
        ...settings,
        IDENTITY_SYNC_REVOCATION_EVENT_KEY: eventKey,
      }),
    ).toThrow('IDENTITY_SYNC_REVOCATION_EVENT_KEY');
    const revocationKey = randomBytes(32);
    expect(
      validateIdentitySyncConfig({
        ...settings,
        IDENTITY_SYNC_REVOCATION_EVENT_KEY: revocationKey.toString('base64url'),
      }).revocationKey?.equals(revocationKey),
    ).toBe(true);
  });

  it('requires certificate verification for a non-loopback database', () => {
    const config = validateIdentitySyncConfig({
      ...settings,
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://example.invalid',
      IDENTITY_SYNC_DATABASE_URL:
        'postgresql://hospitalflow_identity_sync:placeholder@postgres.example.invalid/identity',
    });
    expect(config.databaseTls).toBe(true);
  });
});
