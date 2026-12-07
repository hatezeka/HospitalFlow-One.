/**
 * Cleaning requests and the workspace home (P16.06 MOB-OPS-11, MOB-OPS-17).
 *
 *  - Patient: one request for the room of the CURRENT encounter. Only the
 *    `encounterId` is sent; the server finds the active location. No room
 *    can be typed or substituted.
 *  - Nurse: the same for an encounter of an assigned patient, started from
 *    the nursing encounter list (`encounterId` route parameter); the server
 *    verifies the nurse's department and relationship to the encounter.
 *  - Operational: a configured location and category of an authorized
 *    department.
 *  - Progress is read through the `patient` or `originator` perspective,
 *    which publishes minimal operational fields only.
 * Nothing reads or writes the legacy `public.kerkesat_pastrimit` table.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { LoadingState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import {
  canChecklistAdministration,
  canCleaningRequestPerspective,
  canCleaningTaskPerspective,
  canOp,
  canSupervisorContext,
  canWorkerContext,
  type CleaningRequestPerspective,
} from '../../ops/ops-access';
import { Caption, OpsActionRunner, OpsScreen, SectionHeader, useHospitalTimeText, useOpsReady, usePageFailureText } from '../../ops/OpsShared';
import { usePatientApi } from '../../patient/patient-api';
import { encounterType, shortRef } from '../../patient/patient-presentation';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { sameCleaningAction, useCleaningApi, type CleaningAction, type CleaningActionResult } from '../cleaning-api';
import type { CleaningCategoryRow, CleaningLocation, CleaningRequest, CleaningRequestEvent } from '../cleaning-contracts';
import { categoryLabel, priorityStatus, requestStatus, taskStatus } from '../cleaning-presentation';
import { CleaningDepartmentPicker, CleaningRequestRow, type CleaningNav } from './CleaningShared';

// ---------------------------------------------------------------- home

export function CleaningHomeScreen({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const links = {
    create: canOp(p, 'createOwnCleaningRequest') || canOp(p, 'createNurseAssistedCleaningRequest') || canOp(p, 'createOperationalCleaningRequest'),
    patient: canCleaningRequestPerspective(p, 'patient'),
    originator: canCleaningRequestPerspective(p, 'originator'),
    worker: canCleaningTaskPerspective(p, 'worker') && canWorkerContext(p),
    supervisor: canCleaningTaskPerspective(p, 'supervisor') && canSupervisorContext(p),
    inspections: canSupervisorContext(p) && canOp(p, 'listPendingCleaningInspections'),
    schedules: canSupervisorContext(p) && canOp(p, 'listCleaningSchedules'),
    checklists: canChecklistAdministration(p),
  };
  const allowed = Object.values(links).some(Boolean);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={allowed} title={t('ops.cleaning.home.title')} subtitle={t('ops.cleaning.home.subtitle')} testID="screen-cleaning-home">
      <View style={{ gap: 8 }} accessibilityRole="list" testID="cleaning-links">
        {links.create ? <ListRow title={t('ops.cleaning.new.title')} subtitle={t('ops.cleaning.new.subtitle')} icon="add" onPress={() => nav.newRequest()} testID="cleaning-link-new" /> : null}
        {links.patient ? <ListRow title={t('ops.cleaning.mine.title')} subtitle={t('ops.cleaning.mine.subtitle')} icon="history" onPress={() => nav.requests('patient')} testID="cleaning-link-mine" /> : null}
        {links.originator ? (
          <ListRow title={t('ops.cleaning.raised.title')} subtitle={t('ops.cleaning.raised.subtitle')} icon="history" onPress={() => nav.requests('originator')} testID="cleaning-link-raised" />
        ) : null}
        {links.worker ? <ListRow title={t('ops.cleaning.worker.title')} subtitle={t('ops.cleaning.worker.subtitle')} icon="check" onPress={() => nav.tasks('worker')} testID="cleaning-link-worker" /> : null}
        {links.supervisor ? (
          <ListRow title={t('ops.cleaning.supervisor.title')} subtitle={t('ops.cleaning.supervisor.subtitle')} icon="team" onPress={() => nav.tasks('supervisor')} testID="cleaning-link-supervisor" />
        ) : null}
        {links.inspections ? (
          <ListRow title={t('ops.cleaning.inspections.title')} subtitle={t('ops.cleaning.inspections.subtitle')} icon="verified" onPress={nav.inspections} testID="cleaning-link-inspections" />
        ) : null}
        {links.schedules ? (
          <ListRow title={t('ops.cleaning.schedules.title')} subtitle={t('ops.cleaning.schedules.subtitle')} icon="calendar" onPress={nav.schedules} testID="cleaning-link-schedules" />
        ) : null}
        {links.checklists ? (
          <ListRow title={t('ops.cleaning.checklists.title')} subtitle={t('ops.cleaning.checklists.subtitle')} icon="verified" onPress={nav.checklists} testID="cleaning-link-checklists" />
        ) : null}
      </View>
      <InlineMessage tone="info" message={t('ops.cleaning.crossDomain')} testID="cleaning-cross-domain" />
      <SecondaryButton label={t('nav.home')} onPress={nav.chooser} testID="workspace-home" />
      <Caption>{t('ops.presentationOnly')}</Caption>
    </OpsScreen>
  );
}

// ---------------------------------------------------------------- new request

type Mode = 'self' | 'assisted' | 'operational';
const MODE_LABEL: Readonly<Record<Mode, TranslationKey>> = { self: 'ops.cleaning.mode.self', assisted: 'ops.cleaning.mode.assisted', operational: 'ops.cleaning.mode.operational' };

export function CleaningNewRequestScreen({ nav, encounterId }: { readonly nav: CleaningNav; readonly encounterId: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const assistedEncounter = isBackendUuid(encounterId) ? encounterId : null;
  const modes: Mode[] = [
    ...(canOp(p, 'createOwnCleaningRequest') && canOp(p, 'listOwnPatientEncounters') ? (['self'] as const) : []),
    ...(canOp(p, 'createNurseAssistedCleaningRequest') && assistedEncounter ? (['assisted'] as const) : []),
    ...(canOp(p, 'createOperationalCleaningRequest') && (canWorkerContext(p) || canSupervisorContext(p)) ? (['operational'] as const) : []),
  ];
  const [mode, setMode] = useState<Mode | null>(null);
  const active = mode ?? (modes.length === 1 ? modes[0] : null);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={modes.length > 0} title={t('ops.cleaning.new.title')} subtitle={t('ops.cleaning.new.scope')} testID="screen-cleaning-new">
      {modes.length > 1 ? (
        <RadioGroup<Mode> label={t('ops.cleaning.mode.label')} options={modes.map((m) => ({ value: m, label: t(MODE_LABEL[m]) }))} value={active} onChange={setMode} testID="cleaning-mode" />
      ) : null}
      {active === 'self' ? <SelfRequest nav={nav} /> : null}
      {active === 'assisted' && assistedEncounter ? <AssistedRequest nav={nav} encounterId={assistedEncounter} /> : null}
      {active === 'operational' ? <OperationalRequest nav={nav} /> : null}
      {canOp(p, 'createNurseAssistedCleaningRequest') && !assistedEncounter ? <Caption testID="cleaning-assisted-hint">{t('ops.cleaning.assisted.startFromEncounter')}</Caption> : null}
    </OpsScreen>
  );
}

function CreateRunner({ action, nav, perspective, testID }: { readonly action: CleaningAction; readonly nav: CleaningNav; readonly perspective: CleaningRequestPerspective; readonly testID: string }) {
  const api = useCleaningApi();
  return (
    <OpsActionRunner<CleaningAction, CleaningActionResult>
      key={JSON.stringify(action)}
      run={api.run}
      same={sameCleaningAction}
      choices={[{ action, labelKey: 'ops.cleaning.new.submit', primary: true, confirm: { titleKey: 'ops.cleaning.new.confirmTitle', messageKey: 'ops.cleaning.new.confirmBody' }, testID: `${testID}-submit` }]}
      onConfirmed={(_, r) => nav.request(r.id, perspective)}
      onRefresh={() => nav.requests(perspective)}
      refreshing={false}
      testID={testID}
    />
  );
}

/** The patient's CURRENT encounter(s) through the verified patient link (P16.04 operation). */
function SelfRequest({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const time = useHospitalTimeText();
  const encounters = useApiResource('cleaning-self-encounters', () => api.currentEncounters());
  const [encounterId, setEncounterId] = useState<string | null>(null);
  return (
    <ResourceStates view={encounters} testID="cleaning-self-encounters" notFound={<InlineMessage tone="info" message={t('ops.cleaning.self.noEncounter')} />}>
      {(data) => {
        const active = data.items.filter((e) => e.status === 'ACTIVE');
        const chosen = encounterId ?? (active.length === 1 ? active[0].encounterId : null);
        if (active.length === 0) return <InlineMessage tone="info" message={t('ops.cleaning.self.noEncounter')} testID="cleaning-self-none" />;
        return (
          <View style={{ gap: 12 }}>
            {active.length > 1 ? (
              <RadioGroup<string>
                label={t('ops.cleaning.self.encounter')}
                options={active.map((e) => ({ value: e.encounterId, label: encounterType(t, e.type), description: time(e.openedAt) }))}
                value={chosen}
                onChange={setEncounterId}
                testID="cleaning-self-encounter"
              />
            ) : (
              <InfoCard title={encounterType(t, active[0].type)} subtitle={t('ops.cleaning.self.currentRoom')} icon="bed" testID="cleaning-self-current" />
            )}
            <InlineMessage tone="info" message={t('ops.cleaning.self.noRoomChoice')} />
            {chosen ? <CreateRunner action={{ kind: 'createSelf', encounterId: chosen }} nav={nav} perspective="patient" testID="cleaning-self" /> : null}
          </View>
        );
      }}
    </ResourceStates>
  );
}

function AssistedRequest({ nav, encounterId }: { readonly nav: CleaningNav; readonly encounterId: string }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 12 }} testID="cleaning-assisted">
      <InfoCard title={t('ops.cleaning.assisted.encounter', { ref: shortRef(encounterId) })} subtitle={t('ops.cleaning.assisted.scope')} icon="bed" />
      <CreateRunner action={{ kind: 'createAssisted', encounterId }} nav={nav} perspective="originator" testID="cleaning-assisted" />
    </View>
  );
}

