import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../../theme/ThemeProvider';
import { AppText } from '../AppText';
import { IconButton } from '../IconButton';

export type ModalSheetProps = {
  readonly visible: boolean;
  readonly title: string;
  /** Called for the close button, the backdrop and the Android back gesture. */
  readonly onClose: () => void;
  /** `sheet`: anchored to the bottom (mobile-first); `dialog`: centred. */
  readonly presentation?: 'sheet' | 'dialog';
  /**
   * When false (e.g. while a confirmed action is being sent), the sheet can
   * only be left through its own controls: no backdrop/back dismissal and no
   * close button.
   */
  readonly dismissible?: boolean;
  readonly children: ReactNode;
  /** Actions pinned below the scrollable content. */
  readonly footer?: ReactNode;
  readonly testID?: string;
};

/**
 * Modal foundation (bottom sheet or dialog). Content is marked modal for
 * assistive technology (`accessibilityViewIsModal`); the platform Modal moves
 * screen-reader focus into it and returns it on close (react-native-web traps
 * keyboard focus inside the modal). The title is the first heading.
 */
export function ModalSheet({ visible, title, onClose, presentation = 'sheet', dismissible = true, children, footer, testID }: ModalSheetProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const sheet = presentation === 'sheet';
  const requestClose = () => {
    if (dismissible) onClose();
  };
  return (
    <Modal visible={visible} transparent animationType={sheet ? 'slide' : 'fade'} onRequestClose={requestClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: sheet ? 'flex-end' : 'center', padding: sheet ? 0 : theme.spacing.lg }}>
        <Pressable
          testID={testID ? `${testID}-backdrop` : undefined}
          onPress={requestClose}
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.colors.shadow, opacity: 0.45 }}
        />
        <View
          testID={testID}
          accessibilityViewIsModal
          aria-modal
          style={[
            {
              maxHeight: '90%',
              backgroundColor: theme.colors.background.surfaceRaised,
              borderTopLeftRadius: theme.radius.lg,
              borderTopRightRadius: theme.radius.lg,
              borderBottomLeftRadius: sheet ? 0 : theme.radius.lg,
              borderBottomRightRadius: sheet ? 0 : theme.radius.lg,
              paddingBottom: sheet ? Math.max(insets.bottom, theme.spacing.lg) : theme.spacing.lg,
              width: '100%',
              maxWidth: 640,
              alignSelf: 'center',
            },
            theme.elevation('medium'),
          ]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingLeft: theme.spacing.lg, paddingRight: theme.spacing.xs, paddingTop: theme.spacing.sm }}>
            <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
              {title}
            </AppText>
            {dismissible ? (
              <IconButton icon="close" accessibilityLabel={t('common.close')} onPress={onClose} testID={testID ? `${testID}-close` : undefined} />
            ) : (
              <View style={{ minHeight: theme.touchTarget.minimum }} />
            )}
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md, gap: theme.spacing.md }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}
