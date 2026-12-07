import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export async function startCompiledApiRuntime(
  packageId: 'p09' | 'p10' | 'p1101' | 'p1102' | 'p12' | 'p1301' | 'p1302' | 'p1401' | 'int01' | 'p1402' | 'p1403' | 'p1404' | 'p1405' | 'p1406' | 'p15',
  artifactDirectory: string,
  database: string,
  syntheticAuth: Record<string, string>,
  trustedCertificate: string,
) {
  const artifact = await realpath(artifactDirectory);
  const temporary = await realpath(tmpdir());
  if (
    basename(artifact) !== 'artifact-verified' ||
    dirname(dirname(artifact)) !== temporary ||
    !basename(dirname(artifact)).startsWith(
      'hospitalflow-' + packageId + '-',
    ) ||
    new URL(database).hostname !== '127.0.0.1' ||
    new URL(syntheticAuth.SUPABASE_URL).hostname !== '127.0.0.1'
  )
    throw new Error(
      'Compiled runtime verification requires an isolated package artifact and loopback services.',
    );

  const probe = await mkdtemp(join(dirname(artifact), 'runtime-'));
  const certificatePath = join(probe, 'provider-cert.pem');
  const preload = join(probe, 'loopback.mjs');
  await writeFile(certificatePath, trustedCertificate);
  // Apply a local binding to the child only. The installed application is used as compiled.
  await writeFile(
    preload,
    [
      "import { Server } from 'node:net';",
      'const listen = Server.prototype.listen;',
      'Server.prototype.listen = function (port, ...args) {',
      "  if (typeof port !== 'number') return listen.call(this, port, ...args);",
      "  if (typeof args[0] === 'string') args.shift();",
      "  return listen.call(this, port, '127.0.0.1', ...args);",
      '};',
    ].join('\n'),
  );

  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  if (!address || typeof address === 'string')
    throw new Error('Could not reserve a loopback port.');
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );

  const processEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP'].includes(key.toUpperCase()),
    ),
  );
  const child = spawn(
    process.execPath,
    ['--import', pathToFileURL(preload).href, 'dist/main.js'],
    {
      cwd: artifact,
      windowsHide: true,
      stdio: 'ignore',
      env: {
        ...processEnvironment,
        ...syntheticAuth,
        NODE_ENV: 'production',
        PORT: String(address.port),
        DATABASE_URL: database,
        API_CURSOR_SIGNING_KEY: randomBytes(32).toString('base64url'),
        NODE_EXTRA_CA_CERTS: certificatePath,
        DATABASE_POOL_MAX: '5',
      },
    },
  );
  const origin = 'http://127.0.0.1:' + address.port;
  let exited = false;
  child.once('exit', () => {
    exited = true;
  });
  child.once('error', () => {
    exited = true;
  });
  const stop = async () => {
    if (!exited) {
      child.kill();
      await Promise.race([once(child, 'exit'), delay(3000)]);
    }
  };
  try {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (exited) break;
      const response = await fetch(origin + '/health/ready', {
        signal: AbortSignal.timeout(500),
      }).catch(() => null);
      if (response?.ok) return { origin, stop };
      await delay(100);
    }
    throw new Error('The isolated compiled API runtime did not become ready.');
  } catch (error) {
    await stop();
    throw error;
  }
}
