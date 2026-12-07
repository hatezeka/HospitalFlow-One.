/**
 * Appointment workspace screens (P16.06 MOB-OPS-03..10, P16.06.01 MOB-OPS-04).
 *
 * One workspace, three perspectives, each checked separately (`ops-access`):
 *   self      the patient: discovery, booking, own appointments, cancel, reschedule
 *   reception department-scoped desk: assisted booking, queue, confirm, reject,
 *             cancel, reschedule, check-in, no-show
 *   doctor    own visits: start and complete (and own calendar, see
 *             AppointmentCalendarScreens)
 * Availability is a read projection presented in the AUTHORITATIVE hospital
 * zone; a slot is never shown as a reservation. Every command is one
 * idempotent logical action with the expected version; conflicts keep the
 * draft and ask for a refresh; unknown outcomes are never auto-retried.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import type { CommandChoice } from '../../care/CommandRunner';
import {
  appointmentPerspectives,
  canBookAssisted,
  canBookSelf,
  canManageOwnCalendar,
  canOp,
  type AppointmentCommand,
  type AppointmentPerspective,
} from '../../ops/ops-access';
import {
  Caption,
  HospitalZoneGate,
  HospitalZoneNote,
  OpsActionRunner,
  OpsScreen,
  SectionHeader,
  useHospitalTimeText,
  useHospitalZone,
  useMinuteClock,
  useOpsReady,
  usePageFailureText,
  ZoneMismatchNotice,
} from '../../ops/OpsShared';
import { shortRef } from '../../patient/patient-presentation';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { sameAppointmentAction, useAppointmentApi, type AppointmentAction, type AppointmentActionResult } from '../appointment-api';
import {
  CHOOSABLE_REASONS,
  isCatalogCode,
  type AppointmentBooking,
  type AppointmentDoctor,
  type AppointmentType,
  type AvailabilitySlot,
  type BookingEvent,
  type ChoosableReason,
  type ReceptionPatient,
} from '../appointment-contracts';
import { bookingReason, bookingStatus, isProvisional, offeredCommands } from '../appointment-presentation';
import { BookingList, DepartmentSelect, DoctorSelect, SlotPicker, TypeSelect, type AppointmentNav } from './AppointmentShared';

type Choice = CommandChoice<AppointmentAction>;

// ---------------------------------------------------------------- home

export function AppointmentsHomeScreen({ nav }: { readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const perspectives = appointmentPerspectives(permissions);
  const self = canBookSelf(permissions);
  const assisted = canBookAssisted(permissions);
  const calendar = canManageOwnCalendar(permissions);
  const allowed = perspectives.length > 0 || self || assisted || calendar;
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={allowed} title={t('ops.appointment.home.title')} subtitle={t('ops.appointment.home.subtitle')} testID="screen-appointments-home">
      <ZoneSummary />
      <View style={{ gap: 8 }} accessibilityRole="list" testID="appointment-links">
        {self ? <ListRow title={t('ops.appointment.book.title')} subtitle={t('ops.appointment.book.subtitle')} icon="add" onPress={nav.book} testID="appointment-link-book" /> : null}
        {perspectives.includes('self') ? (
          <ListRow title={t('ops.appointment.mine.title')} subtitle={t('ops.appointment.mine.subtitle')} icon="calendar" onPress={nav.mine} testID="appointment-link-mine" />
        ) : null}
        {perspectives.includes('reception') || assisted ? (
          <ListRow title={t('ops.appointment.reception.title')} subtitle={t('ops.appointment.reception.subtitle')} icon="team" onPress={nav.reception} testID="appointment-link-reception" />
        ) : null}
        {perspectives.includes('doctor') ? (
          <ListRow title={t('ops.appointment.doctor.title')} subtitle={t('ops.appointment.doctor.subtitle')} icon="person" onPress={nav.doctorVisits} testID="appointment-link-doctor" />
        ) : null}
        {calendar ? (
          <ListRow title={t('ops.appointment.calendars.title')} subtitle={t('ops.appointment.calendars.subtitle')} icon="clock" onPress={nav.calendars} testID="appointment-link-calendars" />
        ) : null}
      </View>
      <SecondaryButton label={t('nav.home')} onPress={nav.chooser} testID="workspace-home" />
      <Caption>{t('ops.presentationOnly')}</Caption>
    </OpsScreen>
  );
}

/** Hospital name and zone of the current context (INT-01 metadata), or why they are unavailable. */
function ZoneSummary() {
  const { t } = useI18n();
  const zone = useHospitalZone();
  if (zone.status === 'available') return <HospitalZoneNote zone={zone.iana} testID="appointment-zone" />;
  if (zone.status === 'loading') return <InlineMessage tone="info" message={t('ops.zone.loading')} testID="appointment-zone-loading" />;
  return <InlineMessage tone="warning" message={t('ops.zone.unavailable.title')} testID="appointment-zone-unavailable" />;
}

