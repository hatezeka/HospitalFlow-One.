import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { darkColors, lightColors } from '@/design-system/tokens/semantic-colors';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import { flatStyle, renderWithProviders } from '@/test-utils/render';

import { DesignSystemShowcase } from './DesignSystemShowcase';

const canvas = () => flatStyle(screen.getByTestId('design-system-showcase').props.style).backgroundColor;
const badgeLabel = (testID: string) => screen.getByTestId(testID).props.accessibilityLabel as string;
const featureState = (id: string) => within(screen.getByTestId(`feature-${id}`)).getByLabelText(/^Status:/).props.accessibilityLabel;

describe('DesignSystemShowcase (synthetic, development only)', () => {
  it('renders real components and labels all data as synthetic', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={10} />, { locale: 'en' });
    expect(screen.getByTestId('synthetic-banner').props.accessibilityLabel).toMatch(/Development only.*synthetic/);
    expect(screen.getAllByRole('button', { name: 'Create request' })).toHaveLength(2); // main + empty-state action
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading requests…' })).toBeTruthy();
    expect(screen.getAllByRole('header').length).toBeGreaterThan(8);
    await screen.findByTestId('feature-nurse');
  });

  it('switches between light and dark themes and persists the choice', async () => {
    const backend = createMemoryBackend();
    await renderWithProviders(<DesignSystemShowcase latencyMs={10} />, { theme: 'light', store: createPreferenceStore(backend) });
    expect(canvas()).toBe(lightColors.background.canvas);
    await fireEvent.press(screen.getByTestId('theme-choice-dark'));
    expect(canvas()).toBe(darkColors.background.canvas);
    expect(screen.getByTestId('theme-choice-dark').props.accessibilityState).toMatchObject({ checked: true });
    expect(backend.snapshot()['hf1.pref.theme']).toBe('dark');
    await screen.findByTestId('feature-nurse');
  });

  it('switches between Albanian and English, including locale formatting', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={10} />, { locale: 'sq' });
    expect(screen.getByRole('header', { name: 'Ngjyrat semantike' })).toBeTruthy();
    expect(screen.getByTestId('formatted-number')).toHaveTextContent(/12\s?345,67/u);
    await fireEvent.press(screen.getByTestId('locale-choice-en'));
    expect(screen.getByRole('header', { name: 'Semantic colours' })).toBeTruthy();
    expect(screen.getByTestId('formatted-number')).toHaveTextContent('Number: 12,345.67');
    expect(screen.getByTestId('formatted-date')).toHaveTextContent(/December 2026/);
    await screen.findByTestId('feature-nurse');
  });

  it('validates the text field with an understandable message', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={10} />, { locale: 'en' });
    await fireEvent(screen.getByTestId('room-field'), 'blur');
    expect(screen.getByTestId('room-field-error')).toHaveTextContent('Enter the room number.');
    await fireEvent.changeText(screen.getByTestId('room-field'), '2.14');
    expect(screen.queryByTestId('room-field-error')).toBeNull();
    await screen.findByTestId('feature-nurse');
  });

  it('presents modules from synthetic permissions and denies unknown codes', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={10} />, { locale: 'en' });
    await screen.findByTestId('feature-nurse');
    expect(featureState('nurse')).toBe('Status: Would be shown');
    expect(featureState('cleaning')).toBe('Status: Would be shown');
    expect(featureState('doctor')).toBe('Status: Not shown');
    expect(screen.getByTestId('unknown-codes')).toHaveTextContent('1 unknown code was ignored (denied by default).');

    await fireEvent.press(screen.getByTestId('profile-choice-hospitalAdmin'));
    await screen.findByText(/Demo Administrator/);
    for (const id of ['nurse', 'doctor', 'patient', 'pharmacy', 'cleaning']) {
      expect(featureState(id)).toBe('Status: Not shown');
    }
  });

  it('shows pending states before confirmation and never shows queued work as done', async () => {
    jest.useFakeTimers();
    try {
      await renderWithProviders(<DesignSystemShowcase latencyMs={1000} />, { locale: 'en' });
      await act(async () => jest.runOnlyPendingTimers());
      expect(badgeLabel('operation-status')).toBe('Status: Ready');

      await fireEvent.press(screen.getByTestId('operation-start'));
      expect(badgeLabel('operation-status')).toBe('Status: Sending…');
      expect(screen.getByTestId('operation-start').props.accessibilityState).toMatchObject({ busy: true });
      await act(async () => jest.advanceTimersByTime(500));
      expect(badgeLabel('operation-status')).toBe('Status: Awaiting confirmation');
      await act(async () => jest.advanceTimersByTime(500));
      expect(badgeLabel('operation-status')).toBe('Status: Confirmed');

      await fireEvent.press(screen.getByTestId('operation-reset'));
      await act(async () => jest.advanceTimersByTime(700));
      await fireEvent.press(screen.getByTestId('operation-offline'));
      expect(badgeLabel('operation-status')).toBe('Status: Queued – not sent yet');
    } finally {
      jest.useRealTimers();
    }
  });

  it('counts only accepted presses of the async demo button', async () => {
    jest.useFakeTimers();
    try {
      await renderWithProviders(<DesignSystemShowcase latencyMs={1000} />, { locale: 'en' });
      await fireEvent.press(screen.getByTestId('async-button'));
      await fireEvent.press(screen.getByTestId('async-button'));
      await fireEvent.press(screen.getByTestId('async-button'));
      await act(async () => jest.advanceTimersByTime(1000));
      expect(screen.getByTestId('press-count')).toHaveTextContent('1 press accepted');
    } finally {
      jest.useRealTimers();
    }
  });
});
