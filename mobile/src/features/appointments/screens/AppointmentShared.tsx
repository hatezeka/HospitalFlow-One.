/**
 * Shared Appointment building blocks (P16.06 / P16.06.01): selectors over
 * COMPLETE bounded cursor traversal (no first-page truncation), the
 * hospital-local slot picker and the booking list. Each block takes its
 * data hooks only after the parent screen passed its access check.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, FilterChips, ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { DateField } from '@/design-system/components/forms/ParsedFields';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { formatLocalDate, type LocalDate } from '@/design-system/components/forms/date-time-values';
import { ErrorState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { useAllPages } from '@/services/pagination/use-all-pages';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { addLocalDays, hospitalDayWindow, hospitalToday } from '../../ops/hospital-time';
import type { AppointmentPerspective } from '../../ops/ops-access';
import { useHospitalTimeText, useMinuteClock, usePageFailureText } from '../../ops/OpsShared';
import { shortRef } from '../../patient/patient-presentation';
import { bookingFilterKey, useAppointmentApi, type BookingFilter } from '../appointment-api';
import type { AppointmentBooking, AppointmentDepartment, AppointmentDoctor, AppointmentType, AvailabilitySlot, BookingStatus, BookingWindow } from '../appointment-contracts';
import { bookingStatus } from '../appointment-presentation';

/** Navigation targets of the Appointment workspace (provided by the routes). */
export type AppointmentNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly book: () => void;
  readonly mine: () => void;
  readonly reception: () => void;
  readonly receptionBook: (departmentId: string) => void;
  readonly doctorVisits: () => void;
  readonly calendars: () => void;
  readonly calendar: (providerId: string, departmentId: string) => void;
  readonly detail: (appointmentId: string, perspective: AppointmentPerspective, departmentId: string | null) => void;
};

/** Selector failure / truncation presentation shared by every selector. */
function SelectorState({ view, testID }: { readonly view: { status: string; truncated?: boolean; error?: unknown; retry: () => void }; readonly testID: string }) {
  const { t } = useI18n();
  const failureText = usePageFailureText();
  if (view.status === 'error') {
    const f = failureText(view.error);
    return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.retry} testID={`${testID}-error`} />;
  }
  if (view.status === 'ready' && view.truncated) return <InlineMessage tone="warning" message={t('ops.list.truncated')} testID={`${testID}-truncated`} />;
  return null;
}

export function DepartmentSelect({ value, onChange, label, testID }: { readonly value: string | null; readonly onChange: (d: AppointmentDepartment) => void; readonly label: string; readonly testID: string }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const view = useAllPages<AppointmentDepartment>({ fetchPage: api.departmentsPage, getKey: (d) => d.departmentId, queryKey: 'appointment-departments' });
  const items = view.status === 'ready' ? view.items : [];
  return (
    <View style={{ gap: 8 }}>
      <SelectField
        label={label}
        requirement="required"
        options={items.map((d) => ({ value: d.departmentId, label: d.name, description: d.code }))}
        value={value}
        onChange={(id) => onChange(items.find((d) => d.departmentId === id)!)}
        loading={view.status === 'loading'}
        helperText={view.status === 'ready' && items.length === 0 ? t('ops.appointment.departments.none') : undefined}
        testID={testID}
      />
      <SelectorState view={view} testID={testID} />
    </View>
  );
}

export function TypeSelect({ departmentId, value, onChange, testID }: { readonly departmentId: string; readonly value: string | null; readonly onChange: (type: AppointmentType) => void; readonly testID: string }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const view = useAllPages<AppointmentType>({ fetchPage: api.typesPage(departmentId), getKey: (x) => x.appointmentTypeId, queryKey: `appointment-types|${departmentId}` });
  const items = view.status === 'ready' ? view.items : [];
  return (
    <View style={{ gap: 8 }}>
      <SelectField
        label={t('ops.appointment.type.label')}
        requirement="required"
        options={items.map((x) => ({
          value: x.appointmentTypeId,
          label: x.label,
          description: t(x.requiresConfirmation ? 'ops.appointment.type.descriptionConfirm' : 'ops.appointment.type.description', { minutes: x.durationMinutes }),
        }))}
        value={value}
        onChange={(id) => onChange(items.find((x) => x.appointmentTypeId === id)!)}
        loading={view.status === 'loading'}
        helperText={view.status === 'ready' && items.length === 0 ? t('ops.appointment.type.none') : undefined}
        testID={testID}
      />
      <SelectorState view={view} testID={testID} />
    </View>
  );
}

