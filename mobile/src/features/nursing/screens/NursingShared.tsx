/**
 * Building blocks shared by the Nurse screens (P16.05). They arrange P16.02
 * components and reuse the P16.04 resource states; no new visual system.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { ConfirmDialog } from '@/design-system/components/feedback/ConfirmDialog';
import { NotificationBanner, OperationFeedback } from '@/design-system/components/feedback/Feedback';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { failureFeedback } from '@/navigation/api-feedback';
import { AccessDenied, AuthorizedScreen, useReady } from '@/navigation/screens/WorkspaceScreens';
import { ScreenTitle } from '@/navigation/screens/shared';
import { canEnterWorkspace } from '@/navigation/workspace-catalog';
import { useIdempotentCommand } from '@/services/operations/use-idempotent-command';

import { sameAction, useNursingApi, type ActionResult, type NursingAction } from '../nursing-api';
import type { NursingOperationKey } from '../nursing-contracts';
import { can } from '../nursing-presentation';

/** Navigation targets of the Nurse workspace (provided by the routes). */
export type NursingNav = {
  readonly home: () => void;
  readonly chooser: () => void;
  readonly account: () => void;
  readonly tasks: () => void;
  readonly task: (taskId: string) => void;
  readonly patients: () => void;
  readonly patient: (patientId: string, recordCode: string) => void;
  readonly review: (reviewId: string) => void;
  readonly history: () => void;
};

export function useNursingAccess() {
  const ready = useReady();
  const permissions = ready?.permissions ?? null;
  return {
    ready,
    permissions,
    entered: ready !== null && canEnterWorkspace(permissions, 'nursing'),
    can: (key: NursingOperationKey) => can(permissions, key),
  };
}

/**
 * Screen frame for every Nurse route: shared header, and "access denied"
 * (with no data request) when the workspace or the operation the screen
 * needs is not allowed. Data hooks live only in children rendered here.
 */
export function NursingScreen({
  nav,
  requires,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: NursingNav;
  readonly requires: NursingOperationKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  const access = useNursingAccess();
  if (!access.ready) return null;
  if (!access.entered || !access.can(requires)) {
    return (
      <AuthorizedScreen onOpenAccount={nav.account} testID={`${testID}-denied`}>
        <AccessDenied onGoHome={nav.chooser} />
      </AuthorizedScreen>
    );
  }
  return (
    <AuthorizedScreen onOpenAccount={nav.account} testID={testID}>
      <ScreenTitle title={title} subtitle={subtitle} />
      {children}
    </AuthorizedScreen>
  );
}

export const CONFLICT_CODES = ['IDEMPOTENCY_CONFLICT', 'EXPECTED_VERSION_CONFLICT', 'BUSINESS_STATE_CONFLICT'] as const;

export type ActionChoice = {
  readonly action: NursingAction;
  readonly labelKey: TranslationKey;
  readonly primary: boolean;
  /** Consequential actions need an explicit confirmation step (One Click never skips it). */
  readonly confirm: { readonly titleKey: TranslationKey; readonly messageKey: TranslationKey } | null;
  readonly disabled?: boolean;
  readonly testID: string;
};

/**
 * Runs the nursing actions of ONE authoritative state (e.g. one task version)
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
export function ActionRunner({
  choices,
  onConfirmed,
  onRefresh,
  refreshing,
  testID,
}: {
  readonly choices: readonly ActionChoice[];
  readonly onConfirmed: (action: NursingAction, result: ActionResult) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const api = useNursingApi();
  const { state, submit, resendSame, reset } = useIdempotentCommand<NursingAction, ActionResult>((action, key) => api.run(action, key), {
    same: sameAction,
    conflictCodes: CONFLICT_CODES,
  });
  const [confirming, setConfirming] = useState<ActionChoice | null>(null);
  const submitted = useRef<NursingAction | null>(null);
  const notified = useRef<ActionResult | null>(null);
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
  const send = (action: NursingAction) => {
    if (submit(action)) submitted.current = action;
  };
  const run = (choice: ActionChoice) => {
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
          <NotificationBanner tone="warning" title={t('nursing.action.unknownTitle')} message={t('nursing.action.unknownBody')} testID={`${testID}-unknown`} />
          <PrimaryButton label={t('nursing.action.resendSame')} icon="refresh" onPress={() => {
            resendSame();
          }} testID={`${testID}-resend`} />
        </>
      ) : null}
      {state.status === 'conflict' ? (
        <NotificationBanner tone="warning" title={t('nursing.action.conflictTitle')} message={t('nursing.action.conflictBody')} testID={`${testID}-conflict`} />
      ) : null}
      {state.status === 'failed' ? (
        <>
          <OperationFeedback status="failed" detail={failure ? t(failure.messageKey) : undefined} testID={`${testID}-failed`} />
          <SecondaryButton label={t('nursing.action.dismiss')} onPress={reset} testID={`${testID}-dismiss`} />
        </>
      ) : null}
      {state.status === 'confirmed' ? <OperationFeedback status="confirmed" detail={t('nursing.action.confirmed')} testID={`${testID}-confirmed`} /> : null}
      {state.status === 'outcomeUnknown' || state.status === 'conflict' || state.status === 'confirmed' ? (
        <SecondaryButton label={t('nursing.refresh')} icon="refresh" onPress={onRefresh} loading={refreshing} testID={`${testID}-refresh`} />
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

export function Caption({ children, testID }: { readonly children: string; readonly testID?: string }) {
  return (
    <AppText variant="caption" tone="secondary" testID={testID}>
      {children}
    </AppText>
  );
}
