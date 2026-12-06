import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useAppTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

/** Section title exposed as a heading so screen-reader users can jump between sections. */
export function SectionHeading({ title, description, action }: {
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
}) {
  const theme = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
      <View style={{ flex: 1, minWidth: 160, gap: theme.spacing.xxs }}>
        <AppText variant="heading" accessibilityRole="header">
          {title}
        </AppText>
        {description ? (
          <AppText variant="caption" tone="secondary">
            {description}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  );
}
