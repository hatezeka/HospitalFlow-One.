/**
 * Production wiring of the session services (P16.03, MOB-NAV-04/06).
 *
 * Both configurations must be valid or nothing is created: the app shows
 * "configuration unavailable" and no sign-in is possible (fail closed).
 * No synthetic or fixture gateway can be selected here.
 */
import { createInboxTransport } from '@/features/communication/realtime-transport';
import { streamFetch } from '@/features/communication/stream-fetch';
import { readApiConfig, type ApiConfigIssue } from '@/config/api-config';
import type { SupabaseConfigIssue } from '@/config/supabase-config';
import { createApiClient } from '@/services/api/client/api-client';
import { createIdentityApi } from '@/services/identity/identity-api';

import { getSupabase, readSupabaseConfig } from '../../lib/supabase';
import { createActivityStore } from './activity-store';
import { createSessionStorage } from './secure-session-storage';
import type { SessionServices } from './session-controller';
import { createSupabaseAuthGateway } from './supabase-auth-gateway';

export type RuntimeServicesResult =
  | { readonly ok: true; readonly services: SessionServices }
  | { readonly ok: false; readonly issues: readonly (ApiConfigIssue | SupabaseConfigIssue)[] };

export function createRuntimeServices(): RuntimeServicesResult {
  const auth = readSupabaseConfig();
  const api = readApiConfig();
  const issues = [...(auth.ok ? [] : auth.issues), ...(api.ok ? [] : api.issues)];
  if (!auth.ok || !api.ok) return { ok: false, issues };

  const gateway = createSupabaseAuthGateway(getSupabase());
  const client = createApiClient({ baseUrl: api.config.baseUrl, getAccessToken: () => gateway.getAccessToken() });
  return {
    ok: true,
    services: {
      auth: gateway,
      identity: createIdentityApi(client),
      api: client,
      notificationStream: createInboxTransport(api.config.baseUrl, () => gateway.getAccessToken(), streamFetch),
      activity: createActivityStore(createSessionStorage()),
    },
  };
}
