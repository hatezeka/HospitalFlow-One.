import { Pressable, Switch, Text, View } from 'react-native';

import { useI18n } from '@/localization/LocalizationProvider';

import { useAppTheme } from '../../theme/ThemeProvider';
import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { FieldMessage, RequirementIndicator, useFieldPresentation, type FieldRequirement } from './FormField';

export type ChoiceOption<T extends string> = {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
  readonly disabled?: boolean;
};

// ---------------------------------------------------------------- Checkbox

export type CheckboxProps = {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly errorText?: string;
  readonly requirement?: FieldRequirement;
  readonly testID?: string;
};

/** Labelled checkbox; the whole row (≥48 px) is the touch target. */
export function Checkbox({ label, checked, onChange, description, disabled = false, errorText, requirement = 'none', testID }: CheckboxProps) {
  const theme = useAppTheme();
  const presentation = useFieldPresentation({ label, requirement, helperText: description, errorText });
  const color = disabled ? theme.colors.action.disabledFg : presentation.hasError ? theme.colors.feedback.error.fg : theme.colors.brand.primary;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Pressable
        testID={testID}
        onPress={() => onChange(!checked)}
        disabled={disabled}
        accessibilityRole="checkbox"
        accessibilityLabel={presentation.accessibilityLabel}
        accessibilityHint={presentation.accessibilityHint}
        accessibilityState={{ checked, disabled }}
        aria-invalid={presentation.hasError}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: theme.touchTarget.minimum }}>
        <Icon name={checked ? 'checkboxOn' : 'checkboxOff'} size="lg" color={color} />
        <View style={{ flex: 1 }}>
          <AppText variant="body" tone={disabled ? 'disabled' : 'primary'}>
            {label}
            <RequirementIndicator requirement={requirement} />
          </AppText>
          {description ? (
            <AppText variant="caption" tone="secondary">
              {description}
            </AppText>
          ) : null}
        </View>
      </Pressable>
      <FieldMessage errorText={errorText} testID={testID && errorText ? `${testID}-error` : undefined} />
    </View>
  );
}

// ---------------------------------------------------------------- Radio group

export type RadioGroupProps<T extends string> = {
  readonly label: string;
  readonly options: readonly ChoiceOption<T>[];
  /** `null` = nothing selected yet (no option is pre-selected silently). */
  readonly value: T | null;
  readonly onChange: (value: T) => void;
  /** `list`: one option per row with descriptions; `chips`: compact segmented choices. */
  readonly layout?: 'list' | 'chips';
  readonly requirement?: FieldRequirement;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly disabled?: boolean;
  readonly testID?: string;
};

/** Single choice. Each option exposes `radio` role and checked state; options get `${testID}-${value}`. */
export function RadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  layout = 'list',
  requirement = 'none',
  helperText,
  errorText,
  disabled = false,
  testID,
}: RadioGroupProps<T>) {
  const theme = useAppTheme();
  const presentation = useFieldPresentation({ label, requirement, helperText, errorText });
  const chips = layout === 'chips';
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={presentation.accessibilityLabel}
      accessibilityHint={presentation.accessibilityHint}
      style={{ gap: theme.spacing.xs }}>
      <AppText variant="label" tone={disabled ? 'disabled' : 'primary'} importantForAccessibility="no" accessibilityElementsHidden>
        {label}
        <RequirementIndicator requirement={requirement} />
      </AppText>
      <View style={chips ? { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm } : { gap: theme.spacing.xxs }}>
        {options.map((option) => {
          const selected = option.value === value;
          const inactive = disabled || option.disabled === true;
          const fg = inactive ? theme.colors.action.disabledFg : selected && chips ? theme.colors.action.secondaryFg : theme.colors.text.primary;
          return (
            <Pressable
              key={option.value}
              testID={testID ? `${testID}-${option.value}` : undefined}
              onPress={() => {
                if (!selected) onChange(option.value);
              }}
              disabled={inactive}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityHint={option.description}
              accessibilityState={{ checked: selected, selected, disabled: inactive }}
              style={
                chips
                  ? {
                      minHeight: theme.touchTarget.minimum,
                      paddingHorizontal: theme.spacing.lg,
                      justifyContent: 'center',
                      borderRadius: theme.radius.pill,
                      borderWidth: selected ? 2 : 1,
                      borderColor: selected ? theme.colors.brand.primary : theme.colors.border.strong,
                      backgroundColor: selected ? theme.colors.action.secondaryBg : theme.colors.background.surface,
                      maxWidth: '100%',
                    }
                  : { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: theme.touchTarget.minimum }
              }>
              {chips ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
                  {selected ? <Icon name="check" size="sm" color={fg} /> : null}
                  <ChipLabel color={fg} text={option.label} />
                </View>
              ) : (
                <>
                  <Icon name={selected ? 'radioOn' : 'radioOff'} size="lg" color={inactive ? fg : theme.colors.brand.primary} />
                  <View style={{ flex: 1 }}>
                    <AppText variant="body" tone={inactive ? 'disabled' : 'primary'}>
                      {option.label}
                    </AppText>
                    {option.description ? (
                      <AppText variant="caption" tone="secondary">
                        {option.description}
                      </AppText>
                    ) : null}
                  </View>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
      <FieldMessage errorText={errorText} helperText={helperText} testID={testID && errorText ? `${testID}-error` : undefined} />
    </View>
  );
}

function ChipLabel({ color, text }: { color: string; text: string }) {
  const { typography } = useAppTheme();
  // Chip colours are selection-state tokens, so the token type style is applied directly.
  return <Text style={[typography.label, { color, flexShrink: 1 }]}>{text}</Text>;
}

// ---------------------------------------------------------------- Switch

export type SwitchFieldProps = {
  readonly label: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly testID?: string;
};

/**
 * On/off setting that takes effect immediately (preferences, filters).
 * Not for actions that change clinical or operational records: those use a
 * button with confirmation.
 */
export function SwitchField({ label, value, onChange, description, disabled = false, testID }: SwitchFieldProps) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <Pressable
      testID={testID}
      onPress={() => onChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      accessibilityValue={{ text: value ? t('form.on') : t('form.off') }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: theme.touchTarget.minimum }}>
      <View style={{ flex: 1 }}>
        <AppText variant="body" tone={disabled ? 'disabled' : 'primary'}>
          {label}
        </AppText>
        {description ? (
          <AppText variant="caption" tone="secondary">
            {description}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption" tone="secondary" importantForAccessibility="no" accessibilityElementsHidden>
        {value ? t('form.on') : t('form.off')}
      </AppText>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        trackColor={{ true: theme.colors.brand.primary, false: theme.colors.border.strong }}
        thumbColor={theme.colors.background.surface}
        ios_backgroundColor={theme.colors.border.strong}
      />
    </Pressable>
  );
}
