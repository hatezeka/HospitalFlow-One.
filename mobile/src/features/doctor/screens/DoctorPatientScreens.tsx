/**
 * Doctor-assigned patients and their encounters (P16.05, MOB-CARE-10).
 *
 * `listDoctorAssignedPatients` (filters: exact record code, identity status)
 * and `listDoctorAssignedPatientEncounters` (filters: status, type), both with
 * bounded cursor pagination. The backend returns ONLY patients assigned to
 * this doctor in the active hospital; an unassigned patient reads as "not
 * available" (masked 404). The contract publishes record codes, identity
 * status, encounter codes and identifiers only: no names, diagnoses or notes.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, FilterChips, ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { SearchField } from '@/design-system/components/forms/SearchAndSelect';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import { isBackendUuid } from '@/services/api/contracts';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { isRecordCode } from '../../care/contract-guards';
import { useInstantText } from '../../care/use-instant-text';
import { identityStatus } from '../../nursing/nursing-presentation';
import { encounterStatus, encounterType, shortRef } from '../../patient/patient-presentation';
import { pageFailure } from '../../patient/patient-state';
import { useFailureText } from '../../patient/screens/PatientShared';
import { useDoctorApi, type EncounterFilter, type PatientFilter } from '../doctor-api';
import { ENCOUNTER_FILTER_STATUSES, ENCOUNTER_FILTER_TYPES, PATIENT_IDENTITY_FILTERS, type DoctorEncounter, type DoctorPatient } from '../doctor-contracts';
import { Caption, DoctorScreen, type DoctorNav } from './DoctorShared';

const last = <V,>(next: readonly V[]): V[] => (next.length > 0 ? [next[next.length - 1]] : []);

export function DoctorPatientsScreen({ nav }: { readonly nav: DoctorNav }) {
  const { t } = useI18n();
  return (
    <DoctorScreen nav={nav} requires="patients" title={t('doctor.patients.title')} subtitle={t('doctor.patients.subtitle')} testID="screen-doctor-patients">
      <PatientList nav={nav} />
      <Caption>{t('doctor.patients.privacy')}</Caption>
      <SecondaryButton label={t('doctor.nav.home')} onPress={nav.home} testID="doctor-patients-home" />
    </DoctorScreen>
  );
}

function PatientList({ nav }: { readonly nav: DoctorNav }) {
  const { t } = useI18n();
  const api = useDoctorApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const [term, setTerm] = useState('');
  const [applied, setApplied] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [identity, setIdentity] = useState<(typeof PATIENT_IDENTITY_FILTERS)[number][]>([]);
  const filter: PatientFilter = { recordCode: applied, identityStatus: identity[0] ?? null };
  const list = useCursorPagination<DoctorPatient>({
    fetchPage: api.patientsPage(filter),
    getKey: (p) => p.patientId,
    queryKey: `doctor-patients:${filter.recordCode ?? '*'}:${filter.identityStatus ?? '*'}`,
    limit: 20,
  });
  const f = failureText(pageFailure(list.error));
  // The record code filter is exact and must match the published pattern; nothing is sent otherwise.
  const submit = (value: string) => {
    const v = value.trim();
    if (v === '') {
      setInvalid(false);
      setApplied(null);
    } else if (isRecordCode(v)) {
      setInvalid(false);
      setApplied(v);
    } else setInvalid(true);
  };
  return (
    <View style={{ gap: 8 }}>
      <SearchField
        label={t('doctor.patients.recordCode')}
        value={term}
        onChangeText={(v) => {
          setTerm(v);
          if (v === '') submit('');
        }}
        onSubmit={submit}
        maxLength={32}
        testID="doctor-patients-search"
      />
      <SecondaryButton label={t('doctor.patients.search')} icon="search" onPress={() => submit(term)} testID="doctor-patients-search-submit" />
      {invalid ? <InlineMessage tone="error" message={t('doctor.patients.recordCodeInvalid')} testID="doctor-patients-search-invalid" /> : null}
      <FilterChips
        label={t('doctor.patients.identityFilter')}
        options={PATIENT_IDENTITY_FILTERS.map((s) => ({ value: s, label: identityStatus(t, s) }))}
        selected={identity}
        onChange={(next) => setIdentity(last(next))}
        testID="doctor-patients-identity"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(p) => p.patientId}
        renderItem={(p) => (
          <ListRow
            title={t('doctor.patient.record', { code: p.recordCode })}
            subtitle={t('doctor.patient.rowSubtitle', { status: identityStatus(t, p.identityStatus), time: time(p.createdAt) })}
            icon="person"
            onPress={() => nav.patient(p.patientId, p.recordCode)}
            accessibilityHint={t('doctor.patient.openHint')}
            testID={`doctor-patient-${p.patientId}`}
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
        emptyTitle={t('doctor.patients.emptyTitle')}
        emptyBody={t('doctor.patients.emptyBody')}
        testID="doctor-patients"
      />
    </View>
  );
}

export function DoctorPatientEncountersScreen({ nav, patientId, recordCode }: { readonly nav: DoctorNav; readonly patientId: unknown; readonly recordCode: unknown }) {
  const { t } = useI18n();
  // The record code is only a display hint carried by the link; it is shown only when well formed.
  const code = isRecordCode(recordCode) ? recordCode : null;
  return (
    <DoctorScreen
      nav={nav}
      requires="patientEncounters"
      title={t('doctor.encounters.title')}
      subtitle={code ? t('doctor.patient.record', { code }) : undefined}
      testID="screen-doctor-encounters">
      {isBackendUuid(patientId) ? (
        <EncounterList patientId={patientId} />
      ) : (
        <EmptyState title={t('doctor.notFound.title')} body={t('doctor.notFound.body')} testID="doctor-encounters-invalid" />
      )}
      <SecondaryButton label={t('doctor.patients.title')} onPress={nav.patients} testID="doctor-encounters-patients" />
    </DoctorScreen>
  );
}

function EncounterList({ patientId }: { readonly patientId: string }) {
  const { t } = useI18n();
  const api = useDoctorApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const [status, setStatus] = useState<(typeof ENCOUNTER_FILTER_STATUSES)[number][]>([]);
  const [type, setType] = useState<(typeof ENCOUNTER_FILTER_TYPES)[number][]>([]);
  const filter: EncounterFilter = { status: status[0] ?? null, type: type[0] ?? null };
  const list = useCursorPagination<DoctorEncounter>({
    fetchPage: api.encountersPage(patientId, filter),
    getKey: (e) => e.encounterId,
    queryKey: `${patientId}:${filter.status ?? '*'}:${filter.type ?? '*'}`,
    limit: 20,
  });
  const f = failureText(pageFailure(list.error));
  return (
    <View style={{ gap: 8 }}>
      <FilterChips
        label={t('doctor.encounters.statusFilter')}
        options={ENCOUNTER_FILTER_STATUSES.map((s) => ({ value: s, label: encounterStatus(t, s).label }))}
        selected={status}
        onChange={(next) => setStatus(last(next))}
        testID="doctor-encounters-status"
      />
      <FilterChips
        label={t('doctor.encounters.typeFilter')}
        options={ENCOUNTER_FILTER_TYPES.map((s) => ({ value: s, label: encounterType(t, s) }))}
        selected={type}
        onChange={(next) => setType(last(next))}
        testID="doctor-encounters-type"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(e) => e.encounterId}
        renderItem={(e) => (
          <ListRow
            title={t('doctor.encounter.rowTitle', { type: encounterType(t, e.type), code: e.encounterCode })}
            subtitle={t('doctor.encounter.rowSubtitle', { time: time(e.openedAt), ref: shortRef(e.encounterId) })}
            status={encounterStatus(t, e.status)}
            icon="bed"
            testID={`doctor-encounter-${e.encounterId}`}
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
        emptyTitle={t('doctor.encounters.emptyTitle')}
        emptyBody={t('doctor.encounters.emptyBody')}
        testID="doctor-encounters"
      />
    </View>
  );
}
