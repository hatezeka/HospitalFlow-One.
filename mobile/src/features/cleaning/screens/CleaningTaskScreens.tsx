/**
 * Cleaning tasks (P16.06 MOB-OPS-12..15; P16.06.01 SD-P16.06-01/02).
 *
 *  worker      own tasks in an own department (`/workers/me`): respond to an
 *              offer, start, record IMMUTABLE checklist evidence, submit
 *  supervisor  tasks of an authorized department (INT-01 supervisor context,
 *              no worker record needed): assign / reassign, priority (ALL
 *              three priority permissions), independent inspection
 *              (approve / reject with a structured reason → corrective
 *              attempt), close or cancel
 *
 * Exact relationships are kept: task → current assignment → attempt →
 * checklist revision → item results. A rejected attempt keeps its failed
 * evidence; the corrective attempt starts empty on the SAME revision.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import type { CommandChoice } from '../../care/CommandRunner';
import {
  canChangeCleaningPriority,
  canCleaningTaskPerspective,
  canOp,
  canSupervisorContext,
  canWorkerContext,
  missingCodes,
  type CleaningTaskPerspective,
} from '../../ops/ops-access';
import { Caption, OpsActionRunner, OpsScreen, SectionHeader, useHospitalTimeText, useOpsReady, usePageFailureText } from '../../ops/OpsShared';
import { shortRef } from '../../patient/patient-presentation';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { sameCleaningAction, useCleaningApi, type CleaningAction, type CleaningActionResult } from '../cleaning-api';
import {
  ITEM_OUTCOMES,
  PRIORITIES,
  REJECTION_REASONS,
  TASK_STATUSES,
  type CleaningAssignment,
  type CleaningAttempt,
  type CleaningPriority,
  type CleaningTask,
  type CleaningTaskStatus,
  type CleaningWorker,
  type ItemOutcome,
  type RejectionReason,
  type TaskChecklist,
} from '../cleaning-contracts';
import {
  categoryLabel,
  currentAssignment,
  inspectedAttempt,
  mandatoryPassed,
  mandatoryRecorded,
  offeredTaskCommands,
  priorityStatus,
  requestStatus,
  taskStatus,
  type TaskCommand,
} from '../cleaning-presentation';
import { RequestHistory } from './CleaningRequestScreens';
import { CleaningDepartmentPicker, CleaningTaskRow, useWorkerContext, type CleaningNav } from './CleaningShared';

type Choice = CommandChoice<CleaningAction>;
const parseTaskPerspective = (v: unknown): CleaningTaskPerspective | null => (v === 'worker' || v === 'supervisor' ? v : null);
const canTaskPerspective = (p: Parameters<typeof canOp>[0], persp: CleaningTaskPerspective) =>
  canCleaningTaskPerspective(p, persp) && (persp === 'worker' ? canWorkerContext(p) : canSupervisorContext(p));

// ---------------------------------------------------------------- task lists

export function CleaningTasksScreen({ nav, perspective }: { readonly nav: CleaningNav; readonly perspective: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const persp = parseTaskPerspective(perspective);
  const allowed = persp !== null && canTaskPerspective(p, persp);
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={allowed} title={t(persp === 'supervisor' ? 'ops.cleaning.supervisor.title' : 'ops.cleaning.worker.title')} testID="screen-cleaning-tasks">
      {allowed ? (
        <>
          <CleaningDepartmentPicker source={persp!} value={departmentId} onChange={setDepartmentId} testID="cleaning-tasks-department" />
          {departmentId ? <TaskList key={departmentId} nav={nav} departmentId={departmentId} perspective={persp!} /> : null}
        </>
      ) : null}
    </OpsScreen>
  );
}

function TaskList({ nav, departmentId, perspective }: { readonly nav: CleaningNav; readonly departmentId: string; readonly perspective: CleaningTaskPerspective }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const failureText = usePageFailureText();
  const [status, setStatus] = useState<CleaningTaskStatus | null>(null);
  const list = useCursorPagination<CleaningTask>({
    fetchPage: api.tasksPage(departmentId, perspective, status),
    getKey: (x) => x.taskId,
    queryKey: `tasks|${departmentId}|${perspective}|${status ?? 'all'}`,
    limit: 20,
  });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }}>
      <SelectField<CleaningTaskStatus | 'ALL'>
        label={t('ops.cleaning.taskFilter')}
        options={[{ value: 'ALL', label: t('ops.appointment.statusFilter.all') }, ...TASK_STATUSES.map((s) => ({ value: s, label: taskStatus(t, s).label }))]}
        value={status ?? 'ALL'}
        onChange={(v) => setStatus(v === 'ALL' ? null : v)}
        testID="cleaning-tasks-filter"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(x) => x.taskId}
        renderItem={(x) => <CleaningTaskRow task={x} onOpen={() => nav.task(x.taskId, perspective)} testID={`cleaning-task-${x.taskId}`} />}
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
        emptyTitle={t('ops.cleaning.tasks.emptyTitle')}
        emptyBody={t('ops.cleaning.tasks.emptyBody')}
        testID="cleaning-tasks"
      />
    </View>
  );
}

export function CleaningInspectionsScreen({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const allowed = canSupervisorContext(p) && canOp(p, 'listPendingCleaningInspections');
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={allowed} title={t('ops.cleaning.inspections.title')} subtitle={t('ops.cleaning.inspections.scope')} testID="screen-cleaning-inspections">
      {allowed ? (
        <>
          <CleaningDepartmentPicker source="supervisor" value={departmentId} onChange={setDepartmentId} testID="cleaning-inspections-department" />
          {departmentId ? <InspectionList key={departmentId} nav={nav} departmentId={departmentId} /> : null}
        </>
      ) : null}
    </OpsScreen>
  );
}

function InspectionList({ nav, departmentId }: { readonly nav: CleaningNav; readonly departmentId: string }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const failureText = usePageFailureText();
  const list = useCursorPagination<CleaningTask>({ fetchPage: api.inspectionsPage(departmentId), getKey: (x) => x.taskId, queryKey: `inspections|${departmentId}`, limit: 20 });
  const f = failureText(list.error);
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={(x) => x.taskId}
      renderItem={(x) => <CleaningTaskRow task={x} onOpen={() => nav.task(x.taskId, 'supervisor')} testID={`cleaning-inspection-${x.taskId}`} />}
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
      emptyTitle={t('ops.cleaning.inspections.emptyTitle')}
      emptyBody={t('ops.cleaning.inspections.emptyBody')}
      testID="cleaning-inspections"
    />
  );
}

// ---------------------------------------------------------------- task detail

export function CleaningTaskScreen({ nav, taskId, perspective }: { readonly nav: CleaningNav; readonly taskId: string | undefined; readonly perspective: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const persp = parseTaskPerspective(perspective);
  const valid = isBackendUuid(taskId) && persp !== null && canTaskPerspective(p, persp);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={valid} title={t('ops.cleaning.task.title')} testID="screen-cleaning-task">
      {valid ? <TaskDetail taskId={taskId as string} perspective={persp!} /> : null}
    </OpsScreen>
  );
}

function TaskDetail({ taskId, perspective }: { readonly taskId: string; readonly perspective: CleaningTaskPerspective }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const [token, setToken] = useState(0);
  const view = useApiResource(`cleaning-task|${taskId}|${perspective}`, () => api.task(taskId, perspective));
  // Re-read the task (kept visible while refreshing) and every dependent list.
  const refresh = () => {
    view.reload();
    setToken((x) => x + 1);
  };
  return (
    <ResourceStates view={view} testID="cleaning-task" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ops.cleaning.task.notFound')} testID="cleaning-task-not-found" />}>
      {(task) => <TaskBody task={task} perspective={perspective} token={token} onRefresh={refresh} />}
    </ResourceStates>
  );
}

function TaskBody({ task, perspective, token, onRefresh }: { readonly task: CleaningTask; readonly perspective: CleaningTaskPerspective; readonly token: number; readonly onRefresh: () => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const time = useHospitalTimeText();
  const { permissions: p } = useOpsReady();
  const assignments = useAllPages<CleaningAssignment>({ fetchPage: api.assignmentsPage(task.taskId, perspective), getKey: (a) => a.assignmentId, queryKey: `assignments|${task.taskId}|${perspective}|${token}` });
  const attempts = useAllPages<CleaningAttempt>({ fetchPage: api.attemptsPage(task.taskId, perspective), getKey: (a) => a.attemptId, queryKey: `attempts|${task.taskId}|${perspective}|${token}` });
  const workerContext = useWorkerContext(canWorkerContext(p));
  const attemptList = attempts.status === 'ready' ? attempts.items : [];
  const inspected = inspectedAttempt(attemptList);
  const checklistAttempt = task.attemptId ?? inspected?.attemptId ?? null;
  const checklist = useApiResource(`checklist|${task.taskId}|${perspective}|${checklistAttempt ?? '-'}|${token}`, () => api.checklist(task.taskId, perspective, checklistAttempt));
  const assignment = assignments.status === 'ready' ? currentAssignment(task, assignments.items) : null;
  const ownStaffIds = workerContext.status === 'ready' ? workerContext.items.map((w) => w.staffId) : [];
  const list = checklist.status === 'ready' ? checklist.data : null;
  const commands = offeredTaskCommands(p, { perspective, task, assignment, attempt: inspected, checklist: list, ownStaffIds });
  return (
    <View style={{ gap: 16 }}>
      <InfoCard
        title={t('ops.cleaning.task.rowTitle', { category: categoryLabel(t, task.category), room: task.roomCode, location: task.locationCode })}
        subtitle={t('ops.cleaning.task.ref', { ref: shortRef(task.taskId) })}
        status={taskStatus(t, task.taskStatus)}
        icon="check"
        testID="cleaning-task-card">
        <DetailList
          items={[
            { label: t('ops.cleaning.request.priority'), value: priorityStatus(t, task.priority).label },
            { label: t('ops.cleaning.task.request'), value: requestStatus(t, task.requestStatus).label },
            { label: t('ops.cleaning.request.created'), value: time(task.createdAt) },
            { label: t('ops.cleaning.task.assignee'), value: assignment ? t(`ops.cleaning.assignment.${assignment.status}` as TranslationKey) : t('ops.cleaning.task.unassigned') },
          ]}
        />
      </InfoCard>
      <StateNotice task={task} />
      {checklist.status === 'ready' ? <ChecklistSection checklist={checklist.data} task={task} canRecord={commands.includes('record')} onChanged={onRefresh} /> : null}
      {checklist.status === 'error' ? <InlineMessage tone="warning" message={t('ops.cleaning.checklist.unavailable')} testID="cleaning-checklist-unavailable" /> : null}
      <TaskCommands task={task} perspective={perspective} commands={commands} assignment={assignment} checklist={list} onChanged={onRefresh} />
      {perspective === 'supervisor' && !canChangeCleaningPriority(p) && canOp(p, 'listCleaningTasks') ? <PriorityExplanation /> : null}
      <AttemptHistory attempts={attemptList} />
      {canOp(p, 'listCleaningRequestHistory') ? <RequestHistory key={token} requestId={task.requestId} /> : null}
    </View>
  );
}

function StateNotice({ task }: { readonly task: CleaningTask }) {
  const { t } = useI18n();
  if (task.taskStatus === 'PENDING_VERIFICATION') return <InlineMessage tone="info" message={t('ops.cleaning.submittedNotVerified')} testID="cleaning-state-submitted" />;
  if (task.taskStatus === 'VERIFIED') return <InlineMessage tone="info" message={t('ops.cleaning.verifiedNotClosed')} testID="cleaning-state-verified" />;
  if (task.taskStatus === 'COMPLETED') return <InlineMessage tone="info" message={t('ops.cleaning.completedNoBed')} testID="cleaning-state-completed" />;
  return null;
}

/** SD-P16.06-01: the action is hidden unless ALL three priority permissions are held; say which are missing. */
function PriorityExplanation() {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const missing = missingCodes(p, 'changeCleaningPriority');
  if (missing.length === 0) return null;
  return <Caption testID="cleaning-priority-unavailable">{t('ops.cleaning.priority.unavailable', { codes: missing.join(', ') })}</Caption>;
}

