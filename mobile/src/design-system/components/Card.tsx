import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useAppTheme } from '../theme/ThemeProvider';
import type { ElevationLevel } from '../tokens/scales';

type Props = {
  readonly children: ReactNode;
  readonly elevation?: ElevationLevel;
  /** When set, the card is announced as one element with this label. */
  readonly accessibilityLabel?: string;
  readonly testID?: string;
};

export function Card({ children, elevation = 'low', accessibilityLabel, testID }: Props) {
  const theme = useAppTheme();
  return (
    <View
      testID={testID}
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          backgroundColor: theme.colors.background.surfaceRaised,
          borderColor: theme.colors.border.subtle,
          borderWidth: 1,
          borderRadius: theme.radius.lg,
          padding: theme.spacing.lg,
          gap: theme.spacing.sm,
        },
        theme.elevation(elevation),
      ]}>
      {children}
    </View>
  );
}
