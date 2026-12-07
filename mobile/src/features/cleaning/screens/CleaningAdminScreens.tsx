/**
 * Cleaning administration (P16.06 MOB-OPS-16; P16.06.01 SD-P16.06-02).
 *
 *  Schedules and occurrences — authorized supervisor (`cleaning.schedule.manage`)
 *  in a department from the INT-01 supervisor context. Every revision is
 *  kept (create / revise / activate / retire leaves history); a schedule
 *  generates AT MOST one occurrence per call, only when a person asks for it
 *  (no automatic scheduling infrastructure on the client). Local date and
 *  wall time are sent as such; the hospital zone is the database's.
 *
 *  Checklist catalogue and publication — `cleaning.checklist.manage`, which
 *  the server grants to HOSPITAL_ADMIN. Supervisor context never implies it:
 *  the screen is gated on that operation alone, even for a member who also
 *  supervises. Publishing creates a NEW revision; tasks keep the revision
 *  they were created with.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { DateField, TimeField } from '@/design-system/components/forms/ParsedFields';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { Checkbox, RadioGroup, SwitchField } from '@/design-system/components/forms/SelectionControls';
import { compareLocal, formatLocalDate, type LocalDate, type LocalTime } from '@/design-system/components/forms/date-time-values';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { isoWeekday, resolveHospitalLocal } from '../../ops/hospital-time';
import { canChecklistAdministration, canOp, canPublishChecklist, canSupervisorContext } from '../../ops/ops-access';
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
import { shortRef } from '../../patient/patient-presentation';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { sameCleaningAction, useCleaningApi, type CleaningAction, type CleaningActionResult, type ScheduleFields } from '../cleaning-api';
import {
  isChecklistCode,
  isPublishableText,
  type ChecklistRevision,
  type ChecklistTemplate,
  type CleaningCategoryRow,
  type CleaningLocation,
  type CleaningOccurrence,
  type CleaningSchedule,
} from '../cleaning-contracts';
import { categoryLabel, validateRevisionDraft, type DraftItem } from '../cleaning-presentation';
import { CleaningDepartmentPicker, type CleaningNav } from './CleaningShared';

const weekdayKey = (d: number) => `ops.weekday.${d}` as TranslationKey;
const canSchedules = (p: Parameters<typeof canOp>[0]) => canSupervisorContext(p) && canOp(p, 'listCleaningSchedules');

// ---------------------------------------------------------------- schedules

export function CleaningSchedulesScreen({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const allowed = canSchedules(p);
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={allowed} title={t('ops.cleaning.schedules.title')} subtitle={t('ops.cleaning.schedules.scope')} testID="screen-cleaning-schedules">
      {allowed ? (
        <HospitalZoneGate testID="cleaning-schedules">
          {(zone) => (
            <View style={{ gap: 16 }}>
              <HospitalZoneNote zone={zone} />
              <CleaningDepartmentPicker source="supervisor" value={departmentId} onChange={setDepartmentId} testID="cleaning-schedules-department" />
              {departmentId ? <ScheduleList key={departmentId} nav={nav} departmentId={departmentId} /> : null}
              {departmentId && canOp(p, 'createCleaningSchedule') ? <ScheduleForm key={`new|${departmentId}`} departmentId={departmentId} schedule={null} onDone={(id) => nav.schedule(id)} /> : null}
            </View>
          )}
        </HospitalZoneGate>
      ) : null}
    </OpsScreen>
  );
}

function scheduleText(t: (k: TranslationKey, v?: Record<string, string | number>) => string, s: CleaningSchedule) {
  const when = s.weekday === null ? t('ops.cleaning.schedule.daily') : t(weekdayKey(s.weekday));
  return t('ops.cleaning.schedule.row', { when, time: s.localTime.slice(0, 5) });
}

function ScheduleList({ nav, departmentId }: { readonly nav: CleaningNav; readonly departmentId: string }) {
  const { t, locale } = useI18n();
  const api = useCleaningApi();
  const failureText = usePageFailureText();
  const list = useCursorPagination<CleaningSchedule>({ fetchPage: api.schedulesPage(departmentId), getKey: (s) => s.scheduleId, queryKey: `cleaning-schedules|${departmentId}`, limit: 20 });
  const f = failureText(list.error);
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={(s) => s.scheduleId}
      renderItem={(s) => (
        <ListRow
          title={scheduleText(t, s)}
          subtitle={t('ops.cleaning.schedule.range', { from: formatLocalDate(s.effectiveFrom, locale), to: formatLocalDate(s.effectiveTo, locale), version: s.version })}
          status={s.active ? { label: t('ops.cleaning.schedule.active'), tone: 'success' } : { label: t('ops.cleaning.schedule.inactive'), tone: 'neutral' }}
          icon="calendar"
          onPress={() => nav.schedule(s.scheduleId)}
          testID={`cleaning-schedule-${s.scheduleId}`}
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
      onRefresh={list.refresh}
      onRetry={list.retry}
      emptyTitle={t('ops.cleaning.schedules.emptyTitle')}
      emptyBody={t('ops.cleaning.schedules.emptyBody')}
      testID="cleaning-schedules"
    />
  );
}

/**
 * Create (schedule = null) or revise one schedule. Location and category
 * come from the department's configured lists, whose published operations
 * require `cleaning.request.create.operational`; without it the form says
 * so instead of letting identifiers be typed.
 */
