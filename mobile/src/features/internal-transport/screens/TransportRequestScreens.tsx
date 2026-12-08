/**
 * One transport request (P16.08-A): detail and movement commands, worker
 * assignment, canonical equipment, destination (evaluation, exclusive bed
 * reservation, rescheduling) and history (plans, events, escalation
 * resolution).
 *
 *  - Every command carries the request version exactly as last read; the
 *    runner is keyed by that version so a refreshed state starts a new
 *    logical action. Consequential acts ask for confirmation and re-read the
 *    request immediately before sending.
 *  - Handover is operational acceptance, NOT a Care placement change. The
 *    placement changes only through the Care-authorized transfer of a
 *    PERMANENT transport, offered separately after the handover.
 *  - Completion obligations (unapplied Care transfer, open escalations) are
 *    shown as the server reports them; completion is never inferred.
 *  - Cancellation is offered only before pickup; after pickup the screen
 *    says so and offers the escalation.
 *  - The destination bed reservation is an exclusive RESERVATION of the
 *    effective plan; occupancy and the Emergency hold are shown as returned
 *    and no free bed is ever computed.
 * See docs/p16-08/INTERNAL_TRANSPORT_LIFECYCLE.md.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { EMPTY_MOMENT, type MomentDraft } from '../../ops/hospital-time';
import { HospitalZoneGate, HospitalZoneNote } from '../../ops/OpsShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { transportScreens } from '../transport-access';
import { useTransportApi, type TransportAction } from '../transport-api';
import { ESCALATED_EVENT, ESCALATION_REASONS, type EscalationReason, type TransportAssignment, type TransportEquipment, type TransportEvent, type TransportPlan, type TransportRequest, type TransportWorker } from '../transport-contracts';
import {
  assignmentOffered,
  assignmentStatus,
  cancelState,
  completionBlockers,
  destinationBedPlan,
  destinationCommandsOffered,
  detailCommands,
  equipmentCommandsOffered,
  eventLabel,
  itRef,
  replacesAssignment,
  reservationStatus,
  resolveOffered,
} from '../transport-presentation';
import { EquipmentRow, momentValue, OptionalMomentInput } from './TransportHomeScreens';
import { confirmOf, RequestFrame, RequestHeader, Rules, TransportRunner, WithRequest, type TransportNav } from './TransportShared';

type Choice = CommandChoice<TransportAction>;
type Props = { readonly nav: TransportNav; readonly requestId: string | undefined };
const v = (r: TransportRequest) => ({ requestId: r.requestId, version: r.version });

/** A request screen body with a refresh token and the request read. */
function RequestBody({ requestId, testID, children }: { readonly requestId: string; readonly testID: string; readonly children: (r: TransportRequest, refresh: () => void) => ReactNode }) {
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  return (
    <WithRequest requestId={requestId} token={token} testID={testID}>
      {(r) => children(r, refresh)}
    </WithRequest>
  );
}

// ---------------------------------------------------------------- detail

export function TransportRequestScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  return (
    <RequestFrame nav={nav} requestId={requestId} screen="request" title={t('it.request.title')} subtitle={t('it.request.scope')} testID="screen-it-request">
      {(id) => (
        <RequestBody key={id} requestId={id} testID="it-request">
          {(r, refresh) => (
            <View style={{ gap: 16 }}>
              <RequestHeader r={r} testID="it-request-header" />
              <DetailCommands r={r} onChanged={refresh} />
              {r.phase === 'COMPLETED' && r.awaitingReturn && canOp(p, 'createInternalTransportReturn') ? <ReturnSection r={r} onChanged={refresh} /> : null}
              <RequestLinks nav={nav} r={r} />
            </View>
          )}
        </RequestBody>
      )}
    </RequestFrame>
  );
}

