import { Injectable } from '@nestjs/common';
import { loadEnvironment, postgresUrl } from './environment.js';
import {
  applicationEnvironment,
  validateSupabaseConfig,
} from './supabase-config.js';

function boundedInteger(
  value: string,
  key: string,
  minimum: number,
  maximum: number,
): number {
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < minimum || number > maximum) {
    throw new Error('Invalid configuration: ' + key + '.');
  }
  return number;
}

function cursorSigningKey(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;

  if (
    /^[A-Za-z0-9_-]{43}$/.test(value) &&
    Buffer.from(value, 'base64url').toString('base64url') === value
  ) {
    return value;
  }
  throw new Error('Invalid configuration: API_CURSOR_SIGNING_KEY.');
}

export function validateConfig(env: NodeJS.ProcessEnv) {
  const environment = applicationEnvironment(env);
  const port = boundedInteger(env.PORT ?? '3000', 'PORT', 1, 65535);
  const databasePoolMax = boundedInteger(
    env.DATABASE_POOL_MAX ?? '10',
    'DATABASE_POOL_MAX',
    1,
    30,
  );
  const databaseTransactionTimeoutMs = boundedInteger(
    env.DATABASE_TRANSACTION_TIMEOUT_MS ?? '5000',
    'DATABASE_TRANSACTION_TIMEOUT_MS',
    100,
    30_000,
  );

  const httpBodyLimitBytes = boundedInteger(
    env.HTTP_BODY_LIMIT_BYTES ?? '65536',
    'HTTP_BODY_LIMIT_BYTES',
    1024,
    1_048_576,
  );
  const supabaseSettings = validateSupabaseConfig(env, environment);
  const databaseKey =
    environment === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  const databaseUrl = postgresUrl(
    env[databaseKey],
    databaseKey,
    environment === 'test',
  );
  return {
    environment,
    port,
    ...supabaseSettings,
    databaseUrl,
    databasePoolMax,
    databaseTransactionTimeoutMs,
    httpBodyLimitBytes,
    apiCursorSigningKey: cursorSigningKey(env.API_CURSOR_SIGNING_KEY),
  };
}

@Injectable()
export class AppConfig {
  readonly settings = validateConfig(loadEnvironment());
}
