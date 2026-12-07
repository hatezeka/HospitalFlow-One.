/**
 * Doctor calendar administration (P16.06 MOB-OPS-07; P16.06.01 MOB-OPS-04).
 *
 * The database owns the scheduling rules (P02.07 / P09): weekly rules and
 * exceptions are CREATED and RETIRED, never edited, and every command carries
 * the calendar's current `calendarRevision` (a decimal bigint as text). A
 * stale revision is refused by PostgreSQL; the screen then asks for a refresh
 * and keeps the draft. No client-side scheduling engine exists here.
 *
 * Time values are kept apart:
 *   weekly rules   ISO weekday + minutes after LOCAL midnight + LocalDate range
 *   exceptions     instants, entered as hospital-local date + wall time and
 *                  sent WITH the hospital offset; a nonexistent local time is
 *                  an error, a repeated one requires choosing the offset.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { DateField, TimeField } from '@/design-system/components/forms/ParsedFields';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { compareLocal, formatLocalDate, type LocalDate, type LocalTime } from '@/design-system/components/forms/date-time-values';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { EMPTY_MOMENT, localTimeToMinutes, minutesToLocalTime, offsetLabel, resolveMoment, type MomentDraft } from '../../ops/hospital-time';
import { canManageOwnCalendar, canOp } from '../../ops/ops-access';
import {
  Caption,
  HospitalZoneGate,
  HospitalZoneNote,
  OpsActionRunner,
  OpsScreen,
  SectionHeader,
  useHospitalTimeText,
  useOpsReady,
  usePageFailureText,
  ZoneMismatchNotice,
} from '../../ops/OpsShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { sameAppointmentAction, useAppointmentApi, type AppointmentAction, type AppointmentActionResult } from '../appointment-api';
import { EXCEPTION_KINDS, type AppointmentCalendar, type AppointmentException, type AppointmentSchedule, type ExceptionKind } from '../appointment-contracts';
import type { AppointmentNav } from './AppointmentShared';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const weekdayKey = (d: number) => `ops.weekday.${d}` as TranslationKey;

export function AppointmentCalendarsScreen({ nav }: { readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={canManageOwnCalendar(permissions)} title={t('ops.appointment.calendars.title')} subtitle={t('ops.appointment.calendars.scope')} testID="screen-appointment-calendars">
      <CalendarList onOpen={(c) => nav.calendar(c.providerId, c.departmentId)} />
    </OpsScreen>
  );
}

function CalendarList({ onOpen }: { readonly onOpen: (c: AppointmentCalendar) => void }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const failureText = usePageFailureText();
  const view = useAllPages<AppointmentCalendar>({ fetchPage: api.calendarsPage, getKey: (c) => `${c.providerId}|${c.departmentId}`, queryKey: 'own-calendars' });
  if (view.status === 'loading' || view.status === 'idle') return <LoadingState testID="appointment-calendars-loading" />;
  if (view.status === 'error') {
    const f = failureText(view.error);
    return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.retry} testID="appointment-calendars-error" />;
  }
  return (
    <View style={{ gap: 8 }} testID="appointment-calendars">
      {view.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      {view.items.length === 0 ? <InlineMessage tone="info" message={t('ops.appointment.calendars.none')} testID="appointment-calendars-none" /> : null}
      {view.items.map((c) => (
        <ListRow
          key={`${c.providerId}|${c.departmentId}`}
          title={c.departmentName}
          subtitle={t('ops.appointment.calendar.row', { zone: c.timeZone, revision: c.calendarRevision })}
          icon="calendar"
          onPress={() => onOpen(c)}
          testID={`appointment-calendar-${c.departmentId}`}
        />
      ))}
    </View>
  );
}

export function AppointmentCalendarScreen({ nav, providerId, departmentId }: { readonly nav: AppointmentNav; readonly providerId: string | undefined; readonly departmentId: string | undefined }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const valid = isBackendUuid(providerId) && isBackendUuid(departmentId) && canOp(permissions, 'getAppointmentCalendar');
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={valid} title={t('ops.appointment.calendar.title')} testID="screen-appointment-calendar">
      {valid ? (
        <HospitalZoneGate testID="appointment-calendar">{(zone) => <CalendarDetail zone={zone} providerId={providerId as string} departmentId={departmentId as string} />}</HospitalZoneGate>
      ) : null}
    </OpsScreen>
  );
}

function CalendarDetail({ zone, providerId, departmentId }: { readonly zone: string; readonly providerId: string; readonly departmentId: string }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const { permissions } = useOpsReady();
  const calendar = useApiResource(`calendar|${providerId}|${departmentId}`, () => api.calendar({ providerId, departmentId }));
  const [token, setToken] = useState(0);
  const refresh = () => {
    calendar.reload();
    setToken((x) => x + 1);
  };
  return (
    <ResourceStates view={calendar} testID="appointment-calendar" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ops.appointment.calendar.notFound')} />}>
      {(c) => (
        <View style={{ gap: 16 }}>
          <InfoCard title={c.departmentName} icon="calendar" testID="appointment-calendar-card">
            <DetailList
              items={[
                { label: t('ops.appointment.calendar.zone'), value: c.timeZone },
                { label: t('ops.appointment.calendar.revision'), value: c.calendarRevision },
              ]}
            />
          </InfoCard>
          <HospitalZoneNote zone={zone} />
          <ZoneMismatchNotice recordZone={c.timeZone} hospitalZone={zone} testID="appointment-calendar-zone-mismatch" />
          {c.timeZone === zone ? (
            <>
              {canOp(permissions, 'listAppointmentSchedules') ? <Schedules key={`s|${token}`} calendar={c} onChanged={refresh} /> : null}
              {canOp(permissions, 'listAppointmentExceptions') ? <Exceptions key={`e|${token}`} zone={zone} calendar={c} onChanged={refresh} /> : null}
            </>
          ) : (
            <Caption testID="appointment-calendar-blocked">{t('ops.appointment.calendar.blocked')}</Caption>
          )}
        </View>
      )}
    </ResourceStates>
  );
}

// ---------------------------------------------------------------- weekly schedules

function Schedules({ calendar, onChanged }: { readonly calendar: AppointmentCalendar; readonly onChanged: () => void }) {
  const { t, locale } = useI18n();
  const api = useAppointmentApi();
  const { permissions } = useOpsReady();
  const failureText = usePageFailureText();
  const [selected, setSelected] = useState<AppointmentSchedule | null>(null);
  const list = useCursorPagination<AppointmentSchedule>({
    fetchPage: api.schedulesPage(calendar),
    getKey: (s) => s.scheduleId,
    queryKey: `schedules|${calendar.providerId}|${calendar.departmentId}|${calendar.calendarRevision}`,
    limit: 50,
  });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }} testID="appointment-schedules">
      <SectionHeader title={t('ops.appointment.schedules.title')} description={t('ops.appointment.schedules.description')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(s) => s.scheduleId}
        renderItem={(s) => (
          <ListRow
            title={t('ops.appointment.schedule.row', { day: t(weekdayKey(s.weekday)), start: minutesToLocalTime(s.startMinute), end: minutesToLocalTime(s.endMinute) })}
            subtitle={t('ops.appointment.schedule.valid', { from: formatLocalDate(s.validFrom, locale), until: formatLocalDate(s.validUntil, locale) })}
            status={s.retiredAt ? { label: t('ops.retired'), tone: 'neutral' } : selected?.scheduleId === s.scheduleId ? { label: t('ops.selected'), tone: 'info' } : undefined}
            icon="clock"
            onPress={s.retiredAt ? undefined : () => setSelected(s)}
            testID={`appointment-schedule-${s.scheduleId}`}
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
        onRetry={list.retry}
        emptyTitle={t('ops.appointment.schedules.emptyTitle')}
        emptyBody={t('ops.appointment.schedules.emptyBody')}
        testID="appointment-schedule-list"
      />
      {selected && canOp(permissions, 'retireAppointmentSchedule') ? (
        <OpsActionRunner<AppointmentAction, AppointmentActionResult>
          key={`${selected.scheduleId}|${calendar.calendarRevision}`}
          run={api.run}
          same={sameAppointmentAction}
          choices={[
            {
              action: { kind: 'retireSchedule', providerId: calendar.providerId, departmentId: calendar.departmentId, scheduleId: selected.scheduleId, calendarRevision: calendar.calendarRevision },
              labelKey: 'ops.appointment.schedule.retire',
              primary: false,
              confirm: { titleKey: 'ops.appointment.schedule.retireTitle', messageKey: 'ops.appointment.schedule.retireBody' },
              testID: 'appointment-schedule-retire',
            },
          ]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="appointment-schedule-retire-actions"
        />
      ) : null}
      {canOp(permissions, 'createAppointmentSchedule') ? <ScheduleForm calendar={calendar} onChanged={onChanged} /> : null}
    </View>
  );
}

function ScheduleForm({ calendar, onChanged }: { readonly calendar: AppointmentCalendar; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const [weekday, setWeekday] = useState<string | null>(null);
  const [start, setStart] = useState<LocalTime | null>(null);
  const [end, setEnd] = useState<LocalTime | null>(null);
  const [from, setFrom] = useState<LocalDate | null>(null);
  const [until, setUntil] = useState<LocalDate | null>(null);
  const startMinute = start ? localTimeToMinutes(start) : null;
  // "24:00" cannot be typed in a wall-clock field; 00:00 as the END means end of day (1440).
  const endMinute = end ? (end === '00:00' ? 1440 : localTimeToMinutes(end)) : null;
  const rangeError = startMinute !== null && endMinute !== null && endMinute <= startMinute ? t('ops.appointment.schedule.timeOrder') : undefined;
  const dateError = from && until && compareLocal(until, from) < 0 ? t('ops.appointment.schedule.dateOrder') : undefined;
  const ready = weekday !== null && startMinute !== null && endMinute !== null && from && until && !rangeError && !dateError;
  const action: AppointmentAction | null = ready
    ? {
        kind: 'createSchedule',
        providerId: calendar.providerId,
        departmentId: calendar.departmentId,
        calendarRevision: calendar.calendarRevision,
        weekday: Number(weekday),
        startMinute: startMinute!,
        endMinute: endMinute!,
        validFrom: from!,
        validUntil: until!,
      }
    : null;
  return (
    <View style={{ gap: 12 }} testID="appointment-schedule-form">
      <SectionHeader title={t('ops.appointment.schedule.new')} description={t('ops.appointment.schedule.newDescription')} />
      <RadioGroup<string> label={t('ops.appointment.schedule.weekday')} layout="chips" options={WEEKDAYS.map((d) => ({ value: String(d), label: t(weekdayKey(d)) }))} value={weekday} onChange={setWeekday} requirement="required" testID="appointment-schedule-weekday" />
      <TimeField label={t('ops.appointment.schedule.start')} value={start} onChange={setStart} required testID="appointment-schedule-start" />
      <TimeField label={t('ops.appointment.schedule.end')} value={end} onChange={setEnd} required errorText={rangeError} helperText={t('ops.appointment.schedule.endHint')} testID="appointment-schedule-end" />
      <DateField label={t('ops.appointment.schedule.validFrom')} value={from} onChange={setFrom} required testID="appointment-schedule-from" />
      <DateField label={t('ops.appointment.schedule.validUntil')} value={until} onChange={setUntil} required errorText={dateError} testID="appointment-schedule-until" />
      {action ? (
        <OpsActionRunner<AppointmentAction, AppointmentActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAppointmentAction}
          choices={[{ action, labelKey: 'ops.appointment.schedule.create', primary: true, confirm: null, testID: 'appointment-schedule-create' }]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="appointment-schedule-create-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- exceptions

function Exceptions({ zone, calendar, onChanged }: { readonly zone: string; readonly calendar: AppointmentCalendar; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const time = useHospitalTimeText();
  const { permissions } = useOpsReady();
  const failureText = usePageFailureText();
  const [selected, setSelected] = useState<AppointmentException | null>(null);
  const list = useCursorPagination<AppointmentException>({
    fetchPage: api.exceptionsPage(calendar),
    getKey: (e) => e.exceptionId,
    queryKey: `exceptions|${calendar.providerId}|${calendar.departmentId}|${calendar.calendarRevision}`,
    limit: 50,
  });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }} testID="appointment-exceptions">
      <SectionHeader title={t('ops.appointment.exceptions.title')} description={t('ops.appointment.exceptions.description')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(e) => e.exceptionId}
        renderItem={(e) => (
          <ListRow
            title={t(`ops.appointment.exception.kind.${e.kind}` as TranslationKey)}
            subtitle={t('ops.appointment.exception.range', { start: time(e.startsAt), end: time(e.endsAt) })}
            status={e.retiredAt ? { label: t('ops.retired'), tone: 'neutral' } : selected?.exceptionId === e.exceptionId ? { label: t('ops.selected'), tone: 'info' } : undefined}
            icon="pending"
            onPress={e.retiredAt ? undefined : () => setSelected(e)}
            testID={`appointment-exception-${e.exceptionId}`}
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
        onRetry={list.retry}
        emptyTitle={t('ops.appointment.exceptions.emptyTitle')}
        emptyBody={t('ops.appointment.exceptions.emptyBody')}
        testID="appointment-exception-list"
      />
      {selected && canOp(permissions, 'retireAppointmentException') ? (
        <OpsActionRunner<AppointmentAction, AppointmentActionResult>
          key={`${selected.exceptionId}|${calendar.calendarRevision}`}
          run={api.run}
          same={sameAppointmentAction}
          choices={[
            {
              action: { kind: 'retireException', providerId: calendar.providerId, departmentId: calendar.departmentId, exceptionId: selected.exceptionId, calendarRevision: calendar.calendarRevision },
              labelKey: 'ops.appointment.exception.retire',
              primary: false,
              confirm: { titleKey: 'ops.appointment.exception.retireTitle', messageKey: 'ops.appointment.exception.retireBody' },
              testID: 'appointment-exception-retire',
            },
          ]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="appointment-exception-retire-actions"
        />
      ) : null}
      {canOp(permissions, 'createAppointmentException') ? <ExceptionForm zone={zone} calendar={calendar} onChanged={onChanged} /> : null}
    </View>
  );
}

/** One hospital-local moment entered as date + wall time (controlled); DST gaps and repeats handled explicitly. */
function LocalMomentInput({
  zone,
  label,
  draft,
  onChange,
  testID,
}: {
  readonly zone: string;
  readonly label: string;
  readonly draft: MomentDraft;
  readonly onChange: (draft: MomentDraft) => void;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const { resolution } = resolveMoment(draft, zone);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <DateField label={t('ops.appointment.moment.date', { label })} value={draft.date} onChange={(date) => onChange({ ...draft, date, offset: null })} required testID={`${testID}-date`} />
      <TimeField
        label={t('ops.appointment.moment.time', { label })}
        value={draft.time}
        onChange={(time) => onChange({ ...draft, time, offset: null })}
        required
        errorText={resolution?.kind === 'nonexistent' ? t('ops.time.nonexistent', { zone }) : undefined}
        testID={`${testID}-time`}
      />
      {resolution?.kind === 'repeated' ? (
        <RadioGroup<string>
          label={t('ops.time.repeated', { zone })}
          options={resolution.options.map((o, i) => ({ value: String(o.offsetMinutes), label: t(i === 0 ? 'ops.time.firstOccurrence' : 'ops.time.secondOccurrence', { offset: offsetLabel(o.offsetMinutes) }) }))}
          value={draft.offset}
          onChange={(offset) => onChange({ ...draft, offset })}
          requirement="required"
          testID={`${testID}-offset`}
        />
      ) : null}
    </View>
  );
}