function RequestLinks({ nav, r }: { readonly nav: TransportNav; readonly r: TransportRequest }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = transportScreens(p);
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="it-request-links">
      {s.assignment ? <ListRow title={t('it.assignment.title')} subtitle={t('it.assignment.subtitle')} icon="person" onPress={() => nav.assignment(r.requestId)} testID="it-request-link-assignment" /> : null}
      {s.equipment ? <ListRow title={t('it.equipment.title')} subtitle={t('it.equipment.subtitle')} icon="check" onPress={() => nav.equipment(r.requestId)} testID="it-request-link-equipment" /> : null}
      {s.destination ? <ListRow title={t('it.destination.title')} subtitle={t('it.destination.subtitle')} icon="bed" onPress={() => nav.destination(r.requestId)} testID="it-request-link-destination" /> : null}
      {s.history ? <ListRow title={t('it.history.title')} subtitle={t('it.history.subtitle')} icon="history" onPress={() => nav.history(r.requestId)} testID="it-request-link-history" /> : null}
    </View>
  );
}

function DetailCommands({ r, onChanged }: { readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const offered = detailCommands(p, r);
  // Nothing is pre-selected: the escalation reason and the receiver are explicit choices.
  const [reason, setReason] = useState<EscalationReason | null>(null);
  const [receiver, setReceiver] = useState('');
  const receiverId = receiver.trim();
  const blockers = completionBlockers(r);
  const cancel = cancelState(r);
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (offered.includes('respond')) {
    choices.push({ action: { kind: 'respond', ...v(r), assignmentId: r.assignmentId!, decision: 'ACCEPT' }, labelKey: 'it.cmd.accept', primary: true, confirm: null, testID: 'it-cmd-accept' });
    choices.push({ action: { kind: 'respond', ...v(r), assignmentId: r.assignmentId!, decision: 'DECLINE' }, labelKey: 'it.cmd.decline', primary: false, confirm: { titleKey: 'it.cmd.decline.title', messageKey: 'it.cmd.decline.body' }, testID: 'it-cmd-decline' });
    rules.push('it.rule.respond');
  }
  if (offered.includes('pickup')) {
    choices.push({ action: { kind: 'pickup', ...v(r), planId: r.planId }, labelKey: 'it.cmd.pickup', primary: true, confirm: confirmOf('pickup'), testID: 'it-cmd-pickup' });
    rules.push(r.purpose === 'RETURN' ? 'it.rule.pickupReturn' : 'it.rule.pickup');
  }
  if (offered.includes('start')) choices.push({ action: { kind: 'start', ...v(r) }, labelKey: 'it.cmd.start', primary: true, confirm: null, testID: 'it-cmd-start' });
  if (offered.includes('arrival')) {
    choices.push({ action: { kind: 'arrival', ...v(r), planId: r.planId, roomId: r.destinationRoomId }, labelKey: 'it.cmd.arrival', primary: true, confirm: null, testID: 'it-cmd-arrival' });
    rules.push('it.rule.arrival');
  }
  if (offered.includes('submitHandover')) {
    if (isBackendUuid(receiverId)) choices.push({ action: { kind: 'submitHandover', ...v(r), receivingStaffId: receiverId }, labelKey: 'it.cmd.submitHandover', primary: true, confirm: null, testID: 'it-cmd-submit-handover' });
    rules.push('it.rule.submitHandover');
  }
  if (offered.includes('confirmHandover')) {
    choices.push({ action: { kind: 'confirmHandover', ...v(r), submissionId: r.handoverSubmissionId! }, labelKey: 'it.cmd.confirmHandover', primary: true, confirm: confirmOf('confirmHandover'), testID: 'it-cmd-confirm-handover' });
    rules.push('it.rule.confirmHandover');
  }
  if (r.phase === 'HANDOVER_PENDING' || r.phase === 'HANDED_OVER') rules.push('it.rule.handoverNotPlacement');
  if (offered.includes('careTransfer')) {
    choices.push({ action: { kind: 'careTransfer', ...v(r), expectedLocationId: r.originalLocationId }, labelKey: 'it.cmd.careTransfer', primary: true, confirm: confirmOf('careTransfer'), testID: 'it-cmd-care-transfer' });
    rules.push('it.rule.careTransfer');
  }
  if (r.phase === 'HANDED_OVER' && r.kind === 'TEMPORARY') rules.push('it.rule.temporaryKeepsPlacement');
  if (offered.includes('complete')) choices.push({ action: { kind: 'complete', ...v(r) }, labelKey: 'it.cmd.complete', primary: blockers.length === 0, confirm: confirmOf('complete'), disabled: blockers.length > 0, testID: 'it-cmd-complete' });
  if (offered.includes('cancel')) choices.push({ action: { kind: 'cancel', ...v(r) }, labelKey: 'it.cmd.cancel', primary: false, confirm: confirmOf('cancel'), testID: 'it-cmd-cancel' });
  if (offered.includes('escalate') && reason) choices.push({ action: { kind: 'escalate', ...v(r), reason }, labelKey: 'it.cmd.escalate', primary: false, confirm: null, testID: 'it-cmd-escalate' });
  return (
    <View style={{ gap: 12 }} testID="it-request-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('it.request.commandsHint')} />
      {r.phase === 'HANDED_OVER' && blockers.length > 0 ? (
        <NotificationBanner
          tone="warning"
          title={t('it.complete.blockedTitle')}
          message={blockers.map((b) => t(b === 'careTransfer' ? 'it.complete.blocker.careTransfer' : 'it.complete.blocker.escalations', { count: r.openEscalations })).join(' ')}
          testID="it-complete-blockers"
        />
      ) : null}
      {cancel === 'afterPickup' && canOp(p, 'cancelInternalTransportRequest') ? <InlineMessage tone="info" message={t('it.cancel.afterPickup')} testID="it-cancel-after-pickup" /> : null}
      {cancel === 'blockedByEscalation' && canOp(p, 'cancelInternalTransportRequest') ? <InlineMessage tone="warning" message={t('it.cancel.blockedByEscalation')} testID="it-cancel-blocked" /> : null}
      {offered.includes('submitHandover') ? (
        <TextField label={t('it.form.receivingStaffId')} value={receiver} onChangeText={setReceiver} required maxLength={36} errorText={receiver.trim() !== '' && !isBackendUuid(receiverId) ? t('it.form.uuidInvalid') : undefined} testID="it-handover-receiver" />
      ) : null}
      {offered.includes('escalate') ? (
        <RadioGroup<EscalationReason>
          label={t('it.form.escalationReason')}
          layout="chips"
          options={ESCALATION_REASONS.map((x) => ({ value: x, label: t(`it.reason.${x}` as TranslationKey) }))}
          value={reason}
          onChange={setReason}
          testID="it-escalation-reason"
        />
      ) : null}
      <Rules keys={rules} testID="it-request-rules" />
      {choices.length === 0 && !offered.includes('escalate') && !offered.includes('submitHandover') ? <Caption testID="it-request-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}|${reason ?? ''}|${receiverId}`} onChanged={onChanged} choices={choices} testID="it-request-actions" /> : null}
    </View>
  );
}

/** The return leg: created by the receiver of the completed temporary outbound; destination fixed by the server to the original room and bed. */
function ReturnSection({ r, onChanged }: { readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  if (!canOp(p, 'listInternalTransportModes')) return <Caption testID="it-return-no-modes">{t('it.return.noModeRead')}</Caption>;
  return (
    <View style={{ gap: 8 }} testID="it-return">
      <SectionHeader title={t('it.return.title')} description={t('it.return.description')} />
      <HospitalZoneGate testID="it-return">{(zone) => <ReturnForm zone={zone} r={r} onChanged={onChanged} />}</HospitalZoneGate>
    </View>
  );
}

function ReturnForm({ zone, r, onChanged }: { readonly zone: string; readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useTransportApi();
  const modes = useApiResource('it-return-modes', api.modes);
  const [modeId, setModeId] = useState<string | null>(null);
  const [moment, setMoment] = useState<MomentDraft>(EMPTY_MOMENT);
  const requestedAt = momentValue(moment, zone);
  return (
    <ResourceStates view={modes} testID="it-return-modes" notFound={<Caption>{t('it.modes.emptyBody')}</Caption>}>
      {(list) => {
        const usable = list.filter((m) => m.active);
        const choices: Choice[] = modeId && requestedAt !== undefined ? [{ action: { kind: 'createReturn', ...v(r), modeId, requestedAt }, labelKey: 'it.cmd.createReturn', primary: true, confirm: null, testID: 'it-cmd-create-return' }] : [];
        return (
          <View style={{ gap: 8 }}>
            <HospitalZoneNote zone={zone} />
            <RadioGroup<string>
              label={t('it.form.mode')}
              layout="chips"
              options={usable.map((m) => ({ value: m.modeId, label: t(`it.mode.${m.code}` as TranslationKey) }))}
              value={modeId}
              onChange={setModeId}
              requirement="required"
              testID="it-return-mode"
            />
            <OptionalMomentInput zone={zone} label={t('it.form.requestedAt')} draft={moment} onChange={setMoment} testID="it-return-moment" />
            <Caption testID="it-return-rule">{t('it.rule.return')}</Caption>
            {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}|${modeId}|${requestedAt ?? ''}`} onChanged={onChanged} choices={choices} testID="it-return-actions" /> : null}
          </View>
        );
      }}
    </ResourceStates>
  );
}

// ---------------------------------------------------------------- assignment

export function TransportAssignmentScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <RequestFrame nav={nav} requestId={requestId} screen="assignment" title={t('it.assignment.title')} subtitle={t('it.assignment.scope')} testID="screen-it-assignment">
      {(id) => (
        <RequestBody key={id} requestId={id} testID="it-assignment">
          {(r, refresh) => <Assignment r={r} onChanged={refresh} />}
        </RequestBody>
      )}
    </RequestFrame>
  );
}

function Assignment({ r, onChanged }: { readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTransportApi();
  const [worker, setWorker] = useState<string | null>(null);
  const offered = assignmentOffered(p, r);
  const replace = replacesAssignment(r);
  const choices: Choice[] =
    offered && worker
      ? [{ action: { kind: 'assign', ...v(r), workerStaffId: worker, replace }, labelKey: replace ? 'it.cmd.reassign' : 'it.cmd.assign', primary: true, confirm: confirmOf('assign'), testID: 'it-cmd-assign' }]
      : [];
  return (
    <View style={{ gap: 16 }}>
      <InfoCard title={t('it.assignment.current')} status={r.assignmentStatus ? assignmentStatus(t, r.assignmentStatus) : { label: t('it.assignment.none'), tone: 'neutral' }} icon="person" testID="it-assignment-current">
        <DetailList
          items={[
            { label: t('it.request.worker'), value: r.workerStaffId ? itRef(r.workerStaffId) : t('em.none') },
            { label: t('it.request.task'), value: t(`it.task.${r.taskStatus}` as TranslationKey) },
            { label: t('em.version'), value: String(r.version) },
          ]}
        />
      </InfoCard>
      {offered ? (
        <View style={{ gap: 8 }} testID="it-workers">
          <SectionHeader title={t('it.assignment.workers')} description={t('it.assignment.workersHint')} />
          <EmPagedList<TransportWorker>
            fetchPage={api.workersPage(r.requestId)}
            getKey={(w) => w.staffId}
            queryKey={`it-workers|${r.requestId}`}
            renderItem={(w) => (
              <ListRow
                title={t('it.assignment.workerTitle', { code: w.staffCode })}
                subtitle={itRef(w.staffId)}
                meta={worker === w.staffId ? t('it.equipment.selected') : undefined}
                status={w.assigned ? { label: t('it.assignment.busy'), tone: 'warning' } : { label: t('it.assignment.free'), tone: 'neutral' }}
                icon="person"
                onPress={() => setWorker(w.staffId)}
                testID={`it-worker-${w.staffId}`}
              />
            )}
            emptyTitle={t('it.assignment.workersEmptyTitle')}
            emptyBody={t('it.assignment.workersEmptyBody')}
            testID="it-workers-list"
          />
          {replace ? <Caption testID="it-assignment-replace-rule">{t('it.rule.replace')}</Caption> : null}
          {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}|${worker ?? ''}`} onChanged={onChanged} choices={choices} testID="it-assignment-actions" /> : null}
        </View>
      ) : (
        <Caption testID="it-assignment-closed">{t('it.assignment.closed')}</Caption>
      )}
      {canOp(p, 'listInternalTransportAssignments') ? (
        <View style={{ gap: 8 }} testID="it-assignments">
          <SectionHeader title={t('it.assignment.history')} />
          <EmPagedList<TransportAssignment>
            fetchPage={api.assignmentsPage(r.requestId)}
            getKey={(a) => a.assignmentId}
            queryKey={`it-assignments|${r.requestId}|${r.version}`}
            renderItem={(a) => <AssignmentRow a={a} />}
            emptyTitle={t('it.assignment.historyEmptyTitle')}
            emptyBody={t('it.assignment.historyEmptyBody')}
            testID="it-assignments-list"
          />
        </View>
      ) : null}
    </View>
  );
}

function AssignmentRow({ a }: { readonly a: TransportAssignment }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('it.assignment.rowTitle', { ref: itRef(a.staffId) })}
      subtitle={a.endedAt ? t('it.assignment.rowEnded', { from: exact(a.createdAt), to: exact(a.endedAt) }) : t('it.assignment.rowOpen', { from: exact(a.createdAt) })}
      status={assignmentStatus(t, a.status)}
      icon="person"
      testID={`it-assignment-${a.assignmentId}`}
    />
  );
}

// ---------------------------------------------------------------- equipment

export function TransportEquipmentScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <RequestFrame nav={nav} requestId={requestId} screen="equipment" title={t('it.equipment.title')} subtitle={t('it.equipment.scope')} testID="screen-it-equipment">
      {(id) => (
        <RequestBody key={id} requestId={id} testID="it-equipment">
          {(r, refresh) => <Equipment r={r} onChanged={refresh} />}
        </RequestBody>
      )}
    </RequestFrame>
  );
}

