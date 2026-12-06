import { act, fireEvent, screen } from '@testing-library/react-native';

import { SYNTHETIC_ROOM_REQUESTS } from '@/fixtures/synthetic/component-fixtures';
import { renderWithProviders } from '@/test-utils/render';

import { DesignSystemShowcase } from './DesignSystemShowcase';

const LATENCY = 1000;
const rowIds = () => screen.queryAllByTestId(/^list-row-/).map((n) => n.props.testID as string);
const tick = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

describe('P16.02 showcase sections (synthetic, development only)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('renders every P16.02 section in Albanian and English', async () => {
    const { unmount } = await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'sq' });
    for (const title of ['Kontrollet e formularit', 'Shfaqja e informacionit', 'Listat dhe faqosja', 'Veprimet dhe njoftimet', 'Modelet spitalore', 'Tekst i gjatë dhe ekrane të vogla']) {
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
    }
    await unmount();
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    expect(screen.getByRole('header', { name: 'Hospital patterns' })).toBeTruthy();
    expect(screen.getByTestId('hospital-unknown-status').props.accessibilityLabel).toBe('Status: Unknown value');
  });

  it('pages the synthetic list with an opaque cursor and no duplicate rows', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    expect(screen.getByTestId('rooms-loading')).toBeTruthy();
    await tick(LATENCY);
    expect(rowIds()).toHaveLength(6);
    await fireEvent.press(screen.getByTestId('rooms-more'));
    await fireEvent.press(screen.getByTestId('rooms-more'));
    await tick(LATENCY);
    const ids = rowIds();
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
    expect(ids[0]).toBe(`list-row-${SYNTHETIC_ROOM_REQUESTS[0].id}`);
  });

  it('restarts from the first page when a filter changes and shows explicit failure with retry', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    await tick(LATENCY);
    await fireEvent.press(screen.getByTestId('list-filter-CANCELLED'));
    expect(screen.getByTestId('rooms-loading')).toBeTruthy();
    await tick(LATENCY);
    expect(rowIds().length).toBeGreaterThan(0);
    for (const id of rowIds()) {
      const record = SYNTHETIC_ROOM_REQUESTS.find((r) => `list-row-${r.id}` === id);
      expect(record?.status).toBe('CANCELLED');
    }
    await fireEvent.press(screen.getByTestId('list-fail'));
    await tick(LATENCY);
    expect(screen.getByTestId('rooms-error')).toBeTruthy();
    // No automatic retry.
    await tick(LATENCY * 5);
    expect(screen.getByTestId('rooms-error')).toBeTruthy();
  });

  it('closes the confirmation and shows success only after the synthetic server confirms', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    await fireEvent.press(screen.getByTestId('fb-open'));
    await fireEvent.press(screen.getByTestId('fb-dialog-confirm'));
    expect(screen.queryByTestId('toast')).toBeNull();
    await tick(LATENCY / 2);
    expect(screen.getByTestId('fb-dialog')).toBeTruthy();
    expect(screen.getByTestId('fb-dialog-status-badge').props.accessibilityLabel).toBe('Status: Awaiting confirmation');
    expect(screen.queryByTestId('toast')).toBeNull();
    await tick(LATENCY / 2);
    expect(screen.queryByTestId('fb-dialog')).toBeNull();
    expect(screen.getByTestId('toast')).toHaveTextContent('Request cancelled (confirmed by the synthetic server).');
  });

  it('after an unknown outcome offers only a state check, never a blind repeat', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    await fireEvent.press(screen.getByTestId('fb-outcome-outcomeUnknown'));
    await fireEvent.press(screen.getByTestId('fb-open'));
    await fireEvent.press(screen.getByTestId('fb-dialog-confirm'));
    await tick(LATENCY / 2);
    expect(screen.queryByTestId('fb-dialog-confirm')).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
    await fireEvent.press(screen.getByTestId('fb-dialog-status-verify'));
    expect(screen.getByTestId('fb-reread')).toBeTruthy();
  });

  it('destructive confirmation needs acknowledgement and a failure offers no unsafe retry', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    await fireEvent.press(screen.getByTestId('fb-destructive-open'));
    expect(screen.getByTestId('fb-destructive-confirm').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('fb-destructive-ack'));
    await fireEvent.press(screen.getByTestId('fb-destructive-confirm'));
    await tick(LATENCY);
    expect(screen.getByTestId('fb-destructive-status-badge').props.accessibilityLabel).toBe('Status: Failed');
    expect(screen.queryByTestId('fb-destructive-confirm')).toBeNull();
  });

  it('selecting a calendar slot only marks it selected', async () => {
    await renderWithProviders(<DesignSystemShowcase latencyMs={LATENCY} />, { locale: 'en' });
    await fireEvent.press(screen.getByTestId('hospital-slot-2'));
    expect(screen.getByTestId('hospital-slot-2').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('hospital-slot-1').props.accessibilityState).toMatchObject({ disabled: true });
  });
});
