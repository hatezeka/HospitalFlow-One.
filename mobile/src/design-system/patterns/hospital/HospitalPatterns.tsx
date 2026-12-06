import { Pressable, View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { Card } from '@/design-system/components/Card';
import { DetailList, ProfileSummary, ProgressIndicator, type PresentedStatus } from '@/design-system/components/display/Display';
import { formatInstant, formatLocalDate, formatLocalTime, type Instant, type LocalDate, type LocalTime } from '@/design-system/components/forms/date-time-values';
import { Icon } from '@/design-system/components/Icon';
import { StatusBadge } from '@/design-system/components/StatusBadge';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useI18n } from '@/localization/LocalizationProvider';
import {
  ASSIGNMENT_STATUS_PRESENTATION,
  CARE_TEAM_DUTIES,
  CARE_TEAM_DUTY_LABEL,
  ENCOUNTER_STATUSES,
  ENCOUNTER_STATUS_PRESENTATION,
  ENCOUNTER_TYPES,
  ENCOUNTER_TYPE_LABEL,
  isOneOf,
  PRIORITY_PRESENTATION,
  REQUEST_STATUS_PRESENTATION,
  TASK_ASSIGNMENT_STATUSES,
  TASK_STATUS_PRESENTATION,
  VERIFICATION_PRESENTATION,
  VERIFICATION_STATUSES,
  WORKFLOW_PRIORITIES,
  WORKFLOW_REQUEST_STATUSES,
  WORKFLOW_TASK_STATUSES,
  type ValuePresentation,
} from '@/services/api/lifecycle-values';

/**
 * HOSPITAL PRESENTATION PATTERNS (P16.02). These components only display
 * values they are given. They contain no business state machine, no triage,
 * no clinical decision and no readiness logic. Published lifecycle values are
 * mapped through `lifecycle-values.ts`; anything else renders as
 * "Unknown value". Where no backend contract is published yet (rooms/beds,
 * appointments, ambulances) the caller supplies already-mapped statuses.
 */

function usePresentValue() {
  const { t } = useI18n();
  return <T extends string>(values: readonly T[], table: Readonly<Record<T, ValuePresentation>>, value: unknown): PresentedStatus =>
    isOneOf(values, value) ? { label: t(table[value].labelKey), tone: table[value].tone } : { label: t('common.unknownValue'), tone: 'neutral' };
}

// ---------------------------------------------------------------- Status badges

export function WorkflowTaskStatusBadge({ status, testID }: { readonly status: string; readonly testID?: string }) {
  const present = usePresentValue();
  const p = present(WORKFLOW_TASK_STATUSES, TASK_STATUS_PRESENTATION, status);
  return <StatusBadge kind="feedback" tone={p.tone} label={p.label} testID={testID} />;
}

/** Operational priority of a workflow item on the urgency scale (never clinical triage). */
export function PriorityIndicator({ priority, testID }: { readonly priority: string; readonly testID?: string }) {
  const { t } = useI18n();
  if (!isOneOf(WORKFLOW_PRIORITIES, priority)) return <StatusBadge kind="feedback" tone="neutral" label={t('common.unknownValue')} testID={testID} />;
  const p = PRIORITY_PRESENTATION[priority];
  return <StatusBadge kind="urgency" level={p.urgency} label={t(p.labelKey)} testID={testID} />;
}

/**
 * Independent verification state. "Verified" is shown only for the
 * server-published APPROVED value — never inferred from task completion.
 */
