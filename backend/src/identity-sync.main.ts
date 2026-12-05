import { addAbortSignal } from 'node:stream';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { IdentitySyncError } from './modules/identity-sync/identity-sync-error.js';
import { IdentitySyncModule } from './modules/identity-sync/identity-sync.module.js';
import { IdentitySyncService } from './modules/identity-sync/identity-sync.service.js';
import { MAX_SYNC_INPUT_BYTES } from './modules/identity-sync/profile-lifecycle-event.js';

async function readEvent(): Promise<unknown> {
  let input = '';
  let bytes = 0;
  try {
    const stream = addAbortSignal(AbortSignal.timeout(10_000), process.stdin);
    stream.setEncoding('utf8');
    for await (const chunk of stream as AsyncIterable<string>) {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_SYNC_INPUT_BYTES)
        throw new IdentitySyncError('SYNC_EVENT_INVALID');
      input += chunk;
    }
    return JSON.parse(input) as unknown;
  } catch {
    throw new IdentitySyncError('SYNC_EVENT_INVALID');
  }
}

async function main() {
  let context: INestApplicationContext | undefined;
  try {
    const input = await readEvent();
    context = await NestFactory.createApplicationContext(IdentitySyncModule, {
      logger: false,
      abortOnError: false,
    }).catch(() => {
      throw new IdentitySyncError('SYNC_CONFIGURATION_INVALID');
    });
    const outcome = await context.get(IdentitySyncService).process(input);
    if (
      outcome.outcome === 'PROFILE_BLOCKED' ||
      outcome.outcome === 'PROFILE_MISSING' ||
      outcome.outcome === 'EVENT_STALE' ||
      outcome.outcome === 'ORDERING_REQUIRED'
    )
      process.exitCode = 2;
    process.stdout.write(JSON.stringify(outcome) + '\n');
  } catch (error) {
    process.exitCode = 1;
    const code =
      error instanceof IdentitySyncError ? error.code : 'SYNC_FAILED';
    process.stderr.write(JSON.stringify({ code }) + '\n');
  } finally {
    await context?.close().catch(() => {
      process.exitCode = 1;
      process.stderr.write(
        JSON.stringify({ code: 'SYNC_SHUTDOWN_FAILED' }) + '\n',
      );
    });
  }
}

await main();