// ---------------------------------------------------------------- booking (self + assisted)

export function AppointmentBookScreen({ nav }: { readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={canBookSelf(permissions)} title={t('ops.appointment.book.title')} subtitle={t('ops.appointment.book.selfSubtitle')} testID="screen-appointment-book">
      <HospitalZoneGate testID="appointment-book">{(zone) => <BookingForm zone={zone} mode="self" initialDepartmentId={null} nav={nav} />}</HospitalZoneGate>
    </OpsScreen>
  );
}

export function AppointmentAssistedBookScreen({ nav, departmentId }: { readonly nav: AppointmentNav; readonly departmentId: string | undefined }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const initial = isBackendUuid(departmentId) ? departmentId : null;
  return (
    <OpsScreen
      nav={nav}
      workspace="appointments"
      allowed={canBookAssisted(permissions)}
      title={t('ops.appointment.assisted.title')}
      subtitle={t('ops.appointment.assisted.subtitle')}
      testID="screen-appointment-assisted">
      <HospitalZoneGate testID="appointment-assisted">{(zone) => <BookingForm zone={zone} mode="assisted" initialDepartmentId={initial} nav={nav} />}</HospitalZoneGate>
    </OpsScreen>
  );
}

function BookingForm({ zone, mode, initialDepartmentId, nav }: { readonly zone: string; readonly mode: 'self' | 'assisted'; readonly initialDepartmentId: string | null; readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const [departmentId, setDepartmentId] = useState<string | null>(initialDepartmentId);
  const [type, setType] = useState<AppointmentType | null>(null);
  const [doctor, setDoctor] = useState<AppointmentDoctor | null>(null);
  const [slot, setSlot] = useState<AvailabilitySlot | null>(null);
  const [patient, setPatient] = useState<ReceptionPatient | null>(null);
  const [reload, setReload] = useState(0);

  const action: AppointmentAction | null =
    slot && doctor && type
      ? mode === 'self'
        ? { kind: 'bookSelf', providerId: doctor.providerId, appointmentTypeId: type.appointmentTypeId, startsAt: slot.startsAt }
        : patient
          ? { kind: 'bookAssisted', providerId: doctor.providerId, appointmentTypeId: type.appointmentTypeId, startsAt: slot.startsAt, patientId: patient.patientId }
          : null
      : null;
  const choice: Choice | null = action
    ? {
        action,
        labelKey: 'ops.appointment.book.submit',
        primary: true,
        confirm: { titleKey: 'ops.appointment.book.confirmTitle', messageKey: type?.requiresConfirmation ? 'ops.appointment.book.confirmHold' : 'ops.appointment.book.confirmDirect' },
        testID: 'appointment-book-submit',
      }
    : null;

  return (
    <View style={{ gap: 16 }} testID={`appointment-booking-${mode}`}>
      <HospitalZoneNote zone={zone} testID="appointment-booking-zone" />
      <DepartmentSelect
        label={t('ops.appointment.department.label')}
        value={departmentId}
        onChange={(d) => {
          setDepartmentId(d.departmentId);
          setType(null);
          setDoctor(null);
          setSlot(null);
          setPatient(null);
        }}
        testID="appointment-department"
      />
      {mode === 'assisted' && departmentId ? <PatientLookup departmentId={departmentId} patient={patient} onFound={setPatient} /> : null}
      {departmentId ? (
        <TypeSelect
          departmentId={departmentId}
          value={type?.appointmentTypeId ?? null}
          onChange={(x) => {
            setType(x);
            setDoctor(null);
            setSlot(null);
          }}
          testID="appointment-type"
        />
      ) : null}
      {departmentId && type ? (
        <DoctorSelect
          departmentId={departmentId}
          specialization={type.specialization}
          value={doctor?.providerId ?? null}
          onChange={(d) => {
            setDoctor(d);
            setSlot(null);
          }}
          testID="appointment-doctor"
        />
      ) : null}
      {doctor && type ? (
        <SlotPicker zone={zone} providerId={doctor.providerId} appointmentTypeId={type.appointmentTypeId} selected={slot} onSelect={setSlot} reloadToken={reload} testID="appointment-slots" />
      ) : null}
      <InlineMessage tone="info" message={t('ops.appointment.slots.notReservation')} testID="appointment-not-reservation" />
      {choice ? (
        <OpsActionRunner<AppointmentAction, AppointmentActionResult>
          key={JSON.stringify(choice.action)}
          run={api.run}
          same={sameAppointmentAction}
          choices={[choice]}
          onConfirmed={(_, r) => nav.detail(r.id, mode === 'self' ? 'self' : 'reception', mode === 'self' ? null : departmentId)}
          onRefresh={() => {
            setSlot(null);
            setReload((x) => x + 1);
          }}
          refreshing={false}
          testID="appointment-book-actions"
        />
      ) : (
        <Caption testID="appointment-book-incomplete">{t(mode === 'self' ? 'ops.appointment.book.incomplete' : 'ops.appointment.assisted.incomplete')}</Caption>
      )}
    </View>
  );
}

/** Exact record-code lookup within the receptionist's department (no name search, no browsing). */
function PatientLookup({ departmentId, patient, onFound }: { readonly departmentId: string; readonly patient: ReceptionPatient | null; readonly onFound: (p: ReceptionPatient | null) => void }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const [code, setCode] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);
  const valid = isCatalogCode(code.trim().toUpperCase());
  const view = useApiResource(submitted ? `lookup|${departmentId}|${submitted}` : null, () => api.lookupPatient(departmentId, submitted!));
  const found = view.status === 'ready' ? view.data : null;
  const foundId = found?.patientId ?? null;
  // Hand the exact match to the form once; a new code clears it first.
  useEffect(() => {
    if (found && foundId !== patient?.patientId) onFound(found);
  }, [found, foundId, patient?.patientId, onFound]);
  return (
    <View style={{ gap: 8 }} testID="appointment-patient-lookup">
      <SectionHeader title={t('ops.appointment.lookup.title')} description={t('ops.appointment.lookup.description')} />
      <TextField
        label={t('ops.appointment.lookup.recordCode')}
        value={code}
        onChangeText={(v) => {
          setCode(v);
          setSubmitted(null);
          if (patient) onFound(null);
        }}
        autoCapitalize="characters"
        maxLength={32}
        required
        errorText={code.trim() !== '' && !valid ? t('ops.appointment.lookup.invalid') : undefined}
        testID="appointment-lookup-code"
      />
      <SecondaryButton label={t('ops.appointment.lookup.search')} icon="search" disabled={!valid} onPress={() => setSubmitted(code.trim().toUpperCase())} testID="appointment-lookup-search" />
      {submitted ? (
        <ResourceStates view={view} testID="appointment-lookup" notFound={<InlineMessage tone="warning" message={t('ops.appointment.lookup.notFound')} testID="appointment-lookup-not-found" />}>
          {(p) => <InlineMessage tone="success" message={t('ops.appointment.lookup.found', { code: p.recordCode })} testID="appointment-lookup-found" />}
        </ResourceStates>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- lists per perspective

export function AppointmentMineScreen({ nav }: { readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={appointmentPerspectives(permissions).includes('self')} title={t('ops.appointment.mine.title')} testID="screen-appointment-mine">
      <BookingList perspective="self" departmentId={null} onOpen={(b) => nav.detail(b.appointmentId, 'self', null)} testID="appointment-mine" />
    </OpsScreen>
  );
}

export function AppointmentDoctorVisitsScreen({ nav }: { readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={appointmentPerspectives(permissions).includes('doctor')} title={t('ops.appointment.doctor.title')} subtitle={t('ops.appointment.doctor.scope')} testID="screen-appointment-doctor">
      <BookingList perspective="doctor" departmentId={null} onOpen={(b) => nav.detail(b.appointmentId, 'doctor', null)} testID="appointment-doctor" />
      <InlineMessage tone="info" message={t('ops.appointment.notEncounter')} />
    </OpsScreen>
  );
}

/**
 * Reception desk: the receptionist picks the department they work in; the
 * backend verifies the current assignment for every request (a label never
 * grants access). Queue and assisted booking are both scoped to it.
 */
export function AppointmentReceptionScreen({ nav }: { readonly nav: AppointmentNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const reception = appointmentPerspectives(permissions).includes('reception');
  const assisted = canBookAssisted(permissions);
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={(reception || assisted) && canOp(permissions, 'listAppointmentDepartments')} title={t('ops.appointment.reception.title')} subtitle={t('ops.appointment.reception.scope')} testID="screen-appointment-reception">
      <DepartmentSelect label={t('ops.appointment.reception.department')} value={departmentId} onChange={(d) => setDepartmentId(d.departmentId)} testID="appointment-reception-department" />
      {departmentId && assisted ? <PrimaryButton label={t('ops.appointment.assisted.title')} icon="add" onPress={() => nav.receptionBook(departmentId)} testID="appointment-reception-book" /> : null}
      {departmentId && reception ? (
        <BookingList key={departmentId} perspective="reception" departmentId={departmentId} onOpen={(b) => nav.detail(b.appointmentId, 'reception', departmentId)} testID="appointment-reception-queue" />
      ) : null}
    </OpsScreen>
  );
}

// ---------------------------------------------------------------- detail, commands, reschedule, history

const COMMAND_LABEL: Readonly<Record<AppointmentCommand, TranslationKey>> = {
  confirm: 'ops.appointment.cmd.confirm',
  reject: 'ops.appointment.cmd.reject',
  cancel: 'ops.appointment.cmd.cancel',
  reschedule: 'ops.appointment.cmd.reschedule',
  checkIn: 'ops.appointment.cmd.checkIn',
  noShow: 'ops.appointment.cmd.noShow',
  start: 'ops.appointment.cmd.start',
  complete: 'ops.appointment.cmd.complete',
};

export function AppointmentDetailScreen({
  nav,
  appointmentId,
  perspective,
  departmentId,
}: {
  readonly nav: AppointmentNav;
  readonly appointmentId: string | undefined;
  readonly perspective: string | undefined;
  readonly departmentId: string | undefined;
}) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const allowedPerspectives = appointmentPerspectives(permissions);
  const p = allowedPerspectives.find((x) => x === perspective) ?? null;
  const dept = isBackendUuid(departmentId) ? departmentId : null;
  // Deep links: a malformed id, an unknown or unauthorized perspective, or a
  // reception view without its department make NO request.
  const valid = isBackendUuid(appointmentId) && p !== null && (p !== 'reception' || dept !== null);
  return (
    <OpsScreen nav={nav} workspace="appointments" allowed={valid} title={t('ops.appointment.detail.title')} testID="screen-appointment-detail">
      {valid ? <AppointmentDetail nav={nav} appointmentId={appointmentId as string} perspective={p as AppointmentPerspective} departmentId={dept} /> : null}
    </OpsScreen>
  );
}

function AppointmentDetail({ nav, appointmentId, perspective, departmentId }: { readonly nav: AppointmentNav; readonly appointmentId: string; readonly perspective: AppointmentPerspective; readonly departmentId: string | null }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const time = useHospitalTimeText();
  const zone = useHospitalZone();
  const { permissions } = useOpsReady();
  const now = useMinuteClock();
  const view = useApiResource(`booking|${appointmentId}|${perspective}|${departmentId ?? '-'}`, () => api.booking(appointmentId, perspective, departmentId));
  const [historyToken, setHistoryToken] = useState(0);
  return (
    <ResourceStates
      view={view}
      testID="appointment-detail"
      notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ops.appointment.notFound')} testID="appointment-detail-not-found" />}>
      {(b) => {
        const commands = offeredCommands(permissions, perspective, b, now);
        const refresh = () => {
          view.reload();
          setHistoryToken((x) => x + 1);
        };
        return (
          <View style={{ gap: 16 }}>
            <InfoCard title={time(b.startsAt)} subtitle={t('ops.appointment.detail.ref', { ref: shortRef(b.appointmentId) })} status={bookingStatus(t, b.status)} icon="calendar" testID="appointment-detail-card">
              <DetailList
                items={[
                  { label: t('ops.appointment.detail.ends'), value: time(b.endsAt) },
                  { label: t('ops.appointment.detail.duration'), value: t('ops.minutes', { minutes: b.durationMinutes }) },
                  { label: t('ops.appointment.detail.department'), value: shortRef(b.departmentId) },
                  { label: t('ops.appointment.detail.doctor'), value: shortRef(b.providerId) },
                  ...(b.holdUntil ? [{ label: t('ops.appointment.detail.holdUntil'), value: time(b.holdUntil) }] : []),
                  ...(b.reason ? [{ label: t('ops.appointment.detail.reason'), value: bookingReason(t, b.reason) }] : []),
                  ...(b.checkedInAt ? [{ label: t('ops.appointment.detail.checkedInAt'), value: time(b.checkedInAt) }] : []),
                  ...(b.startedAt ? [{ label: t('ops.appointment.detail.startedAt'), value: time(b.startedAt) }] : []),
                  ...(b.finishedAt ? [{ label: t('ops.appointment.detail.finishedAt'), value: time(b.finishedAt) }] : []),
                ]}
              />
            </InfoCard>
            {zone.status === 'available' ? <ZoneMismatchNotice recordZone={b.timeZone} hospitalZone={zone.iana} testID="appointment-zone-mismatch" /> : null}
            {isProvisional(b) ? <InlineMessage tone="warning" message={t('ops.appointment.provisional')} testID="appointment-provisional" /> : null}
            {b.rescheduledFromId ? (
              <SecondaryButton label={t('ops.appointment.detail.previous')} onPress={() => nav.detail(b.rescheduledFromId!, perspective, departmentId)} testID="appointment-previous" />
            ) : null}
            {b.status === 'COMPLETED' || b.status === 'IN_PROGRESS' ? <InlineMessage tone="info" message={t('ops.appointment.notEncounter')} /> : null}
            <BookingCommands key={`${b.appointmentId}:${b.version}`} booking={b} commands={commands.filter((c) => c !== 'reschedule')} onConfirmed={refresh} onRefresh={refresh} refreshing={view.status === 'ready' && view.refreshing} />
            {commands.includes('reschedule') ? (
              <HospitalZoneGate testID="appointment-reschedule">
                {(z) => <Reschedule key={`${b.appointmentId}:${b.version}`} zone={z} booking={b} onDone={(id) => nav.detail(id, perspective, departmentId)} onRefresh={refresh} />}
              </HospitalZoneGate>
            ) : null}
            <BookingHistory appointmentId={b.appointmentId} perspective={perspective} departmentId={departmentId} token={historyToken} />
          </View>
        );
      }}
    </ResourceStates>
  );
}

function BookingCommands({
  booking,
  commands,
  onConfirmed,
  onRefresh,
  refreshing,
}: {
  readonly booking: AppointmentBooking;
  readonly commands: readonly AppointmentCommand[];
  readonly onConfirmed: () => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
}) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const [reason, setReason] = useState<ChoosableReason | null>(null);
  if (commands.length === 0) return <Caption testID="appointment-actions-none">{t('ops.actions.none')}</Caption>;
  const base = { appointmentId: booking.appointmentId, version: booking.version };
  const needsReason = commands.includes('cancel') || commands.includes('reject');
  const choices: Choice[] = commands.flatMap((c): Choice[] => {
    const testID = `appointment-cmd-${c}`;
    switch (c) {
      case 'confirm':
      case 'checkIn':
      case 'start':
        return [{ action: { kind: c, ...base }, labelKey: COMMAND_LABEL[c], primary: true, confirm: null, testID }];
      case 'complete':
      case 'noShow':
        return [{ action: { kind: c, ...base }, labelKey: COMMAND_LABEL[c], primary: c === 'complete', confirm: { titleKey: `ops.appointment.cmd.${c}.title` as TranslationKey, messageKey: `ops.appointment.cmd.${c}.body` as TranslationKey }, testID }];
      case 'cancel':
      case 'reject':
        return [
          {
            action: { kind: c, ...base, reason: reason ?? 'PATIENT_REQUEST' },
            labelKey: COMMAND_LABEL[c],
            primary: false,
            disabled: reason === null,
            confirm: { titleKey: `ops.appointment.cmd.${c}.title` as TranslationKey, messageKey: `ops.appointment.cmd.${c}.body` as TranslationKey },
            testID,
          },
        ];
      default:
        return [];
    }
  });
  return (
    <View style={{ gap: 12 }}>
      <SectionHeader title={t('ops.actions.title')} description={t('ops.actions.description')} />
      {needsReason ? (
        <RadioGroup<ChoosableReason>
          label={t('ops.appointment.reason.label')}
          options={CHOOSABLE_REASONS.map((r) => ({ value: r, label: bookingReason(t, r) }))}
          value={reason}
          onChange={setReason}
          testID="appointment-reason"
        />
      ) : null}
      <OpsActionRunner<AppointmentAction, AppointmentActionResult>
        run={api.run}
        same={sameAppointmentAction}
        choices={choices}
        onConfirmed={onConfirmed}
        onRefresh={onRefresh}
        refreshing={refreshing}
        testID="appointment-actions"
      />
    </View>
  );
}

/**
 * Atomic reschedule (P09 APT-11): the server moves the original to
 * RESCHEDULED and creates the replacement in ONE transaction. A refused new
 * interval leaves the original EXACTLY as it was; the screen says so and
 * never presents a failed reschedule as a cancellation.
 */
function Reschedule({ zone, booking, onDone, onRefresh }: { readonly zone: string; readonly booking: AppointmentBooking; readonly onDone: (replacementId: string) => void; readonly onRefresh: () => void }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const { permissions } = useOpsReady();
  const canChooseDoctor = canOp(permissions, 'listAppointmentDoctors');
  const [providerId, setProviderId] = useState(booking.providerId);
  const [slot, setSlot] = useState<AvailabilitySlot | null>(null);
  const [reason, setReason] = useState<ChoosableReason | null>(null);
  const [reload, setReload] = useState(0);
  const action: AppointmentAction | null =
    slot && reason ? { kind: 'reschedule', appointmentId: booking.appointmentId, version: booking.version, reason, providerId, startsAt: slot.startsAt } : null;
  return (
    <View style={{ gap: 12 }} testID="appointment-reschedule">
      <SectionHeader title={t('ops.appointment.reschedule.title')} description={t('ops.appointment.reschedule.atomic')} />
      {canChooseDoctor ? (
        <DoctorSelect departmentId={booking.departmentId} specialization={null} value={providerId} onChange={(d) => { setProviderId(d.providerId); setSlot(null); }} testID="appointment-reschedule-doctor" />
      ) : null}
      <SlotPicker zone={zone} providerId={providerId} appointmentTypeId={booking.appointmentTypeId} selected={slot} onSelect={setSlot} reloadToken={reload} testID="appointment-reschedule-slots" />
      <RadioGroup<ChoosableReason>
        label={t('ops.appointment.reason.label')}
        options={CHOOSABLE_REASONS.map((r) => ({ value: r, label: bookingReason(t, r) }))}
        value={reason}
        onChange={setReason}
        testID="appointment-reschedule-reason"
      />
      {action ? (
        <OpsActionRunner<AppointmentAction, AppointmentActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAppointmentAction}
          choices={[{ action, labelKey: 'ops.appointment.cmd.reschedule', primary: true, confirm: { titleKey: 'ops.appointment.cmd.reschedule.title', messageKey: 'ops.appointment.cmd.reschedule.body' }, testID: 'appointment-cmd-reschedule' }]}
          onConfirmed={(_, r) => onDone(r.id)}
          onRefresh={() => {
            setSlot(null);
            setReload((x) => x + 1);
            onRefresh();
          }}
          refreshing={false}
          testID="appointment-reschedule-actions"
        />
      ) : (
        <Caption testID="appointment-reschedule-incomplete">{t('ops.appointment.reschedule.incomplete')}</Caption>
      )}
      <InlineMessage tone="info" message={t('ops.appointment.reschedule.originalKept')} testID="appointment-reschedule-kept" />
    </View>
  );
}

const EVENT_STATUS_KEY = (e: BookingEvent) => (e.changes.to ? `ops.appointment.status.${e.changes.to}` : 'ops.appointment.event.other') as TranslationKey;

function BookingHistory({ appointmentId, perspective, departmentId, token }: { readonly appointmentId: string; readonly perspective: AppointmentPerspective; readonly departmentId: string | null; readonly token: number }) {
  const { t } = useI18n();
  const api = useAppointmentApi();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const list = useCursorPagination<BookingEvent>({
    fetchPage: api.historyPage(appointmentId, perspective, departmentId),
    getKey: (e) => e.eventId,
    queryKey: `history|${appointmentId}|${perspective}|${departmentId ?? '-'}|${token}`,
    limit: 20,
  });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }}>
      <SectionHeader title={t('ops.appointment.history.title')} description={t('ops.appointment.history.description')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(e) => e.eventId}
        renderItem={(e) => (
          <ListRow
            title={t(EVENT_STATUS_KEY(e))}
            subtitle={[time(e.occurredAt), e.changes.reason ? bookingReason(t, e.changes.reason) : null].filter(Boolean).join(' · ')}
            icon="history"
            testID={`appointment-event-${e.eventId}`}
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
        emptyTitle={t('ops.appointment.history.emptyTitle')}
        emptyBody={t('ops.appointment.history.emptyBody')}
        testID="appointment-history"
      />
    </View>
  );
}
