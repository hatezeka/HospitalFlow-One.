import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import * as RN from 'react-native';

import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { renderWithProviders } from '@/test-utils/render';

import { useAppTheme, useThemePreference } from './ThemeProvider';
import { darkColors, lightColors } from '../tokens/semantic-colors';

function Probe() {
  const theme = useAppTheme();
  const { preference, setPreference } = useThemePreference();
  return (
    <>
      <Text testID="scheme">{theme.scheme}</Text>
      <Text testID="canvas">{theme.colors.background.canvas}</Text>
      <Text testID="preference">{preference}</Text>
      {(['system', 'light', 'dark'] as const).map((p) => (
        <Pressable key={p} accessibilityRole="button" accessibilityLabel={p} onPress={() => setPreference(p)} />
      ))}
    </>
  );
}

describe('AppThemeProvider', () => {
  afterEach(() => jest.restoreAllMocks());

  it('follows the system appearance when preference is "system"', async () => {
    jest.spyOn(RN, 'useColorScheme').mockReturnValue('dark');
    await renderWithProviders(<Probe />, { theme: 'system' });
    expect(screen.getByTestId('scheme')).toHaveTextContent('dark');
    expect(screen.getByTestId('canvas')).toHaveTextContent(darkColors.background.canvas);
  });

  it('an explicit preference overrides the system and is persisted', async () => {
    jest.spyOn(RN, 'useColorScheme').mockReturnValue('dark');
    const backend = createMemoryBackend();
    await renderWithProviders(<Probe />, { theme: 'system', store: createPreferenceStore(backend) });
    await fireEvent.press(screen.getByRole('button', { name: 'light' }));
    expect(screen.getByTestId('scheme')).toHaveTextContent('light');
    expect(screen.getByTestId('canvas')).toHaveTextContent(lightColors.background.canvas);
    expect(backend.snapshot()).toEqual({ 'hf1.pref.theme': 'light' });
  });

  it('restores the stored preference on start', async () => {
    jest.spyOn(RN, 'useColorScheme').mockReturnValue('light');
    const store = createPreferenceStore(createMemoryBackend({ 'hf1.pref.theme': 'dark' }));
    await renderWithProviders(<Probe />, { theme: 'system', store });
    expect(screen.getByTestId('preference')).toHaveTextContent('dark');
    expect(screen.getByTestId('scheme')).toHaveTextContent('dark');
  });

  it('throws a clear error when used outside the provider', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Probe />)).rejects.toThrow(/AppThemeProvider/);
    spy.mockRestore();
  });
});
