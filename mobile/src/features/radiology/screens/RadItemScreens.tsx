/**
 * One radiology item (P16.08-D): review, cancellation, the operator offer
 * and its response, the report author, its schedules, and the scheduling /
 * rescheduling form on a canonical reservation.
 *
 *  - Every command carries the ORDER version exactly as last read; the
 *    runner is keyed by it. Consequential acts confirm and re-read first.
 *  - The contract returns no operator assignment identifier in any read:
 *    the response needs the identifier returned to the assigner (shown
 *    after the offer) and entered by the operator (RADIOLOGY_LIFECYCLE.md
 *    § Contract gaps). Nothing is guessed.
 *  - Scheduling: the room and the hospital wall time are explicit; the
 *    equipment candidates are a projection of the interval (the reservation
 *    itself is the decisive check, Equipment's temporal gate). The duration
 *    comes from the revision on the server.
 *  - No default for a reason, a staff member, a room, an instant or an
 *    asset.
 * See docs/p16-08/RADIOLOGY_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { momentValue, OptionalMomentInput } from '../../internal-transport/screens/TransportHomeScreens';
import { EMPTY_MOMENT, type MomentDraft } from '../../ops/hospital-time';
import { canOp } from '../../ops/ops-access';
import { HospitalZoneGate, HospitalZoneNote } from '../../ops/OpsShared';
import { radiologyScreens } from '../radiology-access';
import { useRadiologyApi, type RadiologyAction } from '../radiology-api';
import { ITEM_REASONS, type Candidate, type ItemReason, type Schedule } from '../radiology-contracts';
import { itemCommands, phaseStatus, radRef, rescheduleOffered, scheduleOffered } from '../radiology-presentation';
import { confirmOf, ItemHeader, OrderHeader, RadFrame, RadRunner, Rules, trimmedUuid, uuidError, WithItem, type ItemView, type RadiologyNav } from './RadShared';

type Choice = CommandChoice<RadiologyAction>;
type Props = { readonly nav: RadiologyNav; readonly orderId: string | undefined; readonly itemId: string | undefined };

// ---------------------------------------------------------------- item

export function RadItemScreen({ nav, orderId, itemId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId, itemId]} screen="item" title={t('rad.item.title')} subtitle={t('rad.item.scope')} testID="screen-rad-item">
      {([oid, iid]) => <ItemBody key={`${oid}|${iid}`} nav={nav} orderId={oid} itemId={iid} />}
    </RadFrame>
  );
}

/**
 * The returned operator assignment identifier is held ABOVE the re-read
 * boundary: the re-read after the offer remounts the item view, and no read
 * returns the identifier again (contract gap), so it must survive it.
 */
function ItemBody({ nav, orderId, itemId }: { readonly nav: RadiologyNav; readonly orderId: string; readonly itemId: string }) {
  const [offeredId, setOfferedId] = useState<string | null>(null);
  return (
    <WithItem orderId={orderId} itemId={itemId} testID="rad-item">
      {(v, refresh) => (
        <View style={{ gap: 16 }}>
          <ItemHeader i={v.item} testID="rad-item-header" />
          <ItemCommands v={v} onChanged={refresh} offeredId={offeredId} onOffered={setOfferedId} />
          <ItemLinks nav={nav} v={v} />
          <ScheduleList nav={nav} v={v} />
        </View>
      )}
    </WithItem>
  );
}

function ItemLinks({ nav, v }: { readonly nav: RadiologyNav; readonly v: ItemView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = radiologyScreens(p);
  const { order: o, item: i } = v;
  const scheduling = s.scheduleForm && (scheduleOffered(p, o, i) || rescheduleOffered(p, o, i));
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="rad-item-links">
      {s.revision ? <ListRow title={t('rad.revision.title')} subtitle={radRef(i.examRevisionId)} icon="filter" onPress={() => nav.revision(i.examRevisionId)} testID="rad-item-link-revision" /> : null}
      {scheduling ? (
        <ListRow
          title={t(rescheduleOffered(p, o, i) ? 'rad.schedule.rescheduleTitle' : 'rad.schedule.formTitle')}
          subtitle={t('rad.schedule.formSubtitle')}
          icon="calendar"
          onPress={() => nav.scheduleForm(o.orderId, i.itemId)}
          testID="rad-item-link-schedule"
        />
      ) : null}
      {s.report ? <ListRow title={t('rad.report.title')} subtitle={t('rad.report.subtitle')} icon="verified" onPress={() => nav.report(o.orderId, i.itemId)} testID="rad-item-link-report" /> : null}
    </View>
  );
}

