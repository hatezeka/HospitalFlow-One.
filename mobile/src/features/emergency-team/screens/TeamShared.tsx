/**
 * Shared Emergency Team building blocks (P16.07-D): navigation targets, the
 * screen frame, the incoming-case frame (identifier and the screen's own
 * read checked BEFORE any request), the case header and the runner.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the incoming id: an answer for a previously shown case is never shown
 * (`useApiResource` derives the view from its key).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { useI18n } from '@/localization/LocalizationProvider';
import { isBackendUuid } from '@/services/api/contracts';

import { missionStatus } from '../../ambulance/mission-presentation';
import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmScreen, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { teamScreens, type TeamScreenKey } from '../team-access';
import { sameTeamAction, useTeamApi, type TeamAction, type TeamActionResult } from '../team-api';
import type { IncomingCase } from '../team-contracts';
import { incomingStatus, readinessStatus } from '../team-presentation';

export type TeamNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly cases: () => void;
  readonly handovers: () => void;
  readonly personnel: () => void;
  readonly configuration: () => void;
  readonly incoming: (incomingId: string) => void;
  readonly alerts: (incomingId: string) => void;
  readonly tracking: (incomingId: string) => void;
  readonly team: (incomingId: string) => void;
  readonly room: (incomingId: string) => void;
  readonly preparations: (incomingId: string) => void;
  readonly specialists: (incomingId: string) => void;
  readonly handover: (incomingId: string) => void;
  readonly history: (incomingId: string) => void;
  readonly messages: (incomingId: string) => void;
};

/** Frame of every Emergency Team route (workspace entry re-checked; denied = no request). */
export function TeamScreen(props: { readonly nav: TeamNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="emergencyTeam" />;
}

/** Frame of an incoming-case route: valid identifier and the screen's own read, checked first. */
export function IncomingFrame({
  nav,
  incomingId,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: TeamNav;
  readonly incomingId: string | undefined;
  readonly screen: TeamScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (incomingId: string) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = isBackendUuid(incomingId) && teamScreens(p)[screen];
  return (
    <TeamScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(incomingId as string) : null}
    </TeamScreen>
  );
}

/** The authoritative incoming case, keyed by id and a refresh token (only when the case read is permitted). */
export function useIncomingCase(incomingId: string, token: number) {
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  return useApiResource(canOp(p, 'getEmergencyReceivingCase') ? `team-case|${incomingId}|${token}` : null, () => api.case(incomingId));
}

/**
 * Case header: offer status, the backend readiness verdict (text), held team /
 * room, the latest HUMAN arrival observation and the minimal linked mission
 * context (identifiers, phase, version; no patient data). The mission context
 * is published only to an acknowledged receiver.
 */
export function IncomingHeader({ c, testID }: { readonly c: IncomingCase; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const ready = readinessStatus(t, c.ready);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <InfoCard title={t('em.team.case.cardTitle', { ref: emRef(c.incomingId) })} status={incomingStatus(t, c.status)} icon="bed" testID={`${testID}-card`}>
        <DetailList
          items={[
            { label: t('em.team.case.department'), value: emRef(c.departmentId) },
            { label: t('em.team.case.offered'), value: exact(c.createdAt) },
            { label: t('em.team.case.acknowledged'), value: c.acknowledgedAt ? exact(c.acknowledgedAt) : t('em.team.case.notAcknowledged') },
            { label: t('em.team.ready.label'), value: ready.label },
            { label: t('em.team.case.team'), value: c.teamAssignmentId ? emRef(c.teamAssignmentId) : t('em.none') },
            { label: t('em.team.case.room'), value: c.roomReservationId ? emRef(c.roomReservationId) : t('em.none') },
            {
              label: t('em.team.arrival.latest'),
              value: c.latestArrival
                ? t('em.team.arrival.summary', { observation: t(`em.team.arrival.${c.latestArrival.observation}`), at: exact(c.latestArrival.observedAt), staff: emRef(c.latestArrival.staffId) })
                : t('em.team.arrival.none'),
            },
            { label: t('em.version'), value: String(c.version) },
          ]}
        />
      </InfoCard>
      {c.mission ? (
        <InfoCard title={t('em.team.mission.title')} status={missionStatus(t, c.mission.phase)} icon="ambulance" testID={`${testID}-mission`}>
          <DetailList
            items={[
              { label: t('em.team.mission.case'), value: emRef(c.mission.caseId) },
              { label: t('em.team.mission.mission'), value: emRef(c.mission.missionId) },
              { label: t('em.team.mission.sender'), value: emRef(c.mission.senderHospitalId) },
              { label: t('em.team.mission.scope'), value: c.mission.sharingScope },
              { label: t('em.team.mission.version'), value: String(c.mission.version) },
            ]}
          />
        </InfoCard>
      ) : (
        <Caption testID={`${testID}-no-mission`}>{t('em.team.mission.notPublished')}</Caption>
      )}
      <Caption testID={`${testID}-readiness-rule`}>{t('em.team.ready.rule')}</Caption>
    </View>
  );
}

/** Runner of the Emergency Team commands (one submission model; keyed by the authoritative version). */
export function TeamRunner({
  choices,
  onChanged,
  runnerKey,
  testID,
  rereadOnRefusal,
}: {
  readonly choices: CommandChoice<TeamAction>[];
  readonly onChanged: () => void;
  readonly runnerKey: string;
  readonly testID: string;
  /** P16.08: action kinds whose server refusal (403 / 409) re-reads the case at once. */
  readonly rereadOnRefusal?: readonly TeamAction['kind'][];
}) {
  const api = useTeamApi();
  const run = async (action: TeamAction, key: string) => {
    const r = await api.run(action, key);
    if (!r.ok && r.kind === 'http' && (r.status === 403 || r.status === 409) && rereadOnRefusal?.includes(action.kind)) onChanged();
    return r;
  };
  return (
    <EmActionRunner<TeamAction, TeamActionResult>
      key={runnerKey}
      run={run}
      same={sameTeamAction}
      choices={choices}
      onConfirmed={onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: string) => ({ titleKey: `em.team.cmd.${kind}.title` as never, messageKey: `em.team.cmd.${kind}.body` as never });
