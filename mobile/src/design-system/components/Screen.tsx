import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { useAppTheme } from '../theme/ThemeProvider';

type Props = {
  readonly children: ReactNode;
  /** Scroll by default so content survives large font scales and small screens. */
  readonly scroll?: boolean;
  readonly edges?: readonly Edge[];
  readonly testID?: string;
};

/** Root container for a screen: safe area, canvas colour, standard padding. */
export function Screen({ children, scroll = true, edges = ['top', 'bottom', 'left', 'right'], testID }: Props) {
  const theme = useAppTheme();
  const padding = { padding: theme.spacing.lg, gap: theme.spacing.lg };
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: theme.colors.background.canvas }} testID={testID}>
      {scroll ? (
        <ScrollView contentContainerStyle={padding} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, padding]}>{children}</View>
      )}
    </SafeAreaView>
  );
}