function Equipment({ r, onChanged }: { readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTransportApi();
  const [selected, setSelected] = useState<string | null>(null);
  const offered = equipmentCommandsOffered(p, r);
  const choices: Choice[] = [];
  if (offered.reserve && selected) choices.push({ action: { kind: 'reserveEquipment', ...v(r), equipmentId: selected }, labelKey: 'it.cmd.reserveEquipment', primary: true, confirm: null, testID: 'it-cmd-reserve-equipment' });
  if (offered.release) choices.push({ action: { kind: 'releaseEquipment', ...v(r) }, labelKey: 'it.cmd.releaseEquipment', primary: false, confirm: confirmOf('releaseEquipment'), testID: 'it-cmd-release-equipment' });
  return (
    <View style={{ gap: 12 }}>
      <InlineMessage
        tone="info"
        message={r.equipmentKind ? t('it.equipment.needs', { kind: t(`it.equipmentKind.${r.equipmentKind}` as TranslationKey), mode: t(`it.mode.${r.mode}` as TranslationKey) }) : t('it.equipment.notNeeded')}
        testID="it-equipment-need"
      />
      <Caption testID="it-equipment-canonical">{t('it.equipment.canonical')}</Caption>
      <Caption testID="it-equipment-own-reservation">{t('it.equipment.ownReservationUnpublished')}</Caption>
      {r.phase !== 'REQUESTED' ? <Caption testID="it-equipment-closed">{t('it.equipment.closed')}</Caption> : null}
      <EmPagedList<TransportEquipment>
        fetchPage={api.equipmentPage}
        getKey={(e) => e.equipmentId}
        queryKey={`it-equipment|${r.requestId}|${r.version}`}
        renderItem={(e) => <EquipmentRow e={e} selected={selected === e.equipmentId} onPress={offered.reserve && e.kind === r.equipmentKind ? () => setSelected(e.equipmentId) : undefined} />}
        emptyTitle={t('it.equipment.emptyTitle')}
        emptyBody={t('it.equipment.emptyBody')}
        testID="it-equipment-list"
      />
      {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}|${selected ?? ''}`} onChanged={onChanged} choices={choices} testID="it-equipment-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- destination

export function TransportDestinationScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <RequestFrame nav={nav} requestId={requestId} screen="destination" title={t('it.destination.title')} subtitle={t('it.destination.scope')} testID="screen-it-destination">
      {(id) => (
        <RequestBody key={id} requestId={id} testID="it-destination">
          {(r, refresh) => <Destination r={r} onChanged={refresh} />}
        </RequestBody>
      )}
    </RequestFrame>
  );
}

function Destination({ r, onChanged }: { readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTransportApi();
  const exact = useExactTimeText();
  const yes = (b: boolean) => t(b ? 'em.yes' : 'em.no');
  const facts = useApiResource(`it-destination|${r.requestId}|${r.version}`, () => api.destination(r.requestId));
  const reservation = useApiResource(`it-destination-reservation|${r.requestId}|${r.version}`, () => api.destinationReservation(r.requestId));
  const offered = destinationCommandsOffered(p, r);
  const choices: Choice[] = [];
  if (offered.evaluate) choices.push({ action: { kind: 'evaluateDestination', ...v(r) }, labelKey: 'it.cmd.evaluateDestination', primary: false, confirm: null, testID: 'it-cmd-evaluate' });
  if (offered.reserve) choices.push({ action: { kind: 'reserveDestination', ...v(r), planId: r.planId }, labelKey: 'it.cmd.reserveDestination', primary: true, confirm: confirmOf('reserveDestination'), testID: 'it-cmd-reserve-destination' });
  return (
    <View style={{ gap: 16 }}>
      <ResourceStates view={facts} testID="it-destination-facts" notFound={<Caption>{t('it.request.notFound')}</Caption>}>
        {(d) => (
          <InfoCard title={t('it.destination.factsTitle', { ref: itRef(d.roomId) })} subtitle={t('it.request.planValue', { ref: itRef(d.planId), revision: d.planRevision })} icon="bed" testID="it-destination-card">
            <DetailList
              items={[
                { label: t('it.request.destinationBed'), value: d.bedId ? itRef(d.bedId) : t('em.none') },
                { label: t('it.destination.topologyCurrent'), value: yes(d.topologyCurrent) },
                { label: t('it.destination.bedOccupied'), value: d.bedId ? yes(d.bedOccupied) : t('it.destination.noBed') },
                { label: t('it.destination.emergencyReserved'), value: yes(d.emergencyReserved) },
                { label: t('it.destination.hygienePolicy'), value: d.hygienePolicyVersion === null ? t('it.destination.noPolicy') : String(d.hygienePolicyVersion) },
                {
                  label: t('it.destination.lastEvaluation'),
                  value: d.lastEvaluation
                    ? t('it.destination.evaluationValue', { result: t(d.lastEvaluation.satisfied ? 'it.destination.satisfied' : 'it.destination.notSatisfied'), at: exact(d.lastEvaluation.checkedAt), policy: d.lastEvaluation.policyVersion === null ? t('em.none') : String(d.lastEvaluation.policyVersion) })
                    : t('it.destination.notEvaluated'),
                },
              ]}
            />
          </InfoCard>
        )}
      </ResourceStates>
      <Caption testID="it-destination-occupancy-rule">{t('it.rule.occupancyIsCare')}</Caption>
      <View style={{ gap: 8 }} testID="it-destination-reservation">
        <SectionHeader title={t('it.reservation.title')} description={t(destinationBedPlan(r) ? 'it.reservation.description' : 'it.reservation.notApplicable')} />
        <ResourceStates view={reservation} testID="it-reservation" notFound={<Caption>{t('it.request.notFound')}</Caption>}>
          {(res) =>
            res ? (
              <InfoCard title={t('it.reservation.bed', { ref: itRef(res.bedId) })} status={reservationStatus(t, res.endReason, res.endedAt)} icon="bed" testID="it-reservation-card">
                <DetailList
                  items={[
                    { label: t('it.request.plan'), value: t('it.request.planValue', { ref: itRef(res.planId), revision: res.planRevision }) },
                    { label: t('it.reservation.reservedAt'), value: exact(res.reservedAt) },
                    { label: t('it.reservation.endedAt'), value: res.endedAt ? exact(res.endedAt) : t('em.none') },
                    { label: t('it.reservation.legacy'), value: yes(res.legacy) },
                  ]}
                />
              </InfoCard>
            ) : (
              <Caption testID="it-reservation-none">{t('it.reservation.none')}</Caption>
            )
          }
        </ResourceStates>
      </View>
      {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}`} onChanged={onChanged} choices={choices} testID="it-destination-actions" /> : null}
      {offered.reschedule ? <HospitalZoneGate testID="it-reschedule">{(zone) => <RescheduleForm zone={zone} r={r} onChanged={onChanged} />}</HospitalZoneGate> : null}
    </View>
  );
}

