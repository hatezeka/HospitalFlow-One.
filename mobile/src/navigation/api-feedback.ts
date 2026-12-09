/**
 * Global feedback for API outcomes (P16.03, MOB-NAV-14).
 *
 * Maps a failed request to ONE user-facing message key and tone. Raw server
 * text, stack traces and tokens are never shown; the server-confirmed
 * request id is offered as a support reference. Expected-version and
 * idempotency conflicts get their own wording, as does a business-state
 * refusal (P16.08 INT-49), and an unknown outcome is
 * never presented as success or failure.
 */
import { useCallback } from 'react';

import { useToast } from '@/design-system/components/feedback/Toast';
import type { FeedbackTone } from '@/design-system/tokens/semantic-colors';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { ApiFailure } from '@/services/api/client/api-client';

export type FailureFeedback = {
  readonly tone: FeedbackTone;
  readonly messageKey: TranslationKey;
  readonly requestId: string | null;
  /** The session reacted (sign-out, context change): the screen will change on its own. */
  readonly handledBySession: boolean;
};

const SESSION_CODES = new Set([
  'HOSPITAL_ACCESS_DENIED',
  'APPLICATION_PROFILE_MISSING',
  'APPLICATION_PROFILE_DISABLED',
  'HOSPITAL_CONTEXT_INVALID',
  'HOSPITAL_CONTEXT_MISMATCH',
  'HOSPITAL_CONTEXT_REQUIRED',
  'HOSPITAL_CONTEXT_AMBIGUOUS',
]);

export function failureFeedback(failure: ApiFailure): FailureFeedback | null {
  if (failure.kind === 'aborted' && !failure.outcomeUnknown) return null; // superseded: say nothing
  const requestId = failure.error.requestId ?? failure.requestId;
  const code = failure.error.code;
  const base = { requestId, handledBySession: false };
  if (failure.outcomeUnknown) return { ...base, tone: 'warning', messageKey: 'apiError.outcomeUnknown' };
  if (failure.kind === 'timeout' || failure.kind === 'network') return { ...base, tone: 'error', messageKey: 'apiError.unavailable' };
  if (failure.kind === 'invalidResponse') return { ...base, tone: 'error', messageKey: 'apiError.invalidResponse' };
  if (failure.kind === 'unauthenticated' || failure.error.category === 'authentication') {
    return { ...base, tone: 'warning', messageKey: 'apiError.authentication', handledBySession: true };
  }
  if (code === 'EXPECTED_VERSION_CONFLICT') return { ...base, tone: 'warning', messageKey: 'apiError.versionConflict' };
  if (code === 'IDEMPOTENCY_CONFLICT') return { ...base, tone: 'warning', messageKey: 'apiError.idempotencyConflict' };
  // P16.08 INT-49: a business-state refusal is not "the data changed in the meantime".
  if (code === 'BUSINESS_STATE_CONFLICT') return { ...base, tone: 'warning', messageKey: 'apiError.businessState' };
  if (code && SESSION_CODES.has(code)) {
    return { ...base, tone: 'warning', messageKey: failure.error.messageKey, handledBySession: true };
  }
  const tone: FeedbackTone = failure.error.category === 'validation' || failure.error.category === 'conflict' ? 'warning' : 'error';
  return { ...base, tone, messageKey: failure.error.messageKey };
}

/** Show the feedback for a failed request as a toast (One Click: nothing to dismiss). */
export function useApiFailureToast() {
  const toast = useToast();
  const { t } = useI18n();
  return useCallback(
    (failure: ApiFailure) => {
      const feedback = failureFeedback(failure);
      if (!feedback) return;
      const reference = feedback.requestId ? ` ${t('state.error.reference', { requestId: feedback.requestId })}` : '';
      toast.show({ tone: feedback.tone, message: `${t(feedback.messageKey)}${reference}` });
    },
    [t, toast],
  );
}
