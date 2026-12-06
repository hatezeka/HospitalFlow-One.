import { act, fireEvent, renderHook, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Pressable, Text } from 'react-native';

import { en } from '@/localization/resources/en';
import { OPERATION_PRESENTATION, type OperationStatus } from '@/services/operations/operation-status';
import { renderWithProviders } from '@/test-utils/render';

import { ConfirmDialog, DestructiveConfirmDialog } from './ConfirmDialog';
import { LoadingOverlay, NotificationBanner, OfflineBanner, OperationFeedback } from './Feedback';
import { ModalSheet } from './ModalSheet';
import { ToastProvider, useToast } from './Toast';

const label = (status: OperationStatus) => en[OPERATION_PRESENTATION[status].labelKey];

function dialog(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const handlers = { onConfirm: jest.fn(), onClose: jest.fn(), onVerify: jest.fn() };
  return {
    handlers,
    ui: <ConfirmDialog visible title="Cancel request?" message="The request is cancelled for all staff." confirmLabel="Cancel request" testID="dlg" {...handlers} {...props} />,
  };
}

describe('ModalSheet', () => {
  it('is modal, titled and closable when dismissible', async () => {
    const onClose = jest.fn();
    await renderWithProviders(
      <ModalSheet visible title="Sort" onClose={onClose} testID="sheet">
        <Text>Body</Text>
      </ModalSheet>,
    );
    expect(screen.getByTestId('sheet').props.accessibilityViewIsModal).toBe(true);
    expect(screen.getByRole('header', { name: 'Sort' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sheet-backdrop', { includeHiddenElements: true }));
    await fireEvent.press(screen.getByTestId('sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ignores backdrop and close requests when not dismissible', async () => {
    const onClose = jest.fn();
    await renderWithProviders(
      <ModalSheet visible title="Working" onClose={onClose} dismissible={false} testID="sheet">
        <Text>Body</Text>
      </ModalSheet>,
    );
    await fireEvent.press(screen.getByTestId('sheet-backdrop', { includeHiddenElements: true }));
    // Android back button / Escape on web.
    let node = screen.getByTestId('sheet').parent;
    while (node && node.type !== 'Modal') node = node.parent;
    expect(node).toBeTruthy();
    await fireEvent(node!, 'requestClose');
    expect(screen.queryByTestId('sheet-close')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ConfirmDialog', () => {
  it('starts the operation only on explicit confirmation', async () => {
    const { ui, handlers } = dialog({ consequences: ['All assigned staff are notified.'] });
    await renderWithProviders(ui);
    expect(screen.getByText('• All assigned staff are notified.')).toBeTruthy();
    expect(handlers.onConfirm).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('dlg-confirm'));
    expect(handlers.onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cannot be dismissed or submitted again while the operation is in flight', async () => {
    const { ui, handlers } = dialog({ status: 'submitting' });
    await renderWithProviders(ui);
    expect(screen.getByTestId('dlg-confirm').props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(screen.getByTestId('dlg-confirm'));
    await fireEvent.press(screen.getByTestId('dlg-cancel'));
    await fireEvent.press(screen.getByTestId('dlg-backdrop', { includeHiddenElements: true }));
    expect(handlers.onConfirm).not.toHaveBeenCalled();
    expect(handlers.onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('dlg-status-badge').props.accessibilityLabel).toBe(`Status: ${label('submitting')}`);
  });

  it('keeps "accepted, awaiting confirmation" distinct from confirmed', async () => {
    const { ui } = dialog({ status: 'awaitingConfirmation' });
    await renderWithProviders(ui);
    expect(screen.getByTestId('dlg-status')).toHaveTextContent(new RegExp(en['operation.detail.awaitingConfirmation']));
    expect(screen.queryByText(en['operation.detail.confirmed'])).toBeNull();
  });

  it('offers no confirm button after an unknown outcome, only a state check', async () => {
    const { ui, handlers } = dialog({ status: 'outcomeUnknown' });
    await renderWithProviders(ui);
    expect(screen.queryByTestId('dlg-confirm')).toBeNull();
    expect(screen.getByText(en['operation.detail.outcomeUnknown'])).toBeTruthy();
    await fireEvent.press(screen.getByTestId('dlg-status-verify'));
    expect(handlers.onVerify).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('dlg-cancel')).toHaveTextContent('Close');
  });

  it('does not re-offer a failed non-idempotent action unless the caller marks it retry-safe', async () => {
    const unsafe = dialog({ status: 'failed' });
    const { unmount } = await renderWithProviders(unsafe.ui);
    expect(screen.queryByTestId('dlg-confirm')).toBeNull();
    await unmount();
    const safe = dialog({ status: 'failed', retrySafe: true });
    await renderWithProviders(safe.ui);
    expect(screen.getByTestId('dlg-confirm')).toBeTruthy();
  });

  it('requires acknowledgement for destructive confirmation', async () => {
    const onConfirm = jest.fn();
    await renderWithProviders(
      <DestructiveConfirmDialog visible title="Void verification?" message="m" confirmLabel="Void" acknowledgementLabel="I understand this cannot be undone." onConfirm={onConfirm} onClose={jest.fn()} testID="dd" />,
    );
    expect(screen.getByTestId('dd-confirm').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('dd-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('dd-ack'));
    await fireEvent.press(screen.getByTestId('dd-confirm'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('ConfirmDialog cancel', () => {
  it('cancel closes without starting the operation and clears the acknowledgement', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    await renderWithProviders(
      <DestructiveConfirmDialog visible title="t" message="m" confirmLabel="Void" acknowledgementLabel="I understand" onConfirm={onConfirm} onClose={onClose} testID="dd" />,
    );
    await fireEvent.press(screen.getByTestId('dd-ack'));
    await fireEvent.press(screen.getByTestId('dd-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('dd-ack').props.accessibilityState).toMatchObject({ checked: false });
  });
});

describe('OperationFeedback', () => {
  it('renders nothing while idle', async () => {
    await renderWithProviders(<OperationFeedback status="idle" testID="op" />);
    expect(screen.queryByTestId('op')).toBeNull();
  });

  it.each<OperationStatus>(['submitting', 'awaitingConfirmation', 'queuedOffline', 'failed', 'conflict', 'outcomeUnknown'])(
    'never presents %s as success',
    async (status) => {
      await renderWithProviders(<OperationFeedback status={status} testID="op" />);
      expect(OPERATION_PRESENTATION[status].tone).not.toBe('success');
      expect(screen.getByTestId('op')).toHaveTextContent(new RegExp(en[`operation.detail.${status}`].replace(/[.?]/g, '\\$&')));
    },
  );

  it('offers retry only for a retry-safe failure and never retries by itself', async () => {
    const onRetry = jest.fn();
    await renderWithProviders(
      <>
        <OperationFeedback status="failed" onRetry={onRetry} testID="unsafe" />
        <OperationFeedback status="failed" onRetry={onRetry} retrySafe testID="safe" />
        <OperationFeedback status="outcomeUnknown" onRetry={onRetry} retrySafe testID="unknown" />
      </>,
    );
    expect(screen.queryByTestId('unsafe-retry')).toBeNull();
    expect(screen.queryByTestId('unknown-retry')).toBeNull();
    expect(onRetry).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('safe-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('banners and overlays', () => {
  it('announces errors assertively and can be dismissed', async () => {
    const onDismiss = jest.fn();
    await renderWithProviders(<NotificationBanner tone="error" title="Not saved" message="The server rejected the change." onDismiss={onDismiss} testID="b" />);
    expect(screen.getByTestId('b').props.accessibilityLiveRegion).toBe('assertive');
    await fireEvent.press(screen.getByTestId('b-dismiss'));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('offers an explicit retry when offline', async () => {
    const onRetry = jest.fn();
    await renderWithProviders(<OfflineBanner onRetry={onRetry} testID="off" />);
    await fireEvent.press(screen.getByTestId('off-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('loading overlay is a busy progress region only while visible', async () => {
    await renderWithProviders(
      <>
        <LoadingOverlay visible label="Saving…" testID="ov" />
        <LoadingOverlay visible={false} testID="hidden" />
      </>,
    );
    expect(screen.getByRole('progressbar', { name: 'Saving…' }).props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.queryByTestId('hidden')).toBeNull();
  });
});

describe('Toast', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function Trigger({ status, message }: { status: OperationStatus; message?: string }) {
    const toast = useToast();
    return (
      <Pressable testID="fire" onPress={() => toast.notifyOperation(status, message)}>
        <Text>fire</Text>
      </Pressable>
    );
  }

  it('uses the success message only for a confirmed operation and announces it', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderWithProviders(
      <ToastProvider>
        <Trigger status="confirmed" message="Request cancelled." />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('fire'));
    expect(screen.getByTestId('toast')).toHaveTextContent('Request cancelled.');
    expect(announce).toHaveBeenCalledWith('Request cancelled.');
    await act(async () => jest.advanceTimersByTime(5000));
    expect(screen.queryByTestId('toast')).toBeNull();
    announce.mockRestore();
  });

  it('ignores a caller success message for a non-confirmed status', async () => {
    await renderWithProviders(
      <ToastProvider>
        <Trigger status="queuedOffline" message="Request cancelled." />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('fire'));
    expect(screen.getByTestId('toast')).toHaveTextContent(label('queuedOffline'));
    expect(screen.getByTestId('toast')).not.toHaveTextContent('Request cancelled.');
    await fireEvent.press(screen.getByTestId('toast-dismiss'));
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('must be used inside its provider', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(async () => {
      await renderHook(() => useToast());
    }).rejects.toThrow('useToast must be used inside <ToastProvider>.');
    jest.restoreAllMocks();
  });
});
