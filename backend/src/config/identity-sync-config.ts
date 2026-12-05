import { Injectable } from '@nestjs/common';
import { isLoopback, loadEnvironment, postgresUrl } from './environment.js';
import {
  applicationEnvironment,
  validateSupabaseConfig,
} from './supabase-config.js';

export const IDENTITY_SYNC_ROLE = 'hospitalflow_identity_sync';

function readEventKey(env: NodeJS.ProcessEnv, name: string): Buffer {
  const encoded = env[name] ?? '';
  if (encoded.length === 43) {
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.length === 32 && bytes.toString('base64url') === encoded)
      return bytes;
  }
  throw new Error('Missing or invalid configuration: ' + name + '.');
}

export function validateIdentitySyncConfig(env: NodeJS.ProcessEnv) {
  const environment = applicationEnvironment(env);
  const key =
    environment === 'test'
      ? 'TEST_IDENTITY_SYNC_DATABASE_URL'
      : 'IDENTITY_SYNC_DATABASE_URL';
  const database = new URL(postgresUrl(env[key], key, environment === 'test'));
  if (
    database.username !== IDENTITY_SYNC_ROLE ||
    !database.password ||
    database.search
  ) {
    throw new Error('Missing or invalid configuration: ' + key + '.');
  }

  const eventKey = readEventKey(env, 'IDENTITY_SYNC_EVENT_KEY');
  const revocationKey =
    env.IDENTITY_SYNC_REVOCATION_EVENT_KEY === undefined
      ? undefined
      : readEventKey(env, 'IDENTITY_SYNC_REVOCATION_EVENT_KEY');
  if (revocationKey?.equals(eventKey)) {
    throw new Error('IDENTITY_SYNC_REVOCATION_EVENT_KEY must be distinct.');
  }

  return {
    authentication: validateSupabaseConfig(env, environment),
    databaseUrl: database.href,
    databaseTls: !isLoopback(database.hostname),
    eventKey,
    revocationKey,
  };
}

@Injectable()
export class IdentitySyncConfig {
  readonly settings = validateIdentitySyncConfig(loadEnvironment());
}
