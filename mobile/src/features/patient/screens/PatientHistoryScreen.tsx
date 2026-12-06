/**
 * Own encounter history (P16.04, MOB-PAT-14). Uses only
 * `listOwnPatientEncounterHistory`: encounter lifecycle rows of the patient
 * in the selected hospital. It is NOT a medical record: no diagnoses, notes,
 * results or documents are part of this operation, and none are implied.
 */
import { useState } from 'react';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, FilterChips } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { useI18n } from '@/localization/LocalizationProvider';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { usePatientApi, type EncounterHistoryStatus } from '../patient-api';
import type { PatientEncounterHistoryItem } from '../patient-contracts';
import { encounterStatus, encounterType, shortRef, usePatientTime } from '../patient-presentation';
import { pageFailure } from '../patient-state';
import { PatientScreen, useFailureText, type PatientNav } from './PatientShared';

const HISTORY_FILTERS: readonly EncounterHistoryStatus[] = ['REGISTERED', 'ACTIVE', 'COMPLETED', 'CANCELLED'];

export function PatientHistoryScreen({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  return (
    <PatientScreen nav={nav} requires="history" title={t('patient.history.title')} subtitle={t('patient.history.subtitle')} testID="screen-patient-history">
      <AppText variant="caption" tone="secondary" testID="patient-history-scope">
        {t('patient.history.notMedicalRecord')}
      </AppText>
      <HistoryList />
      <SecondaryButton label={t('patient.nav.back')} onPress={nav.home} testID="patient-history-home" />
    </PatientScreen>
  );
}

/** Rendered only inside the authorized frame, so a denied screen makes no request. */
function HistoryList() {
  const { t } = useI18n();
  const api = usePatientApi();
  const failureText = useFailureText();
  const [filter, setFilter] = useState<EncounterHistoryStatus[]>([]);
  const status = filter[0] ?? null;
  const list = useCursorPagination<PatientEncounterHistoryItem>({
    fetchPage: api.historyPage(status),
    getKey: (e) => e.encounterId,
    queryKey: status ?? 'all',
    limit: 20,
  });
  const f = failureText(pageFailure(list.error));
  return (
    <>
      <FilterChips
        label={t('patient.history.filter')}
        options={HISTORY_FILTERS.map((s) => ({ value: s, label: encounterStatus(t, s).label }))}
        selected={filter}
        onChange={(next) => setFilter(next.length > 0 ? [next[next.length - 1]] : [])}
        testID="patient-history-filter"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(e) => e.encounterId}
        renderItem={(e) => <HistoryCard item={e} />}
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
        emptyTitle={t('patient.history.emptyTitle')}
        emptyBody={t('patient.history.emptyBody')}
        testID="patient-history"
      />
    </>
  );
}

function HistoryCard({ item }: { readonly item: PatientEncounterHistoryItem }) {
  const { t } = useI18n();
  const time = usePatientTime();
  const notRecorded = t('patient.value.notRecorded');
  return (
    <InfoCard
      title={encounterType(t, item.type)}
      subtitle={t('patient.encounter.reference', { ref: shortRef(item.encounterId) })}
      status={encounterStatus(t, item.status)}
      icon="history"
      testID={`patient-history-${item.encounterId}`}>
      <DetailList
        items={[
          { label: t('patient.encounter.openedAt'), value: time(item.openedAt) },
          { label: t('patient.history.activatedAt'), value: item.activationRecordedAt ? time(item.activationRecordedAt) : notRecorded },
          { label: t('patient.history.closedAt'), value: item.closedAt ? time(item.closedAt) : notRecorded },
        ]}
      />
    </InfoCard>
  );
}
