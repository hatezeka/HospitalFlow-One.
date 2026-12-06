/**
 * Authentication provider boundary (P16.03, MOB-NAV-05).
 *
 * The provider session proves only that someone holds a token. It does not
 * establish identity, profile, hospital access or permissions: those come
 * from the backend (`/auth/me`, `/identity/*`, `/hospitals/*`). Nothing in
 * this interface exposes provider user metadata or roles on purpose.
 */
export type ProviderSession = {
  /** Provider subject, used only to notice that a different user signed in. */
  readonly subject: string;
};

export type SignInFailure = 'invalidCredentials' | 'unavailable' | 'rateLimited' | 'configUnavailable';

export type SignInResult = { readonly ok: true } | { readonly ok: false; readonly reason: SignInFailure };

export type ProviderSessionEvent = 'signedIn' | 'signedOut' | 'refreshed';

export interface AuthGateway {
  /** Restore the persisted session, if any. Never throws. */
  restoreSession(): Promise<ProviderSession | null>;
  /** Current access token (refreshed by the provider when needed), or null. */
  getAccessToken(): Promise<string | null>;
  signInWithPassword(email: string, password: string): Promise<SignInResult>;
  /** Ends the session locally even when the provider cannot be reached. */
  signOut(): Promise<void>;
  onSessionChange(listener: (event: ProviderSessionEvent, session: ProviderSession | null) => void): () => void;
}
