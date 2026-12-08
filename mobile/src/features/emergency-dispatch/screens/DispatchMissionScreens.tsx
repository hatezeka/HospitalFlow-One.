/**
 * Dispatch view of ONE linked mission (P16.07-C): monitoring, mission
 * commands, destination sharing and structured messages.
 *
 *  - Monitoring reuses the shared `EmergencyLocation` presentation:
 *    position with the server's freshness verdict, measurement and receipt
 *    time, GPS accuracy as uncertainty (never a distance), a bounded
 *    trajectory window and the ETA with its source and uncertainty, always
 *    "an estimate, not a guarantee".
 *  - Reassignment, cancellation and support are offered while the mission is
 *    open; the native lifecycle decides and a refusal is shown as returned.
 *    Open obligations stay listed around a cancellation.
 *  - Sharing is scoped to the CURRENT destination: a diversion is a
 *    destination change on the ambulance side; the dispatcher then revokes
 *    the exact grant (if it has not ended) and offers one for the new
 *    destination. The grant scope is shown as returned.
 *  - Messages are structured kinds between the dispatcher and the CURRENT
 *    crew; the audience acknowledges. No free text is sent.
 * See docs/p16-07/EMERGENCY_DISPATCH_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import { useMissionApi } from '../../ambulance/mission-api';
import { SUPPORT_KINDS, type AmbulanceTransport, type EffectivePosition, type PositionObservation, type SupportKind } from '../../ambulance/mission-contracts';
import { custodyStatus, isClosedMission, missionStatus } from '../../ambulance/mission-presentation';
import { ResponsibilitiesCard, UnresolvedList } from '../../ambulance/screens/MissionShared';
import type { CommandChoice } from '../../care/CommandRunner';
import { EtaSummary, ObservationRow, PositionStateCard } from '../../emergency/EmergencyLocation';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { TRAJECTORY_SPANS, trajectoryWindow, type TrajectorySpan } from '../../emergency/em-location';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { dispatchScreens, messageContexts } from '../dispatch-access';
import { sameDispatchAction, useDispatchApi, type DispatchAction, type DispatchActionResult } from '../dispatch-api';
import { DISPATCH_CANCEL_REASONS, MESSAGE_KINDS, type DispatchCancelReason, type DispatchCase, type DispatchMessage, type MessageContext, type MessageKind, type SharingRead } from '../dispatch-contracts';
import { canAcknowledge, dispatchCancelBlockedNotice, dispatchMissionCommands, grantStatus, sharingCommands } from '../dispatch-presentation';
import { AmbulanceSnapshotList } from './DispatchHomeScreens';
import { CaseHeader, DispatchMissionFrame, useDispatchCase, type DispatchNav } from './DispatchShared';

type Choice = CommandChoice<DispatchAction>;
const confirmOf = (kind: string) => ({ titleKey: `em.dispatch.cmd.${kind}.title` as TranslationKey, messageKey: `em.dispatch.cmd.${kind}.body` as TranslationKey });

function Runner({ choices, onChanged, runnerKey, testID }: { readonly choices: Choice[]; readonly onChanged: () => void; readonly runnerKey: string; readonly testID: string }) {
  const api = useDispatchApi();
  return (
    <EmActionRunner<DispatchAction, DispatchActionResult>
      key={runnerKey}
      run={api.run}
      same={sameDispatchAction}
      choices={choices}
      onConfirmed={onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Case + linked mission progress, keyed by both ids and a refresh token. */
function useDispatchMissionCore(caseId: string, missionId: string, token: number) {
  const api = useDispatchApi();
  const c = useDispatchCase(caseId, token);
  const mission = useApiResource(`dsp-mission|${caseId}|${missionId}|${token}`, () => api.mission(caseId, missionId));
  return { c, mission };
}