function ItemCommands({ v, onChanged, offeredId, onOffered }: { readonly v: ItemView; readonly onChanged: () => void; readonly offeredId: string | null; readonly onOffered: (id: string) => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { order: o, item: i } = v;
  const offered = itemCommands(p, o, i);
  // Nothing is pre-selected: reasons, staff and the assignment identifier are explicit.
  const [rejectReason, setRejectReason] = useState<ItemReason | null>(null);
  const [cancelReason, setCancelReason] = useState<ItemReason | null>(null);
  const [operator, setOperator] = useState('');
  const [replaceActive, setReplaceActive] = useState(false);
  const [assignment, setAssignment] = useState('');
  const [reporter, setReporter] = useState('');
  const base = { orderId: o.orderId, version: o.version, itemId: i.itemId };
  const operatorId = trimmedUuid(operator);
  const assignmentId = trimmedUuid(assignment);
  const reporterId = trimmedUuid(reporter);
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (offered.includes('review')) {
    choices.push({ action: { kind: 'reviewItem', ...base, accept: true }, labelKey: 'rad.cmd.acceptItem', primary: true, confirm: null, testID: 'rad-cmd-review-accept' });
    if (rejectReason) choices.push({ action: { kind: 'reviewItem', ...base, accept: false, reason: rejectReason }, labelKey: 'rad.cmd.rejectItem', primary: false, confirm: confirmOf('reject'), testID: 'rad-cmd-review-reject' });
  }
  if (offered.includes('respond') && assignmentId) {
    choices.push({ action: { kind: 'respondAssignment', ...base, assignmentId, accept: true }, labelKey: 'rad.cmd.acceptAssignment', primary: true, confirm: null, testID: 'rad-cmd-respond-accept' });
    choices.push({ action: { kind: 'respondAssignment', ...base, assignmentId, accept: false }, labelKey: 'rad.cmd.declineAssignment', primary: false, confirm: confirmOf('decline'), testID: 'rad-cmd-respond-decline' });
  }
  if (offered.includes('respond')) rules.push('rad.rule.respondOwnOffer', 'rad.rule.assignmentIdNotReadable');
  if (offered.includes('assignOperator') && operatorId) choices.push({ action: { kind: 'assignOperator', ...base, staffId: operatorId, replaceActive }, labelKey: 'rad.cmd.assignOperator', primary: false, confirm: null, testID: 'rad-cmd-assign-operator' });
  if (offered.includes('assignOperator')) rules.push('rad.rule.assignOperator');
  if (offered.includes('assignReporter') && reporterId) choices.push({ action: { kind: 'assignReporter', ...base, staffId: reporterId }, labelKey: 'rad.cmd.assignReporter', primary: false, confirm: null, testID: 'rad-cmd-assign-reporter' });
  if (offered.includes('assignReporter')) rules.push('rad.rule.reporterSpecialization');
  if (offered.includes('cancel') && cancelReason) choices.push({ action: { kind: 'cancelItem', ...base, reason: cancelReason }, labelKey: 'rad.cmd.cancelItem', primary: false, confirm: confirmOf('cancelItem'), testID: 'rad-cmd-cancel-item' });
  if (offered.includes('cancel')) rules.push('rad.rule.cancelUnstarted');
  const reasonGroup = (value: ItemReason | null, set: (r: ItemReason) => void, label: TranslationKey, testID: string) => (
    <RadioGroup<ItemReason> label={t(label)} layout="chips" options={ITEM_REASONS.map((x) => ({ value: x, label: t(`rad.reason.${x}` as TranslationKey) }))} value={value} onChange={set} testID={testID} />
  );
  return (
    <View style={{ gap: 12 }} testID="rad-item-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('rad.item.commandsHint')} />
      {offered.includes('review') ? reasonGroup(rejectReason, setRejectReason, 'rad.form.rejectReason', 'rad-review-reason') : null}
      {offered.includes('assignOperator') ? (
        <View style={{ gap: 8 }} testID="rad-assign-operator-form">
          <TextField label={t('rad.form.operatorStaffId')} value={operator} onChangeText={setOperator} maxLength={36} errorText={uuidError(t, operator)} testID="rad-assign-operator-staff" />
          <Checkbox label={t('rad.form.replaceActive')} description={t('rad.form.replaceActiveHint')} checked={replaceActive} onChange={setReplaceActive} testID="rad-assign-operator-replace" />
        </View>
      ) : null}
      {offeredId ? <InlineMessage tone="info" message={t('rad.item.offeredAssignment', { id: offeredId })} testID="rad-item-offered-assignment" /> : null}
      {offered.includes('respond') ? <TextField label={t('rad.form.assignmentId')} value={assignment} onChangeText={setAssignment} maxLength={36} errorText={uuidError(t, assignment)} testID="rad-respond-assignment" /> : null}
      {offered.includes('assignReporter') ? <TextField label={t('rad.form.reporterStaffId')} value={reporter} onChangeText={setReporter} maxLength={36} errorText={uuidError(t, reporter)} testID="rad-assign-reporter-staff" /> : null}
      {offered.includes('cancel') ? reasonGroup(cancelReason, setCancelReason, 'rad.form.cancelReason', 'rad-cancel-reason') : null}
      <Rules keys={rules} testID="rad-item-rules" />
      {choices.length === 0 ? <Caption testID="rad-item-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? (
        <RadRunner
          runnerKey={`${o.version}|${rejectReason ?? ''}|${cancelReason ?? ''}|${operator}|${replaceActive}|${assignment}|${reporter}`}
          choices={choices}
          onChanged={onChanged}
          onConfirmed={(a, r) => {
            if (a.kind === 'assignOperator') onOffered(r.id);
            onChanged();
          }}
          testID="rad-item-actions"
        />
      ) : null}
    </View>
  );
}

