import * as z from 'zod';
import { isLoopback, postgresUrl } from '../config/environment.js';
import { uuidInput } from '../http/request-fields.js';
import type { NotificationProvider } from './notification-provider.js';
import {
  SyntheticNotificationProvider,
  syntheticEndpointConfiguration,
} from './synthetic-provider.js';

export const workerPrincipal = 'hospitalflow_notification_worker';

function integer(
  source: string | undefined,
  fallback: number,
  min: number,
  max: number,
  key: string,
): number {
  if (source === undefined) return fallback;
  const number = Number(source);
  if (
    !/^\d+$/.test(source) ||
    !Number.isInteger(number) ||
    number < min ||
    number > max
  )
    throw new Error('Invalid ' + key + '.');
  return number;
}

function readSyntheticProvider(
  source: string | undefined,
): NotificationProvider {
  try {
    const value: unknown = JSON.parse(source ?? '[]');
    return new SyntheticNotificationProvider(
      syntheticEndpointConfiguration.parse(value),
    );
  } catch {
    throw new Error('Invalid NOTIFICATION_SYNTHETIC_ENDPOINTS.');
  }
}

export function validateWorkerConfig(env: NodeJS.ProcessEnv) {
  const key = 'NOTIFICATION_WORKER_DATABASE_URL';
  const testing = env.NODE_ENV === 'test';
  const connectionString = postgresUrl(env[key], key, testing);
  const url = new URL(connectionString);
  if (url.username !== workerPrincipal || url.searchParams.has('options')) {
    throw new Error(
      'Use the restricted notification worker database principal.',
    );
  }
  const hospitalIds = z
    .array(uuidInput)
    .min(1)
    .max(16)
    .safeParse(env.NOTIFICATION_WORKER_HOSPITAL_IDS?.split(',') ?? []);
  if (
    !hospitalIds.success ||
    new Set(hospitalIds.data).size !== hospitalIds.data.length
  )
    throw new Error('Invalid NOTIFICATION_WORKER_HOSPITAL_IDS.');

  const mode = env.NOTIFICATION_PROVIDER ?? 'disabled';
  let provider: NotificationProvider | null = null;
  if (mode === 'synthetic' && testing && isLoopback(url.hostname)) {
    provider = readSyntheticProvider(env.NOTIFICATION_SYNTHETIC_ENDPOINTS);
  } else if (mode !== 'disabled') {
    throw new Error('Unsupported NOTIFICATION_PROVIDER for this environment.');
  }
  return {
    connectionString,
    hospitalIds: hospitalIds.data,
    provider,
    mode,
    batchSize: integer(
      env.NOTIFICATION_WORKER_BATCH_SIZE,
      20,
      1,
      50,
      'NOTIFICATION_WORKER_BATCH_SIZE',
    ),
    pollMs: integer(
      env.NOTIFICATION_WORKER_POLL_MS,
      2_000,
      250,
      60_000,
      'NOTIFICATION_WORKER_POLL_MS',
    ),
    concurrency: integer(
      env.NOTIFICATION_WORKER_CONCURRENCY,
      2,
      1,
      4,
      'NOTIFICATION_WORKER_CONCURRENCY',
    ),
  };
}

export type WorkerConfig = ReturnType<typeof validateWorkerConfig>;
