/**
 * One maintenance request (P16.08-B): detail and lifecycle commands,
 * technician assignment, maintenance plans (interval reservations) and the
 * work / verification history.
 *
 *  - Work completion ≠ verified repair ≠ authorized restoration: recording
 *    work and submitting it, the INDEPENDENT verification by another
 *    technician, closing the work and the return to service are separate
 *    commands with separate texts. Completing the work never makes the asset
 *    serviceable; the screen links to the asset history for the restoration.
 *  - Every command carries the request version exactly as last read; the
 *    runner is keyed by it. Consequential acts confirm and re-read first.
 *  - No autonomous decision: no default technician, decision, rejection
 *    reason, priority or plan window.
 * See docs/p16-08/EQUIPMENT_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { momentValue, OptionalMomentInput } from '../../internal-transport/screens/TransportHomeScreens';
import { EMPTY_MOMENT, type MomentDraft } from '../../ops/hospital-time';
import { HospitalZoneGate, HospitalZoneNote } from '../../ops/OpsShared';
import { canOp } from '../../ops/ops-access';
import { equipmentScreens } from '../equipment-access';
import { useEquipmentApi, type EquipmentAction } from '../equipment-api';
import {
  DESCRIPTION_MAX,
  MAINTENANCE_HISTORY_KINDS,
  PRIORITIES,
  REJECTION_REASONS,
  type MaintenanceHistoryKind,
  type MaintenanceRequest,
  type MaintenanceWorker,
  type Priority,
  type RejectionReason,
  type Reservation,
  type VerificationEntry,
  type WorkEntry,
} from '../equipment-contracts';
import { assignOffered, eqRef, maintenanceCommands, planDecisions, planOffered, replacesAssignment, submissionStatus } from '../equipment-presentation';
import { ReservationRow } from './EquipmentAssetScreens';
import { confirmOf, EquipmentRunner, IdFrame, RequestHeader, Rules, WithRequest, type EquipmentNav } from './EquipmentShared';

type Choice = CommandChoice<EquipmentAction>;
type Props = { readonly nav: EquipmentNav; readonly requestId: string | undefined };
const onRequest = (m: MaintenanceRequest) => ({ requestId: m.requestId, version: m.version });

// ---------------------------------------------------------------- detail

export function EquipmentRequestScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={requestId} screen="maintenanceRequest" title={t('eq.request.title')} subtitle={t('eq.request.scope')} testID="screen-eq-request">
      {(id) => (
        <WithRequest key={id} requestId={id} testID="eq-request">
          {(m, refresh) => (
            <View style={{ gap: 16 }}>
              <RequestHeader m={m} testID="eq-request-header" />
              <RequestCommands m={m} onChanged={refresh} />
              <RequestLinks nav={nav} m={m} />
            </View>
          )}
        </WithRequest>
      )}
    </IdFrame>
  );
}

function RequestLinks({ nav, m }: { readonly nav: EquipmentNav; readonly m: MaintenanceRequest }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = equipmentScreens(p);
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="eq-request-links">
      {s.asset ? <ListRow title={t('eq.request.openAsset')} subtitle={t('eq.request.openAssetHint')} icon="check" onPress={() => nav.asset(m.assetId)} testID="eq-request-link-asset" /> : null}
      {s.assignment && assignOffered(p, m) ? <ListRow title={t('eq.assignment.title')} subtitle={t('eq.assignment.subtitle')} icon="person" onPress={() => nav.assignment(m.requestId)} testID="eq-request-link-assignment" /> : null}
      {s.plans ? <ListRow title={t('eq.plans.title')} subtitle={t('eq.plans.subtitle')} icon="calendar" onPress={() => nav.plans(m.requestId)} testID="eq-request-link-plans" /> : null}
      {s.inspection && m.assignedToCaller && m.taskStatus === 'IN_PROGRESS' ? <ListRow title={t('eq.inspection.title')} subtitle={t('eq.request.inspectHint')} icon="verified" onPress={() => nav.inspection(m.assetId)} testID="eq-request-link-inspection" /> : null}
      {s.maintenanceHistory ? <ListRow title={t('eq.requestHistory.title')} subtitle={t('eq.requestHistory.subtitle')} icon="history" onPress={() => nav.requestHistory(m.requestId)} testID="eq-request-link-history" /> : null}
    </View>
  );
}

function RequestCommands({ m, onChanged }: { readonly m: MaintenanceRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const offered = maintenanceCommands(p, m);
  const [work, setWork] = useState('');
  const [reject, setReject] = useState<RejectionReason | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const v = onRequest(m);
  const text = work.trim();
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (offered.includes('accept')) {
    choices.push({ action: { kind: 'respond', ...v, assignmentId: m.assignmentId!, accept: true }, labelKey: 'eq.cmd.accept', primary: true, confirm: null, testID: 'eq-cmd-accept' });
    choices.push({ action: { kind: 'respond', ...v, assignmentId: m.assignmentId!, accept: false }, labelKey: 'eq.cmd.decline', primary: false, confirm: { titleKey: 'eq.cmd.decline.title', messageKey: 'eq.cmd.decline.body' }, testID: 'eq-cmd-decline' });
  }
  if (offered.includes('start')) {
    choices.push({ action: { kind: 'start', ...v }, labelKey: 'eq.cmd.start', primary: true, confirm: confirmOf('start'), testID: 'eq-cmd-start' });
    rules.push('eq.rule.startNeedsRestriction');
  }
  if (offered.includes('recordWork') && text !== '' && [...text].length <= DESCRIPTION_MAX) choices.push({ action: { kind: 'recordWork', ...v, description: text }, labelKey: 'eq.cmd.recordWork', primary: false, confirm: null, testID: 'eq-cmd-record-work' });
  if (offered.includes('submit')) {
    choices.push({ action: { kind: 'submit', ...v, inspectionId: m.inspectionId! }, labelKey: 'eq.cmd.submit', primary: true, confirm: confirmOf('submit'), testID: 'eq-cmd-submit' });
    rules.push('eq.rule.submitNeedsWork');
  }
  if (offered.includes('verify')) {
    choices.push({ action: { kind: 'verify', ...v, submissionId: m.submissionId!, decision: 'APPROVE', reason: null }, labelKey: 'eq.cmd.approve', primary: true, confirm: confirmOf('approve'), testID: 'eq-cmd-approve' });
    if (reject) choices.push({ action: { kind: 'verify', ...v, submissionId: m.submissionId!, decision: 'REJECT', reason: reject }, labelKey: 'eq.cmd.reject', primary: false, confirm: confirmOf('reject'), testID: 'eq-cmd-reject' });
    rules.push('eq.rule.verifyIndependent', 'eq.rule.approveNotRestoration');
  }
  if (offered.includes('complete')) {
    choices.push({ action: { kind: 'finish', ...v, cancel: false }, labelKey: 'eq.cmd.complete', primary: true, confirm: confirmOf('complete'), testID: 'eq-cmd-complete' });
    rules.push('eq.rule.completeNotRestoration');
  }
  if (offered.includes('cancel')) choices.push({ action: { kind: 'finish', ...v, cancel: true }, labelKey: 'eq.cmd.cancel', primary: false, confirm: confirmOf('cancel'), testID: 'eq-cmd-cancel' });
  if (offered.includes('setPriority') && priority && priority !== m.priority) choices.push({ action: { kind: 'setPriority', ...v, priority }, labelKey: 'eq.cmd.setPriority', primary: false, confirm: null, testID: 'eq-cmd-set-priority' });
  if (m.taskStatus === 'IN_PROGRESS' && m.assignedToCaller && !m.inspectionId) rules.push('eq.rule.submitNeedsInspection');
  if (m.requestStatus === 'COMPLETED') rules.push('eq.rule.completedStillNeedsRestoration');
  return (
    <View style={{ gap: 12 }} testID="eq-request-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('eq.request.commandsHint')} />
      {m.taskStatus === 'PENDING_VERIFICATION' && m.assignedToCaller && canOp(p, 'verifyEquipmentMaintenance') ? <InlineMessage tone="info" message={t('eq.request.notOwnVerification')} testID="eq-request-own-verification" /> : null}
      {offered.includes('recordWork') ? <TextField label={t('eq.form.workDescription')} value={work} onChangeText={setWork} maxLength={DESCRIPTION_MAX} testID="eq-work-description" /> : null}
      {offered.includes('verify') ? (
        <RadioGroup<RejectionReason>
          label={t('eq.form.rejectionReason')}
          layout="chips"
          options={REJECTION_REASONS.map((x) => ({ value: x, label: t(`eq.rejection.${x}` as TranslationKey) }))}
          value={reject}
          onChange={setReject}
          testID="eq-reject-reason"
        />
      ) : null}
      {offered.includes('setPriority') ? (
        <RadioGroup<Priority> label={t('eq.form.priority')} layout="chips" options={PRIORITIES.map((x) => ({ value: x, label: t(`eq.priority.${x}` as TranslationKey) }))} value={priority} onChange={setPriority} testID="eq-priority" />
      ) : null}
      <Rules keys={rules} testID="eq-request-rules" />
      {choices.length === 0 ? <Caption testID="eq-request-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${m.version}|${text}|${reject ?? ''}|${priority ?? ''}`} choices={choices} onChanged={onChanged} testID="eq-request-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- assignment

export function EquipmentAssignmentScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={requestId} screen="assignment" title={t('eq.assignment.title')} subtitle={t('eq.assignment.scope')} testID="screen-eq-assignment">
      {(id) => (
        <WithRequest key={id} requestId={id} testID="eq-assignment-request">
          {(m, refresh) => <Assignment m={m} onChanged={refresh} />}
        </WithRequest>
      )}
    </IdFrame>
  );
}

function Assignment({ m, onChanged }: { readonly m: MaintenanceRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [worker, setWorker] = useState<string | null>(null);
  const offered = assignOffered(p, m);
  const replace = replacesAssignment(m);
  const choices: Choice[] =
    offered && worker ? [{ action: { kind: 'assign', ...onRequest(m), staffId: worker, replaceActive: replace }, labelKey: replace ? 'eq.cmd.replaceAssignment' : 'eq.cmd.assign', primary: true, confirm: confirmOf('assign'), testID: 'eq-cmd-assign' }] : [];
  return (
    <View style={{ gap: 12 }}>
      <InlineMessage tone="info" message={t('eq.assignment.department', { ref: eqRef(m.departmentId) })} testID="eq-assignment-department" />
      {replace ? <InlineMessage tone="warning" message={t('eq.assignment.replaces')} testID="eq-assignment-replaces" /> : null}
      {!offered ? <Caption testID="eq-assignment-closed">{t('eq.assignment.closed')}</Caption> : null}
      <EmPagedList<MaintenanceWorker>
        fetchPage={api.workersPage(m.departmentId)}
        getKey={(w) => w.staffId}
        queryKey={`eq-workers|${m.departmentId}|${m.version}`}
        renderItem={(w) => <ListRow title={w.staffCode} subtitle={eqRef(w.staffId)} meta={worker === w.staffId ? t('eq.selected') : undefined} icon="person" onPress={offered ? () => setWorker(w.staffId) : undefined} testID={`eq-worker-${w.staffId}`} />}
        emptyTitle={t('eq.assignment.emptyTitle')}
        emptyBody={t('eq.assignment.emptyBody')}
        testID="eq-workers"
      />
      <Rules keys={['eq.rule.assignDepartment', 'eq.rule.notSelf']} testID="eq-assignment-rules" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${m.version}|${worker}`} choices={choices} onChanged={onChanged} testID="eq-assignment-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- plans

export function EquipmentPlansScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={requestId} screen="plans" title={t('eq.plans.title')} subtitle={t('eq.plans.scope')} testID="screen-eq-plans">
      {(id) => (
        <WithRequest key={id} requestId={id} testID="eq-plans-request">
          {(m, refresh) => <Plans m={m} onChanged={refresh} />}
        </WithRequest>
      )}
    </IdFrame>
  );
}

function Plans({ m, onChanged }: { readonly m: MaintenanceRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [selected, setSelected] = useState<Reservation | null>(null);
  const decisions = selected ? planDecisions(p, m, selected) : [];
  const choices: Choice[] = decisions.map((d) => ({
    action: { kind: 'decidePlan', ...onRequest(m), reservationId: selected!.reservationId, decision: d },
    labelKey: `eq.cmd.plan.${d}` as TranslationKey,
    primary: d === 'CONFIRM',
    confirm: d === 'CONFIRM' ? null : { titleKey: `eq.cmd.plan.${d}.title` as TranslationKey, messageKey: `eq.cmd.plan.${d}.body` as TranslationKey },
    testID: `eq-cmd-plan-${d.toLowerCase()}`,
  }));
  return (
    <View style={{ gap: 12 }}>
      <Rules keys={['eq.rule.planNotWork', 'eq.rule.planConflicts', 'eq.rule.planOneOpenWork']} testID="eq-plans-rules" />
      <EmPagedList<Reservation>
        fetchPage={api.reservationsPage(m.assetId)}
        getKey={(r) => r.reservationId}
        queryKey={`eq-plans|${m.assetId}|${m.version}`}
        renderItem={(r) => <ReservationRow r={r} selected={selected?.reservationId === r.reservationId} onPress={planDecisions(p, m, r).length > 0 ? () => setSelected(r) : undefined} />}
        emptyTitle={t('eq.reservations.emptyTitle')}
        emptyBody={t('eq.plans.emptyBody')}
        testID="eq-plans-list"
      />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${m.version}|${selected?.reservationId}`} choices={choices} onChanged={() => { setSelected(null); onChanged(); }} testID="eq-plan-decision-actions" /> : null}
      {planOffered(p, m) ? <HospitalZoneGate testID="eq-plan-zone">{(zone) => <PlanForm zone={zone} m={m} onChanged={onChanged} />}</HospitalZoneGate> : <Caption testID="eq-plans-closed">{t('eq.plans.closed')}</Caption>}
    </View>
  );
}

function PlanForm({ zone, m, onChanged }: { readonly zone: string; readonly m: MaintenanceRequest; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [from, setFrom] = useState<MomentDraft>(EMPTY_MOMENT);
  const [until, setUntil] = useState<MomentDraft>(EMPTY_MOMENT);
  const startsAt = momentValue(from, zone);
  const endsAt = momentValue(until, zone);
  const choices: Choice[] = startsAt && endsAt ? [{ action: { kind: 'plan', ...onRequest(m), startsAt, endsAt }, labelKey: 'eq.cmd.plan', primary: true, confirm: null, testID: 'eq-cmd-plan' }] : [];
  return (
    <View style={{ gap: 8 }} testID="eq-plan-form">
      <SectionHeader title={t('eq.plans.newTitle')} description={t('eq.plans.newHint')} />
      <HospitalZoneNote zone={zone} testID="eq-plan-zone-note" />
      <OptionalMomentInput zone={zone} label={t('eq.form.planStart')} draft={from} onChange={setFrom} testID="eq-plan-start" />
      <OptionalMomentInput zone={zone} label={t('eq.form.planEnd')} draft={until} onChange={setUntil} testID="eq-plan-end" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${m.version}|${startsAt}|${endsAt}`} choices={choices} onChanged={onChanged} testID="eq-plan-actions" /> : <Caption testID="eq-plan-incomplete">{t('eq.plans.incomplete')}</Caption>}
    </View>
  );
}

// ---------------------------------------------------------------- work and verification history

export function EquipmentRequestHistoryScreen({ nav, requestId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={requestId} screen="maintenanceHistory" title={t('eq.requestHistory.title')} subtitle={t('eq.requestHistory.scope')} testID="screen-eq-request-history">
      {(id) => <RequestHistory requestId={id} />}
    </IdFrame>
  );
}

function RequestHistory({ requestId }: { readonly requestId: string }) {
  const { t } = useI18n();
  const api = useEquipmentApi();
  const exact = useExactTimeText();
  const [kind, setKind] = useState<MaintenanceHistoryKind>('work');
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup<MaintenanceHistoryKind> label={t('eq.history.kind')} layout="chips" options={MAINTENANCE_HISTORY_KINDS.map((k) => ({ value: k, label: t(`eq.requestHistory.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="eq-request-history-kind" />
      {kind === 'work' ? (
        <EmPagedList<WorkEntry>
          fetchPage={api.maintenanceHistoryPage('work')(requestId)}
          getKey={(w) => w.workId}
          queryKey={`eq-request-history-work|${requestId}`}
          renderItem={(w) => <ListRow title={t('eq.work.title', { attempt: w.attempt })} subtitle={t('eq.work.subtitle', { description: w.description, at: exact(w.recordedAt) })} icon="history" testID={`eq-work-${w.workId}`} />}
          emptyTitle={t('eq.history.emptyTitle')}
          emptyBody={t('eq.requestHistory.noWork')}
          testID="eq-request-history-work"
        />
      ) : (
        <EmPagedList<VerificationEntry>
          fetchPage={api.maintenanceHistoryPage('verification')(requestId)}
          getKey={(x) => x.submissionId}
          queryKey={`eq-request-history-verification|${requestId}`}
          renderItem={(x) => (
            <ListRow
              title={t('eq.verification.title', { ref: eqRef(x.submissionId), attempt: x.attempt })}
              subtitle={t('eq.verification.subtitle', {
                inspection: eqRef(x.inspectionId),
                submitted: exact(x.submittedAt),
                decided: x.decidedAt ? exact(x.decidedAt) : t('em.none'),
                reason: x.rejectionReason ? t(`eq.rejection.${x.rejectionReason}` as TranslationKey) : t('em.none'),
              })}
              status={submissionStatus(t, x.status)}
              icon="verified"
              testID={`eq-verification-${x.submissionId}`}
            />
          )}
          emptyTitle={t('eq.history.emptyTitle')}
          emptyBody={t('eq.requestHistory.noVerification')}
          testID="eq-request-history-verification"
        />
      )}
    </View>
  );
}
