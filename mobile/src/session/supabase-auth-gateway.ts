import type { SupabaseClient } from '@supabase/supabase-js';

import type { AuthGateway, ProviderSession, SignInResult } from './auth-gateway';

/**
 * Supabase Auth implementation of `AuthGateway` (P16.03).
 *
 * The only module outside `lib/` and the legacy MVP screens that touches the
 * Supabase client, and only its `auth` API: no `.from()`, no `.rpc()`, no
 * `user_metadata`, no `user_roles`. The client is passed in, so tests never
 * contact Supabase.
 */
export function createSupabaseAuthGateway(client: Pick<SupabaseClient, 'auth'>): AuthGateway {
  const toSession = (s: { user: { id: string } } | null): ProviderSession | null =>
    s?.user?.id ? { subject: s.user.id } : null;

  return {
    async restoreSession() {
      try {
        const { data, error } = await client.auth.getSession();
        if (error) return null;
        return toSession(data.session);
      } catch {
        return null;
      }
    },
    async getAccessToken() {
      try {
        const { data, error } = await client.auth.getSession();
        if (error) return null;
        return data.session?.access_token ?? null;
      } catch {
        return null;
      }
    },
    async signInWithPassword(email, password): Promise<SignInResult> {
      try {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (!error) return { ok: true };
        // Map by status only. Provider messages are never shown (they may
        // reveal whether an account exists and are not localized).
        const status = (error as { status?: number }).status;
        if (status === 429) return { ok: false, reason: 'rateLimited' };
        if (status === 400 || status === 401 || status === 422) return { ok: false, reason: 'invalidCredentials' };
        return { ok: false, reason: 'unavailable' };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
    async signOut() {
      try {
        // 'local' always clears the stored session, even offline.
        await client.auth.signOut({ scope: 'local' });
      } catch {
        // The local session is cleared by the provider before any network call.
      }
    },
    onSessionChange(listener) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        if (event === 'INITIAL_SESSION') return; // handled by restoreSession
        if (event === 'SIGNED_OUT') listener('signedOut', null);
        else if (event === 'SIGNED_IN' || event === 'USER_UPDATED') listener('signedIn', toSession(session));
        else if (event === 'TOKEN_REFRESHED') listener('refreshed', toSession(session));
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
