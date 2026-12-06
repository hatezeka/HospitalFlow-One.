import { useState, type ReactNode } from 'react';
import { Platform, TextInput, View, type TextInputProps, type TextStyle } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';
import { FormField, useFieldPresentation, type FieldRequirement } from './forms/FormField';

export type TextFieldProps = {
  /** Visible label; also the accessible name. Placeholders never replace it. */
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly required?: boolean;
  /** P16.02: marks the field "(optional)". Ignored when `required`. */
  readonly optional?: boolean;
  readonly disabled?: boolean;
  /** P16.02: a related asynchronous step is running (input stays editable). */
  readonly loading?: boolean;
  /** P16.02: multi-line entry; grows with content and wraps long text. */
  readonly multiline?: boolean;
  readonly numberOfLines?: number;
  readonly placeholder?: string;
  /** P16.02: optional decoration rendered before the input (e.g. a search icon). */
  readonly leading?: ReactNode;
  /** P16.02: optional control rendered after the input (e.g. a clear button). */
  readonly trailing?: ReactNode;
  readonly testID?: string;
} & Pick<
  TextInputProps,
  | 'keyboardType'
  | 'inputMode'
  | 'autoCapitalize'
  | 'autoComplete'
  | 'autoCorrect'
  | 'secureTextEntry'
  | 'onBlur'
  | 'returnKeyType'
  | 'onSubmitEditing'
  | 'maxLength'
  | 'accessibilityRole'
>;

/** Shared input surface styling for every text-like control. */
export function useInputSurfaceStyle({ hasError, focused, disabled, multiline = false }: {
  hasError: boolean;
  focused: boolean;
  disabled: boolean;
  multiline?: boolean;
}): TextStyle {
  const theme = useAppTheme();
  const borderColor = hasError ? theme.colors.feedback.error.border : focused ? theme.colors.border.focus : theme.colors.border.strong;
  return {
    minHeight: multiline ? theme.touchTarget.minimum * 2 : theme.touchTarget.minimum,
    borderRadius: theme.radius.md,
    borderWidth: hasError || focused ? 2 : 1,
    borderColor,
    backgroundColor: disabled ? theme.colors.background.surfaceSunken : theme.colors.background.surface,
  };
}

/**
 * Text entry. Built on `FormField` (P16.02) — label, requirement marker,
 * error with icon, helper text — with an optional multi-line mode and
 * character counter when `maxLength` is set by an authoritative contract.
 */
export function TextField({
  label,
  value,
  onChangeText,
  helperText,
  errorText,
  required = false,
  optional = false,
  disabled = false,
  loading = false,
  multiline = false,
  numberOfLines,
  placeholder,
  leading,
  trailing,
  testID,
  onBlur,
  maxLength,
  ...inputProps
}: TextFieldProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const requirement: FieldRequirement = required ? 'required' : optional ? 'optional' : 'none';
  const presentation = useFieldPresentation({ label, requirement, helperText, errorText });
  const surface = useInputSurfaceStyle({ hasError: presentation.hasError, focused, disabled, multiline });

  return (
    <FormField label={label} requirement={requirement} helperText={helperText} errorText={errorText} disabled={disabled} loading={loading} testID={testID}>
      <View
        style={[
          surface,
          { flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', paddingHorizontal: theme.spacing.md, gap: theme.spacing.sm },
        ]}>
        {leading}
        <TextInput
          {...inputProps}
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.text.tertiary}
          multiline={multiline}
          numberOfLines={numberOfLines}
          maxLength={maxLength}
          textAlignVertical={multiline ? 'top' : 'center'}
          accessibilityLabel={presentation.accessibilityLabel}
          accessibilityHint={presentation.accessibilityHint}
          accessibilityState={{ disabled, busy: loading }}
          aria-invalid={presentation.hasError}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            theme.typography.body,
            {
              flex: 1,
              // The input itself keeps the 48 px touch target (not only its frame).
              minHeight: multiline ? theme.touchTarget.minimum * 2 : theme.touchTarget.minimum,
              paddingVertical: theme.spacing.sm,
              color: disabled ? theme.colors.text.disabled : theme.colors.text.primary,
            },
            // Web: the surrounding frame already draws the 2 px focus border; avoid a second browser outline inside it.
            Platform.OS === 'web' ? { outlineWidth: 0 } : null,
          ]}
        />
        {trailing}
      </View>
      {multiline && maxLength !== undefined ? (
        <AppText variant="caption" tone="tertiary" align="right" testID={testID ? `${testID}-count` : undefined}>
          {t('form.characterCount', { count: value.length, max: maxLength })}
        </AppText>
      ) : null}
    </FormField>
  );
}

/** Multi-line text entry (notes, descriptions). */
export function MultilineField(props: Omit<TextFieldProps, 'multiline'>) {
  return <TextField numberOfLines={4} {...props} multiline />;
}
