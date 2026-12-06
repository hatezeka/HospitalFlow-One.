import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '@/localization/LocalizationProvider';
import { OPERATION_PRESENTATION, type OperationStatus } from '@/services/operations/operation-status';

import { useAppTheme } from '../../theme/ThemeProvider';
import type { FeedbackTone } from '../../tokens/semantic-colors';
import { AppText } from '../AppText';
import { Icon, type IconName } from '../Icon';
import { IconButton } from '../IconButton';

type ToastMessage = { readonly id: number; readonly tone: FeedbackTone; readonly message: string };

type ToastApi = {
  /** Transient, non-blocking message. Never use it for errors that need action (use a banner). */
  readonly show: (toast: { readonly tone: FeedbackTone; readonly message: string }) => void;
  /**
   * Announces an operation outcome from the client operation model. Only
   * `confirmed` is presented as success; everything else keeps its own tone.
   */
  readonly notifyOperation: (status: OperationStatus, message?: string) => void;
  readonly dismiss: () => void;
};

const ToastContext = createContext<ToastApi | null>(null);
const ICON: Readonly<Record<FeedbackTone, IconName>> = { success: 'success', warning: 'warning', error: 'error', info: 'info', neutral: 'neutral' };

export const TOAST_DURATION_MS = 5000;

/** Hosts one transient message at a time at the bottom of the screen. */
export function ToastProvider({ children, durationMs = TOAST_DURATION_MS }: { readonly children: ReactNode; readonly durationMs?: number }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState<ToastMessage | null>(null);
  const nextId = useRef(1);

  const show = useCallback((toast: { tone: FeedbackTone; message: string }) => {
    const id = nextId.current++;
    setCurrent({ id, ...toast });
    AccessibilityInfo.announceForAccessibility?.(toast.message);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      notifyOperation: (status, message) => {
        if (status === 'idle') return;
        const presentation = OPERATION_PRESENTATION[status];
        show({ tone: presentation.tone, message: message && status === 'confirmed' ? message : t(presentation.labelKey) });
      },
      dismiss: () => setCurrent(null),
    }),
    [show, t],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {current ? <ToastView key={current.id} toast={current} durationMs={durationMs} onDone={() => setCurrent(null)} /> : null}
    </ToastContext.Provider>
  );
}

function ToastView({ toast, durationMs, onDone }: { toast: ToastMessage; durationMs: number; onDone: () => void }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const timer = setTimeout(onDone, durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, onDone]);
  const colors = theme.colors.feedback[toast.tone];
  return (
    <View
      testID="toast"
      accessibilityLiveRegion="polite"
      style={[
        {
          position: 'absolute',
          left: theme.spacing.lg,
          right: theme.spacing.lg,
          bottom: insets.bottom + theme.spacing.lg,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingLeft: theme.spacing.md,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.bg,
        },
        theme.elevation('medium'),
      ]}>
      <Icon name={ICON[toast.tone]} size="md" color={colors.fg} />
      <AppText tone={toast.tone} style={{ flex: 1 }} accessibilityRole="text">
        {toast.message}
      </AppText>
      <IconButton icon="close" accessibilityLabel={t('feedback.dismiss')} onPress={onDone} testID="toast-dismiss" />
    </View>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>.');
  return ctx;
}