function ScheduleForm({ departmentId, schedule, onDone }: { readonly departmentId: string; readonly schedule: CleaningSchedule | null; readonly onDone: (scheduleId: string) => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const { permissions: p } = useOpsReady();
  const canList = canOp(p, 'listCleaningLocations') && canOp(p, 'listCleaningCategories');
  const [locationId, setLocationId] = useState<string | null>(schedule?.locationId ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(schedule?.categoryId ?? null);
  const [weekday, setWeekday] = useState<string>(schedule?.weekday === null || !schedule ? 'DAILY' : String(schedule.weekday));
  const [time, setTime] = useState<LocalTime | null>((schedule?.localTime.slice(0, 5) as LocalTime | undefined) ?? null);
  const [from, setFrom] = useState<LocalDate | null>(schedule?.effectiveFrom ?? null);
  const [to, setTo] = useState<LocalDate | null>(schedule?.effectiveTo ?? null);
  const [active, setActive] = useState(schedule?.active ?? true);
  const locations = useAllPages<CleaningLocation>({ fetchPage: api.locationsPage(departmentId), getKey: (l) => l.locationId, queryKey: canList ? `locations|${departmentId}` : null });
  const categories = useAllPages<CleaningCategoryRow>({ fetchPage: api.categoriesPage(departmentId), getKey: (c) => c.categoryId, queryKey: canList ? `categories|${departmentId}` : null });
  const dateError = from && to && compareLocal(to, from) < 0 ? t('ops.cleaning.schedule.dateOrder') : undefined;
  const fields: ScheduleFields | null =
    locationId && categoryId && time && from && to && !dateError
      ? { locationId, categoryId, active, effectiveFrom: from, effectiveTo: to, localTime: `${time}:00`, weekday: weekday === 'DAILY' ? null : Number(weekday) }
      : null;
  const action: CleaningAction | null = fields ? (schedule ? { kind: 'reviseSchedule', scheduleId: schedule.scheduleId, version: schedule.version, ...fields } : { kind: 'createSchedule', ...fields }) : null;
  if (!canList && !schedule) return <Caption testID="cleaning-schedule-form-unavailable">{t('ops.cleaning.schedule.needsLists')}</Caption>;
  return (
    <View style={{ gap: 12 }} testID={schedule ? 'cleaning-schedule-revise' : 'cleaning-schedule-create'}>
      <SectionHeader title={t(schedule ? 'ops.cleaning.schedule.revise' : 'ops.cleaning.schedule.new')} description={t(schedule ? 'ops.cleaning.schedule.reviseDescription' : 'ops.cleaning.schedule.newDescription')} />
      {schedule ? (
        <InlineMessage tone="info" message={t('ops.cleaning.schedule.fixedTarget')} />
      ) : (
        <>
          <SelectField
            label={t('ops.cleaning.location.label')}
            requirement="required"
            options={(locations.status === 'ready' ? locations.items : []).map((l) => ({ value: l.locationId, label: t('ops.cleaning.location.option', { code: l.code, room: l.roomCode }) }))}
            value={locationId}
            onChange={setLocationId}
            loading={locations.status === 'loading'}
            testID="cleaning-schedule-location"
          />
          <SelectField
            label={t('ops.cleaning.category.label')}
            requirement="required"
            options={(categories.status === 'ready' ? categories.items : []).map((c) => ({ value: c.categoryId, label: c.name, description: categoryLabel(t, c.code) }))}
            value={categoryId}
            onChange={setCategoryId}
            loading={categories.status === 'loading'}
            testID="cleaning-schedule-category"
          />
        </>
      )}
      <RadioGroup<string>
        label={t('ops.cleaning.schedule.repeat')}
        layout="chips"
        options={[{ value: 'DAILY', label: t('ops.cleaning.schedule.daily') }, ...[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: t(weekdayKey(d)) }))]}
        value={weekday}
        onChange={setWeekday}
        testID="cleaning-schedule-weekday"
      />
      <TimeField label={t('ops.cleaning.schedule.time')} value={time} onChange={setTime} required helperText={t('ops.cleaning.schedule.timeHint')} testID="cleaning-schedule-time" />
      <DateField label={t('ops.cleaning.schedule.from')} value={from} onChange={setFrom} required testID="cleaning-schedule-from" />
      <DateField label={t('ops.cleaning.schedule.to')} value={to} onChange={setTo} required errorText={dateError} testID="cleaning-schedule-to" />
      <SwitchField label={t('ops.cleaning.schedule.activeLabel')} value={active} onChange={setActive} description={t('ops.cleaning.schedule.activeHint')} testID="cleaning-schedule-active" />
      {action ? (
        <OpsActionRunner<CleaningAction, CleaningActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameCleaningAction}
          choices={[{ action, labelKey: schedule ? 'ops.cleaning.schedule.saveRevision' : 'ops.cleaning.schedule.create', primary: true, confirm: null, testID: 'cleaning-schedule-save' }]}
          onConfirmed={(_, r) => onDone(r.id)}
          onRefresh={() => (schedule ? onDone(schedule.scheduleId) : undefined)}
          refreshing={false}
          testID="cleaning-schedule-save-actions"
        />
      ) : null}
    </View>
  );
}