export function ScheduleRowView({ s, onPress }: { readonly s: Schedule; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('rad.schedule.rowTitle', { revision: String(s.revision), from: exact(s.startsAt), until: exact(s.endsAt) })}
      subtitle={t('rad.schedule.rowSubtitle', {
        room: radRef(s.roomId),
        asset: radRef(s.assetId),
        ended: s.endReason ? t(`rad.endReason.${s.endReason}` as TranslationKey) : t('rad.schedule.notEnded'),
      })}
      status={phaseStatus(t, s.reservationPhase)}
      icon="calendar"
      onPress={onPress}
      testID={`rad-schedule-${s.scheduleId}`}
    />
  );
}

function ScheduleList({ nav, v }: { readonly nav: RadiologyNav; readonly v: ItemView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  if (!canOp(p, 'readRadiologySchedules')) return null;
  const open = radiologyScreens(p).schedule;
  const { order: o, item: i } = v;
  return (
    <View style={{ gap: 8 }} testID="rad-item-schedules">
      <SectionHeader title={t('rad.schedule.listTitle')} description={t('rad.schedule.listHint')} />
      <EmPagedList<Schedule>
        fetchPage={api.schedulesPage(i.itemId)}
        getKey={(s) => s.scheduleId}
        queryKey={`rad-schedules|${i.itemId}|${o.version}`}
        renderItem={(s) => <ScheduleRowView s={s} onPress={open ? () => nav.schedule(o.orderId, i.itemId, s.scheduleId) : undefined} />}
        emptyTitle={t('rad.schedule.emptyTitle')}
        emptyBody={t('rad.schedule.emptyBody')}
        testID="rad-schedules-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- scheduling and rescheduling

export function RadScheduleFormScreen({ nav, orderId, itemId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId, itemId]} screen="scheduleForm" title={t('rad.schedule.formTitle')} subtitle={t('rad.schedule.formScope')} testID="screen-rad-schedule-form">
      {([oid, iid]) => (
        <WithItem orderId={oid} itemId={iid} testID="rad-schedule-form">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <OrderHeader o={v.order} testID="rad-schedule-form-order" />
              <ItemHeader i={v.item} testID="rad-schedule-form-item" />
              <ScheduleGate nav={nav} v={v} onChanged={refresh} />
            </View>
          )}
        </WithItem>
      )}
    </RadFrame>
  );
}

