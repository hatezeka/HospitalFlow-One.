import { Inject, Injectable } from '@nestjs/common';
import {
  AuthClient,
  isAuthRetryableFetchError,
  isAuthSessionMissingError,
  type AuthError,
} from '@supabase/supabase-js';
import { AppConfig } from '../../config/app-config.js';
import type { SupabaseSettings } from '../../config/supabase-config.js';
import {
  accessTokenClaims,
  ensureUnexpired,
  SUPABASE_AUDIENCE,
} from './access-token.js';
import {
  authenticationDenied,
  verificationUnavailable,
} from './auth-errors.js';

export interface VerifiedIdentity {
  readonly id: string;
  readonly email: string | null;
  readonly provider: 'supabase';
  readonly issuer: string;
  readonly audience: typeof SUPABASE_AUDIENCE;
  readonly expiresAt: number;
}

const invalidCredentialCodes = new Set([
  'bad_jwt',
  'session_expired',
  'session_not_found',
  'user_banned',
  'user_not_found',
]);

function rejectProviderError(error: AuthError): never {
  if (error.status === 408 || error.code === 'request_timeout') {
    throw verificationUnavailable('AUTH_PROVIDER_TIMEOUT');
  }
  if (
    isAuthRetryableFetchError(error) ||
    error.status === 429 ||
    (error.status ?? 0) >= 500 ||
    error.code === 'unexpected_failure'
  ) {
    throw verificationUnavailable('AUTH_PROVIDER_UNAVAILABLE');
  }
  if (
    isAuthSessionMissingError(error) ||
    error.status === 401 ||
    error.status === 403 ||
    (error.code !== undefined && invalidCredentialCodes.has(error.code))
  ) {
    throw authenticationDenied('AUTH_TOKEN_INVALID');
  }
  throw verificationUnavailable('AUTH_PROVIDER_INVALID_RESPONSE');
}

@Injectable()
export class SupabaseTokenVerifier {
  private readonly issuer: string;

  constructor(
    @Inject(AppConfig)
    private readonly config: { readonly settings: SupabaseSettings },
  ) {
    this.issuer = new URL('/auth/v1', config.settings.supabaseUrl).href;
  }

  async verify(token: string): Promise<VerifiedIdentity> {
    const { subject, expiresAt } = accessTokenClaims(token, this.issuer);
    const { supabaseAuthTimeoutMs, supabaseKey } = this.config.settings;
    const deadline = AbortSignal.timeout(supabaseAuthTimeoutMs);
    const client = new AuthClient({
      url: this.issuer,
      headers: { apikey: supabaseKey },
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
      skipAutoInitialize: true,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: deadline, redirect: 'error' }),
    });

    const result = await client.getUser(token).catch(() => {
      throw verificationUnavailable(
        deadline.aborted ? 'AUTH_PROVIDER_TIMEOUT' : 'AUTH_VERIFICATION_FAILED',
      );
    });
    if (deadline.aborted) {
      throw verificationUnavailable('AUTH_PROVIDER_TIMEOUT');
    }
    if (result.error) {
      rejectProviderError(result.error);
    }

    const user = result.data.user;
    if (
      typeof user?.id !== 'string' ||
      user.id.toLowerCase() !== subject ||
      (user.email != null &&
        (typeof user.email !== 'string' || user.email.length > 254))
    ) {
      throw verificationUnavailable('AUTH_PROVIDER_INVALID_RESPONSE');
    }

    ensureUnexpired(expiresAt);
    return Object.freeze({
      id: subject,
      email: user.email ?? null,
      provider: 'supabase',
      issuer: this.issuer,
      audience: SUPABASE_AUDIENCE,
      expiresAt,
    });
  }
}
