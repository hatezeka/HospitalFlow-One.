/**
 * Missions (P16.07-B): list, standalone creation and the mission detail.
 *
 *  - The list shows the missions the server authorizes (assigned crew or
 *    history reader), current or closed, cursor-paginated.
 *  - Standalone creation (dispatch owner, `ambulance.mission.assign`) offers
 *    only current shifts whose vehicle the SERVER evaluated `AVAILABLE`;
 *    an activated shift is never treated as ready.
 *  - The detail shows the mission, the responsibilities as separate server
 *    facts, the commands the returned state may offer (accept / decline only
 *    to the LEAD of the assigned crew per server membership rows), the
 *    still-open responsibilities around a cancellation, and the minimized
 *    timeline (mission history and transport events, as returned).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { useAllPages } from '@/services/pagination/use-all-pages';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText, useHospitalTimeText, usePageFailureText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp, type Perms } from '../../ops/ops-access';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { missionScreens, type CrewRole } from '../ambulance-access';
import { useAmbulanceApi } from '../ambulance-api';
import type { AmbulanceShift } from '../ambulance-contracts';
import { availabilityStatus } from '../ambulance-presentation';
import { sameMissionAction, useMissionApi, type MissionAction, type MissionActionResult } from '../mission-api';
import {
  CANCEL_REASONS,
  DECLINE_REASONS,
  MISSION_STATUSES,
  isMissionReference,
  type AmbulanceMission,
  type AmbulanceTransport,
  type CancelReason,
  type DeclineReason,
  type MissionEvent,
  type MissionStatus,
  type TransportEvent,
} from '../mission-contracts';
import { cancelBlockedBySupport, isClosedMission, leadOnlyWithheld, missionCommands, missionStatus } from '../mission-presentation';
import { AmbulanceScreen, lookupCode, useCrewLookup, useVehicleLookup, type AmbulanceNav } from './AmbulanceShared';
import { MissionFrame, ResponsibilitiesCard, UnresolvedList, crewRoleKey, useMissionCore } from './MissionShared';

type Choice = CommandChoice<MissionAction>;
type CurrentFilter = 'true' | 'false' | 'ALL';
type StatusFilter = MissionStatus | 'ALL';

// ---------------------------------------------------------------- list

export function AmbulanceMissionsScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = missionScreens(p).missions;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.missions.title')} subtitle={t('em.missions.scope')} testID="screen-ambulance-missions">
      {allowed ? <Missions nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function Missions({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const { permissions: p } = useEmReady();
  const time = useHospitalTimeText();
  const vehicles = useVehicleLookup(p);
  const [current, setCurrent] = useState<CurrentFilter>('true');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const filter = { current: current === 'ALL' ? null : current, status: status === 'ALL' ? null : status };
  return (
    <View style={{ gap: 12 }}>
      {missionScreens(p).createMission ? <ListRow title={t('em.createMission.title')} subtitle={t('em.createMission.subtitle')} icon="add" onPress={nav.createMission} testID="ambulance-missions-create" /> : null}
      <RadioGroup<CurrentFilter>
        label={t('em.missions.filter')}
        layout="chips"
        options={(['true', 'false', 'ALL'] as const).map((v) => ({ value: v, label: t(`em.missions.current.${v}` as TranslationKey) }))}
        value={current}
        onChange={setCurrent}
        testID="ambulance-missions-current"
      />
      <SelectField<StatusFilter>
        label={t('em.missions.status')}
        options={[{ value: 'ALL', label: t('em.filter.all') }, ...MISSION_STATUSES.map((s) => ({ value: s, label: t(`em.mission.status.${s}` as TranslationKey) }))]}
        value={status}
        onChange={(v) => setStatus(v ?? 'ALL')}
        testID="ambulance-missions-status"
      />
      <EmPagedList<AmbulanceMission>
        fetchPage={api.missionsPage(filter)}
        getKey={(m) => m.missionId}
        queryKey={`amb-missions|${current}|${status}`}
        renderItem={(m) => (
          <ListRow
            title={t('em.mission.rowTitle', { reference: m.reference })}
            subtitle={t('em.mission.rowSubtitle', {
              created: time(m.createdAt),
              vehicle: m.assignment ? lookupCode(vehicles, (v) => v.vehicleId === m.assignment!.vehicleId, m.assignment.vehicleId) : t('em.none'),
            })}
            status={missionStatus(t, m.status)}
            icon="ambulance"
            onPress={() => nav.mission(m.missionId)}
            testID={`ambulance-mission-${m.reference}`}
          />
        )}
        emptyTitle={t('em.missions.emptyTitle')}
        emptyBody={t('em.missions.emptyBody')}
        testID="ambulance-missions"
      />
    </View>
  );
}

// ---------------------------------------------------------------- eligible shifts (create / reassign)

/**
 * Current shifts whose vehicle the SERVER evaluated `AVAILABLE` and holds no
 * mission. Other current shifts are counted, never offered.
 */
