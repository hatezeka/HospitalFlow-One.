import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';

import { darkColors, lightColors } from '@/design-system/tokens/semantic-colors';
import { flatStyle, renderWithProviders } from '@/test-utils/render';

import { AppText } from './AppText';
import { Card } from './Card';
import { SectionHeading } from './SectionHeading';
import { EmptyState, ErrorState, LoadingState, OfflineState } from './StateViews';
import { StatusBadge } from './StatusBadge';
import { TextField } from './TextField';

describe('StatusBadge', () => {
  it('carries meaning through text and icon, not colour alone', async () => {
    await renderWithProviders(<StatusBadge kind="feedback" tone="error" label="Failed" testID="badge" />);
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByTestId('icon-error')).toBeTruthy();
    expect(screen.getByTestId('badge').props.accessibilityLabel).toBe('Status: Failed');
  });

  it('uses a different icon shape for every tone and urgency level', async () => {
    await renderWithProviders(
      <>
        <StatusBadge kind="feedback" tone="success" label="a" />
        <StatusBadge kind="feedback" tone="warning" label="b" />
        <StatusBadge kind="feedback" tone="info" label="c" />
        <StatusBadge kind="feedback" tone="neutral" label="d" />
        <StatusBadge kind="urgency" level="routine" />
        <StatusBadge kind="urgency" level="elevated" />
        <StatusBadge kind="urgency" level="urgent" />
        <StatusBadge kind="urgency" level="immediate" />
      </>,
    );
    for (const id of ['success', 'warning', 'info', 'neutral', 'urgencyRoutine', 'urgencyElevated', 'urgencyUrgent', 'urgencyImmediate']) {
      expect(screen.getByTestId(`icon-${id}`)).toBeTruthy();
    }
  });

  it('labels operational urgency (not triage) in Albanian and English', async () => {
    const { unmount } = await renderWithProviders(<StatusBadge kind="urgency" level="urgent" testID="u" />, { locale: 'sq' });
    expect(screen.getByText('Urgjente')).toBeTruthy();
    expect(screen.getByTestId('u').props.accessibilityLabel).toBe('Urgjenca operative: Urgjente');
    await unmount();
    await renderWithProviders(<StatusBadge kind="urgency" level="immediate" testID="u" />, { locale: 'en' });
    expect(screen.getByTestId('u').props.accessibilityLabel).toBe('Operational urgency: Immediate');
  });

  it('keeps status colours consistent with the active theme', async () => {
    const { unmount } = await renderWithProviders(<StatusBadge kind="feedback" tone="success" label="OK" testID="b" />);
    expect(flatStyle(screen.getByTestId('b').props.style).backgroundColor).toBe(lightColors.feedback.success.bg);
    await unmount();
    await renderWithProviders(<StatusBadge kind="feedback" tone="success" label="OK" testID="b" />, { theme: 'dark' });
    expect(flatStyle(screen.getByTestId('b').props.style).backgroundColor).toBe(darkColors.feedback.success.bg);
  });
});

describe('state views', () => {
  it('LoadingState is an announced progress indicator with a visible label', async () => {
    await renderWithProviders(<LoadingState label="Loading requests…" testID="loading" />);
    const node = screen.getByTestId('loading');
    expect(node.props.accessibilityRole).toBe('progressbar');
    expect(node.props.accessibilityLabel).toBe('Loading requests…');
    expect(node.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByText('Loading requests…')).toBeTruthy();
  });

  it('EmptyState shows default translated copy and an optional action', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<EmptyState action={{ label: 'Create request', onPress }} />, { locale: 'sq' });
    expect(screen.getByRole('header', { name: 'Nuk ka ende të dhëna' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Create request' }));
    expect(onPress).toHaveBeenCalled();
  });

  it('ErrorState is an alert with retry and a support reference, never raw errors', async () => {
    const onRetry = jest.fn();
    await renderWithProviders(<ErrorState onRetry={onRetry} requestId="5e000000-0000-4000-8000-00000000e001" testID="err" />);
    expect(screen.getByTestId('err').props.accessibilityRole).toBe('alert');
    expect(screen.getByText('Request reference: 5e000000-0000-4000-8000-00000000e001')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('ErrorState without retry renders no button', async () => {
    await renderWithProviders(<ErrorState />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('The action was not completed')).toBeTruthy();
  });

  it('OfflineState states that unsent actions are not completed', async () => {
    await renderWithProviders(<OfflineState />, { locale: 'en' });
    expect(screen.getByText(/not considered completed/)).toBeTruthy();
  });
});

describe('TextField', () => {
  function Harness({ required = false, disabled = false }: { required?: boolean; disabled?: boolean }) {
    const [value, setValue] = useState('');
    const [touched, setTouched] = useState(false);
    return (
      <TextField
        label="Room number"
        helperText="Example: 2.14"
        value={value}
        onChangeText={setValue}
        onBlur={() => setTouched(true)}
        errorText={touched && !value ? 'Enter the room number.' : undefined}
        required={required}
        disabled={disabled}
        testID="room"
      />
    );
  }

  it('uses the visible label as accessible name and marks required fields', async () => {
    await renderWithProviders(<Harness required />);
    const input = screen.getByTestId('room');
    expect(input.props.accessibilityLabel).toBe('Room number, required');
    expect(input.props.accessibilityHint).toBe('Example: 2.14');
    expect(flatStyle(input.props.style).minHeight).toBeGreaterThanOrEqual(48);
  });

  it('accepts input and shows an understandable error after blur', async () => {
    await renderWithProviders(<Harness required />);
    const input = screen.getByTestId('room');
    await fireEvent(input, 'blur');
    expect(screen.getByText('Enter the room number.')).toBeTruthy();
    expect(screen.getByTestId('room').props.accessibilityHint).toBe('Error: Enter the room number.');
    expect(screen.getByTestId('room').props['aria-invalid']).toBe(true);
    await fireEvent.changeText(screen.getByTestId('room'), '2.14');
    expect(screen.queryByText('Enter the room number.')).toBeNull();
    expect(screen.getByTestId('room').props.value).toBe('2.14');
  });

  it('is not editable when disabled', async () => {
    await renderWithProviders(<Harness disabled />);
    expect(screen.getByTestId('room').props.editable).toBe(false);
    expect(screen.getByTestId('room').props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('typography and layout primitives', () => {
  it('SectionHeading is exposed as a header', async () => {
    await renderWithProviders(<SectionHeading title="Buttons" description="Primary actions" />);
    expect(screen.getByRole('header', { name: 'Buttons' })).toBeTruthy();
  });

  it('AppText applies token typography and tone colours', async () => {
    await renderWithProviders(<AppText variant="title" tone="secondary">Heading</AppText>, { theme: 'dark' });
    const style = flatStyle(screen.getByText('Heading').props.style);
    expect(style.fontSize).toBe(22);
    expect(style.color).toBe(darkColors.text.secondary);
  });

  it('Card groups content under one accessible label when given', async () => {
    await renderWithProviders(
      <Card accessibilityLabel="Room 2.14, urgent" testID="card">
        <AppText>Room 2.14</AppText>
      </Card>,
    );
    expect(screen.getByTestId('card').props.accessible).toBe(true);
    expect(screen.getByTestId('card').props.accessibilityLabel).toBe('Room 2.14, urgent');
  });
});
