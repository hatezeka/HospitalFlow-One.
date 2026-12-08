/**
 * One radiology schedule (P16.08-D): its canonical reservation, the
 * preparation evidence, the human clearance, the arrival, the linked
 * transport plans, the execution (start, completion, required interruption)
 * and the study metadata of the completed execution.
 *
 *  - The contract has no single-schedule read: the schedule is located in
 *    the item's schedule pages by a BOUNDED scan; "not in the item" and
 *    "scan limit reached" are presented differently (never silently).
 *  - Reservation ≠ availability ≠ use: REVIEW_REQUIRED (before the start)
 *    and INTERRUPTION_REQUIRED (during use) are the server's projections of
 *    an Equipment restriction, shown as returned.
 *  - Internal Transport stays authoritative for the journey: a link names
 *    the transport request and the leg; the linked and effective plan
 *    revisions and the phase are shown as returned; a changed revision is
 *    stated, never repaired here. The return leg is independent of the
 *    report release and of the acknowledgement.
 *  - A study is metadata only (source system, accession, optional external
 *    identifier and UID). There is no image, viewer, link or DICOM.
 * See docs/p16-08/RADIOLOGY_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { ApiResult } from '@/services/api/client/api-client';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { useRadiologyApi, type RadiologyAction, type ScheduleLookup, type StudyDraft } from '../radiology-api';
import {
  ACCESSION_PATTERN,
  EXTERNAL_ID_PATTERN,
  LOCAL_SOURCE,
  SOURCE_SYSTEM_PATTERN,
  STUDY_UID_MAX,
  STUDY_UID_PATTERN,
  type Leg,
  type Preparation,
  type Schedule,
  type Study,
  type TransportLink,
} from '../radiology-contracts';
import { legText, linkCurrent, phaseStatus, radRef, scheduleCommands, transportStatus, type ScheduleCommand } from '../radiology-presentation';
import { confirmOf, ItemHeader, RadFrame, RadRunner, Rules, trimmedUuid, uuidError, WithItem, type ItemView, type RadiologyNav } from './RadShared';

type Choice = CommandChoice<RadiologyAction>;
type Props = { readonly nav: RadiologyNav; readonly orderId: string | undefined; readonly itemId: string | undefined; readonly scheduleId: string | undefined };
type YesNo = 'yes' | 'no';
type ScheduleData = { readonly lookup: ScheduleLookup; readonly preparation: Preparation | null; readonly links: readonly TransportLink[] | null };

export function RadScheduleScreen({ nav, orderId, itemId, scheduleId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId, itemId, scheduleId]} screen="schedule" title={t('rad.schedule.title')} subtitle={t('rad.schedule.scope')} testID="screen-rad-schedule">
      {([oid, iid, sid]) => (
        <WithItem orderId={oid} itemId={iid} testID="rad-schedule">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <ItemHeader i={v.item} testID="rad-schedule-item" />
              <ScheduleBody v={v} scheduleId={sid} onChanged={refresh} />
            </View>
          )}
        </WithItem>
      )}
    </RadFrame>
  );
}

function ScheduleBody({ v, scheduleId, onChanged }: { readonly v: ItemView; readonly scheduleId: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const { order: o, item: i } = v;
  const readsPreparation = canOp(p, 'readRadiologyPreparation');
  const readsLinks = canOp(p, 'readRadiologyTransportLinks');
  const view = useApiResource<ScheduleData>(`rad-schedule|${i.itemId}|${scheduleId}|${o.version}`, async (): Promise<ApiResult<ScheduleData>> => {
    const lookup = await api.scheduleLookup(i.itemId, scheduleId);
    if (!lookup.ok || !lookup.data.schedule) return lookup.ok ? { ...lookup, data: { lookup: lookup.data, preparation: null, links: null } } : lookup;
    let preparation: Preparation | null = null;
    if (readsPreparation) {
      const r = await api.preparation(scheduleId);
      if (!r.ok) return r;
      preparation = r.data;
    }
    let links: readonly TransportLink[] | null = null;
    if (readsLinks) {
      const r = await api.transportLinks(scheduleId);
      if (!r.ok) return r;
      links = r.data;
    }
    return { ...lookup, data: { lookup: lookup.data, preparation, links } };
  });
  return (
    <ResourceStates view={view} testID="rad-schedule-data" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('rad.schedule.notFound')} testID="rad-schedule-not-found" />}>
      {(d) =>
        d.lookup.schedule ? (
          <ScheduleDetail v={v} s={d.lookup.schedule} preparation={d.preparation} links={d.links} onChanged={onChanged} />
        ) : d.lookup.scanLimitReached ? (
          <InlineMessage tone="warning" message={t('rad.schedule.scanLimit')} testID="rad-schedule-scan-limit" />
        ) : (
          <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('rad.schedule.notInItem')} testID="rad-schedule-not-in-item" />
        )
      }
    </ResourceStates>
  );
}

function ScheduleCard({ s, testID }: { readonly s: Schedule; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const at = (x: Instant | null) => (x ? exact(x) : t('em.none'));
  return (
    <InfoCard title={t('rad.schedule.cardTitle', { revision: String(s.revision) })} status={phaseStatus(t, s.reservationPhase)} icon="calendar" testID={testID}>
      <DetailList
        items={[
          { label: t('rad.schedule.phase'), value: phaseStatus(t, s.reservationPhase).label },
          { label: t('rad.schedule.startsAt'), value: exact(s.startsAt) },
          { label: t('rad.schedule.endsAt'), value: exact(s.endsAt) },
          { label: t('rad.schedule.timeZone'), value: s.timeZone },
          { label: t('rad.schedule.room'), value: radRef(s.roomId) },
          { label: t('rad.schedule.asset'), value: radRef(s.assetId) },
          { label: t('rad.schedule.operator'), value: radRef(s.operatorStaffId) },
          { label: t('rad.schedule.reservation'), value: radRef(s.reservationId) },
          { label: t('rad.schedule.confirmedAt'), value: at(s.confirmedAt) },
          { label: t('rad.schedule.startedAt'), value: at(s.startedAt) },
          { label: t('rad.schedule.releasedAt'), value: at(s.releasedAt) },
          { label: t('rad.schedule.endReason'), value: s.endReason ? t(`rad.endReason.${s.endReason}` as TranslationKey) : t('rad.schedule.notEnded') },
          { label: t('rad.schedule.execution'), value: s.executionState ? t(`rad.execution.${s.executionState}` as TranslationKey) : t('rad.item.noExecution') },
          { label: t('rad.schedule.executionEnded'), value: at(s.executionEndedAt) },
        ]}
      />
    </InfoCard>
  );
}

const COMMAND_LABEL: Readonly<Partial<Record<ScheduleCommand, TranslationKey>>> = {
  cancel: 'rad.cmd.cancelSchedule',
  missed: 'rad.cmd.missedSchedule',
  start: 'rad.cmd.startExam',
  complete: 'rad.cmd.completeExam',
  interrupt: 'rad.cmd.interruptExam',
};

function ScheduleDetail({ v, s, preparation, links, onChanged }: { readonly v: ItemView; readonly s: Schedule; readonly preparation: Preparation | null; readonly links: readonly TransportLink[] | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { order: o, item: i } = v;
  const arrived = preparation ? preparation.arrival !== null : i.latestScheduleId === s.scheduleId && i.arrivalId !== null;
  const offered = scheduleCommands(p, o, i, s, links, arrived);
  const base = { orderId: o.orderId, version: o.version };
  const choices: Choice[] = [];
  if (offered.includes('cancel')) choices.push({ action: { kind: 'cancelSchedule', ...base, scheduleId: s.scheduleId, missed: false }, labelKey: COMMAND_LABEL.cancel!, primary: false, confirm: confirmOf('cancelSchedule'), testID: 'rad-cmd-cancel-schedule' });
  if (offered.includes('missed')) choices.push({ action: { kind: 'cancelSchedule', ...base, scheduleId: s.scheduleId, missed: true }, labelKey: COMMAND_LABEL.missed!, primary: false, confirm: confirmOf('missed'), testID: 'rad-cmd-missed-schedule' });
  if (offered.includes('start')) choices.push({ action: { kind: 'startExam', ...base, scheduleId: s.scheduleId }, labelKey: COMMAND_LABEL.start!, primary: true, confirm: confirmOf('startExam'), testID: 'rad-cmd-start' });
  if (offered.includes('complete') && s.executionId)
    choices.push({ action: { kind: 'endExam', ...base, executionId: s.executionId, interrupted: false }, labelKey: COMMAND_LABEL.complete!, primary: true, confirm: confirmOf('endExam'), testID: 'rad-cmd-complete' });
  if (offered.includes('interrupt') && s.executionId)
    choices.push({ action: { kind: 'endExam', ...base, executionId: s.executionId, interrupted: true }, labelKey: COMMAND_LABEL.interrupt!, primary: true, confirm: confirmOf('interrupt'), testID: 'rad-cmd-interrupt' });
  const latest = i.latestScheduleId === s.scheduleId;
  const rules: TranslationKey[] = ['rad.rule.startPreconditions', 'rad.rule.completionReleases'];
  return (
    <View style={{ gap: 16 }}>
      <ScheduleCard s={s} testID="rad-schedule-card" />
      {latest && i.reservationPhase === 'REVIEW_REQUIRED' ? <InlineMessage tone="warning" message={t('rad.schedule.reviewRequiredExplain')} testID="rad-schedule-review-required" /> : null}
      {s.executionId !== null && i.executionId === s.executionId && i.executionStatus === 'INTERRUPTION_REQUIRED' ? (
        <InlineMessage tone="warning" message={t('rad.schedule.interruptionRequiredExplain')} testID="rad-schedule-interruption-required" />
      ) : null}
      {s.executionState === 'INTERRUPTED' ? <Caption testID="rad-schedule-interrupted">{t('rad.rule.interruptedBlocks')}</Caption> : null}
      <View style={{ gap: 12 }} testID="rad-schedule-commands">
        <SectionHeader title={t('ops.actions.title')} description={t('rad.schedule.commandsHint')} />
        <Rules keys={rules} testID="rad-schedule-command-rules" />
        {choices.length === 0 ? <Caption testID="rad-schedule-no-commands">{t('ops.actions.none')}</Caption> : null}
        {choices.length > 0 ? <RadRunner runnerKey={`${o.version}|${s.scheduleId}`} choices={choices} onChanged={onChanged} testID="rad-schedule-actions" /> : null}
      </View>
      {preparation ? <PreparationSection v={v} s={s} preparation={preparation} offered={offered} onChanged={onChanged} /> : <Caption testID="rad-schedule-no-preparation-read">{t('rad.preparation.notReadable')}</Caption>}
      {links ? <TransportSection v={v} s={s} links={links} offered={offered} onChanged={onChanged} /> : <Caption testID="rad-schedule-no-links-read">{t('rad.transport.notReadable')}</Caption>}
      {s.executionId !== null ? <StudySection v={v} s={s} executionId={s.executionId} offered={offered} onChanged={onChanged} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- preparation, clearance, arrival

function PreparationSection({ v, s, preparation, offered, onChanged }: { readonly v: ItemView; readonly s: Schedule; readonly preparation: Preparation; readonly offered: readonly ScheduleCommand[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const { order: o } = v;
  // Nothing is pre-selected: requirement, readiness and the clearance decision are explicit.
  const [requirementId, setRequirementId] = useState<string | null>(null);
  const [ready, setReady] = useState<YesNo | null>(null);
  const [approved, setApproved] = useState<YesNo | null>(null);
  const base = { orderId: o.orderId, version: o.version, scheduleId: s.scheduleId };
  const choices: Choice[] = [];
  if (offered.includes('preparation') && requirementId && ready)
    choices.push({ action: { kind: 'recordPreparation', ...base, requirementId, ready: ready === 'yes' }, labelKey: 'rad.cmd.recordPreparation', primary: false, confirm: null, testID: 'rad-cmd-preparation' });
  if (offered.includes('clearance') && approved)
    choices.push({ action: { kind: 'recordClearance', ...base, approved: approved === 'yes' }, labelKey: 'rad.cmd.recordClearance', primary: false, confirm: confirmOf('recordClearance'), testID: 'rad-cmd-clearance' });
  if (offered.includes('arrival'))
    choices.push({
      action: { kind: 'confirmArrival', ...base, patientId: o.patientId, encounterId: o.encounterId, roomId: s.roomId },
      labelKey: 'rad.cmd.confirmArrival',
      primary: true,
      confirm: confirmOf('confirmArrival'),
      testID: 'rad-cmd-arrival',
    });
  const yesNo = [
    { value: 'yes' as const, label: t('em.yes') },
    { value: 'no' as const, label: t('em.no') },
  ];
  return (
    <View style={{ gap: 12 }} testID="rad-preparation">
      <SectionHeader title={t('rad.preparation.title')} description={t('rad.preparation.hint')} />
      <DetailList
        items={[
          { label: t('rad.preparation.arrival'), value: preparation.arrival ? t('rad.preparation.arrivalValue', { at: exact(preparation.arrival.arrivedAt), by: radRef(preparation.arrival.receivedByStaffId) }) : t('rad.preparation.noArrival') },
          {
            label: t('rad.preparation.clearance'),
            value: preparation.clearance
              ? t(preparation.clearance.approved ? 'rad.preparation.clearanceApproved' : 'rad.preparation.clearanceNotApproved', { at: exact(preparation.clearance.recordedAt), by: radRef(preparation.clearance.recordedByStaffId) })
              : t('rad.preparation.noClearance'),
          },
        ]}
      />
      {preparation.requirements.length === 0 ? <Caption testID="rad-preparation-none">{t('rad.preparation.noRequirements')}</Caption> : null}
      {preparation.requirements.map((q) => (
        <ListRow
          key={q.requirementId}
          title={t('rad.requirement.label', { code: q.code, label: q.label })}
          subtitle={
            q.evidence
              ? t(q.evidence.ready ? 'rad.preparation.evidenceReady' : 'rad.preparation.evidenceNotReady', {
                  at: exact(q.evidence.recordedAt),
                  expires: q.evidence.expiresAt ? exact(q.evidence.expiresAt) : t('rad.requirement.noValidity'),
                })
              : t(q.required ? 'rad.preparation.missingRequired' : 'rad.preparation.missingOptional')
          }
          icon={q.evidence?.ready ? 'check' : 'pending'}
          testID={`rad-requirement-${q.requirementId}`}
        />
      ))}
      {offered.includes('preparation') && preparation.requirements.length > 0 ? (
        <View style={{ gap: 8 }} testID="rad-preparation-form">
          <RadioGroup<string>
            label={t('rad.form.requirement')}
            layout="chips"
            options={preparation.requirements.map((q) => ({ value: q.requirementId, label: q.code }))}
            value={requirementId}
            onChange={setRequirementId}
            testID="rad-preparation-requirement"
          />
          <RadioGroup<YesNo> label={t('rad.form.ready')} layout="chips" options={yesNo} value={ready} onChange={setReady} testID="rad-preparation-ready" />
        </View>
      ) : null}
      {offered.includes('clearance') ? <RadioGroup<YesNo> label={t('rad.form.clearanceApproved')} layout="chips" options={yesNo} value={approved} onChange={setApproved} testID="rad-clearance-approved" /> : null}
      <Rules
        keys={[
          'rad.rule.latestEvidence',
          'rad.rule.clearanceHuman',
          ...(offered.includes('arrival') ? (['rad.rule.arrivalPatientRoom', 'rad.rule.arrivalBeforePreparation'] as TranslationKey[]) : []),
        ]}
        testID="rad-preparation-rules"
      />
      {choices.length > 0 ? (
        <RadRunner runnerKey={`${o.version}|${s.scheduleId}|${requirementId ?? ''}|${ready ?? ''}|${approved ?? ''}`} choices={choices} onChanged={onChanged} testID="rad-preparation-actions" />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- transport links

function TransportSection({ v, s, links, offered, onChanged }: { readonly v: ItemView; readonly s: Schedule; readonly links: readonly TransportLink[]; readonly offered: readonly ScheduleCommand[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { order: o } = v;
  const legs: Leg[] = [...(offered.includes('linkOutbound') ? (['OUTBOUND'] as const) : []), ...(offered.includes('linkReturn') ? (['RETURN'] as const) : [])];
  const [request, setRequest] = useState('');
  const [leg, setLeg] = useState<Leg | null>(null);
  const transportRequestId = trimmedUuid(request);
  const choices: Choice[] =
    transportRequestId && leg && legs.includes(leg)
      ? [{ action: { kind: 'linkTransport', orderId: o.orderId, version: o.version, scheduleId: s.scheduleId, transportRequestId, leg }, labelKey: 'rad.cmd.linkTransport', primary: false, confirm: null, testID: 'rad-cmd-link' }]
      : [];
  return (
    <View style={{ gap: 12 }} testID="rad-transport">
      <SectionHeader title={t('rad.transport.title')} description={t('rad.transport.hint')} />
      {links.length === 0 ? <Caption testID="rad-transport-none">{t('rad.transport.none')}</Caption> : null}
      {links.map((l) => (
        <View key={l.transportRequestId} style={{ gap: 4 }}>
          <ListRow
            title={t('rad.transport.rowTitle', { leg: legText(t, l.leg), ref: radRef(l.transportRequestId) })}
            subtitle={t('rad.transport.rowSubtitle', { linked: String(l.linkedRevision), effective: String(l.effectiveRevision) })}
            status={transportStatus(t, l.phase)}
            icon="ambulance"
            testID={`rad-link-${l.leg}`}
          />
          {!linkCurrent(l) ? <InlineMessage tone="warning" message={t('rad.transport.revisionChanged')} testID={`rad-link-stale-${l.leg}`} /> : null}
        </View>
      ))}
      {legs.length > 0 ? (
        <View style={{ gap: 8 }} testID="rad-link-form">
          <TextField label={t('rad.form.transportRequestId')} value={request} onChangeText={setRequest} maxLength={36} errorText={uuidError(t, request)} testID="rad-link-request" />
          <RadioGroup<Leg> label={t('rad.form.leg')} layout="chips" options={legs.map((x) => ({ value: x, label: legText(t, x) }))} value={leg} onChange={setLeg} testID="rad-link-leg" />
        </View>
      ) : null}
      <Rules keys={['rad.rule.transportAuthoritative', 'rad.rule.returnIndependent']} testID="rad-transport-rules" />
      {choices.length > 0 ? <RadRunner runnerKey={`${o.version}|${s.scheduleId}|${request}|${leg ?? ''}`} choices={choices} onChanged={onChanged} testID="rad-transport-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- studies (metadata only)

function StudySection({ v, s, executionId, offered, onChanged }: { readonly v: ItemView; readonly s: Schedule; readonly executionId: string; readonly offered: readonly ScheduleCommand[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const exact = useExactTimeText();
  const { order: o } = v;
  return (
    <View style={{ gap: 12 }} testID="rad-studies">
      <SectionHeader title={t('rad.study.title')} description={t('rad.study.hint')} />
      {canOp(p, 'readRadiologyStudies') ? (
        <EmPagedList<Study>
          fetchPage={api.studiesPage(executionId)}
          getKey={(x) => x.studyId}
          queryKey={`rad-studies|${executionId}|${o.version}`}
          renderItem={(x) => <ListRow title={t('rad.study.rowTitle', { source: x.sourceSystem, accession: x.accession })} subtitle={t('rad.study.rowSubtitle', { at: exact(x.registeredAt), ref: radRef(x.studyId) })} icon="check" testID={`rad-study-${x.studyId}`} />}
          emptyTitle={t('rad.study.emptyTitle')}
          emptyBody={t('rad.study.emptyBody')}
          testID="rad-studies-list"
        />
      ) : null}
      {offered.includes('registerStudy') ? <RegisterStudy v={v} s={s} executionId={executionId} onChanged={onChanged} /> : null}
    </View>
  );
}

/** The published study rules on typed input: LOCAL ⇔ no external identifier; LOCAL has no UID. */
export function studyDraft(f: { readonly sourceSystem: string; readonly accession: string; readonly externalId: string; readonly studyUid: string }): StudyDraft | null {
  const sourceSystem = f.sourceSystem.trim();
  const accession = f.accession.trim();
  const externalId = f.externalId.trim() === '' ? null : f.externalId.trim();
  const studyUid = f.studyUid.trim() === '' ? null : f.studyUid.trim();
  if (!SOURCE_SYSTEM_PATTERN.test(sourceSystem) || !ACCESSION_PATTERN.test(accession)) return null;
  if (externalId !== null && !EXTERNAL_ID_PATTERN.test(externalId)) return null;
  if (studyUid !== null && (studyUid.length > STUDY_UID_MAX || !STUDY_UID_PATTERN.test(studyUid))) return null;
  const local = sourceSystem === LOCAL_SOURCE;
  if (local !== (externalId === null) || (local && studyUid !== null)) return null;
  return { sourceSystem, accession, externalId, studyUid };
}

