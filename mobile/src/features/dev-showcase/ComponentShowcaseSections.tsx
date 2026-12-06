import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import {
  AppText,
  Card,
  Checkbox,
  Checklist,
  CollectionList,
  ConfirmDialog,
  DateField,
  DestructiveConfirmDialog,
  DetailList,
  DetailRow,
  ExpandableSection,
  FilterChips,
  InfoCard,
  InlineMessage,
  ListRow,
  LoadingOverlay,
  MultilineField,
  NotificationBanner,
  NumericField,
  OfflineBanner,
  OperationFeedback,
  PrimaryButton,
  ProfileSummary,
  ProgressIndicator,
  RadioGroup,
  SearchField,
  SecondaryButton,
  SectionHeading,
  SelectField,
  SortControl,
  StatusBadge,
  SummaryMetric,
  SwitchField,
  TextField,
  TimeField,
  Timeline,
  ActivityItem,
  DestructiveButton,
  useToast,
  type LocalDate,
  type LocalTime,
} from '@/design-system/components';
import {
  AmbulanceAvailability,
  AppointmentSummary,
  AssignmentSummary,
  CalendarSlot,
  CareTeamList,
  EncounterSummary,
  PriorityIndicator,
  RoomBedSummary,
  ServiceRequestProgress,
  VerificationStateView,
  WorkflowTaskStatusBadge,
} from '@/design-system/patterns/hospital';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import {
  createSyntheticRoomFetch,
  SYNTHETIC_APPOINTMENT,
  SYNTHETIC_INSTANTS,
  SYNTHETIC_PEOPLE,
  SYNTHETIC_SLOTS,
  type SyntheticQuery,
  type SyntheticRoomRequest,
} from '@/fixtures/synthetic/component-fixtures';
import { useI18n } from '@/localization/LocalizationProvider';
import { REQUEST_STATUS_PRESENTATION, WORKFLOW_PRIORITIES, WORKFLOW_TASK_STATUSES } from '@/services/api/lifecycle-values';
import { OPERATION_PRESENTATION, type OperationStatus } from '@/services/operations/operation-status';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

const OPERATION_STATUSES: readonly OperationStatus[] = ['idle', 'submitting', 'awaitingConfirmation', 'queuedOffline', 'confirmed', 'failed', 'conflict', 'outcomeUnknown'];
type Outcome = 'confirmed' | 'failed' | 'outcomeUnknown';
type Ward = 'internal' | 'surgery' | 'paediatrics';
const TZ = 'Europe/Tirane';

/** P16.02 component sections of the development showcase (synthetic data only). */
export function ComponentShowcaseSections({ latencyMs }: { readonly latencyMs: number }) {
  return (
    <>
      <FormsSection />
      <DisplaySection />
      <ListsSection latencyMs={latencyMs} />
      <FeedbackSection latencyMs={latencyMs} />
      <HospitalSection />
      <LongTextSection />
    </>
  );
}

function useTimers() {
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };
}

// ---------------------------------------------------------------- Forms