export function CleaningScheduleScreen({ nav, scheduleId }: { readonly nav: CleaningNav; readonly scheduleId: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const valid = isBackendUuid(scheduleId) && canSchedules(p) && canOp(p, 'getCleaningSchedule');
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={valid} title={t('ops.cleaning.schedule.title')} testID="screen-cleaning-schedule">
      {valid ? <HospitalZoneGate testID="cleaning-schedule">{(zone) => <ScheduleDetail zone={zone} scheduleId={scheduleId as string} />}</HospitalZoneGate> : null}
    </OpsScreen>
  );
}

function ScheduleDetail({ zone, scheduleId }: { readonly zone: string; readonly scheduleId: string }) {
  const { t, locale } = useI18n();
  const api = useCleaningApi();
  const { permissions: p } = useOpsReady();
  const time = useHospitalTimeText();
  const view = useApiResource(`cleaning-schedule|${scheduleId}`, () => api.schedule(scheduleId));
  const [token, setToken] = useState(0);
  const [revising, setRevising] = useState(false);
  const refresh = () => {
    view.reload();
    setToken((x) => x + 1);
    setRevising(false);
  };
  return (
    <ResourceStates view={view} testID="cleaning-schedule" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ops.cleaning.schedule.notFound')} />}>
      {(s) => (
        <View style={{ gap: 16 }}>
          <InfoCard title={scheduleText(t, s)} subtitle={t('ops.cleaning.schedule.ref', { ref: shortRef(s.scheduleId), version: s.version })} status={s.active ? { label: t('ops.cleaning.schedule.active'), tone: 'success' } : { label: t('ops.cleaning.schedule.inactive'), tone: 'neutral' }} icon="calendar" testID="cleaning-schedule-card">
            <DetailList
              items={[
                { label: t('ops.cleaning.schedule.from'), value: formatLocalDate(s.effectiveFrom, locale) },
                { label: t('ops.cleaning.schedule.to'), value: formatLocalDate(s.effectiveTo, locale) },
                { label: t('ops.cleaning.schedule.zone'), value: s.timeZone },
                { label: t('ops.cleaning.schedule.created'), value: time(s.createdAt) },
              ]}
            />
          </InfoCard>
          <ZoneMismatchNotice recordZone={s.timeZone} hospitalZone={zone} testID="cleaning-schedule-zone-mismatch" />
          {canOp(p, 'generateCleaningOccurrence') ? <GenerateOccurrence key={`${s.scheduleId}|${s.version}`} schedule={s} zone={zone} onDone={refresh} /> : null}
          {canOp(p, 'listCleaningOccurrences') ? <Occurrences key={`o|${token}`} scheduleId={s.scheduleId} /> : null}
          {canOp(p, 'reviseCleaningSchedule') ? (
            revising ? (
              <ScheduleForm key={`revise|${s.version}`} departmentId={s.departmentId} schedule={s} onDone={refresh} />
            ) : (
              <SecondaryButton label={t('ops.cleaning.schedule.revise')} onPress={() => setRevising(true)} testID="cleaning-schedule-open-revise" />
            )
          ) : null}
          {canOp(p, 'listCleaningScheduleRevisions') ? <Revisions key={`r|${token}`} scheduleId={s.scheduleId} /> : null}
        </View>
      )}
    </ResourceStates>
  );
}

