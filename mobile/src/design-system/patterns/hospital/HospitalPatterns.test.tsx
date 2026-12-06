import { fireEvent, screen } from '@testing-library/react-native';

import type { LocalDate, LocalTime } from '@/design-system/components/forms/date-time-values';
import { renderWithProviders } from '@/test-utils/render';

import {
  AmbulanceAvailability,
  AppointmentSummary,
  CalendarSlot,
  CareTeamList,
  EncounterSummary,
  PriorityIndicator,
  RoomBedSummary,
  ServiceRequestProgress,
  VerificationStateView,
  WorkflowTaskStatusBadge,
} from './HospitalPatterns';

describe('hospital presentation patterns', () => {
  it('present published task statuses and flag unknown values instead of guessing', async () => {
    await renderWithProviders(
      <>
        <WorkflowTaskStatusBadge status="PENDING_VERIFICATION" testID="known" />
        <WorkflowTaskStatusBadge status="READY_FOR_PATIENT" testID="unknown" />
      </>,
    );
    expect(screen.getByTestId('known').props.accessibilityLabel).not.toMatch(/Unknown/);
    expect(screen.getByTestId('unknown').props.accessibilityLabel).toBe('Status: Unknown value');
  });

  it('maps workflow priority to operational urgency without the immediate level', async () => {
    await renderWithProviders(
      <>
        <PriorityIndicator priority="URGENT" testID="urgent" />
        <PriorityIndicator priority="STAT" testID="bogus" />
      </>,
    );
    expect(screen.getByTestId('urgent').props.accessibilityLabel).not.toMatch(/Unknown/);
    expect(screen.queryByTestId('icon-immediate')).toBeNull();
    expect(screen.getByTestId('bogus').props.accessibilityLabel).toBe('Status: Unknown value');
  });

  it('shows the verified mark only for the published APPROVED value', async () => {
    const { unmount } = await renderWithProviders(<VerificationStateView status="APPROVED" verifierName="Synthetic Verifier" />);
    expect(screen.getByTestId('icon-verified')).toBeTruthy();
    expect(screen.getByText('Verifier: Synthetic Verifier')).toBeTruthy();
    await unmount();
    for (const status of ['PENDING', 'REJECTED', 'VOIDED', 'COMPLETED']) {
      const r = await renderWithProviders(<VerificationStateView status={status} />);
      expect(screen.queryByTestId('icon-verified')).toBeNull();
      await r.unmount();
    }
  });

  it('shows request progress from server counts without deriving the status', async () => {
    await renderWithProviders(<ServiceRequestProgress title="Bed cleaning" status="OPEN" priority="HIGH" completedTasks={4} totalTasks={4} testID="req" />);
    expect(screen.getByTestId('req-progress').props.accessibilityValue).toMatchObject({ now: 4, max: 4 });
    expect(screen.queryByText('Completed')).toBeNull();
  });

  it('renders care team, encounter, room and appointment with caller data only', async () => {
    await renderWithProviders(
      <>
        <CareTeamList members={[{ id: 'm1', name: 'Dr. Synthetic', duty: 'PHYSICIAN' }, { id: 'm2', name: 'X', duty: 'SURGEON' }]} testID="team" />
        <EncounterSummary patientLabel="Synthetic patient 001" type="INPATIENT" status="ACTIVE" testID="enc" />
        <RoomBedSummary wardLabel="Ward B" roomLabel="2.14" bedLabel="A" occupancy={{ label: 'Available', tone: 'success' }} testID="bed" />
        <AppointmentSummary serviceLabel="Follow-up" date={'2026-12-07' as LocalDate} start={'09:00' as LocalTime} end={'09:30' as LocalTime} testID="appt" />
      </>,
    );
    expect(screen.getAllByText('Unknown value').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('bed').props.accessibilityLabel).toMatch(/Room 2\.14.*Bed A.*Available/);
    expect(screen.getByText('Synthetic patient 001')).toBeTruthy();
  });

  it('a calendar slot selects without booking and unavailable slots are disabled', async () => {
    const onSelect = jest.fn();
    await renderWithProviders(
      <>
        <CalendarSlot start={'09:00' as LocalTime} end={'09:30' as LocalTime} state="available" onSelect={onSelect} testID="free" />
        <CalendarSlot start={'10:00' as LocalTime} end={'10:30' as LocalTime} state="unavailable" onSelect={onSelect} testID="busy" />
      </>,
    );
    expect(screen.getByTestId('free').props.accessibilityLabel).toMatch(/Available$/);
    await fireEvent.press(screen.getByTestId('busy'));
    expect(onSelect).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('free'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('busy').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('ambulance availability states counts and each unit status in text', async () => {
    await renderWithProviders(
      <AmbulanceAvailability available={1} total={2} units={[{ id: 'u1', callSign: 'SYN-1', status: { label: 'Available', tone: 'success' } }, { id: 'u2', callSign: 'SYN-2', status: { label: 'On mission', tone: 'warning' } }]} />,
    );
    expect(screen.getByText('1 of 2 units available')).toBeTruthy();
    expect(screen.getByLabelText('SYN-2, Status: On mission')).toBeTruthy();
  });
});
