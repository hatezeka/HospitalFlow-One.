import { act, fireEvent, screen } from '@testing-library/react-native';

import { darkColors, lightColors } from '@/design-system/tokens/semantic-colors';
import { flatStyle, renderWithProviders } from '@/test-utils/render';

import { Button, DestructiveButton, PrimaryButton, SecondaryButton } from './Button';
import { IconButton } from './IconButton';

function pressableStyle(label: string) {
  const node = screen.getByRole('button', { name: label });
  return flatStyle(node.props.style);
}

describe('Button', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('exposes an accessible button with its label as the name', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<PrimaryButton label="Create request" onPress={onPress} accessibilityHint="Opens the form" />);
    const button = screen.getByRole('button', { name: 'Create request' });
    expect(button.props.accessibilityHint).toBe('Opens the form');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('meets the 48dp touch target and 56dp in comfortable size', async () => {
    await renderWithProviders(
      <>
        <PrimaryButton label="A" onPress={jest.fn()} />
        <PrimaryButton label="B" onPress={jest.fn()} size="comfortable" />
      </>,
    );
    expect(pressableStyle('A').minHeight).toBe(48);
    expect(pressableStyle('B').minHeight).toBe(56);
  });

  it('does not fire when disabled and reports the disabled state', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<PrimaryButton label="Send" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Send' });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(pressableStyle('Send').backgroundColor).toBe(lightColors.action.disabledBg);
  });

  it('ignores presses and announces busy while externally loading', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<PrimaryButton label="Send" onPress={onPress} loading testID="send" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Send' }).props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(screen.getByTestId('send-busy')).toBeTruthy();
    // The label stays visible while busy.
    expect(screen.getByText('Send')).toBeTruthy();
  });

  it('accepts only one press while an async action is pending, then re-enables', async () => {
    let resolve!: () => void;
    const onPress = jest.fn(() => new Promise<void>((r) => (resolve = r)));
    await renderWithProviders(<PrimaryButton label="Submit" onPress={onPress} testID="submit" />);

    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));
    await act(() => jest.advanceTimersByTime(5000));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Submit' }).props.accessibilityState).toMatchObject({ busy: true });

    await act(async () => resolve());
    expect(screen.getByRole('button', { name: 'Submit' }).props.accessibilityState).toMatchObject({ busy: false });
    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('releases the guard when an async action rejects', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let reject!: (e: Error) => void;
    const onPress = jest.fn(() => new Promise<void>((_r, j) => (reject = j)));
    await renderWithProviders(<PrimaryButton label="Submit" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));
    await act(async () => reject(new Error('synthetic failure')));
    await act(() => jest.advanceTimersByTime(1000));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));
    expect(onPress).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });

  it('throttles rapid repeated presses of a synchronous action', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<PrimaryButton label="Acknowledge" onPress={onPress} />);
    const button = () => screen.getByRole('button', { name: 'Acknowledge' });
    await fireEvent.press(button());
    await fireEvent.press(button());
    await fireEvent.press(button());
    expect(onPress).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTime(700));
    await fireEvent.press(button());
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('styles variants from semantic tokens in light and dark themes', async () => {
    await renderWithProviders(
      <>
        <PrimaryButton label="P" />
        <SecondaryButton label="S" />
        <DestructiveButton label="D" />
      </>,
      { theme: 'dark' },
    );
    expect(pressableStyle('P').backgroundColor).toBe(darkColors.brand.primary);
    expect(pressableStyle('S').backgroundColor).toBe(darkColors.action.secondaryBg);
    expect(pressableStyle('D').backgroundColor).toBe(darkColors.action.destructive);
    expect(flatStyle(screen.getByText('D').props.style).color).toBe(darkColors.action.onDestructive);
  });

  it('wraps long labels instead of truncating them', async () => {
    const long = 'Confirm the cleaning request for the isolation room on the second floor';
    await renderWithProviders(<Button label={long} />);
    const text = screen.getByText(long);
    expect(text.props.numberOfLines).toBeUndefined();
    expect(text.props.allowFontScaling).not.toBe(false);
  });
});

describe('IconButton', () => {
  it('requires and exposes an accessible name with a 48dp target', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<IconButton icon="refresh" accessibilityLabel="Refresh list" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Refresh list' });
    const style = flatStyle(button.props.style);
    expect(style.minWidth).toBeGreaterThanOrEqual(48);
    expect(style.minHeight).toBeGreaterThanOrEqual(48);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<IconButton icon="close" accessibilityLabel="Close" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});
