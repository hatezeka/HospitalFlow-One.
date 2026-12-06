import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { darkColors, lightColors } from '@/design-system/tokens/semantic-colors';
import { flatStyle, renderWithProviders } from '@/test-utils/render';

import type { Instant } from '../forms/date-time-values';
import { ActivityItem, Checklist, DetailRow, ExpandableSection, InfoCard, ProfileSummary, ProgressIndicator, SummaryMetric, Timeline } from './Display';

describe('display components', () => {
  it('reads a metric as one sentence and a missing value as "Not provided"', async () => {
    await renderWithProviders(
      <>
        <SummaryMetric label="Open tasks" value="12" caption="Synthetic" testID="metric" />
        <DetailRow label="Ward" value="" testID="row" />
      </>,
    );
    expect(screen.getByTestId('metric').props.accessibilityLabel).toMatch(/Open tasks.*12/);
    expect(screen.getByTestId('row').props.accessibilityLabel).toBe('Ward: Not provided');
  });

  it('shows initials and no contact details in a profile summary', async () => {
    await renderWithProviders(<ProfileSummary name="Arta Synthetic" roleLabel="Nurse" testID="p" />);
    // Initials are decorative: hidden from assistive technology, the name is read instead.
    expect(screen.queryByText('AS')).toBeNull();
    expect(screen.getByText('AS', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Arta Synthetic')).toBeTruthy();
    expect(screen.getByText('Nurse')).toBeTruthy();
  });

  it('clamps progress and exposes min/max/now', async () => {
    await renderWithProviders(
      <>
        <ProgressIndicator label="Tasks" completed={3} total={4} testID="ok" />
        <ProgressIndicator label="Bad" completed={9} total={4} testID="over" />
        <ProgressIndicator label="Empty" completed={0} total={0} testID="zero" />
      </>,
    );
    expect(screen.getByTestId('ok').props.accessibilityValue).toMatchObject({ min: 0, max: 4, now: 3, text: '3 of 4' });
    expect(flatStyle(screen.getByTestId('over-bar').props.style).width).toBe('100%');
    expect(flatStyle(screen.getByTestId('zero-bar').props.style).width).toBe('0%');
  });

  it('states checklist and timeline progress in words, not colour', async () => {
    const entries = [
      { id: 'a', title: 'Requested', at: '2026-12-06T08:00:00Z' as Instant, tone: 'info' as const, state: 'done' as const },
      { id: 'b', title: 'Cleaning', at: '2026-12-06T09:00:00Z' as Instant, tone: 'info' as const, state: 'current' as const },
    ];
    await renderWithProviders(
      <>
        <Checklist items={[{ id: '1', label: 'Bed stripped', done: true }, { id: '2', label: 'Surfaces wiped', done: false }]} />
        <Timeline entries={entries} timeZone="UTC" testID="tl" />
        <ActivityItem actor="Synthetic user" action="updated the request" at={'2026-12-06T08:00:00Z' as Instant} timeZone="UTC" testID="act" />
      </>,
    );
    expect(screen.getByLabelText('Bed stripped, Done')).toBeTruthy();
    expect(screen.getByLabelText('Surfaces wiped, Not done')).toBeTruthy();
    expect(screen.getByTestId('tl-a').props.accessibilityLabel).toMatch(/^Recorded, Requested, /);
    expect(screen.getByTestId('tl-b').props.accessibilityLabel).toMatch(/^In progress, Cleaning, /);
    expect(screen.getByTestId('act').props.accessibilityLabel).toMatch(/^Synthetic user, updated the request, /);
  });

  it('expands and collapses with an exposed expanded state', async () => {
    await renderWithProviders(
      <ExpandableSection title="Details" testID="ex">
        <Text>Hidden body</Text>
      </ExpandableSection>,
    );
    expect(screen.queryByText('Hidden body')).toBeNull();
    expect(screen.getByTestId('ex-toggle').props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(screen.getByTestId('ex-toggle'));
    expect(screen.getByText('Hidden body')).toBeTruthy();
    expect(screen.getByTestId('ex-toggle').props.accessibilityState).toMatchObject({ expanded: true });
  });

  it('uses semantic surface tokens in light and dark themes', async () => {
    const { unmount } = await renderWithProviders(<InfoCard title="Card" testID="c" />, { theme: 'light' });
    const light = flatStyle(screen.getByTestId('c').props.style).backgroundColor;
    await unmount();
    await renderWithProviders(<InfoCard title="Card" testID="c" />, { theme: 'dark' });
    const dark = flatStyle(screen.getByTestId('c').props.style).backgroundColor;
    expect(Object.values(lightColors.background)).toContain(light);
    expect(Object.values(darkColors.background)).toContain(dark);
    expect(light).not.toBe(dark);
  });
});
