import { createContext, useContext } from 'react';

import { API_BASE_URL_VAR, describeApiConfigIssues, type ApiConfigIssue } from '@/config/api-config';
import { describeSupabaseConfigIssues, type SupabaseConfigIssue } from '@/config/supabase-config';

/** Value-free description of configuration problems (variable + issue code only). */
export function describeConfigIssues(issues: readonly (ApiConfigIssue | SupabaseConfigIssue)[]): string {
  const api = issues.filter((i): i is ApiConfigIssue => i.variable === API_BASE_URL_VAR);
  const auth = issues.filter((i): i is SupabaseConfigIssue => i.variable !== API_BASE_URL_VAR);
  return [describeSupabaseConfigIssues(auth), describeApiConfigIssues(api)].filter(Boolean).join('; ');
}

export const ConfigIssuesContext = createContext<string | undefined>(undefined);

export function useConfigIssues(): string | undefined {
  return useContext(ConfigIssuesContext);
}
