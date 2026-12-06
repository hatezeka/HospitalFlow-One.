import { Pressable, Text, View } from 'react-native';

import { useAppTheme } from '@/design-system/theme/ThemeProvider';

/**
 * Minimal single-choice control used by the showcase's preference toggles.
 * A full segmented control belongs to the P16.02 component package.
 */
export function ChoiceGroup<T extends string>({ label, options, value, onChange, testID }: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID} style={{ gap: theme.spacing.xs }}>
      <Text style={[theme.typography.label, { color: theme.colors.text.primary }]}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              testID={testID ? `${testID}-${option.value}` : undefined}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: selected, selected }}
              onPress={() => onChange(option.value)}
              style={{
                minHeight: theme.touchTarget.minimum,
                paddingHorizontal: theme.spacing.lg,
                justifyContent: 'center',
                borderRadius: theme.radius.pill,
                borderWidth: selected ? 2 : 1,
                borderColor: selected ? theme.colors.brand.primary : theme.colors.border.strong,
                backgroundColor: selected ? theme.colors.action.secondaryBg : theme.colors.background.surface,
              }}>
              <Text
                style={[
                  theme.typography.label,
                  { color: selected ? theme.colors.action.secondaryFg : theme.colors.text.primary },
                ]}>
                {selected ? '✓ ' : ''}
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