export function VerificationStateView({ status, verifierName, decidedAt, timeZone, testID }: {
  readonly status: string;
  readonly verifierName?: string;
  readonly decidedAt?: Instant;
  readonly timeZone?: string;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t, locale } = useI18n();
  const present = usePresentValue();
  const p = present(VERIFICATION_STATUSES, VERIFICATION_PRESENTATION, status);
  const approved = status === 'APPROVED';
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' }}>
      <Icon name={approved ? 'verified' : 'pending'} size="lg" color={theme.colors.feedback[p.tone].fg} />
      <View style={{ flex: 1, gap: theme.spacing.xxs }}>
        <AppText variant="label">{t('hospital.verification.title')}</AppText>
        <StatusBadge kind="feedback" tone={p.tone} label={p.label} />
        {verifierName ? (
          <AppText variant="caption" tone="secondary">
            {t('hospital.verification.by', { name: verifierName })}
          </AppText>
        ) : null}
        {decidedAt ? (
          <AppText variant="caption" tone="tertiary">
            {formatInstant(decidedAt, locale, { timeZone })}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Service request progress

/**
 * Request status plus task progress. Counts come from the server; the
 * component never derives the request status from them.
 */
export function ServiceRequestProgress({ title, status, priority, completedTasks, totalTasks, testID }: {
  readonly title: string;
  readonly status: string;
  readonly priority?: string;
  readonly completedTasks: number;
  readonly totalTasks: number;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const present = usePresentValue();
  const p = present(WORKFLOW_REQUEST_STATUSES, REQUEST_STATUS_PRESENTATION, status);
  return (
    <Card testID={testID}>
      <AppText variant="heading" accessibilityRole="header">
        {title}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <StatusBadge kind="feedback" tone={p.tone} label={p.label} />
        {priority ? <PriorityIndicator priority={priority} /> : null}
      </View>
      <ProgressIndicator label={t('hospital.request.tasks')} completed={completedTasks} total={totalTasks} testID={testID ? `${testID}-progress` : undefined} />
    </Card>
  );
}

// ---------------------------------------------------------------- Assignment / care team

export function AssignmentSummary({ assigneeName, roleLabel, status, assignedAt, timeZone, testID }: {
  readonly assigneeName: string;
  readonly roleLabel?: string;
  readonly status: string;
  readonly assignedAt?: Instant;
  readonly timeZone?: string;
  readonly testID?: string;
}) {
  const { t, locale } = useI18n();
  const present = usePresentValue();
  const p = present(TASK_ASSIGNMENT_STATUSES, ASSIGNMENT_STATUS_PRESENTATION, status);
  return (
    <ProfileSummary
      testID={testID}
      name={assigneeName}
      roleLabel={roleLabel}
      detail={assignedAt ? t('hospital.assignment.at', { time: formatInstant(assignedAt, locale, { timeZone }) }) : undefined}
      badge={p}
    />
  );
}

export type CareTeamMember = { readonly id: string; readonly name: string; readonly duty: string; readonly responsibility?: string };

/** Who is responsible, by published duty (PHYSICIAN/NURSE). No contact details. */
export function CareTeamList({ members, testID }: { readonly members: readonly CareTeamMember[]; readonly testID?: string }) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <View testID={testID} accessibilityRole="list" style={{ gap: theme.spacing.md }}>
      {members.map((m) => (
        <ProfileSummary
          key={m.id}
          name={m.name}
          roleLabel={isOneOf(CARE_TEAM_DUTIES, m.duty) ? t(CARE_TEAM_DUTY_LABEL[m.duty]) : t('common.unknownValue')}
          detail={m.responsibility}
        />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- Encounter

/**
 * Administrative encounter summary (type, status, registration time,
 * location). It shows no diagnosis and draws no clinical conclusion.
 */
export function EncounterSummary({ patientLabel, type, status, registeredAt, locationLabel, timeZone, testID }: {
  readonly patientLabel: string;
  readonly type: string;
  readonly status: string;
  readonly registeredAt?: Instant;
  readonly locationLabel?: string;
  readonly timeZone?: string;
  readonly testID?: string;
}) {
  const { t, locale } = useI18n();
  const present = usePresentValue();
  const p = present(ENCOUNTER_STATUSES, ENCOUNTER_STATUS_PRESENTATION, status);
  return (
    <Card testID={testID}>
      <AppText variant="heading" accessibilityRole="header">
        {patientLabel}
      </AppText>
      <StatusBadge kind="feedback" tone={p.tone} label={p.label} />
      <DetailList
        items={[
          { label: t('hospital.encounter.type'), value: isOneOf(ENCOUNTER_TYPES, type) ? t(ENCOUNTER_TYPE_LABEL[type]) : t('common.unknownValue') },
          { label: t('hospital.encounter.registered'), value: registeredAt ? formatInstant(registeredAt, locale, { timeZone }) : null },
          { label: t('hospital.encounter.location'), value: locationLabel },
        ]}
      />
    </Card>
  );
}

// ---------------------------------------------------------------- Room and bed (no published contract)

/** Room/bed allocation. Occupancy status is supplied already mapped by the caller. */
export function RoomBedSummary({ wardLabel, roomLabel, bedLabel, occupancy, testID }: {
  readonly wardLabel?: string;
  readonly roomLabel: string;
  readonly bedLabel?: string;
  readonly occupancy?: PresentedStatus;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t } = useI18n();
  const spoken = [wardLabel, t('hospital.room', { room: roomLabel }), bedLabel ? t('hospital.bed', { bed: bedLabel }) : undefined, occupancy ? t('a11y.status', { label: occupancy.label }) : undefined]
    .filter(Boolean)
    .join(', ');
  return (
    <View testID={testID} accessible accessibilityLabel={spoken} style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'center' }}>
      <Icon name="bed" size="xl" color={theme.colors.brand.primary} />
      <View style={{ flex: 1, gap: theme.spacing.xxs }}>
        {wardLabel ? (
          <AppText variant="caption" tone="secondary">
            {wardLabel}
          </AppText>
        ) : null}
        <AppText variant="bodyStrong">
          {t('hospital.room', { room: roomLabel })}
          {bedLabel ? ` · ${t('hospital.bed', { bed: bedLabel })}` : ''}
        </AppText>
        {occupancy ? <StatusBadge kind="feedback" tone={occupancy.tone} label={occupancy.label} /> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Appointments (no published contract)

/** Appointment summary: calendar date + wall-clock window, no zone conversion. */
export function AppointmentSummary({ serviceLabel, date, start, end, clinicianName, locationLabel, status, testID }: {
  readonly serviceLabel: string;
  readonly date: LocalDate;
  readonly start: LocalTime;
  readonly end?: LocalTime;
  readonly clinicianName?: string;
  readonly locationLabel?: string;
  readonly status?: PresentedStatus;
  readonly testID?: string;
}) {
  const { t, locale } = useI18n();
  const window = end ? `${formatLocalTime(start, locale)}–${formatLocalTime(end, locale)}` : formatLocalTime(start, locale);
  return (
    <Card testID={testID}>
      <AppText variant="heading" accessibilityRole="header">
        {serviceLabel}
      </AppText>
      {status ? <StatusBadge kind="feedback" tone={status.tone} label={status.label} /> : null}
      <DetailList
        items={[
          { label: t('hospital.appointment.date'), value: formatLocalDate(date, locale, 'full') },
          { label: t('hospital.appointment.time'), value: window },
          { label: t('hospital.appointment.clinician'), value: clinicianName },
          { label: t('hospital.appointment.location'), value: locationLabel },
        ]}
      />
    </Card>
  );
}

export type CalendarSlotState = 'available' | 'unavailable' | 'selected';

/**
 * One bookable time slot. Availability is supplied by the caller (server);
 * selecting a slot does not book anything.
 */
export function CalendarSlot({ start, end, state, onSelect, testID }: {
  readonly start: LocalTime;
  readonly end: LocalTime;
  readonly state: CalendarSlotState;
  readonly onSelect?: () => void;
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t, locale } = useI18n();
  const label = `${formatLocalTime(start, locale)}–${formatLocalTime(end, locale)}`;
  const stateWord = t(`hospital.slot.${state}`);
  const selected = state === 'selected';
  const unavailable = state === 'unavailable';
  return (
    <Pressable
      testID={testID}
      onPress={onSelect}
      disabled={unavailable || !onSelect}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${stateWord}`}
      accessibilityState={{ selected, disabled: unavailable }}
      style={{
        minHeight: theme.touchTarget.minimum,
        minWidth: 120,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs,
        justifyContent: 'center',
        borderRadius: theme.radius.md,
        borderWidth: selected ? 2 : 1,
        borderStyle: unavailable ? 'dashed' : 'solid',
        borderColor: selected ? theme.colors.brand.primary : theme.colors.border.strong,
        backgroundColor: selected ? theme.colors.action.secondaryBg : unavailable ? theme.colors.background.surfaceSunken : theme.colors.background.surface,
      }}>
      <AppText variant="label" tone={unavailable ? 'disabled' : 'primary'}>
        {label}
      </AppText>
      <AppText variant="caption" tone={unavailable ? 'disabled' : 'secondary'}>
        {stateWord}
      </AppText>
    </Pressable>
  );
}

// ---------------------------------------------------------------- Ambulance availability (no published contract)

export type AmbulanceUnit = { readonly id: string; readonly callSign: string; readonly status: PresentedStatus; readonly locationLabel?: string };

/** Fleet availability: counts and unit statuses are supplied by the caller. */
export function AmbulanceAvailability({ available, total, units, testID }: {
  readonly available: number;
  readonly total: number;
  readonly units: readonly AmbulanceUnit[];
  readonly testID?: string;
}) {
  const theme = useAppTheme();
  const { t } = useI18n();
  return (
    <Card testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Icon name="ambulance" size="lg" color={theme.colors.brand.primary} />
        <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
          {t('hospital.ambulance.title')}
        </AppText>
      </View>
      <AppText variant="bodyStrong" accessibilityLiveRegion="polite">
        {t('hospital.ambulance.available', { available, total })}
      </AppText>
      <View accessibilityRole="list" style={{ gap: theme.spacing.sm }}>
        {units.map((u) => (
          <View key={u.id} accessible accessibilityLabel={[u.callSign, t('a11y.status', { label: u.status.label }), u.locationLabel].filter(Boolean).join(', ')} style={{ gap: theme.spacing.xxs }}>
            <AppText variant="label">{u.callSign}</AppText>
            <StatusBadge kind="feedback" tone={u.status.tone} label={u.status.label} />
            {u.locationLabel ? (
              <AppText variant="caption" tone="secondary">
                {u.locationLabel}
              </AppText>
            ) : null}
          </View>
        ))}
      </View>
    </Card>
  );
}