function MissionSummary({ c, tr, testID }: { readonly c: DispatchCase; readonly tr: AmbulanceTransport; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('em.dispatch.mission.cardTitle', { ref: emRef(tr.missionId), reference: c.reference })} status={missionStatus(t, tr.status)} icon="ambulance" testID={testID}>
      <DetailList
        items={[
          { label: t('em.resp.custody'), value: custodyStatus(t, tr.custody).label },
          { label: t('em.mission.vehicle'), value: tr.allocation ? emRef(tr.allocation.vehicleId) : t('em.none') },
          { label: t('em.dispatch.mission.destination'), value: tr.destination ? emRef(tr.destination.receivingHospitalId) : t('em.resp.noDestination') },
          { label: t('em.mission.closed'), value: tr.closedAt ? exact(tr.closedAt) : t('em.mission.open') },
          { label: t('em.dispatch.mission.version'), value: String(tr.version) },
        ]}
      />
    </InfoCard>
  );
}

// ---------------------------------------------------------------- monitoring

export function DispatchMissionScreen({ nav, caseId, missionId }: { readonly nav: DispatchNav; readonly caseId: string | undefined; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <DispatchMissionFrame nav={nav} caseId={caseId} missionId={missionId} screen="mission" title={t('em.dispatch.mission.title')} subtitle={t('em.dispatch.mission.scope')} testID="screen-dispatch-mission">
      {(cid, mid) => <MissionMonitor key={`${cid}|${mid}`} nav={nav} caseId={cid} missionId={mid} />}
    </DispatchMissionFrame>
  );
}