function useEligibleShifts(p: Perms, token: number) {
  // Shift reads come from the P16.07-A API (no duplicate call).
  const ambulance = useAmbulanceApi();
  const vehicles = useVehicleLookup(p);
  const crews = useCrewLookup(p);
  const shifts = useAllPages<AmbulanceShift>({ fetchPage: ambulance.shiftsPage({ state: 'CURRENT', vehicleId: null, crewId: null }), getKey: (s) => s.shiftId, queryKey: `amb-mission-shifts|${token}` });
  const ready = shifts.status === 'ready' && vehicles.status === 'ready';
  const rows = ready
    ? shifts.items.map((s) => {
        const v = vehicles.items.find((x) => x.vehicleId === s.vehicleId) ?? null;
        return { shift: s, vehicle: v, eligible: !!v && v.availability === 'AVAILABLE' && v.currentMissionId === null && v.currentShiftId === s.shiftId };
      })
    : [];
  return { shifts, vehicles, crews, rows, ready, truncated: ready && (shifts.truncated || vehicles.truncated) };
}

function ShiftPicker({ p, token, exclude, value, onChange, testID }: { readonly p: Perms; readonly token: number; readonly exclude: string | null; readonly value: string | null; readonly onChange: (v: string | null) => void; readonly testID: string }) {
  const { t } = useI18n();
  const failureText = usePageFailureText();
  const e = useEligibleShifts(p, token);
  for (const view of [e.shifts, e.vehicles]) {
    if (view.status === 'error') {
      const f = failureText(view.error);
      return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.retry} testID={`${testID}-error`} />;
    }
  }
  if (!e.ready) return <LoadingState testID={`${testID}-loading`} />;
  const eligible = e.rows.filter((r) => r.eligible && r.shift.shiftId !== exclude);
  const others = e.rows.filter((r) => !r.eligible && r.shift.shiftId !== exclude);
  return (
    <View style={{ gap: 8 }}>
      <SelectField
        label={t('em.createMission.shift')}
        requirement="required"
        options={eligible.map((r) => ({
          value: r.shift.shiftId,
          label: r.vehicle ? r.vehicle.code : emRef(r.shift.vehicleId),
          description: t('em.createMission.shiftOption', { crew: lookupCode(e.crews, (c) => c.crewId === r.shift.crewId, r.shift.crewId), availability: r.vehicle ? availabilityStatus(t, r.vehicle.availability).label : t('em.unknown') }),
        }))}
        value={value}
        onChange={onChange}
        helperText={eligible.length === 0 ? t('em.createMission.noShift') : undefined}
        testID={testID}
      />
      {others.length > 0 ? (
        <Caption testID={`${testID}-not-ready`}>
          {t('em.createMission.notReady', {
            list: others.map((r) => `${r.vehicle ? r.vehicle.code : emRef(r.shift.vehicleId)} (${r.vehicle ? availabilityStatus(t, r.vehicle.availability).label : t('em.unknown')})`).join(', '),
          })}
        </Caption>
      ) : null}
      {e.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- create

export function AmbulanceCreateMissionScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = missionScreens(p).createMission && canOp(p, 'listAmbulanceVehicles');
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.createMission.title')} subtitle={t('em.createMission.scope')} testID="screen-ambulance-create-mission">
      {allowed ? <CreateMissionForm nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function CreateMissionForm({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const action: MissionAction | null = shiftId && isMissionReference(reference) ? { kind: 'createMission', shiftId, reference } : null;
  return (
    <View style={{ gap: 12 }} testID="ambulance-create-mission-form">
      <ShiftPicker p={p} token={token} exclude={null} value={shiftId} onChange={setShiftId} testID="ambulance-create-mission-shift" />
      <TextField
        label={t('em.createMission.reference')}
        value={reference}
        onChangeText={(v) => setReference(v.toUpperCase())}
        autoCapitalize="characters"
        maxLength={32}
        required
        helperText={t('em.createMission.referenceHint')}
        errorText={reference && !isMissionReference(reference) ? t('em.form.codeInvalid') : undefined}
        testID="ambulance-create-mission-reference"
      />
      <Caption>{t('em.createMission.readinessNote')}</Caption>
      {action ? (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameMissionAction}
          choices={[{ action, labelKey: 'em.cmd.createMission', primary: true, confirm: { titleKey: 'em.cmd.createMission.title', messageKey: 'em.cmd.createMission.body' }, testID: 'ambulance-create-mission-submit' }]}
          onConfirmed={(_, r) => nav.mission(r.id)}
          onRefresh={() => setToken((x) => x + 1)}
          refreshing={false}
          testID="ambulance-create-mission-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- detail

export function AmbulanceMissionScreen({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <MissionFrame nav={nav} missionId={missionId} screen="mission" title={t('em.mission.title')} testID="screen-ambulance-mission">
      {(id) => <MissionDetail key={id} nav={nav} missionId={id} />}
    </MissionFrame>
  );
}

function MissionDetail({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string }) {
  const { t } = useI18n();
  const [token, setToken] = useState(0);
  const core = useMissionCore(missionId, token);
  const refresh = () => setToken((x) => x + 1);
  return (
    <ResourceStates view={core.mission} testID="ambulance-mission" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.mission.notFound')} testID="ambulance-mission-not-found" />}>
      {(m) => (
        <View style={{ gap: 16 }}>
          <MissionCard mission={m} role={core.crew.role} roleStatus={core.crew.status} />
          {core.canTransport ? (
            <ResourceStates view={core.transport} testID="ambulance-mission-transport" notFound={<InlineMessage tone="info" message={t('em.transport.none')} />}>
              {(tr) => (
                <View style={{ gap: 16 }}>
                  <ResponsibilitiesCard transport={tr} testID="mission-responsibilities" />
                  {isClosedMission(m.status) ? <UnresolvedList transport={tr} testID="mission-unresolved" /> : null}
                  <MissionCommands mission={m} transport={tr} role={core.crew.role} onChanged={refresh} />
                </View>
              )}
            </ResourceStates>
          ) : (
            <MissionCommands mission={m} transport={null} role={core.crew.role} onChanged={refresh} />
          )}
          {core.crew.status === 'unavailable' && m.assignment && !isClosedMission(m.status) ? <Caption testID="ambulance-mission-role-unknown">{t('em.mission.roleUnknown')}</Caption> : null}
          <MissionLinks nav={nav} missionId={missionId} />
          <MissionTimeline missionId={missionId} token={token} />
        </View>
      )}
    </ResourceStates>
  );
}

function MissionCard({ mission: m, role, roleStatus }: { readonly mission: AmbulanceMission; readonly role: CrewRole | null; readonly roleStatus: 'loading' | 'ready' | 'unavailable' }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const vehicles = useVehicleLookup(p, m.assignment !== null);
  const crews = useCrewLookup(p, m.assignment !== null);
  return (
    <InfoCard title={t('em.mission.cardTitle', { reference: m.reference })} status={missionStatus(t, m.status)} icon="ambulance" testID="ambulance-mission-card">
      <DetailList
        items={[
          { label: t('em.mission.reason'), value: m.reason ? t(`em.mission.reason.${m.reason}` as TranslationKey) : t('em.none') },
          { label: t('em.mission.vehicle'), value: m.assignment ? lookupCode(vehicles, (v) => v.vehicleId === m.assignment!.vehicleId, m.assignment.vehicleId) : t('em.none') },
          { label: t('em.mission.crew'), value: m.assignment ? lookupCode(crews, (c) => c.crewId === m.assignment!.crewId, m.assignment.crewId) : t('em.none') },
          { label: t('em.mission.assignedAt'), value: m.assignment ? exact(m.assignment.assignedAt) : t('em.none') },
          { label: t('em.mission.yourRole'), value: role ? t(crewRoleKey(role)) : roleStatus === 'loading' ? t('em.loading') : t('em.mission.notCrew') },
          { label: t('em.mission.created'), value: exact(m.createdAt) },
          { label: t('em.mission.updated'), value: exact(m.updatedAt) },
          { label: t('em.mission.closed'), value: m.closedAt ? exact(m.closedAt) : t('em.mission.open') },
          { label: t('em.version'), value: String(m.version) },
        ]}
      />
    </InfoCard>
  );
}

const CONFIRMED: Partial<Record<MissionAction['kind'], boolean>> = { accept: true, decline: true, cancel: true, depart: true, arriveScene: true, noTransport: true, startTransport: true, arriveDestination: true, complete: true, reassign: true };

function MissionCommands({ mission: m, transport: tr, role, onChanged }: { readonly mission: AmbulanceMission; readonly transport: AmbulanceTransport | null; readonly role: CrewRole | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const { permissions: p } = useEmReady();
  const commands = missionCommands(p, m, tr, role);
  const [declineReason, setDeclineReason] = useState<DeclineReason>('CREW_UNAVAILABLE');
  const [cancelReason, setCancelReason] = useState<CancelReason>('DISPATCH_WITHDRAWN');
  const [reassignShift, setReassignShift] = useState<string | null>(null);
  const base = { missionId: m.missionId, version: m.version };
  const choices: Choice[] = [];
  const push = (action: MissionAction, primary = false) =>
    choices.push({
      action,
      labelKey: `em.cmd.${action.kind}` as TranslationKey,
      primary,
      confirm: CONFIRMED[action.kind] ? { titleKey: `em.cmd.${action.kind}.title` as TranslationKey, messageKey: `em.cmd.${action.kind}.body` as TranslationKey } : null,
      testID: `ambulance-mission-cmd-${action.kind}`,
    });
  if (commands.includes('accept')) push({ kind: 'accept', ...base }, true);
  if (commands.includes('decline')) push({ kind: 'decline', ...base, reason: declineReason });
  if (commands.includes('depart')) push({ kind: 'depart', ...base }, true);
  if (commands.includes('arriveScene')) push({ kind: 'arriveScene', ...base }, true);
  if (commands.includes('noTransport')) push({ kind: 'noTransport', ...base });
  if (commands.includes('startTransport')) push({ kind: 'startTransport', ...base }, true);
  if (commands.includes('arriveDestination') && tr?.destination) push({ kind: 'arriveDestination', ...base, destinationSelectionId: tr.destination.destinationSelectionId }, true);
  if (commands.includes('complete')) push({ kind: 'complete', ...base }, true);
  if (commands.includes('reassign') && reassignShift) push({ kind: 'reassign', ...base, shiftId: reassignShift });
  if (commands.includes('cancel')) push({ kind: 'cancel', ...base, reason: cancelReason });
  // P16.08 (ATH:41, ATH:42): completion and no-transport are the crew lead's acts; a non-lead member is told so.
  const withheld = leadOnlyWithheld(p, m, tr, role);
  const completionBlocked = !!tr && !commands.includes('complete') && !withheld.includes('complete') && tr.status === 'HANDOVER_PENDING';
  // P16.08 (DSP:69, FCM:50): an open support request the caller can see blocks the cancellation.
  const cancelBlocked = (m.status === 'ASSIGNED' || m.status === 'ACCEPTED') && canOp(p, 'cancelAmbulanceMission') && cancelBlockedBySupport(tr);
  return (
    <View style={{ gap: 8 }} testID="ambulance-mission-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.mission.commandsHint')} />
      {m.status === 'ASSIGNED' && role && !(role.duty === 'CLINICIAN' && role.lead) && canOp(p, 'acceptAmbulanceMission') ? <Caption testID="ambulance-mission-lead-only">{t('em.mission.leadOnly')}</Caption> : null}
      {withheld.length > 0 ? <InlineMessage tone="info" message={t('em.mission.leadOnlyActs')} testID="ambulance-mission-lead-only-acts" /> : null}
      {cancelBlocked && tr ? (
        <View style={{ gap: 8 }}>
          <InlineMessage tone="warning" message={t('em.mission.cancelBlockedSupport')} testID="mission-cancel-blocked-support" />
          <UnresolvedList transport={tr} testID="mission-cancel-unresolved" />
        </View>
      ) : null}
      {commands.includes('decline') ? (
        <RadioGroup<DeclineReason> label={t('em.mission.declineReason')} layout="chips" options={DECLINE_REASONS.map((r) => ({ value: r, label: t(`em.mission.reason.${r}` as TranslationKey) }))} value={declineReason} onChange={setDeclineReason} testID="ambulance-mission-decline-reason" />
      ) : null}
      {commands.includes('reassign') ? <ShiftPicker p={p} token={0} exclude={m.assignment?.shiftId ?? null} value={reassignShift} onChange={setReassignShift} testID="ambulance-mission-reassign-shift" /> : null}
      {commands.includes('cancel') ? (
        <View style={{ gap: 8 }}>
          <RadioGroup<CancelReason> label={t('em.mission.cancelReason')} layout="chips" options={CANCEL_REASONS.map((r) => ({ value: r, label: t(`em.mission.reason.${r}` as TranslationKey) }))} value={cancelReason} onChange={setCancelReason} testID="ambulance-mission-cancel-reason" />
          {tr ? <UnresolvedList transport={tr} testID="mission-cancel-unresolved" /> : null}
        </View>
      ) : null}
      {commands.includes('noTransport') ? <Caption>{t('em.mission.noTransportNote')}</Caption> : null}
      {commands.includes('arriveDestination') ? <Caption testID="ambulance-mission-arrival-note">{t('em.mission.arrivalNote')}</Caption> : null}
      {commands.includes('complete') || completionBlocked ? <Caption testID="ambulance-mission-recovery-note">{t('em.mission.recoveryNote')}</Caption> : null}
      {completionBlocked ? <InlineMessage tone="info" message={t('em.mission.completionBlocked')} testID="ambulance-mission-completion-blocked" /> : null}
      {choices.length === 0 ? (
        <Caption testID="ambulance-mission-no-commands">{t('ops.actions.none')}</Caption>
      ) : (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={`${m.missionId}:${m.version}:${tr?.version ?? '-'}`}
          run={api.run}
          same={sameMissionAction}
          choices={choices}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-mission-actions"
        />
      )}
    </View>
  );
}

function MissionLinks({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = missionScreens(p);
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="ambulance-mission-links">
      {s.transport ? <ListRow title={t('em.transport.title')} subtitle={t('em.transport.subtitle')} icon="ambulance" onPress={() => nav.missionTransport(missionId)} testID="ambulance-mission-link-transport" /> : null}
      {s.location ? <ListRow title={t('em.location.title')} subtitle={t('em.location.subtitle')} icon="history" onPress={() => nav.missionLocation(missionId)} testID="ambulance-mission-link-location" /> : null}
      {s.patient ? <ListRow title={t('em.patient.title')} subtitle={t('em.patient.subtitle')} icon="person" onPress={() => nav.missionPatient(missionId)} testID="ambulance-mission-link-patient" /> : null}
      {s.handover ? <ListRow title={t('em.handover.title')} subtitle={t('em.handover.subtitle')} icon="verified" onPress={() => nav.missionHandover(missionId)} testID="ambulance-mission-link-handover" /> : null}
    </View>
  );
}

function MissionTimeline({ missionId, token }: { readonly missionId: string; readonly token: number }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  if (!canOp(p, 'listAmbulanceMissionHistory') && !canOp(p, 'listAmbulanceTransportEvents')) return <Caption testID="ambulance-mission-timeline-none">{t('em.timeline.noPermission')}</Caption>;
  return (
    <View style={{ gap: 12 }} testID="ambulance-mission-timeline">
      <SectionHeader title={t('em.timeline.title')} description={t('em.timeline.description')} />
      {canOp(p, 'listAmbulanceMissionHistory') ? (
        <EmPagedList<MissionEvent>
          fetchPage={api.missionHistoryPage(missionId)}
          getKey={(e) => e.eventId}
          queryKey={`amb-mission-history|${missionId}|${token}`}
          renderItem={(e) => <ListRow title={t(`em.event.${e.eventType}` as TranslationKey)} subtitle={exact(e.occurredAt)} icon="history" testID={`ambulance-mission-event-${e.eventId}`} />}
          emptyTitle={t('em.timeline.emptyTitle')}
          emptyBody={t('em.timeline.emptyBody')}
          testID="ambulance-mission-history"
        />
      ) : null}
      {canOp(p, 'listAmbulanceTransportEvents') ? (
        <EmPagedList<TransportEvent>
          fetchPage={api.transportEventsPage(missionId)}
          getKey={(e) => e.eventId}
          queryKey={`amb-transport-events|${missionId}|${token}`}
          renderItem={(e) => <ListRow title={t(`em.tevent.${e.eventType}` as TranslationKey)} subtitle={exact(e.occurredAt)} icon="history" testID={`ambulance-transport-event-${e.eventId}`} />}
          emptyTitle={t('em.timeline.emptyTitle')}
          emptyBody={t('em.timeline.emptyBody')}
          testID="ambulance-transport-events"
        />
      ) : null}
    </View>
  );
}
