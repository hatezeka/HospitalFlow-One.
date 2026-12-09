export const INTEGRATION_ENV_VAR = 'EXPO_PUBLIC_HF1_ENVIRONMENT';

export type IntegrationEnvironment = 'synthetic' | 'integration' | 'production';
export type IntegrationIssue = { variable: typeof INTEGRATION_ENV_VAR; code: 'malformed' | 'placeholder' };

const HTTP_TIMEOUT_MS = 15_000;
const SYNTHETIC_API = 'api.hf1.synthetic';
const SYNTHETIC_AUTH = 'synthetic-project.hf1.synthetic';

/** Transport labels constrain the configured origins. Every profile uses real Fetch. */
export function validateIntegrationProfile(
  environment: string | undefined, apiBase: string, authBase: string,
): { ok: true; environment: IntegrationEnvironment; timeoutMs: number } | { ok: false; issue: IntegrationIssue } {
  const mode = environment === undefined ? 'production' : environment.trim();
  const reject = (code: IntegrationIssue['code']) => ({ ok: false as const, issue: { variable: INTEGRATION_ENV_VAR, code } satisfies IntegrationIssue });
  if (mode !== 'synthetic' && mode !== 'integration' && mode !== 'production') return reject('malformed');
  const api = new URL(apiBase);
  const auth = new URL(authBase);
  const syntheticApi = api.hostname.replace(/\.$/, '') === SYNTHETIC_API;
  const syntheticAuth = auth.hostname.replace(/\.$/, '') === SYNTHETIC_AUTH;
  if (mode === 'synthetic') {
    if (!syntheticApi || !syntheticAuth || api.protocol !== 'https:' || auth.protocol !== 'https:' || api.port || auth.port) return reject('placeholder');
  } else if (syntheticApi || syntheticAuth || (mode === 'production' && (api.protocol !== 'https:' || auth.protocol !== 'https:'))) {
    return reject('placeholder');
  }
  return { ok: true, environment: mode, timeoutMs: HTTP_TIMEOUT_MS };
}