function RegisterStudy({ v, s, executionId, onChanged }: { readonly v: ItemView; readonly s: Schedule; readonly executionId: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { order: o } = v;
  const [f, setF] = useState({ sourceSystem: '', accession: '', externalId: '', studyUid: '' });
  const draft = studyDraft(f);
  const choices: Choice[] = draft
    ? [{ action: { kind: 'registerStudy', orderId: o.orderId, version: o.version, executionId, patientId: o.patientId, encounterId: o.encounterId, study: draft }, labelKey: 'rad.cmd.registerStudy', primary: true, confirm: null, testID: 'rad-cmd-register-study' }]
    : [];
  const field = (k: keyof typeof f, label: TranslationKey, max: number, upper: boolean) => (
    <TextField label={t(label)} value={f[k]} onChangeText={(x) => setF({ ...f, [k]: upper ? x.toUpperCase() : x })} optional={k === 'externalId' || k === 'studyUid'} maxLength={max} testID={`rad-study-${k}`} />
  );
  return (
    <View style={{ gap: 8 }} testID="rad-study-form">
      {field('sourceSystem', 'rad.form.sourceSystem', 32, true)}
      {field('accession', 'rad.form.accession', 48, true)}
      {field('externalId', 'rad.form.externalId', 80, false)}
      {field('studyUid', 'rad.form.studyUid', STUDY_UID_MAX, false)}
      <Rules keys={['rad.rule.studyLocal', 'rad.rule.studyUnique', 'rad.rule.studyMetadataOnly']} testID="rad-study-rules" />
      {choices.length > 0 ? <RadRunner runnerKey={`${o.version}|${s.scheduleId}|${JSON.stringify(f)}`} choices={choices} onChanged={onChanged} testID="rad-study-actions" /> : <Caption testID="rad-study-incomplete">{t('rad.study.incomplete')}</Caption>}
    </View>
  );
}
