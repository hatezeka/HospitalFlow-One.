/**
 * Route targets of the Cleaning workspace (P16.06). Screens receive these as
 * callbacks so they stay independent of expo-router and testable.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { CleaningNav } from './screens/CleaningShared';

export function useCleaningNav(): CleaningNav {
  const router = useRouter();
  return useMemo(
    () => ({
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/cleaning'),
      newRequest: (encounterId?: string) => router.push({ pathname: '/cleaning/request', params: encounterId ? { encounterId } : {} }),
      requests: (perspective) => router.push({ pathname: '/cleaning/requests', params: { perspective } }),
      request: (requestId, perspective) => router.push({ pathname: '/cleaning/requests/[requestId]', params: { requestId, perspective } }),
      tasks: (perspective) => router.push({ pathname: '/cleaning/tasks', params: { perspective } }),
      task: (taskId, perspective) => router.push({ pathname: '/cleaning/tasks/[taskId]', params: { taskId, perspective } }),
      inspections: () => router.push('/cleaning/inspections'),
      schedules: () => router.push('/cleaning/schedules'),
      schedule: (scheduleId: string) => router.push({ pathname: '/cleaning/schedules/[scheduleId]', params: { scheduleId } }),
      checklists: () => router.push('/cleaning/checklists'),
      checklist: (templateId: string) => router.push({ pathname: '/cleaning/checklists/[templateId]', params: { templateId } }),
    }),
    [router],
  );
}
