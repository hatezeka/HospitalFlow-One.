/**
 * One action runner for the professional workspaces (Nurse and Doctor,
 * P16.05, MOB-CARE-16; Appointment and Cleaning, P16.06 `ops`), extracted from the P16.05 Nurse `ActionRunner`
 * without behaviour change. It arranges P16.02 components around ONE
 * submission model (`useIdempotentCommand`).
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { ConfirmDialog } from '@/design-system/components/feedback/ConfirmDialog';
import { NotificationBanner, OperationFeedback } from '@/design-system/components/feedback/Feedback';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { failureFeedback } from '@/navigation/api-feedback';
import type { ApiResult } from '@/services/api/client/api-client';
import { useIdempotentCommand } from '@/services/operations/use-idempotent-command';

export const CONFLICT_CODES = ['IDEMPOTENCY_CONFLICT', 'EXPECTED_VERSION_CONFLICT', 'BUSINESS_STATE_CONFLICT'] as const;

export type CommandChoice<A> = {
  readonly action: A;
  readonly labelKey: TranslationKey;
  readonly primary: boolean;
  /** Consequential actions need an explicit confirmation step (One Click never skips it). */
  readonly confirm: { readonly titleKey: TranslationKey; readonly messageKey: TranslationKey } | null;
  readonly disabled?: boolean;
  readonly testID: string;
};

/**
 * Runs the actions of ONE authoritative state (e.g. one task version)
 * with ONE submission model (`useIdempotentCommand`):
 *  - one Idempotency-Key per logical action; every button is locked while a
 *    submission is in flight or its outcome is unknown;
 *  - success is announced only after the authoritative 2xx, then the caller
 *    re-reads the resource (`onConfirmed`): the new state, not the client,
 *    says what changed;
 *  - an unknown outcome offers only "send the same again" (same key) or
 *    "refresh"; a version conflict keeps drafts and asks for a refresh.
 * The parent keys this component by the authoritative version, so a refreshed
 * state starts a new logical action while an unchanged one keeps the lock.
 */
export function CommandRunner<A extends { readonly kind: string }, R>({
  run: execute,
  same,
  text,
  choices,
  onConfirmed,
  onRefresh,
  refreshing,
  testID,
}: {
  /** Sends ONE logical action with its Idempotency-Key (never retried here). */
  readonly run: (action: A, key: string) => Promise<ApiResult<R>>;
  readonly same: (a: A, b: A) => boolean;
  /** Translation namespace of the feedback texts (`<text>.action.*`, `<text>.refresh`). */
  readonly text: 'nursing' | 'doctor' | 'ops';
  readonly choices: readonly CommandChoice<A>[];
  readonly onConfirmed: (action: A, result: R) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const { state, submit, resendSame, reset } = useIdempotentCommand<A, R>(execute, { same, conflictCodes: CONFLICT_CODES });
  const [confirming, setConfirming] = useState<CommandChoice<A> | null>(null);
  const submitted = useRef<A | null>(null);
  const notified = useRef<R | null>(null);
  const k = (key: string) => `${text}.${key}` as TranslationKey;
  const busy = state.status === 'submitting';
  const locked = busy || state.status === 'outcomeUnknown' || state.status === 'confirmed' || state.status === 'conflict';

  // Re-read the authoritative state exactly once per confirmation.
  useEffect(() => {
    if (state.status === 'confirmed' && state.result && notified.current !== state.result && submitted.current) {
      notified.current = state.result;
      onConfirmed(submitted.current, state.result);
    }
  }, [state.status, state.result, onConfirmed]);

  const failure = state.failure ? failureFeedback(state.failure) : null;
  const send = (action: A) => {
    if (submit(action)) submitted.current = action;
  };
  const run = (choice: CommandChoice<A>) => {
    if (choice.confirm) setConfirming(choice);
    else send(choice.action);
  };
  // The dialog closes itself once the server confirmed.
  const dialog = confirming && state.status !== 'confirmed' ? confirming : null;

  return (
    <View style={{ gap: 12 }} testID={testID}>
      {choices.map((c) => {
        const Btn = c.primary ? PrimaryButton : SecondaryButton;
        return <Btn key={c.testID} label={t(c.labelKey)} onPress={() => run(c)} loading={busy && state.pending?.payload.kind === c.action.kind} disabled={locked || c.disabled} testID={c.testID} />;
      })}
      {state.status === 'outcomeUnknown' ? (
        <>
          <NotificationBanner tone="warning" title={t(k('action.unknownTitle'))} message={t(k('action.unknownBody'))} testID={`${testID}-unknown`} />
          <PrimaryButton label={t(k('action.resendSame'))} icon="refresh" onPress={() => {
            resendSame();
          }} testID={`${testID}-resend`} />
        </>
      ) : null}
      {state.status === 'conflict' ? (
        <NotificationBanner tone="warning" title={t(k('action.conflictTitle'))} message={t(k('action.conflictBody'))} testID={`${testID}-conflict`} />
      ) : null}
      {state.status === 'failed' ? (
        <>
          <OperationFeedback status="failed" detail={failure ? t(failure.messageKey) : undefined} testID={`${testID}-failed`} />
          <SecondaryButton label={t(k('action.dismiss'))} onPress={reset} testID={`${testID}-dismiss`} />
        </>
      ) : null}
      {state.status === 'confirmed' ? <OperationFeedback status="confirmed" detail={t(k('action.confirmed'))} testID={`${testID}-confirmed`} /> : null}
      {state.status === 'outcomeUnknown' || state.status === 'conflict' || state.status === 'confirmed' ? (
        <SecondaryButton label={t(k('refresh'))} icon="refresh" onPress={onRefresh} loading={refreshing} testID={`${testID}-refresh`} />
      ) : null}
      {dialog ? (
        <ConfirmDialog
          visible
          title={t(dialog.confirm!.titleKey)}
          message={t(dialog.confirm!.messageKey)}
          confirmLabel={t(dialog.labelKey)}
          status={state.status}
          errorDetail={state.status === 'failed' && failure ? t(failure.messageKey) : undefined}
          onConfirm={() => {
            send(dialog.action);
          }}
          onVerify={onRefresh}
          onClose={() => setConfirming(null)}
          testID={`${testID}-dialog`}
        />
      ) : null}
    </View>
  );
}
