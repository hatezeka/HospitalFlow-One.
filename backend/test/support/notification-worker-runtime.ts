import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname } from 'node:path';
import { promisify } from 'node:util';
import { NotificationWorker } from '../../src/notification-worker/notification-worker.js';
import { validateWorkerConfig } from '../../src/notification-worker/worker-config.js';

const exec = promisify(execFile);

type SyntheticEnrollment = {
  hospitalId: string;
  membershipId: string;
  endpointReference: string;
  scenario: string;
};

export async function runNotificationCycle(
  databaseUrl: string,
  hospitals: string[],
  enrollments?: SyntheticEnrollment[],
) {
  const env = {
    NODE_ENV: 'test',
    NOTIFICATION_WORKER_DATABASE_URL: databaseUrl,
    NOTIFICATION_WORKER_HOSPITAL_IDS: hospitals.join(','),
    NOTIFICATION_WORKER_BATCH_SIZE: '50',
    NOTIFICATION_WORKER_CONCURRENCY: '4',
    NOTIFICATION_PROVIDER: enrollments === undefined ? 'disabled' : 'synthetic',
    NOTIFICATION_SYNTHETIC_ENDPOINTS: JSON.stringify(enrollments ?? []),
  };
  const artifact = process.env.HOSPITALFLOW_P15_RUNTIME_ARTIFACT;
  if (!artifact) {
    const runtime = new NotificationWorker(validateWorkerConfig(env));
    try {
      const health = await runtime.runCycle(new AbortController().signal);
      return {
        exit: Number(health.state === 'degraded'),
        health,
        output: JSON.stringify(health),
      };
    } finally {
      await runtime.close();
    }
  }

  const directory = await realpath(artifact);
  if (
    basename(directory) !== 'artifact-verified' ||
    !basename(dirname(directory)).startsWith('hospitalflow-p15-') ||
    dirname(dirname(directory)) !== (await realpath(tmpdir())) ||
    new URL(databaseUrl).hostname !== '127.0.0.1'
  )
    throw new Error(
      'Notification worker test requires an isolated P15 runtime artifact.',
    );
  const processEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP'].includes(key.toUpperCase()),
    ),
  );
  const result = await exec(
    process.execPath,
    ['dist/notification-worker/main.js', '--once'],
    {
      cwd: directory,
      windowsHide: true,
      timeout: 30_000,
      env: { ...processEnvironment, ...env },
    },
  ).catch((e: unknown) => {
    const failure = e as { code: unknown; stdout?: string; stderr?: string };
    if (failure.code === 1 && typeof failure.stdout === 'string') {
      return { ...failure, stdout: failure.stdout, exit: 1 };
    }
    throw new Error(
      'The isolated compiled notification worker did not finish.',
    );
  });
  const output = result.stdout.trim();
  const health = JSON.parse(output) as Awaited<
    ReturnType<NotificationWorker['runCycle']>
  >;
  return { exit: 'exit' in result ? result.exit : 0, health, output };
}