export function DoctorSelect({
  departmentId,
  specialization,
  value,
  onChange,
  testID,
}: {
  readonly departmentId: string;
  readonly specialization: string | null;
  readonly value: string | null;
  readonly onChange: (doctor: AppointmentDoctor) => void;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const view = useAllPages<AppointmentDoctor>({
    fetchPage: api.doctorsPage(departmentId, specialization),
    getKey: (d) => d.providerId,
    queryKey: `appointment-doctors|${departmentId}|${specialization ?? '-'}`,
  });
  const items = view.status === 'ready' ? view.items : [];
  return (
    <View style={{ gap: 8 }}>
      <SelectField
        label={t('ops.appointment.doctor.label')}
        requirement="required"
        options={items.map((d) => ({ value: d.providerId, label: d.professionalName, description: d.specializations.join(', ') || undefined }))}
        value={value}
        onChange={(id) => onChange(items.find((d) => d.providerId === id)!)}
        loading={view.status === 'loading'}
        helperText={view.status === 'ready' && items.length === 0 ? t('ops.appointment.doctor.none') : undefined}
        testID={testID}
      />
      <SelectorState view={view} testID={testID} />
    </View>
  );
}

/**
 * Hospital-local day selection plus the free slots of that day. Slots are a
 * READ projection at search time, never a reservation; a booking may still
 * be refused because someone else took the interval. Slots are kept as the
 * UTC instants the server returned and presented in the hospital zone.
 */
export function SlotPicker({
  zone,
  providerId,
  appointmentTypeId,
  selected,
  onSelect,
  reloadToken,
  testID,
}: {
  readonly zone: string;
  readonly providerId: string;
  readonly appointmentTypeId: string;
  readonly selected: AvailabilitySlot | null;
  readonly onSelect: (slot: AvailabilitySlot) => void;
  /** Changing it reloads the slots (e.g. after a booking conflict). */
  readonly reloadToken: number;
  readonly testID: string;
}) {
  const { t, locale } = useI18n();
  const api = useAppointmentApi();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const now = useMinuteClock();
  const today = hospitalToday(zone, now);
  const [date, setDate] = useState<LocalDate>(today);
  const day = hospitalDayWindow(date, zone);
  const slots = useCursorPagination<AvailabilitySlot>({
    fetchPage: api.availabilityPage({ providerId, appointmentTypeId, from: day.from, until: day.until }),
    getKey: (s) => `${s.startsAt}|${s.endsAt}`,
    queryKey: `slots|${providerId}|${appointmentTypeId}|${date}|${zone}|${reloadToken}`,
    limit: 50,
  });
  const f = failureText(slots.error);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <DateField label={t('ops.appointment.date.label')} value={date} onChange={(d) => d && setDate(d)} min={today} required testID={`${testID}-date`} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <SecondaryButton label={t('ops.appointment.date.previous')} onPress={() => setDate(addLocalDays(date, -1))} disabled={date <= today} testID={`${testID}-prev`} />
        <SecondaryButton label={t('ops.appointment.date.next')} onPress={() => setDate(addLocalDays(date, 1))} testID={`${testID}-next`} />
      </View>
      <InlineMessage tone="info" message={t('ops.appointment.slots.note', { date: formatLocalDate(date, locale, 'full'), zone })} testID={`${testID}-note`} />
      <CollectionList
        virtualized={false}
        items={slots.items}
        keyExtractor={(s) => `${s.startsAt}|${s.endsAt}`}
        renderItem={(s) => {
          const chosen = selected?.startsAt === s.startsAt && selected?.endsAt === s.endsAt;
          return (
            <ListRow
              title={t('ops.appointment.slot.title', { start: time(s.startsAt), end: time(s.endsAt) })}
              status={chosen ? { label: t('ops.appointment.slot.selected'), tone: 'info' } : undefined}
              icon="clock"
              onPress={() => onSelect(s)}
              accessibilityHint={t('ops.appointment.slot.hint')}
              testID={`${testID}-slot-${s.startsAt}`}
            />
          );
        }}
        isInitialLoading={slots.isInitialLoading}
        error={slots.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={slots.hasMore}
        loadingMore={slots.loadingMore}
        loadMoreError={slots.loadMoreError}
        onLoadMore={slots.loadMore}
        onRetry={slots.retry}
        emptyTitle={t('ops.appointment.slots.emptyTitle')}
        emptyBody={t('ops.appointment.slots.emptyBody')}
        testID={`${testID}-list`}
      />
    </View>
  );
}

const WINDOW_LABEL: Readonly<Record<BookingWindow, TranslationKey>> = { upcoming: 'ops.appointment.window.upcoming', history: 'ops.appointment.window.history' };

/**
 * Bookings of one perspective with incremental cursor pagination: the same
 * perspective, department and filters on every page; a filter change starts
 * from the first page and discards late pages of the previous filter.
 */
export function BookingList({
  perspective,
  departmentId,
  onOpen,
  testID,
}: {
  readonly perspective: AppointmentPerspective;
  readonly departmentId: string | null;
  readonly onOpen: (booking: AppointmentBooking) => void;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const [period, setPeriod] = useState<BookingWindow>('upcoming');
  const [status, setStatus] = useState<BookingStatus | null>(null);
  const filter: BookingFilter = { perspective, departmentId, status, window: period };
  const list = useCursorPagination<AppointmentBooking>({ fetchPage: api.bookingsPage(filter), getKey: (b) => b.appointmentId, queryKey: bookingFilterKey(filter), limit: 20 });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }}>
      <FilterChips<BookingWindow>
        label={t('ops.appointment.window.label')}
        options={(['upcoming', 'history'] as const).map((w) => ({ value: w, label: t(WINDOW_LABEL[w]) }))}
        selected={[period]}
        onChange={(next) => setPeriod(next.find((w) => w !== period) ?? period)}
        testID={`${testID}-window`}
      />
      <SelectField<BookingStatus | 'ALL'>
        label={t('ops.appointment.statusFilter')}
        options={[
          { value: 'ALL', label: t('ops.appointment.statusFilter.all') },
          ...(['REQUESTED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'] as const).map((s) => ({ value: s, label: bookingStatus(t, s).label })),
        ]}
        value={status ?? 'ALL'}
        onChange={(v) => setStatus(v === 'ALL' ? null : v)}
        testID={`${testID}-status`}
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(b) => b.appointmentId}
        renderItem={(b) => (
          <ListRow
            title={time(b.startsAt)}
            subtitle={t('ops.appointment.row.subtitle', { minutes: b.durationMinutes, ref: shortRef(b.appointmentId) })}
            status={bookingStatus(t, b.status)}
            icon="calendar"
            onPress={() => onOpen(b)}
            testID={`${testID}-row-${b.appointmentId}`}
          />
        )}
        isInitialLoading={list.isInitialLoading}
        error={list.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        loadMoreError={list.loadMoreError}
        onLoadMore={list.loadMore}
        refreshing={list.refreshing}
        refreshError={list.refreshError}
        onRefresh={list.refresh}
        onRetry={list.retry}
        emptyTitle={t('ops.appointment.list.emptyTitle')}
        emptyBody={t('ops.appointment.list.emptyBody')}
        testID={testID}
      />
    </View>
  );
}