function MissionMonitor({ nav, caseId, missionId }: { readonly nav: DispatchNav; readonly caseId: string; readonly missionId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const core = useDispatchMissionCore(caseId, missionId, token);
  const refresh = () => setToken((x) => x + 1);
  const s = dispatchScreens(p);
  return (
    <ResourceStates view={core.c} testID="dispatch-mission-case" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.dispatch.case.notFound')} testID="dispatch-mission-case-not-found" />}>
      {(c) => (
        <ResourceStates view={core.mission} testID="dispatch-mission" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.dispatch.mission.notFound')} testID="dispatch-mission-not-found" />}>
          {(tr) => (
            <View style={{ gap: 16 }}>
              <MissionSummary c={c} tr={tr} testID="dispatch-mission-card" />
              <ResponsibilitiesCard transport={tr} testID="dispatch-mission-responsibilities" />
              {isClosedMission(tr.status) ? <UnresolvedList transport={tr} testID="dispatch-mission-unresolved" /> : null}
              <View style={{ gap: 8 }} testID="dispatch-mission-eta">
                <SectionHeader title={t('em.dispatch.mission.etaTitle')} description={t('em.dispatch.mission.etaDescription')} />
                {tr.destination ? <EtaSummary facts={tr.destination} testID="dispatch-eta" /> : <InlineMessage tone="info" message={t('em.resp.noDestination')} testID="dispatch-eta-no-destination" />}
                {tr.destination && !tr.destination.arrived ? <Caption testID="dispatch-arrival-rule">{t('em.destination.arrivalRule')}</Caption> : null}
              </View>
              {canOp(p, 'getEmergencyDispatchPosition') ? <Position caseId={caseId} missionId={missionId} token={token} withTrajectory={canOp(p, 'listEmergencyDispatchTrajectory')} /> : <Caption testID="dispatch-position-no-permission">{t('em.dispatch.mission.noPositionPermission')}</Caption>}
              <MissionCommands c={c} tr={tr} onChanged={refresh} />
              <View style={{ gap: 8 }} accessibilityRole="list" testID="dispatch-mission-links">
                {s.sharing ? <ListRow title={t('em.dispatch.sharing.title')} subtitle={t('em.dispatch.sharing.subtitle')} icon="verified" onPress={() => nav.sharing(caseId, missionId)} testID="dispatch-mission-link-sharing" /> : null}
                {s.messages ? <ListRow title={t('em.dispatch.messages.title')} subtitle={t('em.dispatch.messages.subtitle')} icon="info" onPress={() => nav.messages(caseId, missionId)} testID="dispatch-mission-link-messages" /> : null}
              </View>
            </View>
          )}
        </ResourceStates>
      )}
    </ResourceStates>
  );
}

function Position({ caseId, missionId, token, withTrajectory }: { readonly caseId: string; readonly missionId: string; readonly token: number; readonly withTrajectory: boolean }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const view = useApiResource(`dsp-position|${caseId}|${missionId}|${token}`, () => api.position(caseId, missionId));
  return (
    <View style={{ gap: 8 }} testID="dispatch-position-section">
      <SectionHeader title={t('em.position.sectionTitle')} description={t('em.position.description')} />
      <ResourceStates view={view} testID="dispatch-position" notFound={<InlineMessage tone="info" message={t('em.position.notActive')} testID="dispatch-position-not-active" />}>
        {(read) => (
          <View style={{ gap: 12 }}>
            <PositionStateCard position={read.position} sourceLabel={t('em.position.source.CREW_DEVICE')} testID="dispatch-position-card" />
            {withTrajectory ? <Trajectory caseId={caseId} missionId={missionId} anchor={read.position} token={token} /> : null}
          </View>
        )}
      </ResourceStates>
      <Caption testID="dispatch-position-no-arrival">{t('em.location.noArrival')}</Caption>
    </View>
  );
}

function Trajectory({ caseId, missionId, anchor, token }: { readonly caseId: string; readonly missionId: string; readonly anchor: EffectivePosition | null; readonly token: number }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const exact = useExactTimeText();
  const [span, setSpan] = useState<TrajectorySpan>(60);
  const [nowMs] = useState(() => Date.now());
  const window = trajectoryWindow(anchor?.measuredAt ?? null, nowMs, span);
  return (
    <View style={{ gap: 8 }} testID="dispatch-trajectory">
      <SectionHeader title={t('em.trajectory.title')} description={t('em.trajectory.description')} />
      <RadioGroup<`${TrajectorySpan}`>
        label={t('em.trajectory.span')}
        layout="chips"
        options={TRAJECTORY_SPANS.map((s) => ({ value: `${s}` as const, label: t('em.trajectory.spanValue', { minutes: s }) }))}
        value={`${span}`}
        onChange={(v) => setSpan(Number(v) as TrajectorySpan)}
        testID="dispatch-trajectory-span"
      />
      <Caption testID="dispatch-trajectory-window">{t('em.trajectory.window', { from: exact(window.from as Instant), to: exact(window.to as Instant) })}</Caption>
      <EmPagedList<PositionObservation>
        fetchPage={api.trajectoryPage(caseId, missionId, window)}
        getKey={(o) => o.observationId}
        queryKey={`dsp-trajectory|${caseId}|${missionId}|${window.from}|${window.to}|${token}`}
        renderItem={(o) => <ObservationRow {...o} testID={`dispatch-trajectory-${o.observationId}`} />}
        emptyTitle={t('em.trajectory.emptyTitle')}
        emptyBody={t('em.trajectory.emptyBody')}
        testID="dispatch-trajectory-list"
      />
      <Caption>{t('em.trajectory.order')}</Caption>
    </View>
  );
}

function MissionCommands({ c, tr, onChanged }: { readonly c: DispatchCase; readonly tr: AmbulanceTransport; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const commands = dispatchMissionCommands(p, c, tr);
  // Nothing consequential is pre-selected.
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [reason, setReason] = useState<DispatchCancelReason | null>(null);
  const [kind, setKind] = useState<SupportKind | null>(null);
  const [mode, setMode] = useState<'request' | 'resolve' | null>(null);
  const both = { caseId: c.caseId, missionId: tr.missionId, caseVersion: c.version, missionVersion: tr.version };
  const choices: Choice[] = [];
  if (commands.includes('reassign') && shiftId) choices.push({ action: { kind: 'reassign', ...both, shiftId }, labelKey: 'em.dispatch.cmd.reassign', primary: false, confirm: confirmOf('reassign'), testID: 'dispatch-mission-cmd-reassign' });
  if (commands.includes('cancel') && reason) choices.push({ action: { kind: 'cancel', ...both, reason }, labelKey: 'em.dispatch.cmd.cancel', primary: false, confirm: confirmOf('cancel'), testID: 'dispatch-mission-cmd-cancel' });
  if (commands.includes('support') && kind && mode)
    choices.push({
      action: { kind: 'support', ...both, support: kind, resolve: mode === 'resolve' },
      labelKey: mode === 'resolve' ? 'em.dispatch.cmd.supportResolve' : 'em.dispatch.cmd.supportRequest',
      primary: false,
      confirm: null,
      testID: 'dispatch-mission-cmd-support',
    });
  return (
    <View style={{ gap: 12 }} testID="dispatch-mission-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.dispatch.mission.commandsHint')} />
      {commands.length === 0 ? <Caption testID="dispatch-mission-no-commands">{t('ops.actions.none')}</Caption> : null}
      {commands.includes('reassign') ? (
        <View style={{ gap: 8 }} testID="dispatch-reassign">
          <SectionHeader title={t('em.dispatch.reassign.title')} description={t('em.dispatch.reassign.description')} />
          <AmbulanceSnapshotList
            token={tr.version}
            testID="dispatch-reassign-snapshot"
            render={(rows) => {
              const others = rows.filter((a) => a.shiftId !== tr.allocation?.shiftId);
              return (
                <SelectField
                  label={t('em.dispatch.assign.shift')}
                  options={others.map((a) => ({ value: a.shiftId, label: a.vehicleCode, description: t('em.dispatch.ambulances.row', { shift: emRef(a.shiftId), crew: emRef(a.crewId) }) }))}
                  value={shiftId}
                  onChange={setShiftId}
                  helperText={others.length === 0 ? t('em.dispatch.ambulances.emptyBody') : undefined}
                  testID="dispatch-reassign-shift"
                />
              );
            }}
          />
        </View>
      ) : null}
      {commands.includes('cancel') ? (
        <View style={{ gap: 8 }} testID="dispatch-cancel">
          <RadioGroup<DispatchCancelReason> label={t('em.mission.cancelReason')} layout="chips" options={DISPATCH_CANCEL_REASONS.map((r) => ({ value: r, label: t(`em.mission.reason.${r}` as TranslationKey) }))} value={reason} onChange={setReason} testID="dispatch-cancel-reason" />
          <Caption testID="dispatch-cancel-native">{t('em.dispatch.cancel.native')}</Caption>
          <UnresolvedList transport={tr} testID="dispatch-cancel-unresolved" />
        </View>
      ) : null}
      {/* P16.08 (DSP:69): open support is the blocking obligation of the native cancellation. */}
      {dispatchCancelBlockedNotice(p, c, tr) ? (
        <View style={{ gap: 8 }} testID="dispatch-cancel-blocked">
          <InlineMessage tone="warning" message={t('em.dispatch.cancel.blockedSupport', { count: tr.openSupportRequests })} testID="dispatch-cancel-blocked-support" />
          <UnresolvedList transport={tr} testID="dispatch-cancel-unresolved" />
        </View>
      ) : null}
      {commands.includes('support') ? (
        <View style={{ gap: 8 }} testID="dispatch-support">
          <SectionHeader title={t('em.dispatch.support.title')} description={t('em.dispatch.support.description', { count: tr.openSupportRequests })} />
          <RadioGroup<'request' | 'resolve'>
            label={t('em.dispatch.support.mode')}
            layout="chips"
            options={[
              { value: 'request', label: t('em.dispatch.support.request') },
              { value: 'resolve', label: t('em.dispatch.support.resolve') },
            ]}
            value={mode}
            onChange={setMode}
            testID="dispatch-support-mode"
          />
          <RadioGroup<SupportKind> label={t('em.dispatch.support.kind')} options={SUPPORT_KINDS.map((k) => ({ value: k, label: t(`em.support.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="dispatch-support-kind" />
        </View>
      ) : null}
      {choices.length > 0 ? <Runner runnerKey={`${c.version}:${tr.version}:${JSON.stringify(choices.map((x) => x.action))}`} onChanged={onChanged} choices={choices} testID="dispatch-mission-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- sharing

export function DispatchSharingScreen({ nav, caseId, missionId }: { readonly nav: DispatchNav; readonly caseId: string | undefined; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <DispatchMissionFrame nav={nav} caseId={caseId} missionId={missionId} screen="sharing" title={t('em.dispatch.sharing.title')} subtitle={t('em.dispatch.sharing.scope')} testID="screen-dispatch-sharing">
      {(cid, mid) => <Sharing key={`${cid}|${mid}`} caseId={cid} missionId={mid} />}
    </DispatchMissionFrame>
  );
}

function Sharing({ caseId, missionId }: { readonly caseId: string; readonly missionId: string }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  const c = useDispatchCase(caseId, token);
  const canMission = dispatchScreens(p).mission;
  const mission = useApiResource(canMission ? `dsp-mission|${caseId}|${missionId}|${token}` : null, () => api.mission(caseId, missionId));
  const grant = useApiResource(`dsp-grant|${caseId}|${missionId}|${token}`, () => api.grant(caseId, missionId));
  const cs = c.status === 'ready' ? c.data : null;
  const tr = mission.status === 'ready' ? mission.data : null;
  return (
    <View style={{ gap: 16 }}>
      {cs ? <CaseHeader c={cs} testID="dispatch-sharing-case" /> : null}
      <ResourceStates view={grant} testID="dispatch-grant" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.dispatch.mission.notFound')} testID="dispatch-grant-not-found" />}>
        {(s) => (
          <View style={{ gap: 12 }}>
            <GrantCard s={s} />
            <Caption testID="dispatch-sharing-diversion">{t('em.dispatch.sharing.diversion')}</Caption>
            {cs && tr ? <SharingCommands c={cs} tr={tr} s={s} onChanged={refresh} /> : null}
            {!canMission ? <Caption testID="dispatch-sharing-no-mission">{t('em.dispatch.sharing.needsMission')}</Caption> : null}
          </View>
        )}
      </ResourceStates>
    </View>
  );
}

function GrantCard({ s }: { readonly s: SharingRead }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="dispatch-grant-state">
      <InfoCard title={t('em.dispatch.sharing.destination')} icon="bed" testID="dispatch-grant-destination">
        <DetailList
          items={
            s.destination
              ? [
                  { label: t('em.dispatch.sharing.receiving'), value: emRef(s.destination.receivingHospitalId) },
                  { label: t('em.destination.selection'), value: emRef(s.destination.destinationId) },
                ]
              : [{ label: t('em.dispatch.sharing.receiving'), value: t('em.resp.noDestination') }]
          }
        />
      </InfoCard>
      {s.grant ? (
        <InfoCard title={t('em.dispatch.sharing.grant', { ref: emRef(s.grant.grantId) })} status={grantStatus(t, s.grant.status)} icon="verified" testID="dispatch-grant-card">
          <DetailList
            items={[
              { label: t('em.dispatch.sharing.scopeLabel'), value: t('em.dispatch.sharing.scopeValue', { scope: s.grant.scope }) },
              { label: t('em.dispatch.sharing.created'), value: exact(s.grant.createdAt) },
              { label: t('em.dispatch.sharing.ended'), value: s.grant.endedAt ? exact(s.grant.endedAt) : t('em.dispatch.sharing.notEnded') },
              { label: t('em.version'), value: String(s.grant.version) },
            ]}
          />
        </InfoCard>
      ) : (
        <InlineMessage tone="info" message={t('em.dispatch.sharing.noGrant')} testID="dispatch-grant-none" />
      )}
      <Caption testID="dispatch-grant-scope-note">{t('em.dispatch.sharing.scopeNote')}</Caption>
    </View>
  );
}

function SharingCommands({ c, tr, s, onChanged }: { readonly c: DispatchCase; readonly tr: AmbulanceTransport; readonly s: SharingRead; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const commands = sharingCommands(p, c, tr, s);
  const choices: Choice[] = [];
  if (commands.includes('revoke') && s.grant)
    choices.push({ action: { kind: 'revoke', caseId: c.caseId, missionId: tr.missionId, grantId: s.grant.grantId, version: s.grant.version }, labelKey: 'em.dispatch.cmd.revoke', primary: false, confirm: confirmOf('revoke'), testID: 'dispatch-sharing-cmd-revoke' });
  if (commands.includes('offer') && s.destination)
    choices.push({
      action: { kind: 'offer', caseId: c.caseId, missionId: tr.missionId, caseVersion: c.version, missionVersion: tr.version, destinationId: s.destination.destinationId },
      labelKey: 'em.dispatch.cmd.offer',
      primary: true,
      confirm: confirmOf('offer'),
      testID: 'dispatch-sharing-cmd-offer',
    });
  return (
    <View style={{ gap: 8 }} testID="dispatch-sharing-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.dispatch.sharing.commandsHint')} />
      {choices.length === 0 ? <Caption testID="dispatch-sharing-no-commands">{t('ops.actions.none')}</Caption> : <Runner runnerKey={`${c.version}:${tr.version}:${s.grant?.version ?? '-'}`} onChanged={onChanged} choices={choices} testID="dispatch-sharing-actions" />}
    </View>
  );
}

// ---------------------------------------------------------------- messages

export function DispatchMessagesScreen({ nav, caseId, missionId }: { readonly nav: DispatchNav; readonly caseId: string | undefined; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <DispatchMissionFrame nav={nav} caseId={caseId} missionId={missionId} screen="messages" title={t('em.dispatch.messages.title')} subtitle={t('em.dispatch.messages.scope')} testID="screen-dispatch-messages">
      {(cid, mid) => <Messages key={`${cid}|${mid}`} caseId={cid} missionId={mid} />}
    </DispatchMissionFrame>
  );
}

/**
 * The mission version a message body carries: from the dispatch mission read
 * when permitted, otherwise from the crew's own mission read (the same
 * mission resource; MOCK assumption, see the lifecycle document).
 */
function useMessageVersion(caseId: string, missionId: string, token: number) {
  const dispatch = useDispatchApi();
  const missions = useMissionApi();
  const { permissions: p } = useEmReady();
  const viaDispatch = canOp(p, 'getEmergencyDispatchMission');
  const viaCrew = !viaDispatch && canOp(p, 'getAmbulanceMission');
  const a = useApiResource(viaDispatch ? `dsp-msg-version|${caseId}|${missionId}|${token}` : null, () => dispatch.mission(caseId, missionId));
  const b = useApiResource(viaCrew ? `dsp-msg-version-crew|${missionId}|${token}` : null, () => missions.mission(missionId));
  if (a.status === 'ready') return { version: a.data.version, closed: isClosedMission(a.data.status) };
  if (b.status === 'ready') return { version: b.data.version, closed: isClosedMission(b.data.status) };
  return null;
}

function Messages({ caseId, missionId }: { readonly caseId: string; readonly missionId: string }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const contexts = messageContexts(p);
  // A side the caller may act for (from codes); the server checks it against the current crew.
  const [context, setContext] = useState<MessageContext | null>(contexts.length === 1 ? contexts[0] : null);
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  const version = useMessageVersion(caseId, missionId, token);
  const list = useApiResource(context ? `dsp-messages|${caseId}|${missionId}|${context}|${token}` : null, () => api.messages(caseId, missionId, context!));
  return (
    <View style={{ gap: 16 }}>
      <Caption testID="dispatch-messages-structured">{t('em.dispatch.messages.structured')}</Caption>
      {contexts.length === 0 ? <InlineMessage tone="info" message={t('em.dispatch.messages.noSide')} testID="dispatch-messages-no-side" /> : null}
      {contexts.length > 1 ? (
        <RadioGroup<MessageContext> label={t('em.dispatch.messages.side')} layout="chips" options={contexts.map((x) => ({ value: x, label: t(`em.dispatch.side.${x}` as TranslationKey) }))} value={context} onChange={setContext} testID="dispatch-messages-side" />
      ) : null}
      {context ? (
        <View style={{ gap: 12 }}>
          <Caption testID="dispatch-messages-acting">{t('em.dispatch.messages.acting', { side: t(`em.dispatch.side.${context}` as TranslationKey) })}</Caption>
          <ResourceStates view={list} testID="dispatch-messages" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.dispatch.mission.notFound')} testID="dispatch-messages-not-found" />}>
            {(items) =>
              items.length === 0 ? (
                <EmptyState title={t('em.dispatch.messages.emptyTitle')} body={t('em.dispatch.messages.emptyBody')} testID="dispatch-messages-empty" />
              ) : (
                <View style={{ gap: 8 }} accessibilityRole="list" testID="dispatch-messages-list">
                  {items.map((m) => (
                    <MessageRow key={m.messageId} caseId={caseId} missionId={missionId} context={context} m={m} exact={exact} onChanged={refresh} />
                  ))}
                  {items.length >= 100 ? <InlineMessage tone="warning" message={t('em.dispatch.messages.bounded')} /> : null}
                </View>
              )
            }
          </ResourceStates>
          {canOp(p, 'sendEmergencyDispatchMessage') && version && !version.closed ? <SendForm key={`send|${version.version}|${context}`} caseId={caseId} missionId={missionId} version={version.version} context={context} onChanged={refresh} /> : null}
          {version?.closed ? <Caption testID="dispatch-messages-closed">{t('em.dispatch.messages.closed')}</Caption> : null}
        </View>
      ) : null}
    </View>
  );
}

function MessageRow({ caseId, missionId, context, m, exact, onChanged }: { readonly caseId: string; readonly missionId: string; readonly context: MessageContext; readonly m: DispatchMessage; readonly exact: (at: Instant) => string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  return (
    <View style={{ gap: 4 }} testID={`dispatch-message-${m.messageId}`}>
      <ListRow
        title={t(`em.dispatch.message.kind.${m.kind}` as TranslationKey)}
        subtitle={t('em.dispatch.message.row', { origin: t(`em.dispatch.side.${m.origin}` as TranslationKey), audience: t(`em.dispatch.side.${m.audience}` as TranslationKey), time: exact(m.recordedAt) })}
        status={m.acknowledgedAt ? { label: t('em.dispatch.message.acknowledged'), tone: 'success' } : { label: t('em.dispatch.message.unacknowledged'), tone: 'warning' }}
        icon="info"
        testID={`dispatch-message-row-${m.messageId}`}
      />
      {m.acknowledgedAt ? <Caption>{t('em.dispatch.message.acknowledgedAt', { time: exact(m.acknowledgedAt) })}</Caption> : null}
      {canAcknowledge(p, context, m) ? (
        <Runner
          runnerKey={`ack|${m.messageId}`}
          onChanged={onChanged}
          testID={`dispatch-message-ack-${m.messageId}`}
          choices={[{ action: { kind: 'acknowledge', caseId, missionId, messageId: m.messageId }, labelKey: 'em.dispatch.cmd.acknowledge', primary: false, confirm: null, testID: `dispatch-message-ack-${m.messageId}-submit` }]}
        />
      ) : null}
    </View>
  );
}

function SendForm({ caseId, missionId, version, context, onChanged }: { readonly caseId: string; readonly missionId: string; readonly version: number; readonly context: MessageContext; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<MessageKind | null>(null);
  const action: DispatchAction | null = kind ? { kind: 'send', caseId, missionId, version, context, message: kind } : null;
  return (
    <View style={{ gap: 8 }} testID="dispatch-send">
      <SectionHeader title={t('em.dispatch.send.title')} description={t('em.dispatch.send.description', { audience: t(`em.dispatch.side.${context === 'DISPATCH' ? 'CREW' : 'DISPATCH'}` as TranslationKey) })} />
      <RadioGroup<MessageKind> label={t('em.dispatch.send.kind')} options={MESSAGE_KINDS.map((k) => ({ value: k, label: t(`em.dispatch.message.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="dispatch-send-kind" />
      {action ? <Runner runnerKey={JSON.stringify(action)} onChanged={onChanged} testID="dispatch-send-actions" choices={[{ action, labelKey: 'em.dispatch.cmd.send', primary: true, confirm: null, testID: 'dispatch-send-submit' }]} /> : null}
    </View>
  );
}