function ExceptionForm({ zone, calendar, onChanged }: { readonly zone: string; readonly calendar: AppointmentCalendar; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const [kind, setKind] = useState<ExceptionKind | null>(null);
  const [startDraft, setStartDraft] = useState<MomentDraft>(EMPTY_MOMENT);
  const [endDraft, setEndDraft] = useState<MomentDraft>(EMPTY_MOMENT);
  const start = resolveMoment(startDraft, zone).value;
  const end = resolveMoment(endDraft, zone).value;
  const order = start && end && Date.parse(end.instant) <= Date.parse(start.instant);
  const action: AppointmentAction | null =
    kind && start && end && !order
      ? { kind: 'createException', providerId: calendar.providerId, departmentId: calendar.departmentId, calendarRevision: calendar.calendarRevision, exceptionKind: kind, startsAt: start.input, endsAt: end.input }
      : null;
  return (
    <View style={{ gap: 12 }} testID="appointment-exception-form">
      <SectionHeader title={t('ops.appointment.exception.new')} description={t('ops.appointment.exception.newDescription')} />
      <RadioGroup<ExceptionKind>
        label={t('ops.appointment.exception.kind')}
        options={EXCEPTION_KINDS.map((k) => ({ value: k, label: t(`ops.appointment.exception.kind.${k}` as TranslationKey) }))}
        value={kind}
        onChange={setKind}
        requirement="required"
        testID="appointment-exception-kind"
      />
      <LocalMomentInput zone={zone} label={t('ops.appointment.exception.start')} draft={startDraft} onChange={setStartDraft} testID="appointment-exception-start" />
      <LocalMomentInput zone={zone} label={t('ops.appointment.exception.end')} draft={endDraft} onChange={setEndDraft} testID="appointment-exception-end" />
      {order ? <InlineMessage tone="warning" message={t('ops.appointment.exception.order')} testID="appointment-exception-order" /> : null}
      {action ? (
        <OpsActionRunner<AppointmentAction, AppointmentActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAppointmentAction}
          choices={[{ action, labelKey: 'ops.appointment.exception.create', primary: true, confirm: null, testID: 'appointment-exception-create' }]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="appointment-exception-create-actions"
        />
      ) : null}
      <SecondaryButton label={t('ops.refresh')} icon="refresh" onPress={onChanged} testID="appointment-calendar-refresh" />
    </View>
  );
}
