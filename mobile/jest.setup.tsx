/* Test environment setup (Jest + jest-expo). */
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);

// expo-symbols renders native glyphs; in tests a plain View stands in (icons are decorative).
jest.mock('expo-symbols', () => {
  const { View } = jest.requireActual('react-native');
  return { SymbolView: (props: Record<string, unknown>) => <View testID={props.testID as string} /> };
});

// Animacionet (Reanimated / Worklets) nuk kane modul nativ ne Jest.
// Mjafton nje View e thjeshte dhe animacione qe nuk bejne asgje.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const animacion = { duration: () => animacion, delay: () => animacion };
  return { __esModule: true, default: { View }, FadeInDown: animacion };
});
