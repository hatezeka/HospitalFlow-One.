import { isLoopback } from './environment.js';

export function applicationEnvironment(env: NodeJS.ProcessEnv) {
  const environment = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(environment)) {
    throw new Error('Invalid configuration: NODE_ENV.');
  }
  return environment;
}

export function validateSupabaseConfig(
  env: NodeJS.ProcessEnv,
  environment = applicationEnvironment(env),
) {
  let supabaseUrl: string;
  try {
    const url = new URL(env.SUPABASE_URL ?? '');
    const secure =
      url.protocol === 'https:' ||
      (environment !== 'production' &&
        url.protocol === 'http:' &&
        isLoopback(url.hostname));
    if (
      !secure ||
      (environment === 'test' && !isLoopback(url.hostname)) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    supabaseUrl = url.origin;
  } catch {
    throw new Error('Missing or invalid configuration: SUPABASE_URL.');
  }

  const supabaseKey = env.SUPABASE_PUBLISHABLE_KEY ?? '';
  if (
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(supabaseKey) &&
    !isLegacyAnonKey(supabaseKey)
  ) {
    throw new Error(
      'Missing or invalid configuration: SUPABASE_PUBLISHABLE_KEY.',
    );
  }

  const rawTimeout = env.SUPABASE_AUTH_TIMEOUT_MS ?? '2000';
  const supabaseAuthTimeoutMs = Number(rawTimeout);
  if (
    !/^\d+$/.test(rawTimeout) ||
    supabaseAuthTimeoutMs < 100 ||
    supabaseAuthTimeoutMs > 10_000
  ) {
    throw new Error('Invalid configuration: SUPABASE_AUTH_TIMEOUT_MS.');
  }

  return { supabaseUrl, supabaseKey, supabaseAuthTimeoutMs };
}

function isLegacyAnonKey(key: string): boolean {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;
  try {
    const payload = JSON.parse(
      Buffer.from(key.split('.')[1], 'base64url').toString(),
    ) as {
      role?: string;
    } | null;
    return payload?.role === 'anon';
  } catch {
    return false;
  }
}

export type SupabaseSettings = ReturnType<typeof validateSupabaseConfig>;
