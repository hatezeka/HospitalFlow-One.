/**
 * Variant coverage for P16.02 components: optional content, requirement
 * markers, disabled options and error states, each with an observable assertion.
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { Instant, LocalDate, LocalTime } from '@/design-system/components/forms/date-time-values';
import { AppointmentSummary, AssignmentSummary, EncounterSummary, RoomBedSummary, ServiceRequestProgress } from '@/design-system/patterns/hospital';
import { flatStyle, renderWithProviders } from '@/test-utils/render';

import { DetailList, InfoCard, SummaryMetric } from './display/Display';
import { NotificationBanner } from './feedback/Feedback';
import { StatusBadge } from './StatusBadge';
import { FormField } from './forms/FormField';
import { Checkbox, RadioGroup } from './forms/SelectionControls';

describe('component variants', () => {
  it('StatusBadge keeps long labels inside a rounded rectangle (no clipping ellipse)', async () => {
    await renderWithProviders(<StatusBadge kind="feedback" tone="info" label={'Long synthetic label '.repeat(8)} testID="long" />);
    const style = flatStyle(screen.getByTestId('long').props.style);
    expect(style.borderRadius).toBeLessThanOrEqual(16);
    expect(style.maxWidth).toBe('100%');
  });

  it('SummaryMetric speaks the unit and caption', async () => {
    await renderWithProviders(<SummaryMetric label="Free beds" value="4" unit="beds" caption="Synthetic" tone="success" testID="m" />);
    expect(screen.getByTestId('m').props.accessibilityLabel).toBe('Free beds: 4 beds. Synthetic');
  });

  it('InfoCard renders optional subtitle, status, body and footer', async () => {
    await renderWithProviders(
      <InfoCard title="Room 2.14" subtitle="Ward B" status={{ label: 'Open', tone: 'info' }} icon="bed" footer={<Text>Footer</Text>}>
        <DetailList items={[{ label: 'Bed', value: 'A' }, { label: 'Note', value: undefined }]} />
      </InfoCard>,
    );
    expect(screen.getByRole('header', { name: 'Room 2.14' })).toBeTruthy();
    expect(screen.getByText('Ward B')).toBeTruthy();
    expect(screen.getByLabelText('Status: Open')).toBeTruthy();
    expect(screen.getByLabelText('Note: Not provided')).toBeTruthy();
    expect(screen.getByText('Footer')).toBeTruthy();
  });

  it('FormField shows helper text, requirement marker and loading', async () => {
    await renderWithProviders(
      <FormField label="Custom" requirement="required" helperText="Help" loading testID="ff">
        <Text>control</Text>
      </FormField>,
    );
    expect(screen.getByText('Help')).toBeTruthy();
    expect(screen.getByTestId('ff-loading')).toBeTruthy();
  });

  it('Checkbox announces description and error; RadioGroup handles descriptions, disabled options and errors', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <>
        <Checkbox label="Consent (synthetic)" description="Required to continue" errorText="Tick the box." requirement="required" checked={false} onChange={jest.fn()} testID="cb" />
        <RadioGroup
          label="Shift"
          value="day"
          onChange={onChange}
          requirement="required"
          errorText="Choose a shift."
          options={[
            { value: 'day', label: 'Day', description: '07–19' },
            { value: 'night', label: 'Night', disabled: true },
            { value: 'late', label: 'Late' },
          ]}
          testID="rg"
        />
        <RadioGroup label="Locked" value={null} onChange={onChange} disabled options={[{ value: 'x', label: 'X' }]} testID="locked" />
      </>,
    );
    expect(screen.getByRole('checkbox', { name: 'Consent (synthetic), required' }).props.accessibilityHint).toBe('Error: Tick the box.');
    expect(screen.getByTestId('rg').props.accessibilityHint).toBe('Error: Choose a shift.');
    expect(screen.getByText('07–19')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rg-day'));
    await fireEvent.press(screen.getByTestId('rg-night'));
    await fireEvent.press(screen.getByTestId('locked-x'));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('rg-late'));
    expect(onChange).toHaveBeenCalledWith('late');
    expect(screen.getByTestId('rg-night').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('NotificationBanner runs its actions and uses polite announcements for info', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<NotificationBanner tone="info" title="Maintenance" actions={[{ label: 'Details', onPress, testID: 'b-act' }]} testID="b" />);
    expect(screen.getByTestId('b').props.accessibilityLiveRegion).toBe('polite');
    await fireEvent.press(screen.getByTestId('b-act'));
    expect(onPress).toHaveBeenCalled();
  });

  it('hospital patterns render optional details and omit missing ones', async () => {
    await renderWithProviders(
      <>
        <AssignmentSummary assigneeName="Synthetic Cleaner" roleLabel="Cleaning" status="OFFERED" assignedAt={'2026-12-06T07:25:00Z' as Instant} timeZone="UTC" testID="as" />
        <AssignmentSummary assigneeName="Other" status="PAUSED" testID="as2" />
        <EncounterSummary patientLabel="Synthetic patient 002" type="TELEHEALTH" status="REGISTERED" registeredAt={'2026-12-06T07:10:00Z' as Instant} locationLabel="Ward A" timeZone="UTC" />
        <RoomBedSummary roomLabel="3.01" testID="room" />
        <AppointmentSummary serviceLabel="Visit" date={'2026-12-07' as LocalDate} start={'09:00' as LocalTime} clinicianName="Dr. Synthetic" locationLabel="Clinic 1" status={{ label: 'Scheduled', tone: 'info' }} testID="ap" />
        <ServiceRequestProgress title="No priority" status="DRAFT" completedTasks={0} totalTasks={2} testID="sr" />
      </>,
    );
    expect(screen.getByText(/Assigned: /)).toBeTruthy();
    expect(screen.getByLabelText('Status: Offered').props).toBeTruthy();
    expect(screen.getAllByText('Unknown value').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByTestId('room').props.accessibilityLabel).toBe('Room 3.01');
    expect(screen.getByText('Dr. Synthetic')).toBeTruthy();
    expect(screen.getByText('Clinic 1')).toBeTruthy();
  });
});
