/**
 * One current encounter with its location and care team (P16.04,
 * MOB-PAT-06/07/08). There is no single-encounter read for patients: the
 * encounter is taken from the published list of CURRENT encounters; an id
 * that is not in that list is "not available", never guessed.
 */
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import { isBackendUuid } from '@/services/api/contracts';

import { usePatientApi } from '../patient-api';
import { useApiResource } from '../patient-state';
import { CareTeamSection, EncounterCard, LocationSection, PatientScreen, ResourceStates, usePatientAccess, type PatientNav } from './PatientShared';

export function PatientEncounterScreen({ nav, encounterId }: { readonly nav: PatientNav; readonly encounterId: unknown }) {
  const { t } = useI18n();
  const unavailable = <EmptyState title={t('patient.encounter.unavailableTitle')} body={t('patient.encounter.unavailableBody')} testID="patient-encounter-unavailable" />;
  return (
    <PatientScreen nav={nav} requires="encounters" title={t('patient.encounter.title')} testID="screen-patient-encounter">
      {isBackendUuid(encounterId) ? <EncounterDetail encounterId={encounterId} unavailable={unavailable} /> : unavailable}
      <SecondaryButton label={t('patient.nav.back')} onPress={nav.home} testID="patient-encounter-home" />
    </PatientScreen>
  );
}

function EncounterDetail({ encounterId, unavailable }: { readonly encounterId: string; readonly unavailable: React.ReactElement }) {
  const api = usePatientApi();
  const access = usePatientAccess();
  const encounters = useApiResource('encounters', () => api.currentEncounters(100));
  return (
    <ResourceStates view={encounters} testID="patient-encounter" notFound={unavailable}>
      {({ items }) => {
        const encounter = items.find((e) => e.encounterId.toLowerCase() === encounterId.toLowerCase());
        if (!encounter) return unavailable;
        return (
          <View style={{ gap: 16 }}>
            <EncounterCard encounter={encounter} testID="patient-encounter-detail" />
            {access.can('location') ? <LocationSection encounterId={encounter.encounterId} /> : null}
            {access.can('careTeam') ? <CareTeamSection encounterId={encounter.encounterId} /> : null}
          </View>
        );
      }}
    </ResourceStates>
  );
}
