/**
 * Shared Emergency Dispatch building blocks (P16.07-C): navigation targets,
 * the screen frame, the case and mission frames (identifiers and the
 * screen's own read are checked BEFORE any request) and the case header.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the case / mission id: an answer for a previously shown record is never
 * shown (`useApiResource` derives the view from its key).
 */
import type { ReactNode } from 'react';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { useI18n } from '@/localization/LocalizationProvider';
import { isBackendUuid } from '@/services/api/contracts';

import { EmScreen, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { useApiResource } from '../../patient/patient-state';
import { dispatchScreens } from '../dispatch-access';
import { useDispatchApi } from '../dispatch-api';
import type { DispatchCase } from '../dispatch-contracts';
import { caseStatus, priorityStatus } from '../dispatch-presentation';

export type DispatchNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly cases: () => void;
  readonly registerCase: () => void;
  readonly ambulances: () => void;
  readonly caseDetail: (caseId: string) => void;
  readonly locations: (caseId: string) => void;
  readonly history: (caseId: string) => void;
  readonly mission: (caseId: string, missionId: string) => void;
  readonly sharing: (caseId: string, missionId: string) => void;
  readonly messages: (caseId: string, missionId: string) => void;
};

export type DispatchScreenKey = keyof ReturnType<typeof dispatchScreens>;

/** Frame of every Dispatch route (workspace entry re-checked; denied = no request). */
export function DispatchScreen(props: { readonly nav: DispatchNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="dispatch" />;
}

/** Frame of a case route: valid case identifier and the screen's own read, checked first. */
export function CaseFrame({
  nav,
  caseId,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: DispatchNav;
  readonly caseId: string | undefined;
  readonly screen: DispatchScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (caseId: string) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = isBackendUuid(caseId) && dispatchScreens(p)[screen];
  return (
    <DispatchScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(caseId as string) : null}
    </DispatchScreen>
  );
}

/** Frame of a dispatch mission route: both identifiers and the screen's own read, checked first. */
export function DispatchMissionFrame({
  nav,
  caseId,
  missionId,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: DispatchNav;
  readonly caseId: string | undefined;
  readonly missionId: string | undefined;
  readonly screen: DispatchScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (caseId: string, missionId: string) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = isBackendUuid(caseId) && isBackendUuid(missionId) && dispatchScreens(p)[screen];
  return (
    <DispatchScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(caseId as string, missionId as string) : null}
    </DispatchScreen>
  );
}

/** The authoritative case, keyed by id and a refresh token (only when the case read is permitted). */
export function useDispatchCase(caseId: string, token: number) {
  const api = useDispatchApi();
  const { permissions: p } = useEmReady();
  return useApiResource(dispatchScreens(p).case ? `dsp-case|${caseId}|${token}` : null, () => api.case(caseId));
}

/** Case header: reference, status (text), operational priority (labelled as such), version. */
export function CaseHeader({ c, testID }: { readonly c: DispatchCase; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('em.dispatch.case.cardTitle', { reference: c.reference })} status={caseStatus(t, c.status)} icon="ambulance" testID={testID}>
      <DetailList
        items={[
          { label: t('em.dispatch.priority.label'), value: priorityStatus(t, c.priority).label },
          { label: t('em.dispatch.case.created'), value: exact(c.createdAt) },
          { label: t('em.dispatch.case.updated'), value: exact(c.updatedAt) },
          { label: t('em.dispatch.case.closed'), value: c.closedAt ? exact(c.closedAt) : t('em.dispatch.case.open') },
          { label: t('em.dispatch.case.outcome'), value: c.outcome ? t(`em.dispatch.outcome.${c.outcome}`) : t('em.none') },
          { label: t('em.version'), value: String(c.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Staff identifiers are shown as short references (no operation publishes a name for them). */
export const staffRef = (id: string): string => emRef(id);
