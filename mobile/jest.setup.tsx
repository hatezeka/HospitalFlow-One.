/* Test environment setup (Jest + jest-expo). */
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);

// expo-symbols renders native glyphs; in tests a plain View stands in (icons are decorative).
jest.mock('expo-symbols', () => {
  const { View } = jest.requireActual('react-native');
  return { SymbolView: (props: Record<string, unknown>) => <View testID={props.testID as string} /> };
});
