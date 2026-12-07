/**
 * One incoming case (P16.07-D): offer response, readiness and release,
 * alerts, tracking with the HUMAN arrival observation, the minimized
 * timeline and structured messages.
 *
 *  - Decline, readiness confirmation and release are consequential: each asks
 *    for confirmation and re-reads the case immediately before sending.
 *  - Readiness is the BACKEND's verdict; the confirmation asks the server to
 *    evaluate the current team, room, preparations and specialists.
 *  - Alerts: the receipt (RECEIVE) is not the human acknowledgement.
 *  - Tracking reuses the shared location presentation (freshness from the
 *    server, accuracy as uncertainty, ETA with source and uncertainty, never
 *    a guarantee). A position never confirms an arrival: the arrival is a
 *    separate, attributable human observation, and it is not acceptance.
 * See docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { PositionStateCard, TrackingEtaSummary } from '../../emergency/EmergencyLocation';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { teamScreens } from '../team-access';
import { useTeamApi, type TeamAction } from '../team-api';
import { ARRIVAL_OBSERVATIONS, RECEIVING_MESSAGE_KINDS, type ArrivalObservationKind, type IncomingCase, type ReceivingMessageKind, type ReleaseResource } from '../team-contracts';
import { alertCommands, arrivalOffered, canAcknowledgeMessage, offerCommands, readinessOffered, releaseOptions, teamEventLabel } from '../team-presentation';
import { confirmOf, IncomingFrame, IncomingHeader, TeamRunner, useIncomingCase, type TeamNav } from './TeamShared';

type Choice = CommandChoice<TeamAction>;
type Props = { readonly nav: TeamNav; readonly incomingId: string | undefined };

/** The case read with its loading / not-found / error states; children get the returned case. */
function WithCase({ incomingId, token, testID, children }: { readonly incomingId: string; readonly token: number; readonly testID: string; readonly children: (c: IncomingCase) => React.ReactNode }) {
  const { t } = useI18n();
  const view = useIncomingCase(incomingId, token);
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.team.case.notFound')} testID={`${testID}-not-found`} />}>
      {children}
    </ResourceStates>
  );
}

// ---------------------------------------------------------------- case

export function IncomingCaseScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="case" title={t('em.team.case.title')} subtitle={t('em.team.case.scope')} testID="screen-team-case">
      {(id) => <CaseView key={id} nav={nav} incomingId={id} />}
    </IncomingFrame>
  );
}

