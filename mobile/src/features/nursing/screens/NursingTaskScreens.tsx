/**
 * Nursing task inbox, task detail and assignment history (P16.05,
 * MOB-CARE-05/06/07/08/16).
 *
 * The inbox is `listAssignedWorkflowTasks` (server-side status filter, cursor
 * pagination). The detail is `readWorkflowTask`; its lifecycle actions are
 * the published workflow commands, each sent with the task's current
 * `version` and ONE Idempotency-Key per logical action (`ActionRunner`). The
 * patient-assistance context (`listNursingAssistanceAssignments` filtered by
 * request, `readNursingAssignedPatientAssistance`) and the doctor-review
 * escalation (`requestNursingDoctorReview`) are shown only when their own
 * operations may be presented.
 */
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { AuthorizedConversationEntry } from '@/features/communication/ThreadScreen';

import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, FilterChips, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { EmptyState } from '@/design-system/components/StateViews';
import { PriorityIndicator } from '@/design-system/patterns/hospital/HospitalPatterns';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import type { WorkflowTaskStatus } from '@/services/api/lifecycle-values';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useInstantText } from '../../care/use-instant-text';
import { shortRef } from '../../patient/patient-presentation';
import { pageFailure, useApiResource } from '../../patient/patient-state';
import { ResourceStates, SectionTitle, useFailureText } from '../../patient/screens/PatientShared';
import { useNursingApi, type ActionResult, type NursingAction } from '../nursing-api';
import { ESCALATION_REASONS, type AssistanceAssignment, type EscalationReason, type WorkflowTask } from '../nursing-contracts';
import { canAskDoctor, escalationReason, isWorkable, taskActions, taskStatus } from '../nursing-presentation';
import { AssignmentRow } from './NursingHomeScreen';
import { ActionRunner, Caption, NursingScreen, useNursingAccess, type ActionChoice, type NursingNav } from './NursingShared';

// ---------------------------------------------------------------- inbox

const INBOX_FILTERS: readonly WorkflowTaskStatus[] = ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'COMPLETED'];

