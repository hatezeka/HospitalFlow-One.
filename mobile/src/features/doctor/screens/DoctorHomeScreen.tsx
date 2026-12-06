/**
 * Doctor home (P16.05, MOB-CARE-09): own professional context
 * (`readOwnDoctorContext`), department assignments
 * (`listOwnDoctorDepartmentAssignments`) and specializations
 * (`listOwnDoctorSpecializations`), with links to the review inbox, the
 * review history and the assigned patients. Only what the contract publishes
 * is shown; specialization names are published, department names are not.
 */
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { useI18n } from '@/localization/LocalizationProvider';
import { useReady } from '@/navigation/screens/WorkspaceScreens';
import { visibleWorkspaces } from '@/navigation/workspace-catalog';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useInstantText } from '../../care/use-instant-text';
import { shortRef } from '../../patient/patient-presentation';
import { pageFailure, useApiResource } from '../../patient/patient-state';
import { ResourceStates, SectionTitle, useFailureText } from '../../patient/screens/PatientShared';
import { useDoctorApi } from '../doctor-api';
import type { DoctorDepartment, DoctorSpecialization } from '../doctor-contracts';
import { Caption, DoctorScreen, useDoctorAccess, type DoctorNav } from './DoctorShared';

export function DoctorHomeScreen({ nav }: { readonly nav: DoctorNav }) {
  const { t } = useI18n();
  const access = useDoctorAccess();
  const several = visibleWorkspaces(useReady()?.permissions ?? null).length > 1;
  return (
    <DoctorScreen nav={nav} requires="context" title={t('doctor.home.title')} subtitle={t('doctor.home.subtitle')} testID="screen-doctor-home">
      {several ? <SecondaryButton label={t('nav.home')} onPress={nav.chooser} testID="workspace-home" /> : null}
      <OwnContext />
      <View style={{ gap: 8 }} accessibilityRole="list" testID="doctor-links">
        {access.can('inbox') ? <ListRow title={t('doctor.inbox.title')} subtitle={t('doctor.inbox.subtitle')} icon="check" onPress={nav.inbox} testID="doctor-link-inbox" /> : null}
        {access.can('history') ? (
          <ListRow title={t('doctor.history.title')} subtitle={t('doctor.history.subtitle')} icon="history" onPress={nav.history} testID="doctor-link-history" />
        ) : null}
        {access.can('patients') ? (
          <ListRow title={t('doctor.patients.title')} subtitle={t('doctor.patients.subtitle')} icon="bed" onPress={nav.patients} testID="doctor-link-patients" />
        ) : null}
      </View>
      {access.can('departments') ? <Departments /> : null}
      {access.can('specializations') ? <Specializations /> : null}
      <Caption>{t('doctor.presentationOnly')}</Caption>
    </DoctorScreen>
  );
}

function OwnContext() {
  const { t } = useI18n();
  const api = useDoctorApi();
  const view = useApiResource('doctor-context', api.context);
  return (
    <ResourceStates view={view} testID="doctor-context" notFound={<InlineMessage tone="info" message={t('doctor.context.missing')} testID="doctor-context-missing" />}>
      {(c) => (
        <InfoCard title={t('doctor.context.staffCode', { code: c.staffCode })} icon="person" testID="doctor-context-card">
          <DetailList items={[{ label: t('doctor.context.role'), value: t('doctor.role.DOCTOR') }]} />
        </InfoCard>
      )}
    </ResourceStates>
  );
}

function Departments() {
  const { t } = useI18n();
  const api = useDoctorApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const list = useCursorPagination<DoctorDepartment>({ fetchPage: api.departmentsPage, getKey: (d) => d.assignmentId, queryKey: 'doctor-departments', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle title={t('doctor.departments.title')} description={t('doctor.departments.scope')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(d) => d.assignmentId}
        renderItem={(d) => (
          <ListRow
            title={t('doctor.department.ref', { ref: shortRef(d.departmentId) })}
            subtitle={
              d.wardId ? t('doctor.department.wardSince', { ward: shortRef(d.wardId), time: time(d.startedAt) }) : t('doctor.department.since', { time: time(d.startedAt) })
            }
            icon="team"
            testID={`doctor-department-${d.assignmentId}`}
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
        emptyTitle={t('doctor.departments.emptyTitle')}
        emptyBody={t('doctor.departments.emptyBody')}
        testID="doctor-departments"
      />
    </View>
  );
}

function Specializations() {
  const { t } = useI18n();
  const api = useDoctorApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const list = useCursorPagination<DoctorSpecialization>({
    fetchPage: api.specializationsPage,
    getKey: (s) => s.assignmentId,
    queryKey: 'doctor-specializations',
    limit: 20,
  });
  const f = failureText(pageFailure(list.error));
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle title={t('doctor.specializations.title')} description={t('doctor.specializations.scope')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(s) => s.assignmentId}
        renderItem={(s) => (
          <ListRow
            title={s.name}
            subtitle={t('doctor.specialization.subtitle', { code: s.code, time: time(s.assignedAt) })}
            icon="verified"
            testID={`doctor-specialization-${s.assignmentId}`}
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
        emptyTitle={t('doctor.specializations.emptyTitle')}
        emptyBody={t('doctor.specializations.emptyBody')}
        testID="doctor-specializations"
      />
    </View>
  );
}
