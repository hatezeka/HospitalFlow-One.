/**
 * Assigned patients and their encounters (P16.05, MOB-CARE-05).
 *
 * `listNursingAssignedPatients` and `listNursingAssignedEncounters`, both
 * with bounded cursor pagination. The contract publishes a record code,
 * identity status and identifiers only: no names, diagnoses or room labels.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, FilterChips, ListRow } from '@/design-system/components/collections/Collections';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import { canPresentOperation } from '@/navigation/operation-access';
import { useReady } from '@/navigation/screens/WorkspaceScreens';
import { isBackendUuid } from '@/services/api/contracts';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useInstantText } from '../../care/use-instant-text';
import { encounterStatus, encounterType, shortRef } from '../../patient/patient-presentation';
import { pageFailure } from '../../patient/patient-state';
import { useFailureText } from '../../patient/screens/PatientShared';
import { useNursingApi } from '../nursing-api';
import type { NursingEncounter, NursingPatient } from '../nursing-contracts';
import { identityStatus } from '../nursing-presentation';
import { Caption, NursingScreen, type NursingNav } from './NursingShared';

export function NursingPatientsScreen({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  return (
    <NursingScreen nav={nav} requires="patients" title={t('nursing.patients.title')} subtitle={t('nursing.patients.subtitle')} testID="screen-nursing-patients">
      <PatientList nav={nav} />
      <Caption>{t('nursing.patients.privacy')}</Caption>
      <SecondaryButton label={t('nursing.nav.home')} onPress={nav.home} testID="nursing-patients-home" />
    </NursingScreen>
  );
}

function PatientList({ nav }: { readonly nav: NursingNav }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const list = useCursorPagination<NursingPatient>({ fetchPage: api.patientsPage, getKey: (p) => p.patientId, queryKey: 'patients', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={(p) => p.patientId}
      renderItem={(p) => (
        <ListRow
          title={t('nursing.patient.record', { code: p.recordCode })}
          subtitle={t('nursing.patient.rowSubtitle', { status: identityStatus(t, p.identityStatus), time: time(p.createdAt) })}
          icon="person"
          onPress={() => nav.patient(p.patientId, p.recordCode)}
          accessibilityHint={t('nursing.patient.openHint')}
          testID={`nursing-patient-${p.patientId}`}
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
      emptyTitle={t('nursing.patients.emptyTitle')}
      emptyBody={t('nursing.patients.emptyBody')}
      testID="nursing-patients"
    />
  );
}

const ENCOUNTER_FILTERS = ['REGISTERED', 'ACTIVE'] as const;

export function NursingPatientEncountersScreen({ nav, patientId, recordCode }: { readonly nav: NursingNav; readonly patientId: unknown; readonly recordCode: unknown }) {
  const { t } = useI18n();
  // The record code is only a display hint carried by the link; it is shown only when well formed.
  const code = typeof recordCode === 'string' && /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(recordCode) ? recordCode : null;
  return (
    <NursingScreen
      nav={nav}
      requires="patientEncounters"
      title={t('nursing.encounters.title')}
      subtitle={code ? t('nursing.patient.record', { code }) : undefined}
      testID="screen-nursing-encounters">
      {isBackendUuid(patientId) ? (
        <EncounterList patientId={patientId} onRequestCleaning={nav.cleaningRequest} />
      ) : (
        <EmptyState title={t('nursing.notFound.title')} body={t('nursing.notFound.body')} testID="nursing-encounters-invalid" />
      )}
      <SecondaryButton label={t('nursing.patients.title')} onPress={nav.patients} testID="nursing-encounters-patients" />
    </NursingScreen>
  );
}

function EncounterList({ patientId, onRequestCleaning }: { readonly patientId: string; readonly onRequestCleaning?: (encounterId: string) => void }) {
  const { t } = useI18n();
  // P16.06: an ACTIVE encounter offers the nurse-assisted cleaning request (only `encounterId` is sent).
  const cleaning = canPresentOperation(useReady()?.permissions ?? null, 'createNurseAssistedCleaningRequest') && onRequestCleaning ? onRequestCleaning : null;
  const api = useNursingApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const [filter, setFilter] = useState<(typeof ENCOUNTER_FILTERS)[number][]>([]);
  const status = filter[0] ?? null;
  const list = useCursorPagination<NursingEncounter>({ fetchPage: api.encountersPage(patientId, status), getKey: (e) => e.encounterId, queryKey: `${patientId}:${status ?? 'all'}`, limit: 20 });
  const f = failureText(pageFailure(list.error));
  const items = list.items;
  return (
    <View style={{ gap: 8 }}>
      <FilterChips
        label={t('nursing.encounters.filter')}
        options={ENCOUNTER_FILTERS.map((s) => ({ value: s, label: encounterStatus(t, s).label }))}
        selected={filter}
        onChange={(next) => setFilter(next.length > 0 ? [next[next.length - 1]] : [])}
        testID="nursing-encounters-filter"
      />
      <CollectionList
        virtualized={false}
        items={items}
        keyExtractor={(e) => e.encounterId}
        renderItem={(e) => (
          <ListRow
            title={t('nursing.encounter.rowTitle', { type: encounterType(t, e.type), code: e.encounterCode })}
            subtitle={t('nursing.encounter.rowSubtitle', { time: time(e.openedAt), ref: shortRef(e.encounterId) })}
            status={encounterStatus(t, e.status)}
            icon="bed"
            onPress={cleaning && e.status === 'ACTIVE' ? () => cleaning(e.encounterId) : undefined}
            accessibilityHint={cleaning && e.status === 'ACTIVE' ? t('ops.cleaning.assisted.hint') : undefined}
            testID={`nursing-encounter-${e.encounterId}`}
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
        emptyTitle={t('nursing.encounters.emptyTitle')}
        emptyBody={t('nursing.encounters.emptyBody')}
        testID="nursing-encounters"
      />
    </View>
  );
}
