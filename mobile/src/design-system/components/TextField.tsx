import { useState } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

export type TextFieldProps = {
  /** Visible label; also the accessible name. Placeholders never replace it. */
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  readonly testID?: string;
} & Pick<TextInputProps, 'keyboardType' | 'autoCapitalize' | 'autoComplete' | 'secureTextEntry' | 'onBlur' | 'returnKeyType' | 'onSubmitEditing' | 'maxLength'>;

export function TextField({
  label,
  value,
  onChangeText,
  helperText,
  errorText,
  required = false,
  disabled = false,
  placeholder,
  testID,
  onBlur,
  ...inputProps
}: TextFieldProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const hasError = Boolean(errorText);
  const accessibleName = required ? `${label}, ${t('common.required')}` : label;
  const borderColor = hasError
    ? theme.colors.feedback.error.border
    : focused
      ? theme.colors.border.focus
      : theme.colors.border.strong;

  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText variant="label" tone={disabled ? 'disabled' : 'primary'} importantForAccessibility="no" accessibilityElementsHidden>
        {label}
        {required ? <Text style={{ color: theme.colors.feedback.error.fg }}> *</Text> : null}
      </AppText>
      <TextInput
        {...inputProps}
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        editable={!disabled}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.text.tertiary}
        accessibilityLabel={accessibleName}
        accessibilityHint={hasError ? t('a11y.fieldError', { message: errorText ?? '' }) : helperText}
        accessibilityState={{ disabled }}
        aria-invalid={hasError}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[
          theme.typography.body,
          {
            minHeight: theme.touchTarget.minimum,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            borderRadius: theme.radius.md,
            borderWidth: hasError || focused ? 2 : 1,
            borderColor,
            color: disabled ? theme.colors.text.disabled : theme.colors.text.primary,
            backgroundColor: disabled ? theme.colors.background.surfaceSunken : theme.colors.background.surface,
          },
        ]}
      />
      {hasError ? (
        <AppText variant="caption" tone="error" accessibilityLiveRegion="polite" testID={testID ? `${testID}-error` : undefined}>
          {errorText}
        </AppText>
      ) : helperText ? (
        <AppText variant="caption" tone="secondary">
          {helperText}
        </AppText>
      ) : null}
    </View>
  );
}
