import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { promisify } from 'node:util';
import { startSyntheticAuthProvider } from './synthetic-auth-provider.js';

const exec = promisify(execFile);

export async function startTlsSyntheticAuthProvider() {
  const root = await mkdtemp(join(tmpdir(), 'hospitalflow-local-tls-'));
  const keyPath = join(root, 'provider-key.pem');
  const certificatePath = join(root, 'provider-cert.pem');
  const gitOpenSsl = 'C:/Program Files/Git/usr/bin/openssl.exe';
  const gitConfig = 'C:/Program Files/Git/usr/ssl/openssl.cnf';
  const openssl =
    process.env.HOSPITALFLOW_TEST_OPENSSL ??
    (process.platform === 'win32' && existsSync(gitOpenSsl)
      ? gitOpenSsl
      : 'openssl');
  const config =
    process.env.HOSPITALFLOW_TEST_OPENSSL_CONFIG ??
    (openssl === gitOpenSsl && existsSync(gitConfig) ? gitConfig : undefined);
  let key: Buffer;
  let cert: Buffer;
  try {
    await exec(
      openssl,
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-sha256',
        '-days',
        '1',
        ...(config ? ['-config', config] : []),
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-keyout',
        keyPath,
        '-out',
        certificatePath,
      ],
      { windowsHide: true, timeout: 15_000 },
    );
    [key, cert] = await Promise.all([
      readFile(keyPath),
      readFile(certificatePath),
    ]);
  } finally {
    await Promise.all([
      rm(keyPath, { force: true }),
      rm(certificatePath, { force: true }),
    ]);
    await rmdir(root);
  }

  const originalAuthorities = getCACertificates('default');
  setDefaultCACertificates([...originalAuthorities, cert.toString('ascii')]);
  try {
    const provider = await startSyntheticAuthProvider({ key, cert });
    return {
      ...provider,
      certificate: cert.toString('ascii'),
      async close() {
        try {
          await provider.close();
        } finally {
          setDefaultCACertificates(originalAuthorities);
        }
      },
    };
  } catch (error) {
    setDefaultCACertificates(originalAuthorities);
    throw error;
  }
}