export function NursingTasksScreen({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  return (
    <NursingScreen nav={nav} requires="tasks" title={t('nursing.tasks.title')} subtitle={t('nursing.tasks.subtitle')} testID="screen-nursing-tasks">
      <TaskInbox nav={nav} />
      <Caption>{t('nursing.priority.notTriage')}</Caption>
      <SecondaryButton label={t('nursing.nav.home')} onPress={nav.home} testID="nursing-tasks-home" />
    </NursingScreen>
  );
}

function TaskInbox({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const [filter, setFilter] = useState<WorkflowTaskStatus[]>([]);
  const status = filter[0] ?? null;
  const list = useCursorPagination<WorkflowTask>({ fetchPage: api.tasksPage(status), getKey: (x) => x.taskId, queryKey: status ?? 'all', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <>
      <FilterChips
        label={t('nursing.tasks.filter')}
        options={INBOX_FILTERS.map((s) => ({ value: s, label: taskStatus(t, s).label }))}
        selected={filter}
        onChange={(next) => setFilter(next.length > 0 ? [next[next.length - 1]] : [])}
        testID="nursing-tasks-filter"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(x) => x.taskId}
        renderItem={(x) => (
          <ListRow
            title={t('nursing.task.rowTitle', { code: x.taskCode })}
            subtitle={t('nursing.task.rowSubtitle', { priority: priorityText(t, x.priority), time: time(x.updatedAt) })}
            status={taskStatus(t, x.status)}
            icon="check"
            onPress={() => nav.task(x.taskId)}
            accessibilityHint={t('nursing.task.openHint')}
            testID={`nursing-task-${x.taskId}`}
          />
        )}
        isInitialLoading={list.isInitialLoading}
        error={list.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        loadMoreError={list.loadMoreError}
        refreshing={list.refreshing}
        refreshError={list.refreshError}
        onLoadMore={list.loadMore}
        onRefresh={list.refresh}
        onRetry={list.retry}
        emptyTitle={t('nursing.tasks.emptyTitle')}
        emptyBody={t('nursing.tasks.emptyBody')}
        testID="nursing-tasks"
      />
      <SecondaryButton label={t('nursing.refresh')} icon="refresh" onPress={list.refresh} disabled={list.refreshing || list.isInitialLoading} testID="nursing-tasks-refresh" />
    </>
  );
}

const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
function priorityText(t: (k: TranslationKey) => string, p: string) {
  return PRIORITIES.includes(p) ? t(`lifecycle.priority.${p}` as TranslationKey) : t('common.unknownValue');
}

// ---------------------------------------------------------------- detail

export function NursingTaskScreen({ nav, taskId }: { readonly nav: NursingNav; readonly taskId: unknown }) {
  const { t } = useI18n();
  return (
    <NursingScreen nav={nav} requires="task" title={t('nursing.task.title')} testID="screen-nursing-task">
      {isBackendUuid(taskId) ? <TaskDetail nav={nav} taskId={taskId} /> : <EmptyState title={t('nursing.notFound.title')} body={t('nursing.notFound.body')} testID="nursing-task-invalid" />}
      <SecondaryButton label={t('nursing.tasks.title')} onPress={nav.tasks} testID="nursing-task-inbox" />
    </NursingScreen>
  );
}

function TaskDetail({ nav, taskId }: { readonly nav: NursingNav; readonly taskId: string }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const task = useApiResource(`task:${taskId}`, () => api.task(taskId));
  return (
    <ResourceStates view={task} testID="nursing-task" notFound={<EmptyState title={t('nursing.notFound.title')} body={t('nursing.notFound.body')} testID="nursing-task-not-found" />}>
      {(data) => <TaskView nav={nav} task={data} reload={task.reload} refreshing={task.status === 'ready' && task.refreshing} />}
    </ResourceStates>
  );
}

type Draft = { readonly reason: EscalationReason | null; readonly destination: string | null; readonly doctor: string | null };
const EMPTY_DRAFT: Draft = { reason: null, destination: null, doctor: null };

const CONFIRM: Partial<Record<NursingAction['kind'], { titleKey: TranslationKey; messageKey: TranslationKey }>> = {
  reject: { titleKey: 'nursing.confirm.reject.title', messageKey: 'nursing.confirm.reject.message' },
  submit: { titleKey: 'nursing.confirm.submit.title', messageKey: 'nursing.confirm.submit.message' },
  complete: { titleKey: 'nursing.confirm.complete.title', messageKey: 'nursing.confirm.complete.message' },
  escalate: { titleKey: 'nursing.confirm.escalate.title', messageKey: 'nursing.confirm.escalate.message' },
  requestReview: { titleKey: 'nursing.confirm.requestReview.title', messageKey: 'nursing.confirm.requestReview.message' },
};

function TaskView({ nav, task, reload, refreshing }: { readonly nav: NursingNav; readonly task: WorkflowTask; readonly reload: () => void; readonly refreshing: boolean }) {
  const { t } = useI18n();
  const time = useInstantText();
  const access = useNursingAccess();
  const api = useNursingApi();
  // Drafts live here, above the version-keyed runner: a conflict or refresh never discards them.
  const [escalation, setEscalation] = useState<Draft>(EMPTY_DRAFT);
  const [review, setReview] = useState<Draft>(EMPTY_DRAFT);
  const [last, setLast] = useState<{ readonly kind: NursingAction['kind']; readonly id: string } | null>(null);

  const withContext = access.can('assignments');
  const ctx = useApiResource(withContext ? `ctx:${task.requestId}` : null, () => api.assignmentsForRequest(task.requestId));
  const row: AssistanceAssignment | null = ctx.status === 'ready' ? (ctx.data.find((r) => r.taskId === task.taskId) ?? null) : null;
  const departments = useApiResource(access.can('departments') ? 'departments' : null, api.departments);
  const wantsDoctor = row !== null && row.reviewId === null && canAskDoctor(task) && access.can('requestReview') && access.can('careTeam');
  const careTeam = useApiResource(wantsDoctor ? `care-team:${row!.encounterId}` : null, () => api.careTeam(row!.encounterId));

  const destinations = [
    ...(task.departmentId ? [task.departmentId] : []),
    ...(departments.status === 'ready' ? departments.data.map((d) => d.departmentId) : []),
  ].filter((id, i, all) => all.indexOf(id) === i);
  const physicians = careTeam.status === 'ready' ? careTeam.data.filter((m) => m.kind === 'PHYSICIAN' && m.endedAt === null) : [];

  const choices: ActionChoice[] = taskActions(task, access.permissions).map((o) => ({
    action: o.action,
    labelKey: o.labelKey,
    primary: o.primary,
    confirm: o.confirm ? (CONFIRM[o.action.kind] ?? null) : null,
    testID: `nursing-action-${o.action.kind}`,
  }));
  const canEscalate = isWorkable(task) && access.can('escalate');
  if (canEscalate) {
    choices.push({
      action: { kind: 'escalate', taskId: task.taskId, version: task.version, destinationDepartmentId: escalation.destination ?? '', reason: escalation.reason ?? 'ASSISTANCE' },
      labelKey: 'nursing.action.escalate',
      primary: false,
      confirm: CONFIRM.escalate!,
      disabled: !escalation.destination || !escalation.reason,
      testID: 'nursing-action-escalate',
    });
  }
  if (wantsDoctor) {
    choices.push({
      action: {
        kind: 'requestReview',
        taskId: task.taskId,
        version: task.version,
        destinationDepartmentId: review.destination ?? '',
        reason: review.reason ?? 'ASSISTANCE',
        doctorStaffId: review.doctor ?? '',
      },
      labelKey: 'nursing.action.requestReview',
      primary: false,
      confirm: CONFIRM.requestReview!,
      disabled: !review.destination || !review.reason || !review.doctor,
      testID: 'nursing-action-requestReview',
    });
  }

  const onConfirmed = useCallback(
    (action: NursingAction, result: ActionResult) => {
      setLast({ kind: action.kind, id: result.id });
      reload();
      if (withContext) ctx.reload();
    },
    // ctx.reload is stable; reload comes from the resource hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reload, withContext],
  );
  const refreshAll = () => {
    reload();
    if (withContext) ctx.reload();
  };

  return (
    <View style={{ gap: 16 }} testID="nursing-task-view">
      <InfoCard title={t('nursing.task.rowTitle', { code: task.taskCode })} status={taskStatus(t, task.status)} icon="check" testID="nursing-task-card">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <PriorityIndicator priority={task.priority} testID="nursing-task-priority" />
        </View>
        <DetailList
          items={[
            { label: t('nursing.task.request'), value: t('patient.ref', { ref: shortRef(task.requestId) }) },
            { label: t('nursing.task.department'), value: task.departmentId ? t('patient.ref', { ref: shortRef(task.departmentId) }) : t('nursing.task.noDepartment') },
            { label: t('nursing.task.verification'), value: task.requiresVerification ? t('nursing.yes') : t('nursing.no') },
            { label: t('nursing.task.version'), value: String(task.version) },
            { label: t('nursing.task.updatedAt'), value: time(task.updatedAt) },
          ]}
        />
      </InfoCard>
      <Caption>{t('nursing.priority.notTriage')}</Caption>

      {last ? (
        <NotificationBanner tone="success" title={t(`nursing.done.${last.kind}` as TranslationKey)} message={t('nursing.done.body')} testID="nursing-task-last" />
      ) : null}
      {last?.kind === 'requestReview' && access.can('review') ? (
        <PrimaryButton label={t('nursing.review.open')} onPress={() => nav.review(last.id)} testID="nursing-open-new-review" />
      ) : null}
      {task.status === 'PENDING_VERIFICATION' ? <InlineMessage tone="info" message={t('nursing.task.awaitingVerification')} testID="nursing-task-awaiting-verification" /> : null}

      {row ? <AuthorizedConversationEntry requestId={row.requestId} /> : null}
      {withContext ? (
        <AssistanceContext nav={nav} view={ctx} row={row} />
      ) : null}

      {canEscalate ? (
        <View style={{ gap: 8 }} testID="nursing-escalation-form">
          <SectionTitle title={t('nursing.escalation.title')} description={t('nursing.escalation.description')} />
          <ReasonAndDestination draft={escalation} onChange={setEscalation} destinations={destinations} testID="nursing-escalation" />
        </View>
      ) : null}

      {row?.reviewId && access.can('review') ? (
        <ListRow title={t('nursing.review.title')} subtitle={t('nursing.review.existing')} icon="team" onPress={() => nav.review(row.reviewId!)} testID="nursing-open-review" />
      ) : null}
      {wantsDoctor ? (
        <View style={{ gap: 8 }} testID="nursing-review-form">
          <SectionTitle title={t('nursing.reviewRequest.title')} description={t('nursing.reviewRequest.description')} />
          <ResourceStates view={careTeam} testID="nursing-care-team" notFound={<InlineMessage tone="info" message={t('nursing.reviewRequest.noPhysician')} />}>
            {() =>
              physicians.length === 0 ? (
                <InlineMessage tone="info" message={t('nursing.reviewRequest.noPhysician')} testID="nursing-review-no-physician" />
              ) : (
                <RadioGroup
                  label={t('nursing.reviewRequest.doctor')}
                  options={physicians.map((p) => ({ value: p.staffId, label: t('nursing.reviewRequest.physicianRef', { ref: shortRef(p.staffId) }), description: t('nursing.reviewRequest.since', { time: time(p.startedAt) }) }))}
                  value={review.doctor}
                  onChange={(doctor) => setReview((d) => ({ ...d, doctor }))}
                  requirement="required"
                  testID="nursing-review-doctor"
                />
              )
            }
          </ResourceStates>
          <ReasonAndDestination draft={review} onChange={setReview} destinations={destinations} testID="nursing-review" />
          <Caption>{t('nursing.reviewRequest.noAutonomy')}</Caption>
        </View>
      ) : null}

      {choices.length > 0 ? (
        <View style={{ gap: 8 }}>
          <SectionTitle title={t('nursing.actions.title')} description={t('nursing.actions.description')} />
          <ActionRunner key={`${task.version}:${task.status}`} choices={choices} onConfirmed={onConfirmed} onRefresh={refreshAll} refreshing={refreshing} testID="nursing-task-actions" />
        </View>
      ) : (
        <InlineMessage tone="info" message={t('nursing.actions.none')} testID="nursing-task-no-actions" />
      )}

      {access.can('escalations') ? <EscalationList taskId={task.taskId} version={task.version} /> : null}
      <SecondaryButton label={t('nursing.refresh')} icon="refresh" onPress={refreshAll} loading={refreshing} testID="nursing-task-refresh" />
    </View>
  );
}

function ReasonAndDestination({
  draft,
  onChange,
  destinations,
  testID,
}: {
  readonly draft: Draft;
  readonly onChange: (update: (d: Draft) => Draft) => void;
  readonly destinations: readonly string[];
  readonly testID: string;
}) {
  const { t } = useI18n();
  return (
    <>
      <RadioGroup
        label={t('nursing.escalation.reason')}
        options={ESCALATION_REASONS.map((r) => ({ value: r, label: escalationReason(t, r) }))}
        value={draft.reason}
        onChange={(reason) => onChange((d) => ({ ...d, reason }))}
        requirement="required"
        testID={`${testID}-reason`}
      />
      {destinations.length === 0 ? (
        <InlineMessage tone="info" message={t('nursing.escalation.noDestination')} testID={`${testID}-no-destination`} />
      ) : (
        <RadioGroup
          label={t('nursing.escalation.destination')}
          options={destinations.map((id) => ({ value: id, label: t('nursing.department.ref', { ref: shortRef(id) }) }))}
          value={draft.destination}
          onChange={(destination) => onChange((d) => ({ ...d, destination }))}
          requirement="required"
          testID={`${testID}-destination`}
        />
      )}
    </>
  );
}

function AssistanceContext({
  nav,
  view,
  row,
}: {
  readonly nav: NursingNav;
  readonly view: Parameters<typeof ResourceStates<readonly AssistanceAssignment[]>>[0]['view'];
  readonly row: AssistanceAssignment | null;
}) {
  const { t } = useI18n();
  const access = useNursingAccess();
  return (
    <View style={{ gap: 8 }} testID="nursing-assistance-context">
      <SectionTitle title={t('nursing.assistance.title')} />
      <ResourceStates view={view} testID="nursing-assistance-rows" notFound={<InlineMessage tone="info" message={t('nursing.assistance.none')} />}>
        {() =>
          row ? (
            <>
              <AssignmentRow a={row} onOpen={() => nav.task(row.taskId)} testID={`nursing-context-assignment-${row.assignmentId}`} />
              {access.can('assistance') ? <AssistanceDescription requestId={row.requestId} /> : null}
            </>
          ) : (
            <InlineMessage tone="info" message={t('nursing.assistance.none')} testID="nursing-assistance-none" />
          )
        }
      </ResourceStates>
    </View>
  );
}

function AssistanceDescription({ requestId }: { readonly requestId: string }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const view = useApiResource(`assistance:${requestId}`, () => api.assistance(requestId));
  return (
    <ResourceStates view={view} testID="nursing-assistance" notFound={<InlineMessage tone="info" message={t('nursing.assistance.unavailable')} />}>
      {(a) => (
        <View style={{ gap: 4 }}>
          <AppText variant="bodyStrong">{t('nursing.assistance.patientWords')}</AppText>
          {a.description ? (
            <AppText testID="nursing-assistance-description">{a.description}</AppText>
          ) : (
            <AppText tone="secondary" testID="nursing-assistance-no-description">
              {t('nursing.assistance.noDescription')}
            </AppText>
          )}
          <Caption>{t('nursing.assistance.notAssessment')}</Caption>
        </View>
      )}
    </ResourceStates>
  );
}

function EscalationList({ taskId, version }: { readonly taskId: string; readonly version: number }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const time = useInstantText();
  const view = useApiResource(`escalations:${taskId}:${version}`, () => api.escalations(taskId));
  return (
    <View style={{ gap: 8 }} testID="nursing-escalations">
      <SectionTitle title={t('nursing.escalations.title')} />
      <ResourceStates view={view} testID="nursing-escalations" notFound={<InlineMessage tone="info" message={t('nursing.escalations.none')} />}>
        {(rows) =>
          rows.length === 0 ? (
            <AppText tone="secondary" testID="nursing-escalations-none">
              {t('nursing.escalations.none')}
            </AppText>
          ) : (
            <View style={{ gap: 8 }}>
              {rows.map((e) => (
                <ListRow
                  key={e.escalationId}
                  title={escalationReason(t, e.reason)}
                  subtitle={t('nursing.escalations.row', { dest: shortRef(e.destinationDepartmentId), time: time(e.createdAt) })}
                  status={e.status === 'RESOLVED' ? { label: t('nursing.escalations.RESOLVED'), tone: 'success' } : e.status === 'OPEN' ? { label: t('nursing.escalations.OPEN'), tone: 'warning' } : { label: t('common.unknownValue'), tone: 'neutral' }}
                  icon="history"
                  testID={`nursing-escalation-${e.escalationId}`}
                />
              ))}
            </View>
          )
        }
      </ResourceStates>
    </View>
  );
}

// ---------------------------------------------------------------- history

export function NursingHistoryScreen({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  return (
    <NursingScreen nav={nav} requires="assignments" title={t('nursing.history.title')} subtitle={t('nursing.history.subtitle')} testID="screen-nursing-history">
      <History nav={nav} />
      <SecondaryButton label={t('nursing.nav.home')} onPress={nav.home} testID="nursing-history-home" />
    </NursingScreen>
  );
}

function History({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const failureText = useFailureText();
  const list = useCursorPagination<AssistanceAssignment>({ fetchPage: api.assignmentsPage('history'), getKey: (a) => a.assignmentId, queryKey: 'history', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={(a) => a.assignmentId}
      renderItem={(a) => <AssignmentRow a={a} onOpen={() => nav.task(a.taskId)} testID={`nursing-history-${a.assignmentId}`} />}
      isInitialLoading={list.isInitialLoading}
      error={list.error}
      errorMessage={f.message}
      errorRequestId={f.requestId}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      loadMoreError={list.loadMoreError}
      onLoadMore={list.loadMore}
      onRetry={list.retry}
      emptyTitle={t('nursing.history.emptyTitle')}
      emptyBody={t('nursing.history.emptyBody')}
      testID="nursing-history"
    />
  );
}

