import { validateConfig } from './app-config.js';

const config = {
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
  DATABASE_URL: 'postgresql://app:placeholder@localhost/hospitalflow_dev',
};

describe('application configuration', () => {
  it('validates development defaults and the application port', () => {
    expect(validateConfig(config)).toMatchObject({
      environment: 'development',
      port: 3000,
      supabaseUrl: 'https://example.invalid',
      supabaseAuthTimeoutMs: 2000,
      databasePoolMax: 10,
      databaseTransactionTimeoutMs: 5_000,
    });
    expect(validateConfig({ ...config, PORT: '8080' }).port).toBe(8080);
  });

  it.each([
    'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY',
    'DATABASE_URL',
  ] as const)('rejects missing %s', (key) =>
    expect(() => validateConfig({ ...config, [key]: undefined })).toThrow(key),
  );

  it.each([
    ['NODE_ENV', 'preview'],
    ['PORT', '65536'],
    ['SUPABASE_URL', 'https://private:secret@example.invalid'],
    ['SUPABASE_PUBLISHABLE_KEY', 'sb_secret_mock'],
    ['DATABASE_URL', 'mysql://private:secret@localhost/db'],
  ])('rejects invalid %s without including the value', (key, value) => {
    const validate = () => validateConfig({ ...config, [key]: value });
    expect(validate).toThrow(key);
    expect(validate).not.toThrow(value);
  });

  it('accepts a legacy anon key and rejects an elevated legacy role', () => {
    const key = (role: string) =>
      `mock.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.mock`;
    expect(
      validateConfig({ ...config, SUPABASE_PUBLISHABLE_KEY: key('anon') })
        .supabaseKey,
    ).toBe(key('anon'));
    expect(() =>
      validateConfig({
        ...config,
        SUPABASE_PUBLISHABLE_KEY: key('service_role'),
      }),
    ).toThrow('SUPABASE_PUBLISHABLE_KEY');
  });

  it('requires HTTPS for the production Supabase URL', () => {
    expect(() =>
      validateConfig({
        ...config,
        NODE_ENV: 'production',
        SUPABASE_URL: 'http://example.invalid',
      }),
    ).toThrow('SUPABASE_URL');
  });

  it('allows HTTP Supabase Auth only on loopback outside production', () => {
    expect(() =>
      validateConfig({ ...config, SUPABASE_URL: 'http://example.invalid' }),
    ).toThrow('SUPABASE_URL');
    expect(
      validateConfig({ ...config, SUPABASE_URL: 'http://127.0.0.1:54321' })
        .supabaseUrl,
    ).toBe('http://127.0.0.1:54321');
  });

  it.each(['0', '99', '10001', '2.5', 'unbounded', ''])(
    'rejects an invalid Supabase Auth timeout (%s)',
    (timeout) => {
      expect(() =>
        validateConfig({ ...config, SUPABASE_AUTH_TIMEOUT_MS: timeout }),
      ).toThrow('SUPABASE_AUTH_TIMEOUT_MS');
    },
  );

  it('accepts a custom bounded Supabase Auth timeout', () => {
    expect(
      validateConfig({ ...config, SUPABASE_AUTH_TIMEOUT_MS: '350' })
        .supabaseAuthTimeoutMs,
    ).toBe(350);
  });

  it('accepts an explicitly bounded runtime pool and transaction timeout', () => {
    expect(
      validateConfig({
        ...config,
        DATABASE_POOL_MAX: '1',
        DATABASE_TRANSACTION_TIMEOUT_MS: '1500',
      }),
    ).toMatchObject({ databasePoolMax: 1, databaseTransactionTimeoutMs: 1500 });
  });

  it.each([
    ['DATABASE_POOL_MAX', '0'],
    ['DATABASE_POOL_MAX', '31'],
    ['DATABASE_TRANSACTION_TIMEOUT_MS', '99'],
    ['DATABASE_TRANSACTION_TIMEOUT_MS', '30001'],
  ])('rejects out-of-range %s', (key, value) => {
    expect(() => validateConfig({ ...config, [key]: value })).toThrow(key);
  });

  it('uses a bounded configurable limit for HTTP bodies', () => {
    expect(validateConfig(config).httpBodyLimitBytes).toBe(65_536);
    expect(validateConfig({ ...config, HTTP_BODY_LIMIT_BYTES: '1024' }).httpBodyLimitBytes).toBe(1024);
    expect(validateConfig({ ...config, HTTP_BODY_LIMIT_BYTES: '1048576' }).httpBodyLimitBytes).toBe(1_048_576);
    for (const limit of ['1023', '1048577', '64kb', '1e4', '', 'NaN']) {
      expect(() => validateConfig({ ...config, HTTP_BODY_LIMIT_BYTES: limit })).toThrow('HTTP_BODY_LIMIT_BYTES');
    }
  });

  it('accepts only a canonical 32-byte cursor key and sanitizes configuration errors', () => {
    const candidate = Buffer.alloc(32, 0x32).toString('base64url');
    expect(validateConfig({ ...config, API_CURSOR_SIGNING_KEY: candidate }).apiCursorSigningKey).toBe(candidate);
    expect(validateConfig(config).apiCursorSigningKey).toBeUndefined();
    for (const value of ['', candidate + '=', 'private-synthetic-value', candidate.slice(1), candidate.slice(0, 42) + 'B']) {
      const invalid = () => validateConfig({ ...config, API_CURSOR_SIGNING_KEY: value });
      expect(invalid).toThrow('Invalid configuration: API_CURSOR_SIGNING_KEY.');
      if (value) expect(invalid).not.toThrow(value);
    }
  });

  it('requires a dedicated loopback PostgreSQL database in test mode', () => {
    const testConfig = {
      ...config,
      NODE_ENV: 'test',
      SUPABASE_URL: 'http://127.0.0.1:54321',
    };
    expect(() =>
      validateConfig({ ...testConfig, SUPABASE_URL: config.SUPABASE_URL }),
    ).toThrow('SUPABASE_URL');
    const isolated = 'postgresql://localhost/hospitalflow_test';
    expect(() => validateConfig(testConfig)).toThrow('TEST_DATABASE_URL');
    for (const target of [
      config.DATABASE_URL,
      'postgresql://example.invalid/hospitalflow_test',
      isolated + '?host=example.invalid',
    ]) {
      expect(() =>
        validateConfig({ ...testConfig, TEST_DATABASE_URL: target }),
      ).toThrow('TEST_DATABASE_URL');
    }
    expect(
      validateConfig({ ...testConfig, TEST_DATABASE_URL: isolated })
        .databaseUrl,
    ).toBe(isolated);
  });
});