/**
 * Manual, authorized generation of ONE occurrence for a hospital-local date.
 * Client checks only mirror the published rules (date in range, weekday,
 * DST gap) to explain a refusal early; PostgreSQL decides, and its
 * uniqueness rule (hospital, schedule, local date) prevents duplicates.
 */
function GenerateOccurrence({ schedule, zone, onDone }: { readonly schedule: CleaningSchedule; readonly zone: string; readonly onDone: () => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const [date, setDate] = useState<LocalDate | null>(null);
  let problem: TranslationKey | null = null;
  if (date) {
    if (!schedule.active) problem = 'ops.cleaning.occurrence.inactive';
    else if (compareLocal(date, schedule.effectiveFrom) < 0 || compareLocal(date, schedule.effectiveTo) > 0) problem = 'ops.cleaning.occurrence.outOfRange';
    else if (schedule.weekday !== null && isoWeekday(date) !== schedule.weekday) problem = 'ops.cleaning.occurrence.wrongWeekday';
    else if (resolveHospitalLocal(date, schedule.localTime.slice(0, 5) as LocalTime, zone).kind === 'nonexistent') problem = 'ops.cleaning.occurrence.nonexistent';
  }
  const action: CleaningAction | null = date && !problem ? { kind: 'generateOccurrence', scheduleId: schedule.scheduleId, version: schedule.version, localDate: date } : null;
  return (
    <View style={{ gap: 12 }} testID="cleaning-occurrence-generate">
      <SectionHeader title={t('ops.cleaning.occurrence.generate')} description={t('ops.cleaning.occurrence.generateDescription')} />
      <DateField label={t('ops.cleaning.occurrence.date')} value={date} onChange={setDate} required errorText={problem ? t(problem, { zone }) : undefined} testID="cleaning-occurrence-date" />
      {action ? (
        <OpsActionRunner<CleaningAction, CleaningActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameCleaningAction}
          choices={[{ action, labelKey: 'ops.cleaning.occurrence.generate', primary: true, confirm: { titleKey: 'ops.cleaning.occurrence.confirmTitle', messageKey: 'ops.cleaning.occurrence.confirmBody' }, testID: 'cleaning-occurrence-submit' }]}
          onConfirmed={onDone}
          onRefresh={onDone}
          refreshing={false}
          testID="cleaning-occurrence-actions"
        />
      ) : null}
    </View>
  );
}

