import { useState } from 'react';
import { View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isInFlight, type OperationStatus } from '@/services/operations/operation-status';

import { useAppTheme } from '../../theme/ThemeProvider';
import { AppText } from '../AppText';
import { Button } from '../Button';
import { Checkbox } from '../forms/SelectionControls';
import { ActionGroup, OperationFeedback } from './Feedback';
import { ModalSheet } from './ModalSheet';

export type ConfirmDialogProps = {
  readonly visible: boolean;
  readonly title: string;
  /** What will happen, in plain words. */
  readonly message: string;
  /** Optional list of concrete consequences (e.g. "The request is cancelled for all staff"). */
  readonly consequences?: readonly string[];
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly tone?: 'default' | 'destructive';
  /**
   * When set, the user must tick this statement before confirming (used for
   * high-impact or irreversible actions).
   */
  readonly acknowledgementLabel?: string;
  /** Client view of the operation started by `onConfirm` (P16.01 operation model). */
  readonly status?: OperationStatus;
  /** See `OperationFeedback.retrySafe`. Default false: failures are not re-sent from here. */
  readonly retrySafe?: boolean;
  readonly errorDetail?: string;
  /** Optional badge label of the operation feedback (see `OperationFeedback.labelKey`). */
  readonly feedbackLabelKey?: TranslationKey;
  /** Starts the operation. The caller updates `status` from the authoritative response. */
  readonly onConfirm: () => void | Promise<unknown>;
  /** Re-reads authoritative state after a conflict or unknown outcome. */
  readonly onVerify?: () => void | Promise<unknown>;
  readonly onClose: () => void;
  readonly testID?: string;
};

/**
 * Confirmation step for important actions (One Click never skips it).
 *
 *  - While the operation is in flight the dialog cannot be dismissed and
 *    both buttons are disabled: no duplicate submission.
 *  - It does not show success itself: the caller closes it once the server
 *    confirms (`status === 'confirmed'`) and may then show a toast.
 *  - After a failure, "Confirm" is offered again only when `retrySafe`.
 *  - After an unknown outcome or a conflict there is no confirm button: the
 *    user must check the current state first.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  consequences,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  acknowledgementLabel,
  status = 'idle',
  retrySafe = false,
  errorDetail,
  feedbackLabelKey,
  onConfirm,
  onVerify,
  onClose,
  testID,
}: ConfirmDialogProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const [acknowledged, setAcknowledged] = useState(false);
  const inFlight = isInFlight(status);
  const blockedOutcome = status === 'outcomeUnknown' || status === 'conflict' || status === 'confirmed';
  const confirmAllowed = !blockedOutcome && (status !== 'failed' || retrySafe);
  const close = () => {
    setAcknowledged(false);
    onClose();
  };

  return (
    <ModalSheet
      visible={visible}
      title={title}
      onClose={close}
      presentation="dialog"
      dismissible={!inFlight}
      testID={testID}
      footer={
        <ActionGroup>
          {confirmAllowed ? (
            <Button
              variant={tone === 'destructive' ? 'destructive' : 'primary'}
              label={confirmLabel}
              onPress={onConfirm}
              loading={inFlight}
              disabled={acknowledgementLabel !== undefined && !acknowledged}
              testID={testID ? `${testID}-confirm` : undefined}
            />
          ) : null}
          <Button variant="secondary" label={cancelLabel ?? (blockedOutcome ? t('common.close') : t('common.cancel'))} onPress={close} disabled={inFlight} testID={testID ? `${testID}-cancel` : undefined} />
        </ActionGroup>
      }>
      <AppText>{message}</AppText>
      {consequences && consequences.length > 0 ? (
        <View style={{ gap: theme.spacing.xs }} accessibilityRole="list">
          {consequences.map((item) => (
            <AppText key={item} tone="secondary">
              {`• ${item}`}
            </AppText>
          ))}
        </View>
      ) : null}
      {acknowledgementLabel ? (
        <Checkbox label={acknowledgementLabel} checked={acknowledged} onChange={setAcknowledged} disabled={inFlight} testID={testID ? `${testID}-ack` : undefined} />
      ) : null}
      <OperationFeedback status={status} retrySafe={retrySafe} onVerify={onVerify} detail={errorDetail} labelKey={feedbackLabelKey} testID={testID ? `${testID}-status` : undefined} />
    </ModalSheet>
  );
}

/** Destructive confirmation: destructive styling and a mandatory acknowledgement. */
export function DestructiveConfirmDialog(props: Omit<ConfirmDialogProps, 'tone' | 'acknowledgementLabel'> & { readonly acknowledgementLabel: string }) {
  return <ConfirmDialog {...props} tone="destructive" />;
}
