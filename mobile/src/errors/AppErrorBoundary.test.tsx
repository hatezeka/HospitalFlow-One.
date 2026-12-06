import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

let shouldThrow = true;
function Fragile() {
  if (shouldThrow) throw new Error('synthetic render failure with SENSITIVE detail');
  return <Text>recovered</Text>;
}

describe('AppErrorBoundary', () => {
  it('contains render errors, hides the message and recovers on retry', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    shouldThrow = true;
    await renderWithProviders(<Fragile />, { locale: 'en' });
    expect(screen.getByTestId('app-error-boundary')).toBeTruthy();
    expect(screen.queryByText(/SENSITIVE/)).toBeNull();
    shouldThrow = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('recovered')).toBeTruthy();
    spy.mockRestore();
  });

  it('renders children normally when nothing fails', async () => {
    function Ok() {
      const [n, setN] = useState(0);
      return (
        <Pressable accessibilityRole="button" onPress={() => setN(n + 1)}>
          <Text>count {n}</Text>
        </Pressable>
      );
    }
    await renderWithProviders(<Ok />);
    await fireEvent.press(screen.getByRole('button'));
    expect(screen.getByText('count 1')).toBeTruthy();
  });
});