function FormsSection() {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [ward, setWard] = useState<Ward | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [date, setDate] = useState<LocalDate | null>(null);
  const [time, setTime] = useState<LocalTime | null>(null);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const [shift, setShift] = useState<'day' | 'night' | null>(null);
  const [notify, setNotify] = useState(true);
  return (
    <>
      <SectionHeading title={t('showcase.section.forms')} />
      <Card>
        <SearchField label={t('showcase.form.search')} placeholder={t('showcase.form.searchPlaceholder')} value={search} onChangeText={setSearch} testID="form-search" />
        <SelectField<Ward>
          label={t('showcase.form.ward')}
          requirement="required"
          value={ward}
          onChange={setWard}
          options={[
            { value: 'internal', label: t('showcase.form.wardA') },
            { value: 'surgery', label: t('showcase.form.wardB') },
            { value: 'paediatrics', label: t('showcase.form.wardC') },
          ]}
          testID="form-ward"
        />
        <NumericField label={t('showcase.form.count')} helperText={t('showcase.form.countHelper')} value={count} onChange={setCount} min={1} max={20} integer optional testID="form-count" />
        <DateField label={t('showcase.form.date')} value={date} onChange={setDate} min={'2026-12-01' as LocalDate} required testID="form-date" />
        <TimeField label={t('showcase.form.time')} value={time} onChange={setTime} optional testID="form-time" />
        <MultilineField label={t('showcase.form.note')} helperText={t('showcase.form.noteHelper')} value={note} onChangeText={setNote} maxLength={500} optional testID="form-note" />
        <RadioGroup<'day' | 'night'>
          label={t('showcase.form.shift')}
          value={shift}
          onChange={setShift}
          options={[
            { value: 'day', label: t('showcase.form.shiftDay'), description: '07:00–19:00' },
            { value: 'night', label: t('showcase.form.shiftNight'), description: '19:00–07:00' },
          ]}
          testID="form-shift"
        />
        <Checkbox label={t('showcase.form.ack')} checked={checked} onChange={setChecked} testID="form-ack" />
        <SwitchField label={t('showcase.form.notify')} value={notify} onChange={setNotify} testID="form-notify" />
        <TextField label={t('showcase.form.lookup')} value="2.14" onChangeText={() => undefined} loading testID="form-lookup" />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Display

function DisplaySection() {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <>
      <SectionHeading title={t('showcase.section.display')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <SummaryMetric label={t('showcase.display.openTasks')} value="12" caption={t('showcase.display.synthetic')} tone="info" testID="metric-open" />
        <SummaryMetric label={t('showcase.display.awaiting')} value="3" caption={t('showcase.display.synthetic')} tone="warning" />
      </View>
      <InfoCard title={t('showcase.display.requestTitle')} subtitle={t('hospital.room', { room: '2.14' })} status={{ label: t('lifecycle.request.OPEN'), tone: 'info' }} icon="bed">
        <DetailList
          items={[
            { label: t('showcase.form.ward'), value: t('showcase.form.wardB') },
            { label: t('showcase.display.requestedBy'), value: SYNTHETIC_PEOPLE.nurse },
            { label: t('showcase.form.note'), value: null },
          ]}
        />
      </InfoCard>
      <Card>
        <ProfileSummary name={SYNTHETIC_PEOPLE.nurse} roleLabel={t('lifecycle.duty.NURSE')} badge={{ label: t('showcase.display.onDuty'), tone: 'success' }} />
        <ProgressIndicator label={t('showcase.display.progress')} completed={2} total={3} testID="display-progress" />
        <Checklist
          title={t('showcase.display.checklist')}
          items={[
            { id: 'c1', label: t('showcase.display.check1'), done: true },
            { id: 'c2', label: t('showcase.display.check2'), done: true },
            { id: 'c3', label: t('showcase.display.check3'), done: false },
          ]}
        />
      </Card>
      <Card>
        <Timeline
          timeZone={TZ}
          testID="display-timeline"
          entries={[
            { id: 't1', title: t('showcase.display.tl1'), at: SYNTHETIC_INSTANTS.created, tone: 'info', state: 'done' },
            { id: 't2', title: t('showcase.display.tl2'), description: SYNTHETIC_PEOPLE.cleaner, at: SYNTHETIC_INSTANTS.accepted, tone: 'info', state: 'current' },
            { id: 't3', title: t('hospital.verification.title'), tone: 'warning', state: 'upcoming' },
          ]}
        />
        <ActivityItem actor={SYNTHETIC_PEOPLE.cleaner} action={t('showcase.display.activity')} at={SYNTHETIC_INSTANTS.accepted} timeZone={TZ} />
        <ExpandableSection title={t('showcase.display.more')} summary={t('showcase.display.moreSummary')} testID="display-expand">
          <AppText>{t('showcase.longText')}</AppText>
        </ExpandableSection>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Lists

function ListsSection({ latencyMs }: { readonly latencyMs: number }) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [statuses, setStatuses] = useState<SyntheticRoomRequest['status'][]>([]);
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [fail, setFail] = useState(false);
  const [offline, setOffline] = useState(false);
  const query: SyntheticQuery = useMemo(() => ({ search, statuses, sort, fail }), [search, statuses, sort, fail]);
  const fetchPage = useMemo(() => createSyntheticRoomFetch(query, latencyMs), [query, latencyMs]);
  const list = useCursorPagination<SyntheticRoomRequest>({ fetchPage, getKey: (r) => r.id, queryKey: JSON.stringify(query), limit: 6 });
  return (
    <>
      <SectionHeading title={t('showcase.section.lists')} />
      <Card>
        <SearchField label={t('showcase.form.search')} placeholder={t('showcase.form.searchPlaceholder')} value={search} onChangeText={setSearch} testID="list-search" />
        <FilterChips
          label={t('showcase.list.filter')}
          selected={statuses}
          onChange={setStatuses}
          options={(['OPEN', 'COMPLETED', 'CANCELLED'] as const).map((value) => ({ value, label: t(REQUEST_STATUS_PRESENTATION[value].labelKey) }))}
          testID="list-filter"
        />
        <SortControl
          label={t('showcase.list.sort')}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'newest', label: t('showcase.list.newest') },
            { value: 'oldest', label: t('showcase.list.oldest') },
          ]}
          testID="list-sort"
        />
        <SwitchField label={t('showcase.list.fail')} value={fail} onChange={setFail} testID="list-fail" />
        <SwitchField label={t('showcase.list.offline')} value={offline} onChange={setOffline} testID="list-offline-toggle" />
        <CollectionList<SyntheticRoomRequest>
          virtualized={false}
          items={list.items}
          keyExtractor={(r) => r.id}
          renderItem={(r) => (
            <ListRow
              title={t('hospital.room', { room: r.room })}
              subtitle={t(REQUEST_STATUS_PRESENTATION[r.status].labelKey)}
              meta={r.id}
              status={{ label: t(REQUEST_STATUS_PRESENTATION[r.status].labelKey), tone: REQUEST_STATUS_PRESENTATION[r.status].tone }}
              onPress={() => undefined}
              testID={`list-row-${r.id}`}
            />
          )}
          isInitialLoading={list.isInitialLoading}
          error={list.error}
          errorMessage={t('showcase.list.failed')}
          hasMore={list.hasMore}
          loadingMore={list.loadingMore}
          loadMoreError={list.loadMoreError}
          refreshing={list.refreshing}
          refreshError={list.refreshError}
          offline={offline}
          onLoadMore={list.loadMore}
          onRefresh={list.refresh}
          onRetry={list.retry}
          loadingLabel={t('showcase.list.loading')}
          emptyTitle={t('showcase.list.empty')}
          testID="rooms"
        />
        <SecondaryButton label={t('showcase.button.refresh')} icon="refresh" onPress={list.refresh} disabled={list.isInitialLoading || offline} testID="list-refresh" />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Actions and feedback

function FeedbackSection({ latencyMs }: { readonly latencyMs: number }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const toast = useToast();
  const after = useTimers();
  const [preview, setPreview] = useState<OperationStatus>('outcomeUnknown');
  const [outcome, setOutcome] = useState<Outcome>('confirmed');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [status, setStatus] = useState<OperationStatus>('idle');
  const [reread, setReread] = useState(false);
  const [destructiveOpen, setDestructiveOpen] = useState(false);
  const [destructiveStatus, setDestructiveStatus] = useState<OperationStatus>('idle');
  const [overlay, setOverlay] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(true);

  const confirm = () => {
    setStatus('submitting');
    after(() => {
      if (outcome !== 'confirmed') {
        setStatus(outcome);
        return;
      }
      setStatus('awaitingConfirmation');
      after(() => {
        // Only the (synthetic) authoritative confirmation closes the dialog and shows success.
        setStatus('idle');
        setDialogOpen(false);
        toast.notifyOperation('confirmed', t('showcase.feedback.cancelled'));
      }, latencyMs / 2);
    }, latencyMs / 2);
  };

  return (
    <>
      <SectionHeading title={t('showcase.section.feedback')} />
      {bannerVisible ? (
        <NotificationBanner tone="info" title={t('showcase.feedback.bannerTitle')} message={t('showcase.feedback.bannerBody')} onDismiss={() => setBannerVisible(false)} testID="fb-banner" />
      ) : null}
      <NotificationBanner tone="error" title={t('showcase.feedback.errorTitle')} message={t('operation.detail.failed')} actions={[{ label: t('common.retry'), onPress: () => undefined }]} />
      <OfflineBanner onRetry={() => undefined} />
      <InlineMessage tone="warning" message={t('showcase.feedback.inline')} />
      <Card>
        <RadioGroup<OperationStatus>
          label={t('showcase.feedback.preview')}
          layout="chips"
          value={preview}
          onChange={setPreview}
          options={OPERATION_STATUSES.map((s) => ({ value: s, label: t(OPERATION_PRESENTATION[s].labelKey) }))}
          testID="fb-preview"
        />
        <OperationFeedback status={preview} onVerify={() => undefined} onRetry={() => undefined} testID="fb-operation" />
      </Card>
      <Card>
        <RadioGroup<Outcome>
          label={t('showcase.feedback.outcome')}
          layout="chips"
          value={outcome}
          onChange={setOutcome}
          options={(['confirmed', 'failed', 'outcomeUnknown'] as const).map((s) => ({ value: s, label: t(OPERATION_PRESENTATION[s].labelKey) }))}
          testID="fb-outcome"
        />
        <PrimaryButton
          label={t('showcase.feedback.open')}
          onPress={() => {
            setStatus('idle');
            setReread(false);
            setDialogOpen(true);
          }}
          testID="fb-open"
        />
        {reread ? <InlineMessage tone="info" message={t('showcase.feedback.reread')} testID="fb-reread" /> : null}
        <DestructiveButton
          label={t('showcase.feedback.destructiveOpen')}
          onPress={() => {
            setDestructiveStatus('idle');
            setDestructiveOpen(true);
          }}
          testID="fb-destructive-open"
        />
        <SecondaryButton label={t('showcase.feedback.toast')} onPress={() => toast.show({ tone: 'info', message: t('showcase.feedback.toastMessage') })} testID="fb-toast" />
      </Card>
      <View style={{ position: 'relative' }}>
        <Card>
          <AppText>{t('showcase.card.body')}</AppText>
          <SecondaryButton
            label={t('showcase.feedback.overlay')}
            onPress={() => {
              setOverlay(true);
              after(() => setOverlay(false), latencyMs);
            }}
            disabled={overlay}
            testID="fb-overlay-open"
          />
        </Card>
        <LoadingOverlay visible={overlay} testID="fb-overlay" />
      </View>
      <View style={{ height: theme.spacing.xs }} />

      <ConfirmDialog
        visible={dialogOpen}
        title={t('showcase.feedback.confirmTitle')}
        message={t('showcase.feedback.confirmBody')}
        consequences={[t('showcase.feedback.consequence')]}
        confirmLabel={t('showcase.button.destructive')}
        tone="destructive"
        status={status}
        onConfirm={confirm}
        onVerify={() => {
          setStatus('idle');
          setDialogOpen(false);
          setReread(true);
        }}
        onClose={() => setDialogOpen(false)}
        testID="fb-dialog"
      />
      <DestructiveConfirmDialog
        visible={destructiveOpen}
        title={t('showcase.feedback.destructiveTitle')}
        message={t('showcase.feedback.destructiveBody')}
        acknowledgementLabel={t('showcase.feedback.destructiveAck')}
        confirmLabel={t('showcase.feedback.destructiveOpen')}
        status={destructiveStatus}
        onConfirm={() => {
          setDestructiveStatus('submitting');
          after(() => setDestructiveStatus('failed'), latencyMs);
        }}
        onClose={() => setDestructiveOpen(false)}
        testID="fb-destructive"
      />
    </>
  );
}

// ---------------------------------------------------------------- Hospital patterns

function HospitalSection() {
  const theme = useAppTheme();
  const { t } = useI18n();
  const [slot, setSlot] = useState<number | null>(null);
  return (
    <>
      <SectionHeading title={t('showcase.section.hospital')} description={t('showcase.hospital.disclaimer')} />
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {WORKFLOW_TASK_STATUSES.map((s) => (
            <WorkflowTaskStatusBadge key={s} status={s} />
          ))}
          <WorkflowTaskStatusBadge status="NOT_PUBLISHED" testID="hospital-unknown-status" />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {WORKFLOW_PRIORITIES.map((p) => (
            <PriorityIndicator key={p} priority={p} />
          ))}
        </View>
      </Card>
      <ServiceRequestProgress title={t('showcase.display.requestTitle')} status="OPEN" priority="HIGH" completedTasks={1} totalTasks={2} testID="hospital-request" />
      <Card>
        <VerificationStateView status="APPROVED" verifierName={SYNTHETIC_PEOPLE.verifier} decidedAt={SYNTHETIC_INSTANTS.verified} timeZone={TZ} testID="hospital-verified" />
        <VerificationStateView status="PENDING" testID="hospital-verification-pending" />
        <AssignmentSummary assigneeName={SYNTHETIC_PEOPLE.cleaner} roleLabel={t('showcase.hospital.cleaningRole')} status="ACCEPTED" assignedAt={SYNTHETIC_INSTANTS.accepted} timeZone={TZ} />
      </Card>
      <EncounterSummary patientLabel={t('showcase.hospital.patient')} type="INPATIENT" status="ACTIVE" registeredAt={SYNTHETIC_INSTANTS.created} locationLabel={t('showcase.form.wardB')} timeZone={TZ} />
      <Card>
        <CareTeamList
          members={[
            { id: 'ct1', name: SYNTHETIC_PEOPLE.physician, duty: 'PHYSICIAN' },
            { id: 'ct2', name: SYNTHETIC_PEOPLE.nurse, duty: 'NURSE' },
          ]}
        />
        <RoomBedSummary wardLabel={t('showcase.form.wardB')} roomLabel="2.14" bedLabel="A" occupancy={{ label: t('showcase.hospital.available'), tone: 'success' }} />
        <RoomBedSummary wardLabel={t('showcase.form.wardB')} roomLabel="2.14" bedLabel="B" occupancy={{ label: t('showcase.hospital.occupied'), tone: 'neutral' }} />
      </Card>
      <AppointmentSummary
        serviceLabel={t('showcase.hospital.service')}
        date={SYNTHETIC_APPOINTMENT.date}
        start={SYNTHETIC_APPOINTMENT.start}
        end={SYNTHETIC_APPOINTMENT.end}
        clinicianName={SYNTHETIC_PEOPLE.physician}
        status={{ label: t('showcase.hospital.scheduled'), tone: 'info' }}
      />
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {SYNTHETIC_SLOTS.map((s, i) => (
            <CalendarSlot
              key={s.start}
              start={s.start}
              end={s.end}
              state={!s.free ? 'unavailable' : slot === i ? 'selected' : 'available'}
              onSelect={() => setSlot(i)}
              testID={`hospital-slot-${i}`}
            />
          ))}
        </View>
      </Card>
      <AmbulanceAvailability
        available={1}
        total={2}
        units={[
          { id: 'a1', callSign: 'SYN-01', status: { label: t('showcase.hospital.available'), tone: 'success' } },
          { id: 'a2', callSign: 'SYN-02', status: { label: t('showcase.hospital.onMission'), tone: 'warning' }, locationLabel: t('showcase.hospital.missionLocation') },
        ]}
      />
    </>
  );
}

// ---------------------------------------------------------------- Long text / small screens

function LongTextSection() {
  const { t } = useI18n();
  const long = t('showcase.longText');
  return (
    <>
      <SectionHeading title={t('showcase.section.longText')} />
      <Card testID="long-text-card">
        <ListRow title={long} subtitle={long} status={{ label: long, tone: 'warning' }} onPress={() => undefined} />
        <StatusBadge kind="feedback" tone="info" label={long} />
        <DetailRow label={long} value={long} />
        <PrimaryButton label={long} onPress={() => undefined} />
        <TextField label={long} value={long} onChangeText={() => undefined} helperText={long} />
      </Card>
    </>
  );
}
