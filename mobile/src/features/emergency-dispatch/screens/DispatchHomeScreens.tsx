/**
 * Emergency Dispatch home and the available-ambulance snapshot (P16.07-C).
 *
 * The home offers only the screens whose operations the caller may use;
 * perspectives are derived from operation codes, never from a role name.
 * The snapshot is the bounded list the server returns ("eligible ambulances
 * and active shifts"), shown exactly as returned: this app infers no
 * readiness from it and the server re-checks eligibility on assignment.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import { Caption, SectionHeader, useEmReady } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { dispatchPerspectives, dispatchScreens } from '../dispatch-access';
import { useDispatchApi } from '../dispatch-api';
import { SNAPSHOT_MAX, type AvailableAmbulance } from '../dispatch-contracts';
import { DispatchScreen, type DispatchNav } from './DispatchShared';

export function DispatchHomeScreen({ nav }: { readonly nav: DispatchNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = dispatchScreens(p);
  const perspectives = dispatchPerspectives(p);
  const allowed = s.cases || s.registerCase || s.ambulances;
  return (
    <DispatchScreen nav={nav} allowed={allowed} title={t('em.dispatch.home.title')} subtitle={t('em.dispatch.home.subtitle')} testID="screen-dispatch-home">
      {perspectives.length > 0 ? (
        <Caption testID="dispatch-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`em.dispatch.perspective.${x}` as TranslationKey)).join(', ') })}</Caption>
      ) : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="dispatch-links">
        {s.cases ? <ListRow title={t('em.dispatch.cases.title')} subtitle={t('em.dispatch.cases.subtitle')} icon="pending" onPress={nav.cases} testID="dispatch-link-cases" /> : null}
        {s.registerCase ? <ListRow title={t('em.dispatch.register.title')} subtitle={t('em.dispatch.register.subtitle')} icon="add" onPress={nav.registerCase} testID="dispatch-link-register" /> : null}
        {s.ambulances ? <ListRow title={t('em.dispatch.ambulances.title')} subtitle={t('em.dispatch.ambulances.subtitle')} icon="ambulance" onPress={nav.ambulances} testID="dispatch-link-ambulances" /> : null}
      </View>
      <Caption>{t('em.dispatch.home.boundaries')}</Caption>
      <Caption>{t('ops.presentationOnly')}</Caption>
    </DispatchScreen>
  );
}

// ---------------------------------------------------------------- available ambulances

export function DispatchAmbulancesScreen({ nav }: { readonly nav: DispatchNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = dispatchScreens(p).ambulances;
  return (
    <DispatchScreen nav={nav} allowed={allowed} title={t('em.dispatch.ambulances.title')} subtitle={t('em.dispatch.ambulances.scope')} testID="screen-dispatch-ambulances">
      {allowed ? <AmbulanceSnapshot /> : null}
    </DispatchScreen>
  );
}

function AmbulanceSnapshot() {
  const { t } = useI18n();
  const [token, setToken] = useState(0);
  return (
    <View style={{ gap: 12 }}>
      <AmbulanceSnapshotList token={token} testID="dispatch-ambulances" />
      <SecondaryButton label={t('em.dispatch.ambulances.reread')} icon="refresh" onPress={() => setToken((x) => x + 1)} testID="dispatch-ambulances-reread" />
    </View>
  );
}

/** The bounded snapshot as returned (also used by the assignment pickers). */
export function AmbulanceSnapshotList({ token, testID, render }: { readonly token: number; readonly testID: string; readonly render?: (rows: readonly AvailableAmbulance[]) => React.ReactNode }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const view = useApiResource(`dsp-ambulances|${token}`, api.ambulances);
  return (
    <ResourceStates view={view} testID={testID} notFound={<InlineMessage tone="info" message={t('em.dispatch.ambulances.none')} />}>
      {(rows) => (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('em.dispatch.ambulances.snapshotTitle')} description={t('em.dispatch.ambulances.snapshotHint')} />
          {render ? (
            render(rows)
          ) : rows.length === 0 ? (
            <EmptyState title={t('em.dispatch.ambulances.emptyTitle')} body={t('em.dispatch.ambulances.emptyBody')} testID={`${testID}-empty`} />
          ) : (
            <View style={{ gap: 8 }} accessibilityRole="list" testID={`${testID}-list`}>
              {rows.map((a) => (
                <ListRow
                  key={a.shiftId}
                  title={a.vehicleCode}
                  subtitle={t('em.dispatch.ambulances.row', { shift: emRef(a.shiftId), crew: emRef(a.crewId) })}
                  icon="ambulance"
                  testID={`${testID}-${a.vehicleCode}`}
                />
              ))}
            </View>
          )}
          {rows.length >= SNAPSHOT_MAX ? <InlineMessage tone="warning" message={t('em.dispatch.ambulances.bounded', { max: SNAPSHOT_MAX })} testID={`${testID}-bounded`} /> : null}
          <Caption testID={`${testID}-no-inference`}>{t('em.dispatch.ambulances.noInference')}</Caption>
        </View>
      )}
    </ResourceStates>
  );
}
