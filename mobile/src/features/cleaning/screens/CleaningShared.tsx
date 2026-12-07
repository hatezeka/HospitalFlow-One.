/**
 * Shared Cleaning building blocks (P16.06 / P16.06.01).
 *
 * Department context comes ONLY from the caller's own published contexts:
 *   worker      GET /cleaning/workers/me                  (cleaning-worker record)
 *   supervisor  GET /cleaning/supervisors/me/departments  (INT-01; cleaning.schedule.manage)
 * A supervisor without a cleaning-worker record is supported as such; no
 * worker identity is created, borrowed or assumed (SD-P16.06-02).
 */
import { useEffect } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { ErrorState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import { useAllPages } from '@/services/pagination/use-all-pages';

import type { CleaningRequestPerspective, CleaningTaskPerspective } from '../../ops/ops-access';
import { useHospitalTimeText, usePageFailureText } from '../../ops/OpsShared';
import { useCleaningApi } from '../cleaning-api';
import type { CleaningDepartment, CleaningRequest, CleaningTask, CleaningWorkerContext } from '../cleaning-contracts';
import { categoryLabel, priorityStatus, requestStatus, taskStatus } from '../cleaning-presentation';

export type CleaningNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly newRequest: (encounterId?: string) => void;
  readonly requests: (perspective: CleaningRequestPerspective) => void;
  readonly request: (requestId: string, perspective: CleaningRequestPerspective) => void;
  readonly tasks: (perspective: CleaningTaskPerspective) => void;
  readonly task: (taskId: string, perspective: CleaningTaskPerspective) => void;
  readonly inspections: () => void;
  readonly schedules: () => void;
  readonly schedule: (scheduleId: string) => void;
  readonly checklists: () => void;
  readonly checklist: (templateId: string) => void;
};

/** Own cleaning-worker context rows (memory only). */
export function useWorkerContext(enabled: boolean) {
  const api = useCleaningApi();
  return useAllPages<CleaningWorkerContext>({ fetchPage: api.workerContextPage, getKey: (w) => `${w.staffId}|${w.departmentId}`, queryKey: enabled ? 'cleaning-worker-context' : null });
}

/** Authorized supervisor departments (INT-01), independent of any worker record. */
export function useSupervisorDepartments(enabled: boolean) {
  const api = useCleaningApi();
  return useAllPages<CleaningDepartment>({ fetchPage: api.supervisorDepartmentsPage, getKey: (d) => d.departmentId, queryKey: enabled ? 'cleaning-supervisor-departments' : null });
}

type DepartmentOption = { readonly departmentId: string; readonly name: string; readonly code?: string };

/**
 * Department choice for one perspective. With exactly one authorized
 * department it is chosen automatically (One Click); with none the screen
 * says so and makes no further request.
 */
export function CleaningDepartmentPicker({
  source,
  value,
  onChange,
  testID,
}: {
  readonly source: 'worker' | 'supervisor';
  readonly value: string | null;
  readonly onChange: (departmentId: string) => void;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const failureText = usePageFailureText();
  const worker = useWorkerContext(source === 'worker');
  const supervisor = useSupervisorDepartments(source === 'supervisor');
  const view = source === 'worker' ? worker : supervisor;
  const options: DepartmentOption[] =
    view.status !== 'ready'
      ? []
      : source === 'worker'
        ? [...new Map((view.items as readonly CleaningWorkerContext[]).map((w) => [w.departmentId, { departmentId: w.departmentId, name: w.departmentName }])).values()]
        : (view.items as readonly CleaningDepartment[]).map((d) => ({ departmentId: d.departmentId, name: d.name, code: d.code }));
  const only = options.length === 1 ? options[0].departmentId : null;
  useEffect(() => {
    if (only && value !== only) onChange(only);
  }, [only, value, onChange]);
  if (view.status === 'error') {
    const f = failureText(view.error);
    return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.retry} testID={`${testID}-error`} />;
  }
  return (
    <View style={{ gap: 8 }}>
      <SelectField
        label={t(source === 'worker' ? 'ops.cleaning.department.worker' : 'ops.cleaning.department.supervisor')}
        requirement="required"
        options={options.map((o) => ({ value: o.departmentId, label: o.name, description: o.code }))}
        value={value}
        onChange={onChange}
        loading={view.status === 'loading'}
        testID={testID}
      />
      {view.status === 'ready' && options.length === 0 ? (
        <InlineMessage tone="info" message={t(source === 'worker' ? 'ops.cleaning.department.noneWorker' : 'ops.cleaning.department.noneSupervisor')} testID={`${testID}-none`} />
      ) : null}
      {view.status === 'ready' && view.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} testID={`${testID}-truncated`} /> : null}
    </View>
  );
}

export function CleaningTaskRow({ task, onOpen, testID }: { readonly task: CleaningTask; readonly onOpen: () => void; readonly testID: string }) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  return (
    <ListRow
      title={t('ops.cleaning.task.rowTitle', { category: categoryLabel(t, task.category), room: task.roomCode, location: task.locationCode })}
      subtitle={t('ops.cleaning.task.rowSubtitle', { priority: priorityStatus(t, task.priority).label, time: time(task.createdAt) })}
      status={taskStatus(t, task.taskStatus)}
      icon="check"
      onPress={onOpen}
      testID={testID}
    />
  );
}

export function CleaningRequestRow({ request, onOpen, testID }: { readonly request: CleaningRequest; readonly onOpen: () => void; readonly testID: string }) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  return (
    <ListRow
      title={t('ops.cleaning.request.rowTitle', { category: categoryLabel(t, request.category), location: request.locationCode })}
      subtitle={t('ops.cleaning.request.rowSubtitle', { progress: taskStatus(t, request.taskStatus).label, time: time(request.createdAt) })}
      status={requestStatus(t, request.status)}
      icon="check"
      onPress={onOpen}
      testID={testID}
    />
  );
}