function RescheduleForm({ zone, r, onChanged }: { readonly zone: string; readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [room, setRoom] = useState('');
  const [bed, setBed] = useState('');
  const [moment, setMoment] = useState<MomentDraft>(EMPTY_MOMENT);
  const roomId = room.trim();
  const bedId = bed.trim();
  const requestedAt = momentValue(moment, zone);
  const ready = isBackendUuid(roomId) && (bedId === '' || isBackendUuid(bedId)) && requestedAt !== undefined;
  const choices: Choice[] = ready
    ? [{ action: { kind: 'reschedule', ...v(r), destinationRoomId: roomId, destinationBedId: bedId === '' ? null : bedId, requestedAt: requestedAt ?? null }, labelKey: 'it.cmd.reschedule', primary: true, confirm: confirmOf('reschedule'), testID: 'it-cmd-reschedule' }]
    : [];
  return (
    <View style={{ gap: 8 }} testID="it-reschedule">
      <SectionHeader title={t('it.reschedule.title')} description={t('it.reschedule.description')} />
      <HospitalZoneNote zone={zone} />
      <TextField label={t('it.form.destinationRoomId')} value={room} onChangeText={setRoom} required maxLength={36} errorText={room.trim() !== '' && !isBackendUuid(roomId) ? t('it.form.uuidInvalid') : undefined} testID="it-reschedule-room" />
      <TextField label={t('it.form.destinationBedId')} value={bed} onChangeText={setBed} optional maxLength={36} errorText={bedId !== '' && !isBackendUuid(bedId) ? t('it.form.uuidInvalid') : undefined} testID="it-reschedule-bed" />
      <OptionalMomentInput zone={zone} label={t('it.form.requestedAt')} draft={moment} onChange={setMoment} testID="it-reschedule-moment" />
      <Caption testID="it-reschedule-rule">{t('it.rule.reschedule')}</Caption>
      {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}|${roomId}|${bedId}|${requestedAt ?? ''}`} onChanged={onChanged} choices={choices} testID="it-reschedule-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- history

export function TransportHistoryScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <RequestFrame nav={nav} requestId={requestId} screen="history" title={t('it.history.title')} subtitle={t('it.history.scope')} testID="screen-it-history">
      {(id) => (
        <RequestBody key={id} requestId={id} testID="it-history">
          {(r, refresh) => <History r={r} onChanged={refresh} />}
        </RequestBody>
      )}
    </RequestFrame>
  );
}

function History({ r, onChanged }: { readonly r: TransportRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTransportApi();
  const exact = useExactTimeText();
  const [escalation, setEscalation] = useState<string | null>(null);
  const resolvable = resolveOffered(p, r);
  const choices: Choice[] =
    resolvable && escalation ? [{ action: { kind: 'resolveEscalation', ...v(r), escalationId: escalation }, labelKey: 'it.cmd.resolveEscalation', primary: true, confirm: confirmOf('resolveEscalation'), testID: 'it-cmd-resolve' }] : [];
  return (
    <View style={{ gap: 16 }}>
      <InlineMessage tone={r.openEscalations > 0 ? 'warning' : 'info'} message={t('it.history.openEscalations', { count: r.openEscalations })} testID="it-history-escalations" />
      {resolvable ? <Caption testID="it-history-resolve-rule">{t('it.rule.resolve')}</Caption> : null}
      {choices.length > 0 ? <TransportRunner runnerKey={`${r.version}|${escalation ?? ''}`} onChanged={onChanged} choices={choices} testID="it-history-actions" /> : null}
      {canOp(p, 'listInternalTransportPlans') ? (
        <View style={{ gap: 8 }} testID="it-plans">
          <SectionHeader title={t('it.history.plans')} />
          <EmPagedList<TransportPlan>
            fetchPage={api.plansPage(r.requestId)}
            getKey={(x) => x.planId}
            queryKey={`it-plans|${r.requestId}|${r.version}`}
            renderItem={(x) => (
              <ListRow
                title={t('it.history.planTitle', { revision: x.revision, ref: itRef(x.planId) })}
                subtitle={t('it.history.planSubtitle', { from: itRef(x.pickupRoomId), to: itRef(x.destinationRoomId), bed: x.destinationBedId ? itRef(x.destinationBedId) : t('em.none'), at: x.requestedAt ? exact(x.requestedAt) : t('it.request.asSoonAsPossible') })}
                status={x.effective ? { label: t('it.history.effective'), tone: 'info' } : { label: t('it.history.superseded'), tone: 'neutral' }}
                icon="calendar"
                testID={`it-plan-${x.planId}`}
              />
            )}
            emptyTitle={t('it.history.plansEmptyTitle')}
            emptyBody={t('it.history.plansEmptyBody')}
            testID="it-plans-list"
          />
        </View>
      ) : null}
      {canOp(p, 'listInternalTransportEvents') ? (
        <View style={{ gap: 8 }} testID="it-events">
          <SectionHeader title={t('it.history.events')} description={t('it.history.eventsHint')} />
          <EmPagedList<TransportEvent>
            fetchPage={api.eventsPage(r.requestId)}
            getKey={(e) => e.eventId}
            queryKey={`it-events|${r.requestId}|${r.version}`}
            renderItem={(e) => (
              <ListRow
                title={eventLabel(t, e.eventType)}
                subtitle={t('it.history.eventSubtitle', { at: exact(e.occurredAt), ref: itRef(e.resourceId) })}
                meta={escalation === e.resourceId ? t('it.equipment.selected') : undefined}
                icon="history"
                onPress={resolvable && e.eventType === ESCALATED_EVENT ? () => setEscalation(e.resourceId) : undefined}
                testID={`it-event-${e.eventId}`}
              />
            )}
            emptyTitle={t('it.history.eventsEmptyTitle')}
            emptyBody={t('it.history.eventsEmptyBody')}
            testID="it-events-list"
          />
        </View>
      ) : null}
    </View>
  );
}
