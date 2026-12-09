import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { OpsBaseNav } from '@/features/ops/OpsShared';
import { canOp, type Perms } from '@/features/ops/ops-access';
import { isBackendUuid } from '@/services/api/contracts';

export type RelatedTarget = {
  readonly pathname: '/patient/requests/[requestId]' | '/nutrition/requests/[requestId]' | '/doctor/reviews/[reviewId]';
  readonly param: 'requestId' | 'reviewId';
  readonly id: string;
};

/** An event kind must prove the meaning of the published resource reference. */
export function relatedTarget(kind: string, resourceId: unknown, permissions: Perms): RelatedTarget | null {
  if (!isBackendUuid(resourceId)) return null;
  if (kind === 'service_requests.created' && canOp(permissions, 'readOwnPatientRequest')) {
    return { pathname: '/patient/requests/[requestId]', param: 'requestId', id: resourceId };
  }
  if (kind === 'nutrition.request.context_changed' && canOp(permissions, 'readNutritionRequest')) {
    return { pathname: '/nutrition/requests/[requestId]', param: 'requestId', id: resourceId };
  }
  if (kind === 'coordination.review.created' && canOp(permissions, 'readOwnDoctorReview')) {
    return { pathname: '/doctor/reviews/[reviewId]', param: 'reviewId', id: resourceId };
  }
  return null;
}

export type CommunicationNav = OpsBaseNav & {
  readonly hub: () => void;
  readonly notification: (recipientId: string) => void;
  readonly thread: (threadId: string) => void;
  readonly related: (target: RelatedTarget) => void;
};

export function useCommunicationNav(): CommunicationNav {
  const router = useRouter();
  return useMemo(() => ({
    chooser: () => router.replace('/'),
    account: () => router.push('/account'),
    hub: () => router.navigate('/communication' as never),
    notification: (recipientId) => {
      if (isBackendUuid(recipientId)) router.push({ pathname: '/communication/notifications/[recipientId]' as never, params: { recipientId } });
    },
    thread: (threadId) => {
      if (isBackendUuid(threadId)) router.push({ pathname: '/communication/threads/[threadId]' as never, params: { threadId } });
    },
    related: (target) => {
      if (isBackendUuid(target.id)) router.push({ pathname: target.pathname as never, params: { [target.param]: target.id } });
    },
  }), [router]);
}
