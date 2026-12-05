import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function loadEnvironment(source = process.env): NodeJS.ProcessEnv {
  const mode = source.NODE_ENV ?? 'development';
  const file =
    mode === 'test' ? '.env.test' : mode === 'development' ? '.env' : undefined;
  if (!file) return source;

  try {
    return { ...parseEnv(readFileSync(file, 'utf8')), ...source };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return source;
    throw new Error(`Unable to load ${file}.`);
  }
}

export function isLoopback(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

export function postgresUrl(
  value: string | undefined,
  key: string,
  test: boolean,
): string {
  try {
    const url = new URL(value ?? '');
    const valid =
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
      Boolean(url.hostname && url.pathname.length > 1) &&
      !url.hash;
    const isolated =
      isLoopback(url.hostname) &&
      /^\/[A-Za-z0-9_]+_test$/.test(url.pathname) &&
      !url.search;
    if (valid && (!test || isolated)) return url.href;
  } catch {
    // Report only the variable name.
  }
  throw new Error(`Missing or invalid configuration: ${key}.`);
}
