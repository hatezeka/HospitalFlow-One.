import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../../theme/ThemeProvider';
import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { TextField, useInputSurfaceStyle } from '../TextField';
import { ModalSheet } from '../feedback/ModalSheet';
import { FormField, useFieldPresentation, type FieldRequirement } from './FormField';
import { RadioGroup, type ChoiceOption } from './SelectionControls';

// ---------------------------------------------------------------- Search

export type SearchFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  /** Explicit submit (keyboard "search"); the caller decides when to query. */
  readonly onSubmit?: (text: string) => void;
  readonly placeholder?: string;
  readonly loading?: boolean;
  readonly disabled?: boolean;
  readonly maxLength?: number;
  readonly testID?: string;
};

/**
 * Search input with a visible label, search icon and an accessible clear
 * button. It does not query anything itself and never persists the term.
 */
export function SearchField({ label, value, onChangeText, onSubmit, placeholder, loading, disabled, maxLength, testID }: SearchFieldProps) {
  const { t } = useI18n();
  return (
    <TextField
      label={label}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      loading={loading}
      disabled={disabled}
      maxLength={maxLength}
      testID={testID}
      accessibilityRole="search"
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      onSubmitEditing={() => onSubmit?.(value)}
      leading={<Icon name="search" size="md" />}
      trailing={
        value.length > 0 && !disabled ? (
          <IconButton icon="close" accessibilityLabel={t('form.clearSearch')} onPress={() => onChangeText('')} testID={testID ? `${testID}-clear` : undefined} />
        ) : null
      }
    />
  );
}

// ---------------------------------------------------------------- Select

export type SelectFieldProps<T extends string> = {
  readonly label: string;
  readonly options: readonly ChoiceOption<T>[];
  readonly value: T | null;
  readonly onChange: (value: T) => void;
  readonly placeholder?: string;
  readonly requirement?: FieldRequirement;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly disabled?: boolean;
  /** Options are still loading; the control stays closed. */
  readonly loading?: boolean;
  readonly testID?: string;
};

/**
 * Single-choice select. Shows the chosen label and opens a bottom sheet with
 * a radio list (no native picker dependency, consistent on all platforms).
 * A value that is not among the options is shown as "Unknown value", never
 * silently replaced.
 */
export function SelectField<T extends string>({
  label,
  options,
  value,
  onChange,
  placeholder,
  requirement = 'none',
  helperText,
  errorText,
  disabled = false,
  loading = false,
  testID,
}: SelectFieldProps<T>) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const presentation = useFieldPresentation({ label, requirement, helperText, errorText });
  const surface = useInputSurfaceStyle({ hasError: presentation.hasError, focused: open, disabled });
  const selected = value === null ? undefined : options.find((o) => o.value === value);
  const shown = value === null ? (placeholder ?? t('form.selectPlaceholder')) : (selected?.label ?? t('common.unknownValue'));
  const inactive = disabled || loading;

  return (
    <FormField label={label} requirement={requirement} helperText={helperText} errorText={errorText} disabled={disabled} loading={loading} testID={testID}>
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        disabled={inactive}
        accessibilityRole="button"
        accessibilityLabel={presentation.accessibilityLabel}
        accessibilityValue={{ text: shown }}
        accessibilityHint={presentation.hasError ? presentation.accessibilityHint : t('form.selectHint')}
        accessibilityState={{ disabled: inactive, busy: loading, expanded: open }}
        aria-invalid={presentation.hasError}
        style={[surface, { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.spacing.md, gap: theme.spacing.sm }]}>
        <View style={{ flex: 1, paddingVertical: theme.spacing.sm }}>
          <AppText tone={value === null || inactive ? 'tertiary' : 'primary'}>{shown}</AppText>
        </View>
        <Icon name="chevronDown" size="md" />
      </Pressable>
      <ModalSheet visible={open} title={label} onClose={() => setOpen(false)} testID={testID ? `${testID}-sheet` : undefined}>
        <RadioGroup
          label={label}
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next);
            setOpen(false);
          }}
          testID={testID ? `${testID}-options` : undefined}
        />
      </ModalSheet>
    </FormField>
  );
}