function ChecklistSection({ checklist, task, canRecord, onChanged }: { readonly checklist: TaskChecklist; readonly task: CleaningTask; readonly canRecord: boolean; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const time = useHospitalTimeText();
  const [itemId, setItemId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ItemOutcome | null>(null);
  const item = checklist.items.find((i) => i.itemId === itemId && i.outcome === null) ?? null;
  const attemptId = checklist.attemptId;
  return (
    <View style={{ gap: 8 }} testID="cleaning-checklist">
      <SectionHeader title={t('ops.cleaning.checklist.title', { revision: checklist.revision })} description={t('ops.cleaning.checklist.description')} />
      {checklist.items.map((i) => (
        <ListRow
          key={i.itemId}
          title={`${i.position}. ${i.label}`}
          subtitle={[i.mandatory ? t('ops.cleaning.checklist.mandatory') : t('ops.cleaning.checklist.optional'), i.recordedAt ? time(i.recordedAt) : null].filter(Boolean).join(' · ')}
          status={
            i.outcome
              ? { label: t(`ops.cleaning.outcome.${i.outcome}` as TranslationKey), tone: i.outcome === 'PASS' ? 'success' : i.outcome === 'FAILED' ? 'error' : 'neutral' }
              : itemId === i.itemId
                ? { label: t('ops.selected'), tone: 'info' }
                : { label: t('ops.cleaning.outcome.none'), tone: 'warning' }
          }
          icon={i.outcome ? 'success' : 'neutral'}
          onPress={canRecord && i.outcome === null ? () => { setItemId(i.itemId); setOutcome(null); } : undefined}
          testID={`cleaning-item-${i.code}`}
        />
      ))}
      <ChecklistProgress checklist={checklist} />
      {canRecord && item && attemptId ? (
        <View style={{ gap: 8 }} testID="cleaning-record">
          <RadioGroup<ItemOutcome>
            label={t('ops.cleaning.outcome.label', { item: item.label })}
            layout="chips"
            options={ITEM_OUTCOMES.filter((o) => !item.mandatory || o !== 'NOT_APPLICABLE').map((o) => ({ value: o, label: t(`ops.cleaning.outcome.${o}` as TranslationKey) }))}
            value={outcome}
            onChange={setOutcome}
            requirement="required"
            testID="cleaning-record-outcome"
          />
          {outcome ? (
            <OpsActionRunner<CleaningAction, CleaningActionResult>
              key={`${item.itemId}|${outcome}|${task.taskVersion}`}
              run={api.run}
              same={sameCleaningAction}
              choices={[{ action: { kind: 'recordItem', taskId: task.taskId, attemptId, itemId: item.itemId, version: task.taskVersion, outcome }, labelKey: 'ops.cleaning.cmd.record', primary: true, confirm: null, testID: 'cleaning-cmd-record' }]}
              onConfirmed={() => {
                setItemId(null);
                onChanged();
              }}
              onRefresh={onChanged}
              refreshing={false}
              testID="cleaning-record-actions"
            />
          ) : null}
          <Caption>{t('ops.cleaning.checklist.immutable')}</Caption>
        </View>
      ) : null}
    </View>
  );
}

function ChecklistProgress({ checklist }: { readonly checklist: TaskChecklist }) {
  const { t } = useI18n();
  const mandatory = checklist.items.filter((i) => i.mandatory);
  const recorded = mandatory.filter((i) => i.outcome !== null).length;
  return (
    <InlineMessage
      tone={mandatoryPassed(checklist) ? 'success' : mandatoryRecorded(checklist) ? 'warning' : 'info'}
      message={t('ops.cleaning.checklist.progress', { recorded, total: mandatory.length })}
      testID="cleaning-checklist-progress"
    />
  );
}

const CMD_LABEL: Readonly<Record<TaskCommand, TranslationKey>> = {
  accept: 'ops.cleaning.cmd.accept',
  decline: 'ops.cleaning.cmd.decline',
  start: 'ops.cleaning.cmd.start',
  record: 'ops.cleaning.cmd.record',
  submit: 'ops.cleaning.cmd.submit',
  assign: 'ops.cleaning.cmd.assign',
  priority: 'ops.cleaning.cmd.priority',
  approve: 'ops.cleaning.cmd.approve',
  reject: 'ops.cleaning.cmd.reject',
  close: 'ops.cleaning.cmd.close',
  cancel: 'ops.cleaning.cmd.cancel',
};

function TaskCommands({
  task,
  perspective,
  commands,
  assignment,
  checklist,
  onChanged,
}: {
  readonly task: CleaningTask;
  readonly perspective: CleaningTaskPerspective;
  readonly commands: readonly TaskCommand[];
  readonly assignment: CleaningAssignment | null;
  readonly checklist: TaskChecklist | null;
  readonly onChanged: () => void;
}) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const [reason, setReason] = useState<RejectionReason | null>(null);
  const [priority, setPriority] = useState<CleaningPriority | null>(null);
  const [workerId, setWorkerId] = useState<string | null>(null);
  const v = task.taskVersion;
  const choices: Choice[] = [];
  const confirm = (c: TaskCommand) => ({ titleKey: `ops.cleaning.cmd.${c}.title` as TranslationKey, messageKey: `ops.cleaning.cmd.${c}.body` as TranslationKey });
  for (const c of commands) {
    const testID = `cleaning-cmd-${c}`;
    if ((c === 'accept' || c === 'decline') && assignment) choices.push({ action: { kind: 'respond', assignmentId: assignment.assignmentId, version: v, accept: c === 'accept' }, labelKey: CMD_LABEL[c], primary: c === 'accept', confirm: c === 'decline' ? confirm(c) : null, testID });
    if (c === 'start') choices.push({ action: { kind: 'start', taskId: task.taskId, version: v }, labelKey: CMD_LABEL[c], primary: true, confirm: null, testID });
    if (c === 'submit') choices.push({ action: { kind: 'submit', taskId: task.taskId, version: v }, labelKey: CMD_LABEL[c], primary: true, confirm: confirm(c), testID });
    if (c === 'approve') choices.push({ action: { kind: 'approve', taskId: task.taskId, version: v }, labelKey: CMD_LABEL[c], primary: true, confirm: confirm(c), testID });
    if (c === 'reject')
      choices.push({ action: { kind: 'reject', taskId: task.taskId, version: v, reason: reason ?? 'WORK_INCOMPLETE' }, labelKey: CMD_LABEL[c], primary: false, disabled: reason === null, confirm: confirm(c), testID });
    if (c === 'close') choices.push({ action: { kind: 'finish', requestId: task.requestId, cancel: false, taskVersion: v, requestVersion: task.requestVersion }, labelKey: CMD_LABEL[c], primary: true, confirm: confirm(c), testID });
    if (c === 'cancel') choices.push({ action: { kind: 'finish', requestId: task.requestId, cancel: true, taskVersion: v, requestVersion: task.requestVersion }, labelKey: CMD_LABEL[c], primary: false, confirm: confirm(c), testID });
    if (c === 'priority' && priority && priority !== task.priority)
      choices.push({ action: { kind: 'priority', taskId: task.taskId, priority, taskVersion: v, requestVersion: task.requestVersion }, labelKey: CMD_LABEL[c], primary: false, confirm: null, testID });
    if (c === 'assign' && workerId)
      choices.push({
        action: { kind: 'assign', taskId: task.taskId, version: v, workerId, replaceActive: assignment !== null && (assignment.status === 'OFFERED' || assignment.status === 'ACCEPTED') },
        labelKey: assignment ? 'ops.cleaning.cmd.reassign' : CMD_LABEL[c],
        primary: false,
        confirm: assignment ? confirm('assign') : null,
        testID,
      });
  }
  if (commands.length === 0) return <Caption testID="cleaning-actions-none">{t('ops.actions.none')}</Caption>;
  return (
    <View style={{ gap: 12 }} testID="cleaning-commands">
      <SectionHeader title={t('ops.actions.title')} description={t(perspective === 'worker' ? 'ops.cleaning.actions.worker' : 'ops.cleaning.actions.supervisor')} />
      {commands.includes('assign') ? <WorkerSelect departmentId={task.departmentId} value={workerId} onChange={setWorkerId} /> : null}
      {commands.includes('priority') ? (
        <RadioGroup<CleaningPriority> label={t('ops.cleaning.priority.label')} layout="chips" options={PRIORITIES.map((x) => ({ value: x, label: priorityStatus(t, x).label }))} value={priority ?? task.priority} onChange={setPriority} testID="cleaning-priority" />
      ) : null}
      {commands.includes('reject') ? (
        <RadioGroup<RejectionReason> label={t('ops.cleaning.reject.reason')} options={REJECTION_REASONS.map((r) => ({ value: r, label: t(`ops.cleaning.rejection.${r}` as TranslationKey) }))} value={reason} onChange={setReason} testID="cleaning-reject-reason" />
      ) : null}
      {commands.includes('reject') && !commands.includes('approve') && task.taskStatus === 'PENDING_VERIFICATION' ? (
        <InlineMessage tone="warning" message={t('ops.cleaning.approve.blocked')} testID="cleaning-approve-blocked" />
      ) : null}
      {commands.includes('submit') === false && perspective === 'worker' && task.taskStatus === 'IN_PROGRESS' && !mandatoryRecorded(checklist) ? (
        <InlineMessage tone="info" message={t('ops.cleaning.submit.blocked')} testID="cleaning-submit-blocked" />
      ) : null}
      {choices.length > 0 ? (
        <OpsActionRunner<CleaningAction, CleaningActionResult>
          key={`${task.taskId}:${task.taskVersion}:${task.requestVersion}`}
          run={api.run}
          same={sameCleaningAction}
          choices={choices}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="cleaning-actions"
        />
      ) : null}
    </View>
  );
}

function WorkerSelect({ departmentId, value, onChange }: { readonly departmentId: string; readonly value: string | null; readonly onChange: (id: string) => void }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const view = useAllPages<CleaningWorker>({ fetchPage: api.workersPage(departmentId), getKey: (w) => w.staffId, queryKey: `workers|${departmentId}` });
  const items = view.status === 'ready' ? view.items : [];
  return (
    <View style={{ gap: 8 }}>
      <SelectField
        label={t('ops.cleaning.assign.worker')}
        requirement="required"
        options={items.map((w) => ({ value: w.staffId, label: w.staffCode, description: w.departmentName }))}
        value={value}
        onChange={onChange}
        loading={view.status === 'loading'}
        helperText={view.status === 'ready' && items.length === 0 ? t('ops.cleaning.assign.none') : undefined}
        testID="cleaning-assign-worker"
      />
      {view.status === 'ready' && view.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
    </View>
  );
}

/** Every attempt with its own outcome; rejected evidence is shown, never overwritten. */
function AttemptHistory({ attempts }: { readonly attempts: readonly CleaningAttempt[] }) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  if (attempts.length === 0) return null;
  const sorted = [...attempts].sort((a, b) => b.attemptNumber - a.attemptNumber);
  return (
    <View style={{ gap: 8 }} testID="cleaning-attempts">
      <SectionHeader title={t('ops.cleaning.attempts.title')} description={t('ops.cleaning.attempts.description')} />
      {sorted.map((a) => (
        <ListRow
          key={a.attemptId}
          title={t('ops.cleaning.attempt.title', { number: a.attemptNumber })}
          subtitle={[
            t('ops.cleaning.attempt.opened', { time: time(a.openedAt) }),
            a.correctsVerificationId ? t('ops.cleaning.attempt.corrective') : null,
            a.rejectionReason ? t(`ops.cleaning.rejection.${a.rejectionReason}` as TranslationKey) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          status={a.inspectionStatus ? { label: t(`ops.cleaning.inspection.${a.inspectionStatus}` as TranslationKey), tone: a.inspectionStatus === 'APPROVED' ? 'success' : a.inspectionStatus === 'REJECTED' ? 'error' : 'info' } : undefined}
          icon="history"
          testID={`cleaning-attempt-${a.attemptNumber}`}
        />
      ))}
    </View>
  );
}