function ScheduleGate({ nav, v, onChanged }: { readonly nav: RadiologyNav; readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { order: o, item: i } = v;
  if (!scheduleOffered(p, o, i) && !rescheduleOffered(p, o, i)) return <Caption testID="rad-schedule-not-offered">{t('rad.schedule.notOffered')}</Caption>;
  return <HospitalZoneGate testID="rad-schedule-zone">{(zone) => <ScheduleForm zone={zone} nav={nav} v={v} onChanged={onChanged} />}</HospitalZoneGate>;
}

function ScheduleForm({ zone, nav, v, onChanged }: { readonly zone: string; readonly nav: RadiologyNav; readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const { order: o, item: i } = v;
  const [room, setRoom] = useState('');
  const [moment, setMoment] = useState<MomentDraft>(EMPTY_MOMENT);
  const [asset, setAsset] = useState<string | null>(null);
  const roomId = trimmedUuid(room);
  const startsAt = momentValue(moment, zone);
  const reschedule = rescheduleOffered(p, o, i) && i.latestScheduleId !== null;
  const choices: Choice[] = [];
  if (roomId && startsAt && asset) {
    const base = { orderId: o.orderId, version: o.version, itemId: i.itemId, assetId: asset, roomId, startsAt };
    if (reschedule && i.latestScheduleId)
      choices.push({ action: { kind: 'rescheduleExam', ...base, previousScheduleId: i.latestScheduleId }, labelKey: 'rad.cmd.rescheduleExam', primary: true, confirm: confirmOf('rescheduleExam'), testID: 'rad-cmd-reschedule' });
    else if (scheduleOffered(p, o, i)) choices.push({ action: { kind: 'scheduleExam', ...base }, labelKey: 'rad.cmd.scheduleExam', primary: true, confirm: null, testID: 'rad-cmd-schedule' });
  }
  return (
    <View style={{ gap: 12 }} testID="rad-schedule-fields">
      <SectionHeader title={t(reschedule ? 'rad.schedule.rescheduleTitle' : 'rad.schedule.formTitle')} description={t(reschedule ? 'rad.schedule.rescheduleHint' : 'rad.schedule.formHint', { previous: i.latestScheduleId ? radRef(i.latestScheduleId) : '' })} />
      <HospitalZoneNote zone={zone} testID="rad-schedule-zone-note" />
      <TextField
        label={t('rad.form.roomId')}
        value={room}
        onChangeText={(x) => {
          setRoom(x);
          setAsset(null);
        }}
        maxLength={36}
        errorText={uuidError(t, room)}
        testID="rad-schedule-room"
      />
      <OptionalMomentInput
        zone={zone}
        label={t('rad.form.startsAt')}
        draft={moment}
        onChange={(d) => {
          setMoment(d);
          setAsset(null);
        }}
        testID="rad-schedule-start"
      />
      <Rules keys={['rad.rule.durationFromRevision', 'rad.rule.candidatesProjection', 'rad.rule.temporalGate', 'rad.rule.roomOperatorExclusive', reschedule ? 'rad.rule.rescheduleAtomic' : 'rad.rule.scheduleNeedsOperator']} testID="rad-schedule-rules" />
      {roomId && startsAt && canOp(p, 'readRadiologyCandidates') ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('rad.schedule.candidatesTitle')} />
          <EmPagedList<Candidate>
            fetchPage={api.candidatesPage(i.itemId, roomId, startsAt)}
            getKey={(c) => c.assetId}
            queryKey={`rad-candidates|${i.itemId}|${roomId}|${startsAt}|${o.version}`}
            renderItem={(c) => (
              <Checkbox
                label={t('rad.schedule.candidate', { code: c.assetCode, name: c.displayName })}
                description={t('rad.revision.equipmentValue', { category: c.category, capability: c.capability })}
                checked={asset === c.assetId}
                onChange={(on) => setAsset(on ? c.assetId : null)}
                testID={`rad-candidate-${c.assetId}`}
              />
            )}
            emptyTitle={t('rad.schedule.noCandidatesTitle')}
            emptyBody={t('rad.schedule.noCandidatesBody')}
            testID="rad-candidates"
          />
        </View>
      ) : null}
      {choices.length > 0 ? (
        <RadRunner
          runnerKey={`${o.version}|${room}|${startsAt ?? ''}|${asset ?? ''}`}
          choices={choices}
          onChanged={onChanged}
          onConfirmed={(_a, r) => nav.schedule(o.orderId, i.itemId, r.id)}
          testID="rad-schedule-actions"
        />
      ) : (
        <Caption testID="rad-schedule-incomplete">{t('rad.schedule.incomplete')}</Caption>
      )}
    </View>
  );
}