function OperationalRequest({ nav }: { readonly nav: CleaningNav }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const { permissions: p } = useOpsReady();
  const source = canSupervisorContext(p) ? 'supervisor' : 'worker';
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const locations = useAllPages<CleaningLocation>({ fetchPage: api.locationsPage(departmentId ?? ''), getKey: (l) => l.locationId, queryKey: departmentId ? `locations|${departmentId}` : null });
  const categories = useAllPages<CleaningCategoryRow>({ fetchPage: api.categoriesPage(departmentId ?? ''), getKey: (c) => c.categoryId, queryKey: departmentId ? `categories|${departmentId}` : null });
  const location = locations.status === 'ready' ? locations.items.find((l) => l.locationId === locationId) : undefined;
  // Only categories applicable to the chosen location kind are offered; the server re-checks the combination.
  const categoryOptions = categories.status === 'ready' ? categories.items.filter((c) => !location || c.kind === location.kind) : [];
  return (
    <View style={{ gap: 12 }} testID="cleaning-operational">
      <CleaningDepartmentPicker
        source={source}
        value={departmentId}
        onChange={(d) => {
          setDepartmentId(d);
          setLocationId(null);
          setCategoryId(null);
        }}
        testID="cleaning-operational-department"
      />
      {departmentId ? (
        <>
          <SelectField
            label={t('ops.cleaning.location.label')}
            requirement="required"
            options={(locations.status === 'ready' ? locations.items : []).map((l) => ({ value: l.locationId, label: t('ops.cleaning.location.option', { code: l.code, room: l.roomCode }), description: t(`ops.cleaning.locationKind.${l.kind}` as TranslationKey) }))}
            value={locationId}
            onChange={(id) => {
              setLocationId(id);
              setCategoryId(null);
            }}
            loading={locations.status === 'loading'}
            testID="cleaning-operational-location"
          />
          <SelectField
            label={t('ops.cleaning.category.label')}
            requirement="required"
            options={categoryOptions.map((c) => ({ value: c.categoryId, label: c.name, description: categoryLabel(t, c.code) }))}
            value={categoryId}
            onChange={setCategoryId}
            loading={categories.status === 'loading'}
            disabled={!locationId}
            testID="cleaning-operational-category"
          />
          {(locations.status === 'ready' && locations.truncated) || (categories.status === 'ready' && categories.truncated) ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
        </>
      ) : null}
      {locationId && categoryId ? <CreateRunner action={{ kind: 'createOperational', locationId, categoryId }} nav={nav} perspective="originator" testID="cleaning-operational-create" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- request lists and detail

const parsePerspective = (v: unknown): CleaningRequestPerspective | null => (v === 'patient' || v === 'originator' ? v : null);

export function CleaningRequestsScreen({ nav, perspective }: { readonly nav: CleaningNav; readonly perspective: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const persp = parsePerspective(perspective);
  const allowed = persp !== null && canCleaningRequestPerspective(p, persp);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={allowed} title={t(persp === 'originator' ? 'ops.cleaning.raised.title' : 'ops.cleaning.mine.title')} testID="screen-cleaning-requests">
      {allowed ? <RequestList nav={nav} perspective={persp!} /> : null}
    </OpsScreen>
  );
}

function RequestList({ nav, perspective }: { readonly nav: CleaningNav; readonly perspective: CleaningRequestPerspective }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const failureText = usePageFailureText();
  const [status, setStatus] = useState<'OPEN' | 'COMPLETED' | 'CANCELLED' | null>('OPEN');
  const list = useCursorPagination<CleaningRequest>({ fetchPage: api.requestsPage(perspective, status), getKey: (r) => r.requestId, queryKey: `requests|${perspective}|${status ?? 'all'}`, limit: 20 });
  const f = failureText(list.error);
  return (
    <View style={{ gap: 8 }}>
      <SelectField<'OPEN' | 'COMPLETED' | 'CANCELLED' | 'ALL'>
        label={t('ops.cleaning.requestFilter')}
        options={[
          { value: 'ALL', label: t('ops.appointment.statusFilter.all') },
          ...(['OPEN', 'COMPLETED', 'CANCELLED'] as const).map((s) => ({ value: s, label: requestStatus(t, s).label })),
        ]}
        value={status ?? 'ALL'}
        onChange={(v) => setStatus(v === 'ALL' ? null : v)}
        testID="cleaning-requests-filter"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(r) => r.requestId}
        renderItem={(r) => <CleaningRequestRow request={r} onOpen={() => nav.request(r.requestId, perspective)} testID={`cleaning-request-${r.requestId}`} />}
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
        emptyTitle={t('ops.cleaning.requests.emptyTitle')}
        emptyBody={t('ops.cleaning.requests.emptyBody')}
        testID="cleaning-requests"
      />
    </View>
  );
}

export function CleaningRequestDetailScreen({ nav, requestId, perspective }: { readonly nav: CleaningNav; readonly requestId: string | undefined; readonly perspective: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useOpsReady();
  const persp = parsePerspective(perspective);
  const valid = isBackendUuid(requestId) && persp !== null && canCleaningRequestPerspective(p, persp);
  return (
    <OpsScreen nav={nav} workspace="cleaning" allowed={valid} title={t('ops.cleaning.request.title')} testID="screen-cleaning-request">
      {valid ? <RequestDetail requestId={requestId as string} perspective={persp!} /> : null}
    </OpsScreen>
  );
}

function RequestDetail({ requestId, perspective }: { readonly requestId: string; readonly perspective: CleaningRequestPerspective }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const time = useHospitalTimeText();
  const { permissions: p } = useOpsReady();
  const view = useApiResource(`cleaning-request|${requestId}|${perspective}`, () => api.request(requestId, perspective));
  return (
    <ResourceStates view={view} testID="cleaning-request" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ops.cleaning.request.notFound')} testID="cleaning-request-not-found" />}>
      {(r) => (
        <View style={{ gap: 16 }}>
          <InfoCard title={categoryLabel(t, r.category)} subtitle={t('ops.cleaning.request.location', { location: r.locationCode })} status={requestStatus(t, r.status)} icon="check" testID="cleaning-request-card">
            <DetailList
              items={[
                { label: t('ops.cleaning.request.progress'), value: taskStatus(t, r.taskStatus).label },
                { label: t('ops.cleaning.request.priority'), value: priorityStatus(t, r.priority).label },
                { label: t('ops.cleaning.request.created'), value: time(r.createdAt) },
              ]}
            />
          </InfoCard>
          {r.taskStatus === 'PENDING_VERIFICATION' ? <InlineMessage tone="info" message={t('ops.cleaning.submittedNotVerified')} /> : null}
          <SecondaryButton label={t('ops.refresh')} icon="refresh" onPress={view.reload} testID="cleaning-request-refresh" />
          {canOp(p, 'listCleaningRequestHistory') ? <RequestHistory requestId={r.requestId} /> : null}
        </View>
      )}
    </ResourceStates>
  );
}

/** Authorized operational history (cleaning.audit.read): event type, resource and time only. */
export function RequestHistory({ requestId }: { readonly requestId: string }) {
  const { t } = useI18n();
  const api = useCleaningApi();
  const time = useHospitalTimeText();
  const failureText = usePageFailureText();
  const list = useCursorPagination<CleaningRequestEvent>({ fetchPage: api.requestHistoryPage(requestId), getKey: (e) => e.eventId, queryKey: `cleaning-history|${requestId}`, limit: 20 });
  const f = failureText(list.error);
  if (list.isInitialLoading && list.items.length === 0 && !list.error) return <LoadingState testID="cleaning-history-loading" />;
  return (
    <View style={{ gap: 8 }}>
      <SectionHeader title={t('ops.cleaning.history.title')} description={t('ops.cleaning.history.description')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(e) => e.eventId}
        renderItem={(e) => <ListRow title={e.eventType} subtitle={t('ops.cleaning.history.row', { time: time(e.occurredAt), ref: shortRef(e.resourceId) })} icon="history" testID={`cleaning-event-${e.eventId}`} />}
        isInitialLoading={list.isInitialLoading}
        error={list.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        loadMoreError={list.loadMoreError}
        onLoadMore={list.loadMore}
        onRetry={list.retry}
        emptyTitle={t('ops.cleaning.history.emptyTitle')}
        emptyBody={t('ops.cleaning.history.emptyBody')}
        testID="cleaning-history"
      />
    </View>
  );
}