function CaseView({ nav, incomingId }: { readonly nav: TeamNav; readonly incomingId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  const s = teamScreens(p);
  return (
    <WithCase incomingId={incomingId} token={token} testID="team-case">
      {(c) => (
        <View style={{ gap: 16 }}>
          <IncomingHeader c={c} testID="team-case-header" />
          <CaseCommands c={c} onChanged={refresh} />
          <View style={{ gap: 8 }} accessibilityRole="list" testID="team-case-links">
            {s.alerts ? <ListRow title={t('em.team.alerts.title')} subtitle={t('em.team.alerts.subtitle')} icon="warning" onPress={() => nav.alerts(incomingId)} testID="team-case-link-alerts" /> : null}
            {s.tracking ? <ListRow title={t('em.team.tracking.title')} subtitle={t('em.team.tracking.subtitle')} icon="ambulance" onPress={() => nav.tracking(incomingId)} testID="team-case-link-tracking" /> : null}
            {s.team ? <ListRow title={t('em.team.assignment.title')} subtitle={t('em.team.assignment.subtitle')} icon="team" onPress={() => nav.team(incomingId)} testID="team-case-link-team" /> : null}
            {s.room ? <ListRow title={t('em.team.room.title')} subtitle={t('em.team.room.subtitle')} icon="bed" onPress={() => nav.room(incomingId)} testID="team-case-link-room" /> : null}
            {s.preparations ? <ListRow title={t('em.team.prep.title')} subtitle={t('em.team.prep.subtitle')} icon="check" onPress={() => nav.preparations(incomingId)} testID="team-case-link-preparations" /> : null}
            {s.specialists ? <ListRow title={t('em.team.specialists.title')} subtitle={t('em.team.specialists.subtitle')} icon="person" onPress={() => nav.specialists(incomingId)} testID="team-case-link-specialists" /> : null}
            {s.handover ? <ListRow title={t('em.team.handover.title')} subtitle={t('em.team.handover.subtitle')} icon="verified" onPress={() => nav.handover(incomingId)} testID="team-case-link-handover" /> : null}
            {s.messages ? <ListRow title={t('em.team.messages.title')} subtitle={t('em.team.messages.subtitle')} icon="info" onPress={() => nav.messages(incomingId)} testID="team-case-link-messages" /> : null}
            {s.history ? <ListRow title={t('em.team.history.title')} subtitle={t('em.team.history.subtitle')} icon="history" onPress={() => nav.history(incomingId)} testID="team-case-link-history" /> : null}
          </View>
        </View>
      )}
    </WithCase>
  );
}

function CaseCommands({ c, onChanged }: { readonly c: IncomingCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const offer = offerCommands(p, c);
  const releases = releaseOptions(p, c);
  // Nothing consequential is pre-selected.
  const [release, setRelease] = useState<ReleaseResource | null>(null);
  const v = { incomingId: c.incomingId, version: c.version };
  const choices: Choice[] = [];
  if (offer.includes('acknowledge')) choices.push({ action: { kind: 'respondToOffer', ...v, decision: 'ACKNOWLEDGE' }, labelKey: 'em.team.cmd.acknowledge', primary: true, confirm: null, testID: 'team-case-cmd-acknowledge' });
  if (offer.includes('decline')) choices.push({ action: { kind: 'respondToOffer', ...v, decision: 'DECLINE' }, labelKey: 'em.team.cmd.decline', primary: false, confirm: confirmOf('decline'), testID: 'team-case-cmd-decline' });
  if (readinessOffered(p, c)) choices.push({ action: { kind: 'confirmReadiness', ...v }, labelKey: 'em.team.cmd.readiness', primary: true, confirm: confirmOf('readiness'), testID: 'team-case-cmd-readiness' });
  if (release && releases.includes(release)) choices.push({ action: { kind: 'release', ...v, resource: release }, labelKey: 'em.team.cmd.release', primary: false, confirm: confirmOf('release'), testID: 'team-case-cmd-release' });
  return (
    <View style={{ gap: 12 }} testID="team-case-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.team.case.commandsHint')} />
      {offer.includes('decline') ? <Caption testID="team-case-decline-rule">{t('em.team.case.declineRule')}</Caption> : null}
      {releases.length > 0 ? (
        <RadioGroup<ReleaseResource>
          label={t('em.team.release.label')}
          layout="chips"
          options={releases.map((r) => ({ value: r, label: t(`em.team.release.${r}` as TranslationKey) }))}
          value={release}
          onChange={setRelease}
          testID="team-case-release"
        />
      ) : null}
      {choices.length === 0 && releases.length === 0 ? <Caption testID="team-case-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <TeamRunner runnerKey={`${c.version}|${release ?? ''}`} onChanged={onChanged} choices={choices} testID="team-case-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- alerts

export function TeamAlertsScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="alerts" title={t('em.team.alerts.title')} subtitle={t('em.team.alerts.scope')} testID="screen-team-alerts">
      {(id) => <Alerts key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function Alerts({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  const view = useApiResource(`team-alerts|${incomingId}|${token}`, () => api.alerts(incomingId));
  return (
    <WithCase incomingId={incomingId} token={token} testID="team-alerts-case">
      {(c) => (
        <ResourceStates view={view} testID="team-alerts" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.team.alerts.none')} testID="team-alerts-not-found" />}>
          {(alerts) => (
            <View style={{ gap: 12 }}>
              {alerts.length === 0 ? <Caption testID="team-alerts-empty">{t('em.team.alerts.none')}</Caption> : null}
              {alerts.map((a) => {
                const cmds = alertCommands(p, c, a);
                const choices: Choice[] = cmds.map((x) => ({
                  action: { kind: 'processAlert', incomingId, version: c.version, reportId: a.reportId, action: x === 'receive' ? 'RECEIVE' : 'ACKNOWLEDGE' },
                  labelKey: x === 'receive' ? 'em.team.cmd.receiveAlert' : 'em.team.cmd.acknowledgeAlert',
                  primary: true,
                  confirm: null,
                  testID: `team-alert-cmd-${x}-${a.reportId}`,
                }));
                return (
                  <View key={a.reportId} style={{ gap: 8 }} testID={`team-alert-${a.reportId}`}>
                    <ListRow
                      title={t(`em.team.alert.kind.${a.kind}` as TranslationKey)}
                      subtitle={t('em.team.alert.row', {
                        recorded: exact(a.recordedAt),
                        received: a.receivedAt ? exact(a.receivedAt) : t('em.team.alert.notReceived'),
                        acknowledged: a.acknowledgedAt ? exact(a.acknowledgedAt) : t('em.team.alert.notAcknowledged'),
                      })}
                      icon="warning"
                      testID={`team-alert-row-${a.reportId}`}
                    />
                    {choices.length > 0 ? <TeamRunner runnerKey={`${c.version}|${a.reportId}`} choices={choices} onChanged={refresh} testID={`team-alert-actions-${a.reportId}`} /> : null}
                  </View>
                );
              })}
              <Caption testID="team-alerts-rule">{t('em.team.alerts.rule')}</Caption>
            </View>
          )}
        </ResourceStates>
      )}
    </WithCase>
  );
}

// ---------------------------------------------------------------- tracking and the human arrival observation

export function TeamTrackingScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="tracking" title={t('em.team.tracking.title')} subtitle={t('em.team.tracking.scope')} testID="screen-team-tracking">
      {(id) => <Tracking key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function Tracking({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const [token, setToken] = useState(0);
  const view = useApiResource(`team-tracking|${incomingId}|${token}`, () => api.tracking(incomingId));
  return (
    <View style={{ gap: 16 }}>
      <ResourceStates view={view} testID="team-tracking" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.team.tracking.notActive')} testID="team-tracking-not-active" />}>
        {(tr) => (
          <View style={{ gap: 12 }}>
            <SectionHeader title={t('em.position.sectionTitle')} description={t('em.position.description')} />
            <PositionStateCard position={tr.position ? { ...tr.position, receivedAt: null } : null} sourceLabel={tr.position ? (tr.position.source === 'CREW_DEVICE' ? t('em.position.source.CREW_DEVICE') : tr.position.source) : ''} testID="team-position" />
            <SectionHeader title={t('em.team.tracking.etaTitle')} />
            <TrackingEtaSummary eta={tr.eta} testID="team-eta" />
          </View>
        )}
      </ResourceStates>
      <Caption testID="team-tracking-no-arrival">{t('em.team.arrival.notFromPosition')}</Caption>
      <ArrivalObservation incomingId={incomingId} token={token} onChanged={() => setToken((x) => x + 1)} />
    </View>
  );
}

function ArrivalObservation({ incomingId, token, onChanged }: { readonly incomingId: string; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  // No observation is pre-selected: the person states what they saw.
  const [observation, setObservation] = useState<ArrivalObservationKind | null>(null);
  if (!canOp(p, 'getEmergencyReceivingCase')) return null;
  return (
    <WithCase incomingId={incomingId} token={token} testID="team-arrival-case">
      {(c) => {
        const offered = arrivalOffered(p, c);
        const choices: Choice[] =
          offered && observation ? [{ action: { kind: 'observeArrival', incomingId, version: c.version, observation }, labelKey: 'em.team.cmd.observeArrival', primary: true, confirm: confirmOf('observeArrival'), testID: 'team-arrival-cmd' }] : [];
        return (
          <View style={{ gap: 8 }} testID="team-arrival">
            <SectionHeader title={t('em.team.arrival.title')} description={t('em.team.arrival.description')} />
            <Caption testID="team-arrival-latest">
              {c.latestArrival
                ? t('em.team.arrival.summary', { observation: t(`em.team.arrival.${c.latestArrival.observation}`), at: exact(c.latestArrival.observedAt), staff: emRef(c.latestArrival.staffId) })
                : t('em.team.arrival.none')}
            </Caption>
            {offered ? (
              <RadioGroup<ArrivalObservationKind>
                label={t('em.team.arrival.choice')}
                options={ARRIVAL_OBSERVATIONS.map((o) => ({ value: o, label: t(`em.team.arrival.${o}`) }))}
                value={observation}
                onChange={setObservation}
                testID="team-arrival-choice"
              />
            ) : null}
            <Caption testID="team-arrival-not-acceptance">{t('em.team.arrival.notAcceptance')}</Caption>
            {choices.length > 0 ? <TeamRunner runnerKey={`${c.version}|${observation}`} choices={choices} onChanged={onChanged} testID="team-arrival-actions" /> : null}
          </View>
        );
      }}
    </WithCase>
  );
}

// ---------------------------------------------------------------- history

export function TeamHistoryScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="history" title={t('em.team.history.title')} subtitle={t('em.team.history.scope')} testID="screen-team-history">
      {(id) => <History key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function History({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  return (
    <EmPagedList
      fetchPage={api.historyPage(incomingId)}
      getKey={(e) => e.eventId}
      queryKey={`team-history|${incomingId}`}
      renderItem={(e) => <ListRow title={teamEventLabel(t, e.eventType)} subtitle={t('em.team.history.row', { at: exact(e.occurredAt), ref: emRef(e.resourceId) })} icon="history" testID={`team-history-${e.eventId}`} />}
      emptyTitle={t('em.team.history.emptyTitle')}
      emptyBody={t('em.team.history.emptyBody')}
      testID="team-history"
    />
  );
}

// ---------------------------------------------------------------- messages

export function TeamMessagesScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="messages" title={t('em.team.messages.title')} subtitle={t('em.team.messages.scope')} testID="screen-team-messages">
      {(id) => <Messages key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function Messages({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  if (!canOp(p, 'getEmergencyReceivingCase')) return <Caption testID="team-messages-needs-case">{t('em.team.messages.needsCase')}</Caption>;
  return (
    <WithCase incomingId={incomingId} token={token} testID="team-messages-case">
      {(c) => (c.mission ? <MessageList c={c} token={token} onChanged={refresh} /> : <Caption testID="team-messages-no-mission">{t('em.team.mission.notPublished')}</Caption>)}
    </WithCase>
  );
}

function MessageList({ c, token, onChanged }: { readonly c: IncomingCase; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const m = c.mission!;
  const [kind, setKind] = useState<ReceivingMessageKind | null>(null);
  const view = useApiResource(`team-messages|${c.incomingId}|${m.caseId}|${m.missionId}|${token}`, () => api.messages(c.incomingId, m.caseId, m.missionId));
  const send: Choice[] =
    kind && canOp(p, 'sendEmergencyReceivingMessage')
      ? [{ action: { kind: 'send', incomingId: c.incomingId, caseId: m.caseId, missionId: m.missionId, missionVersion: m.version, message: kind }, labelKey: 'em.team.cmd.send', primary: true, confirm: null, testID: 'team-message-send' }]
      : [];
  return (
    <View style={{ gap: 12 }}>
      <ResourceStates view={view} testID="team-messages" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.team.case.notFound')} testID="team-messages-not-found" />}>
        {(items) => (
          <View style={{ gap: 8 }} accessibilityRole="list" testID="team-messages-list">
            {items.length === 0 ? <Caption testID="team-messages-empty">{t('em.team.messages.empty')}</Caption> : null}
            {items.map((x) => (
              <View key={x.messageId} style={{ gap: 4 }}>
                <ListRow
                  title={t(`em.team.message.kind.${x.kind}` as TranslationKey)}
                  subtitle={t('em.team.message.row', { from: t(`em.team.side.${x.origin}` as TranslationKey), to: t(`em.team.side.${x.audience}` as TranslationKey), at: exact(x.recordedAt) })}
                  status={x.acknowledgedAt ? { label: t('em.team.message.acknowledged'), tone: 'success' } : { label: t('em.team.message.open'), tone: 'neutral' }}
                  icon="info"
                  testID={`team-message-${x.messageId}`}
                />
                {canAcknowledgeMessage(p, x) ? (
                  <TeamRunner
                    runnerKey={`${x.messageId}`}
                    choices={[{ action: { kind: 'acknowledgeMessage', incomingId: c.incomingId, messageId: x.messageId }, labelKey: 'em.team.cmd.acknowledgeMessage', primary: true, confirm: null, testID: `team-message-ack-${x.messageId}` }]}
                    onChanged={onChanged}
                    testID={`team-message-actions-${x.messageId}`}
                  />
                ) : null}
              </View>
            ))}
          </View>
        )}
      </ResourceStates>
      {canOp(p, 'sendEmergencyReceivingMessage') ? (
        <View style={{ gap: 8 }} testID="team-message-form">
          <RadioGroup<ReceivingMessageKind> label={t('em.team.message.kind')} options={RECEIVING_MESSAGE_KINDS.map((k) => ({ value: k, label: t(`em.team.message.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="team-message-kind" />
          <Caption testID="team-message-scope">{t('em.team.messages.rule')}</Caption>
          {send.length > 0 ? <TeamRunner runnerKey={`${m.version}|${kind}`} choices={send} onChanged={onChanged} testID="team-message-actions" /> : null}
        </View>
      ) : null}
    </View>
  );
}
