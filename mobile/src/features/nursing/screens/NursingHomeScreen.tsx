/**
 * Nurse home (P16.05, MOB-CARE-04/05/06).
 *
 * Own nursing context (`readOwnNursingContext`), own department assignments
 * (`listOwnNursingDepartmentAssignments`) and the current patient-assistance
 * assignments (`listNursingAssistanceAssignments`, scope=current). Each
 * section depends on its own published operation and is shown only when that
 * operation may be presented. No names are invented: the contract publishes a
 * staff code, roles and identifiers only.
 */
import { View } from 'react-native';

import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { SecondaryButton } from '@/design-system/components/Button';
import { useI18n } from '@/localization/LocalizationProvider';
import { useReady } from '@/navigation/screens/WorkspaceScreens';
import { visibleWorkspaces } from '@/navigation/workspace-catalog';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useInstantText } from '../../care/use-instant-text';
import { shortRef } from '../../patient/patient-presentation';
import { pageFailure, useApiResource } from '../../patient/patient-state';
import { ResourceStates, SectionTitle, useFailureText } from '../../patient/screens/PatientShared';
import { useNursingApi } from '../nursing-api';
import type { AssistanceAssignment, NursingDepartment } from '../nursing-contracts';
import { assignmentStatus, nursingRole, taskStatus } from '../nursing-presentation';
import { Caption, NursingScreen, useNursingAccess, type NursingNav } from './NursingShared';

export function NursingHomeScreen({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  const access = useNursingAccess();
  // Members with more than one workspace keep the P16.03 way back to the chooser.
  const several = visibleWorkspaces(useReady()?.permissions ?? null).length > 1;
  return (
    <NursingScreen nav={nav} requires="context" title={t('nursing.home.title')} subtitle={t('nursing.home.subtitle')} testID="screen-nursing-home">
      {several ? <SecondaryButton label={t('nav.home')} onPress={nav.chooser} testID="workspace-home" /> : null}
      <OwnContext />
      <View style={{ gap: 8 }} accessibilityRole="list" testID="nursing-links">
        {access.can('tasks') ? <ListRow title={t('nursing.tasks.title')} subtitle={t('nursing.tasks.subtitle')} icon="check" onPress={nav.tasks} testID="nursing-link-tasks" /> : null}
        {access.can('patients') ? (
          <ListRow title={t('nursing.patients.title')} subtitle={t('nursing.patients.subtitle')} icon="bed" onPress={nav.patients} testID="nursing-link-patients" />
        ) : null}
        {access.can('assignments') ? (
          <ListRow title={t('nursing.history.title')} subtitle={t('nursing.history.subtitle')} icon="history" onPress={nav.history} testID="nursing-link-history" />
        ) : null}
      </View>
      {access.can('assignments') ? <CurrentAssignments nav={nav} /> : null}
      {access.can('departments') ? <Departments /> : null}
      <Caption>{t('nursing.presentationOnly')}</Caption>
    </NursingScreen>
  );
}

function OwnContext() {
  const { t } = useI18n();
  const api = useNursingApi();
  const view = useApiResource('nursing-context', api.context);
  return (
    <ResourceStates
      view={view}
      testID="nursing-context"
      notFound={<InlineMessage tone="info" message={t('nursing.context.missing')} testID="nursing-context-missing" />}>
      {(c) => (
        <InfoCard title={t('nursing.context.staffCode', { code: c.staffCode })} icon="person" testID="nursing-context-card">
          <DetailList items={[{ label: t('nursing.context.roles'), value: c.roles.map((r) => nursingRole(t, r)).join(', ') }]} />
        </InfoCard>
      )}
    </ResourceStates>
  );
}

export function AssignmentRow({ a, onOpen, testID }: { readonly a: AssistanceAssignment; readonly onOpen: () => void; readonly testID: string }) {
  const { t } = useI18n();
  const time = useInstantText();
  return (
    <ListRow
      title={t('nursing.assignment.rowTitle', { ref: shortRef(a.requestId) })}
      subtitle={t('nursing.assignment.rowSubtitle', { task: taskStatus(t, a.taskStatus).label, time: time(a.assignedAt) })}
      status={assignmentStatus(t, a.assignmentStatus)}
      icon="pending"
      onPress={onOpen}
      accessibilityHint={t('nursing.assignment.openHint')}
      testID={testID}
    />
  );
}

function CurrentAssignments({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const failureText = useFailureText();
  const list = useCursorPagination<AssistanceAssignment>({ fetchPage: api.assignmentsPage('current'), getKey: (a) => a.assignmentId, queryKey: 'current', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle title={t('nursing.assignments.title')} description={t('nursing.assignments.scope')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(a) => a.assignmentId}
        renderItem={(a) => <AssignmentRow a={a} onOpen={() => nav.task(a.taskId)} testID={`nursing-assignment-${a.assignmentId}`} />}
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
        emptyTitle={t('nursing.assignments.emptyTitle')}
        emptyBody={t('nursing.assignments.emptyBody')}
        testID="nursing-assignments"
      />
    </View>
  );
}

function Departments() {
  const { t } = useI18n();
  const api = useNursingApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const list = useCursorPagination<NursingDepartment>({ fetchPage: api.departmentsPage, getKey: (d) => d.assignmentId, queryKey: 'departments', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle title={t('nursing.departments.title')} description={t('nursing.departments.scope')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(d) => d.assignmentId}
        renderItem={(d) => (
          <ListRow
            title={t('nursing.department.ref', { ref: shortRef(d.departmentId) })}
            subtitle={
              d.wardId
                ? t('nursing.department.wardSince', { ward: shortRef(d.wardId), time: time(d.startedAt) })
                : t('nursing.department.since', { time: time(d.startedAt) })
            }
            icon="team"
            testID={`nursing-department-${d.assignmentId}`}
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
        emptyTitle={t('nursing.departments.emptyTitle')}
        emptyBody={t('nursing.departments.emptyBody')}
        testID="nursing-departments"
      />
      <Caption>{t('nursing.namesUnavailable')}</Caption>
    </View>
  );
}
