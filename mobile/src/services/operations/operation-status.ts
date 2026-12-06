import type { FeedbackTone } from '@/design-system/tokens/semantic-colors';
import type { TranslationKey } from '@/localization/translator';

/**
 * Lifecycle of a user-initiated operation AS SEEN BY THE CLIENT.
 *
 * This is not a backend state machine. It only tracks what the client knows
 * about its own request. `confirmed` is reachable only from an authoritative
 * server response; queued-offline work is never "done".
 */
export type OperationStatus =
  | 'idle'
  | 'submitting'
  | 'awaitingConfirmation'
  | 'queuedOffline'
  | 'confirmed'
  | 'failed'
  | 'conflict'
  | 'outcomeUnknown';

export type OperationEvent =
  | { type: 'submit' }
  | { type: 'accepted' } // request accepted, final result pending
  | { type: 'serverConfirmed' } // authoritative success
  | { type: 'serverRejected'; conflict?: boolean }
  | { type: 'offline' }
  | { type: 'connectionLost' } // sent, but no response received
  | { type: 'reset' };

const TRANSITIONS: Readonly<Record<OperationStatus, Partial<Record<OperationEvent['type'], OperationStatus>>>> = {
  idle: { submit: 'submitting', offline: 'queuedOffline' },
  submitting: {
    accepted: 'awaitingConfirmation',
    serverConfirmed: 'confirmed',
    serverRejected: 'failed',
    offline: 'queuedOffline',
    connectionLost: 'outcomeUnknown',
  },
  awaitingConfirmation: {
    serverConfirmed: 'confirmed',
    serverRejected: 'failed',
    connectionLost: 'outcomeUnknown',
  },
  queuedOffline: { submit: 'submitting', reset: 'idle' },
  confirmed: { reset: 'idle' },
  failed: { submit: 'submitting', reset: 'idle' },
  conflict: { reset: 'idle' },
  outcomeUnknown: { reset: 'idle' },
};

/** Pure transition. Invalid events leave the status unchanged. */
export function nextOperationStatus(current: OperationStatus, event: OperationEvent): OperationStatus {
  if (event.type === 'serverRejected' && event.conflict && TRANSITIONS[current].serverRejected) {
    return 'conflict';
  }
  return TRANSITIONS[current][event.type] ?? current;
}

/** Only an authoritative confirmation counts as completed. */
export function isCompleted(status: OperationStatus): boolean {
  return status === 'confirmed';
}

/** While true, the triggering control must stay disabled. */
export function isInFlight(status: OperationStatus): boolean {
  return status === 'submitting' || status === 'awaitingConfirmation';
}

export const OPERATION_PRESENTATION: Readonly<
  Record<OperationStatus, { readonly labelKey: TranslationKey; readonly tone: FeedbackTone }>
> = {
  idle: { labelKey: 'operation.idle', tone: 'neutral' },
  submitting: { labelKey: 'operation.submitting', tone: 'info' },
  awaitingConfirmation: { labelKey: 'operation.awaitingConfirmation', tone: 'info' },
  queuedOffline: { labelKey: 'operation.queuedOffline', tone: 'warning' },
  confirmed: { labelKey: 'operation.confirmed', tone: 'success' },
  failed: { labelKey: 'operation.failed', tone: 'error' },
  conflict: { labelKey: 'operation.conflict', tone: 'warning' },
  outcomeUnknown: { labelKey: 'operation.outcomeUnknown', tone: 'warning' },
};
