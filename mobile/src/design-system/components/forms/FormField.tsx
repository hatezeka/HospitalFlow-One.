import type { ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../../theme/ThemeProvider';
import { AppText } from '../AppText';
import { Icon } from '../Icon';

/** `required` shows " *"; `optional` shows "(optional)"; `none` shows nothing. */
export type FieldRequirement = 'required' | 'optional' | 'none';

export type FieldPresentationInput = {
  readonly label: string;
  readonly requirement?: FieldRequirement;
  readonly helperText?: string;
  readonly errorText?: string;
};

export type FieldPresentation = {
  /** Accessible name for the control: label plus requirement. */
  readonly accessibilityLabel: string;
  /** The error (announced first) or the helper text. */
  readonly accessibilityHint: string | undefined;
  readonly hasError: boolean;
};

/** Shared accessible-name/hint rules for every form control. */
export function useFieldPresentation({ label, requirement = 'none', helperText, errorText }: FieldPresentationInput): FieldPresentation {
  const { t } = useI18n();
  const hasError = Boolean(errorText);
  const suffix = requirement === 'required' ? `, ${t('common.required')}` : requirement === 'optional' ? `, ${t('form.optional')}` : '';
  return {
    accessibilityLabel: `${label}${suffix}`,
    accessibilityHint: hasError ? t('a11y.fieldError', { message: errorText ?? '' }) : helperText,
    hasError,
  };
}

/** Visible requirement marker. Hidden from screen readers (the control's name carries it). */
export function RequirementIndicator({ requirement }: { readonly requirement: FieldRequirement }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  if (requirement === 'required') return <Text style={{ color: theme.colors.feedback.error.fg }}> *</Text>;
  if (requirement === 'optional') {
    return <Text style={[theme.typography.caption, { color: theme.colors.text.secondary }]}> ({t('form.optional')})</Text>;
  }
  return null;
}

/**
 * Validation/helper text below a control. Errors carry an icon and the word
 * "Error" for screen readers, so they are not identified by colour alone.
 */
export function FieldMessage({ errorText, helperText, testID }: {
  readonly errorText?: string;
  readonly helperText?: string;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  if (errorText) {
    return (
      <View style={{ flexDirection: 'row', gap: theme.spacing.xs, alignItems: 'flex-start' }}>
        <View style={{ paddingTop: 1 }}>
          <Icon name="error" size="sm" color={theme.colors.feedback.error.fg} />
        </View>
        <AppText variant="caption" tone="error" accessibilityLiveRegion="polite" testID={testID} style={{ flexShrink: 1 }}>
          {errorText}
        </AppText>
      </View>
    );
  }
  if (helperText) {
    return (
      <AppText variant="caption" tone="secondary">
        {helperText}
      </AppText>
    );
  }
  return null;
}

export type FormFieldProps = FieldPresentationInput & {
  readonly children: ReactNode;
  readonly disabled?: boolean;
  /** Shows a busy indicator next to the label (e.g. options or a check loading). */
  readonly loading?: boolean;
  /** testID of the control; the message gets `${testID}-error`. */
  readonly testID?: string;
};

/**
 * Container for one form control: visible label with requirement marker,
 * the control, and validation/helper feedback. The control itself receives
 * its accessible name from `useFieldPresentation`.
 */
export function FormField({ label, requirement = 'none', helperText, errorText, disabled = false, loading = false, children, testID }: FormFieldProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <AppText
          variant="label"
          tone={disabled ? 'disabled' : 'primary'}
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={{ flexShrink: 1 }}>
          {label}
          <RequirementIndicator requirement={requirement} />
        </AppText>
        {loading ? (
          <ActivityIndicator
            size="small"
            color={theme.colors.brand.primary}
            accessibilityLabel={t('a11y.busy')}
            testID={testID ? `${testID}-loading` : undefined}
          />
        ) : null}
      </View>
      {children}
      <FieldMessage errorText={errorText} helperText={helperText} testID={testID && errorText ? `${testID}-error` : undefined} />
    </View>
  );
}
