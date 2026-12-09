import { createContext, useContext } from 'react';

import { API_BASE_URL_VAR, describeApiConfigIssues, type ApiConfigIssue } from '@/config/api-config';
import { INTEGRATION_ENV_VAR, type IntegrationIssue } from '@/config/integration-profile';
import { describeSupabaseConfigIssues, type SupabaseConfigIssue } from '@/config/supabase-config';

/** Value-free description of configuration problems (variable + issue code only). */
export function describeConfigIssues(issues: readonly (ApiConfigIssue | SupabaseConfigIssue | IntegrationIssue)[]): string {
  const api = issues.filter((issue): issue is ApiConfigIssue => issue.variable === API_BASE_URL_VAR);
  const auth = issues.filter((issue): issue is SupabaseConfigIssue =>
    issue.variable !== API_BASE_URL_VAR && issue.variable !== INTEGRATION_ENV_VAR);
  const environment = issues.filter((issue) => issue.variable === INTEGRATION_ENV_VAR)
    .map((issue) => `${issue.variable}: ${issue.code}`);
  return [describeSupabaseConfigIssues(auth), describeApiConfigIssues(api), ...environment].filter(Boolean).join('; ');
}

export const ConfigIssuesContext = createContext<string | undefined>(undefined);

export function useConfigIssues(): string | undefined {
  return useContext(ConfigIssuesContext);
}
