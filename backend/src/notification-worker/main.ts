import { setTimeout as delay } from 'node:timers/promises';
import { loadEnvironment } from '../config/environment.js';
import { NotificationWorker } from './notification-worker.js';
import { validateWorkerConfig } from './worker-config.js';

async function main() {
  const args = process.argv.slice(2);
  const once = args.length === 1 && args[0] === '--once';
  if (args.length && !once) throw new Error('Unknown worker command.');
  const config = validateWorkerConfig(loadEnvironment());
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  const worker = new NotificationWorker(config);
  try {
    while (!stop.signal.aborted) {
      const health = await worker.runCycle(stop.signal);
      process.stdout.write(
        JSON.stringify({ component: 'notification-worker', ...health }) + '\n',
      );
      if (once) {
        if (health.state === 'degraded') process.exitCode = 1;
        break;
      }
      await delay(config.pollMs, undefined, { signal: stop.signal }).catch(
        (error: unknown) => {
          if (!stop.signal.aborted) throw error;
        },
      );
    }
  } finally {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
    await worker.close();
  }
}

await main().catch(() => {
  process.stderr.write(
    'Notification worker configuration or initialization failed.\n',
  );
  process.exitCode = 1;
});