function Occurrences({ scheduleId }: { readonly scheduleId: string }) {
  const { t, locale } = useI18n();
  const api = useCleaningApi();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const list = useCursorPagination<CleaningOccurrence>({ fetchPage: api.occurrencesPage(scheduleId), getKey: (o) => o.occurrenceId, queryKey: `occurrences|${scheduleId}`, limit: 20 });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }}>
      <SectionHeader title={t('ops.cleaning.occurrences.title')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(o) => o.occurrenceId}
        renderItem={(o) => (
          <ListRow
            title={formatLocalDate(o.localDate, locale)}
            subtitle={t('ops.cleaning.occurrence.row', { due: time(o.dueAt), version: o.scheduleVersion, ref: shortRef(o.requestId) })}
            icon="check"
            testID={`cleaning-occurrence-${o.occurrenceId}`}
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
        emptyTitle={t('ops.cleaning.occurrences.emptyTitle')}
        emptyBody={t('ops.cleaning.occurrences.emptyBody')}
        testID="cleaning-occurrences"
      />
    </View>
  );
}

function Revisions({ scheduleId }: { readonly scheduleId: string }) {
  const { t, locale } = useI18n();
  const api = useCleaningApi();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const list = useCursorPagination<CleaningSchedule>({ fetchPage: api.scheduleRevisionsPage(scheduleId), getKey: (r) => r.revisionId, queryKey: `schedule-revisions|${scheduleId}`, limit: 20 });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }}>
      <SectionHeader title={t('ops.cleaning.revisions.title')} description={t('ops.cleaning.revisions.description')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(r) => r.revisionId}
        renderItem={(r) => (
          <ListRow
            title={t('ops.cleaning.revision.row', { version: r.version, schedule: scheduleText(t, r) })}
            subtitle={t('ops.cleaning.revision.subtitle', { from: formatLocalDate(r.effectiveFrom, locale), to: formatLocalDate(r.effectiveTo, locale), time: time(r.createdAt) })}
            status={r.active ? { label: t('ops.cleaning.schedule.active'), tone: 'success' } : { label: t('ops.cleaning.schedule.inactive'), tone: 'neutral' }}
            icon="history"
            testID={`cleaning-schedule-revision-${r.version}`}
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
        emptyTitle={t('ops.cleaning.revisions.emptyTitle')}
        testID="cleaning-schedule-revisions"
      />
    </View>
  );
}

// ---------------------------------------------------------------- checklist catalogue (HOSPITAL_ADMIN)

export function CleaningChecklistsScreen({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={canChecklistAdministration(p)} title={t('ops.cleaning.checklists.title')} subtitle={t('ops.cleaning.checklists.scope')} testID="screen-cleaning-checklists">
      <TemplateList nav={nav} />
    </OpsScreen>
  );
}

function useTemplates() {
  const api = useCleaningApi();
  return useAllPages<ChecklistTemplate>({ fetchPage: api.templatesPage, getKey: (x) => x.categoryId, queryKey: 'checklist-templates' });
}

function TemplateList({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const failureText = usePageFailureText();
  const view = useTemplates();
  const [creating, setCreating] = useState<ChecklistTemplate | null>(null);
  if (view.status === 'loading' || view.status === 'idle') return <LoadingState testID="cleaning-templates-loading" />;
  if (view.status === 'error') {
    const f = failureText(view.error);
    return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.retry} testID="cleaning-templates-error" />;
  }
  return (
    <View style={{ gap: 8 }} testID="cleaning-templates">
      {view.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      {view.items.map((x) => (
        <ListRow
          key={x.categoryId}
          title={x.name ?? categoryLabel(t, x.category)}
          subtitle={x.templateId ? t('ops.cleaning.template.row', { code: x.code ?? '', version: x.version }) : t('ops.cleaning.template.none')}
          status={x.templateId ? undefined : { label: t('ops.cleaning.template.missing'), tone: 'warning' }}
          icon="verified"
          onPress={x.templateId ? () => nav.checklist(x.templateId!) : canOp(p, 'createCleaningChecklistTemplate') ? () => setCreating(x) : undefined}
          testID={`cleaning-template-${x.category}`}
        />
      ))}
      {creating ? <TemplateForm key={creating.categoryId} category={creating} onDone={(id) => nav.checklist(id)} /> : null}
    </View>
  );
}

function TemplateForm({ category, onDone }: { readonly category: ChecklistTemplate; readonly onDone: (templateId: string) => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const codeOk = isChecklistCode(code);
  const nameOk = isPublishableText(name, 120);
  const action: CleaningAction | null = codeOk && nameOk ? { kind: 'createTemplate', categoryId: category.categoryId, code, name } : null;
  return (
    <View style={{ gap: 12 }} testID="cleaning-template-form">
      <SectionHeader title={t('ops.cleaning.template.new', { category: categoryLabel(t, category.category) })} />
      <TextField label={t('ops.cleaning.template.code')} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={32} required errorText={code && !codeOk ? t('ops.cleaning.template.codeInvalid') : undefined} testID="cleaning-template-code" />
      <TextField label={t('ops.cleaning.template.name')} value={name} onChangeText={setName} maxLength={120} required errorText={name && !nameOk ? t('ops.cleaning.template.textInvalid') : undefined} testID="cleaning-template-name" />
      {action ? (
        <OpsActionRunner<CleaningAction, CleaningActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameCleaningAction}
          choices={[{ action, labelKey: 'ops.cleaning.template.create', primary: true, confirm: null, testID: 'cleaning-template-create' }]}
          onConfirmed={(_, r) => onDone(r.id)}
          onRefresh={() => undefined}
          refreshing={false}
          testID="cleaning-template-actions"
        />
      ) : null}
    </View>
  );
}

export function CleaningChecklistScreen({ nav, templateId }: { readonly nav: CleaningNav; readonly templateId: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const valid = isBackendUuid(templateId) && canChecklistAdministration(p) && canOp(p, 'listCleaningChecklistRevisions');
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={valid} title={t('ops.cleaning.checklist.adminTitle')} testID="screen-cleaning-checklist">
      {valid ? <TemplateDetail templateId={templateId as string} /> : null}
    </OpsScreen>
  );
}

function TemplateDetail({ templateId }: { readonly templateId: string }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const { permissions: p } = useOpsReady();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const templates = useTemplates();
  const [token, setToken] = useState(0);
  const template = templates.status === 'ready' ? (templates.items.find((x) => x.templateId === templateId) ?? null) : null;
  const list = useCursorPagination<ChecklistRevision>({ fetchPage: api.revisionsPage(templateId), getKey: (r) => r.revisionId, queryKey: `checklist-revisions|${templateId}|${token}`, limit: 20 });
  const f = failureText(list.error);
  const latest = list.items.reduce<ChecklistRevision | null>((m, r) => (!m || r.version > m.version ? r : m), null);
  return (
    <View style={{ gap: 16 }}>
      {template ? <InfoCard title={template.name ?? categoryLabel(t, template.category)} subtitle={t('ops.cleaning.template.row', { code: template.code ?? '', version: template.version })} icon="verified" testID="cleaning-template-card" /> : null}
      <SectionHeader title={t('ops.cleaning.revisions.title')} description={t('ops.cleaning.checklist.revisionsDescription')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(r) => r.revisionId}
        renderItem={(r) => (
          <ListRow title={t('ops.cleaning.checklist.revisionRow', { version: r.version, count: r.items.length })} subtitle={time(r.publishedAt)} icon="history" testID={`cleaning-checklist-revision-${r.version}`} />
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
        emptyTitle={t('ops.cleaning.revisions.emptyTitle')}
        testID="cleaning-checklist-revisions"
      />
      {template && canPublishChecklist(p) ? (
        <PublishRevision
          key={`${template.version}|${token}`}
          templateId={templateId}
          version={template.version}
          initial={latest}
          onDone={() => {
            templates.retry();
            setToken((x) => x + 1);
          }}
        />
      ) : null}
    </View>
  );
}

function PublishRevision({ templateId, version, initial, onDone }: { readonly templateId: string; readonly version: number; readonly initial: ChecklistRevision | null; readonly onDone: () => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const [items, setItems] = useState<DraftItem[]>(() => (initial ? initial.items.map((i) => ({ code: i.code, label: i.label, mandatory: i.mandatory })) : [{ code: '', label: '', mandatory: true }]));
  const problem = validateRevisionDraft(items);
  const update = (index: number, patch: Partial<DraftItem>) => setItems((list) => list.map((x, i) => (i === index ? { ...x, ...patch } : x)));
  const action: CleaningAction | null = problem ? null : { kind: 'publishRevision', templateId, version, items };
  return (
    <View style={{ gap: 12 }} testID="cleaning-publish">
      <SectionHeader title={t('ops.cleaning.publish.title')} description={t('ops.cleaning.publish.description')} />
      {items.map((item, index) => (
        <View key={index} style={{ gap: 8 }} testID={`cleaning-publish-item-${index}`}>
          <TextField label={t('ops.cleaning.publish.code', { n: index + 1 })} value={item.code} onChangeText={(v) => update(index, { code: v.toUpperCase() })} autoCapitalize="characters" maxLength={32} required testID={`cleaning-publish-code-${index}`} />
          <TextField label={t('ops.cleaning.publish.label', { n: index + 1 })} value={item.label} onChangeText={(v) => update(index, { label: v })} maxLength={160} required testID={`cleaning-publish-label-${index}`} />
          <Checkbox label={t('ops.cleaning.checklist.mandatory')} checked={item.mandatory} onChange={(m) => update(index, { mandatory: m })} testID={`cleaning-publish-mandatory-${index}`} />
          {items.length > 1 ? <SecondaryButton label={t('ops.cleaning.publish.remove')} onPress={() => setItems((list) => list.filter((_, i) => i !== index))} testID={`cleaning-publish-remove-${index}`} /> : null}
        </View>
      ))}
      {items.length < 64 ? <SecondaryButton label={t('ops.cleaning.publish.add')} icon="add" onPress={() => setItems((list) => [...list, { code: '', label: '', mandatory: false }])} testID="cleaning-publish-add" /> : null}
      {problem ? <InlineMessage tone="info" message={t(problem)} testID="cleaning-publish-problem" /> : null}
      {action ? (
        <OpsActionRunner<CleaningAction, CleaningActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameCleaningAction}
          choices={[{ action, labelKey: 'ops.cleaning.publish.submit', primary: true, confirm: { titleKey: 'ops.cleaning.publish.confirmTitle', messageKey: 'ops.cleaning.publish.confirmBody' }, testID: 'cleaning-publish-submit' }]}
          onConfirmed={onDone}
          onRefresh={onDone}
          refreshing={false}
          testID="cleaning-publish-actions"
        />
      ) : (
        <PrimaryButton label={t('ops.cleaning.publish.submit')} disabled onPress={() => undefined} testID="cleaning-publish-disabled" />
      )}
    </View>
  );
}
