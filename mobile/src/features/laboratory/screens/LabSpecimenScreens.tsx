/**
 * One specimen (P16.08-C): identity and stage as returned, the ONE next
 * custody step of that stage, and the chain of custody.
 *
 *  - Each stage happens once and in order ([LC] § Identiteti dhe cikli i
 *    mostrës): collection, handover and transfer by Care; receipt (with the
 *    EXACT accession) and evaluation by the laboratory; a rejected specimen
 *    gets one replacement. The UI offers the step of the returned stage only.
 *  - The optional event instant is entered in HOSPITAL local time
 *    (`HospitalZoneGate`; ambiguous / non-existent local times are resolved
 *    explicitly) and sent with its offset; every recorded instant is shown in
 *    hospital time with its UTC instant. Empty = the recording instant.
 * See docs/p16-08/LABORATORY_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { momentValue, OptionalMomentInput } from '../../internal-transport/screens/TransportHomeScreens';
import { EMPTY_MOMENT, type MomentDraft } from '../../ops/hospital-time';
import { canOp } from '../../ops/ops-access';
import { HospitalZoneGate, HospitalZoneNote } from '../../ops/OpsShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { useLaboratoryApi, type LaboratoryAction, type SpecimenLookup } from '../laboratory-api';
import { ACCESSION_PATTERN, EVALUATION_DECISIONS, SPECIMEN_REJECTION_REASONS, type CustodyEvent, type EvaluationDecision, type Specimen, type SpecimenRejectionReason } from '../laboratory-contracts';
import { custodyKindText, labRef, specimenCommand, stageStatus, type SpecimenCommand } from '../laboratory-presentation';
import { confirmOf, LabFrame, LabRunner, Rules, WithOrder, type LaboratoryNav, type OrderView } from './LabShared';

type Choice = CommandChoice<LaboratoryAction>;
type Props = { readonly nav: LaboratoryNav; readonly orderId: string | undefined; readonly specimenId: string | undefined };

export function LabSpecimenScreen({ nav, orderId, specimenId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId, specimenId]} screen="specimen" title={t('lab.specimen.title')} subtitle={t('lab.specimen.scope')} testID="screen-lab-specimen">
      {([oid, sid]) => (
        <WithOrder key={`${oid}|${sid}`} orderId={oid} testID="lab-specimen-order">
          {(v, refresh) => <SpecimenBody v={v} specimenId={sid} onChanged={refresh} />}
        </WithOrder>
      )}
    </LabFrame>
  );
}

function SpecimenBody({ v, specimenId, onChanged }: { readonly v: OrderView; readonly specimenId: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const { permissions: p } = useEmReady();
  const o = v.order;
  // The contract has no single-specimen read: the order's pages are scanned (bounded). A scan stopped
  // at its limit is stated as such, never shown as "not found" (no silent truncation).
  const view = useApiResource<SpecimenLookup>(`lab-specimen|${o.orderId}|${specimenId}|${o.version}`, () => api.specimenLookup(o.orderId, specimenId));
  const notFound = <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('lab.specimen.notFound')} testID="lab-specimen-not-found" />;
  return (
    <ResourceStates view={view} testID="lab-specimen" notFound={notFound}>
      {({ specimen: s, scanLimitReached }) =>
        s === null ? (
          scanLimitReached ? (
            <NotificationBanner tone="warning" title={t('lab.specimen.scanLimit.title')} message={t('lab.specimen.scanLimit.body')} testID="lab-specimen-scan-limit" />
          ) : (
            notFound
          )
        ) : (
        <View style={{ gap: 16 }}>
          <SpecimenHeader s={s} testID="lab-specimen-header" />
          <HospitalZoneGate testID="lab-specimen-zone">{(zone) => <SpecimenCommands v={v} s={s} zone={zone} onChanged={onChanged} />}</HospitalZoneGate>
          {canOp(p, 'readLaboratoryCustody') ? <CustodyList s={s} version={o.version} /> : <Caption testID="lab-specimen-no-custody">{t('lab.custody.notReadable')}</Caption>}
        </View>
        )
      }
    </ResourceStates>
  );
}

function SpecimenHeader({ s, testID }: { readonly s: Specimen; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('lab.specimen.cardTitle', { accession: s.accession })} status={stageStatus(t, s.stage)} icon="check" testID={testID}>
      <DetailList
        items={[
          { label: t('lab.specimen.stage'), value: stageStatus(t, s.stage).label },
          { label: t('lab.specimen.accession'), value: s.accession },
          { label: t('lab.specimen.type'), value: labRef(s.typeRevisionId) },
          { label: t('lab.specimen.replaces'), value: s.replacesId ? labRef(s.replacesId) : t('em.none') },
          { label: t('lab.specimen.registered'), value: exact(s.registeredAt) },
        ]}
      />
    </InfoCard>
  );
}

const ACTION_OF: Readonly<Record<Exclude<SpecimenCommand, 'receive' | 'evaluate' | 'replace'>, 'collect' | 'handover' | 'transfer'>> = { collect: 'collect', handover: 'handover', transfer: 'transfer' };

function SpecimenCommands({ v, s, zone, onChanged }: { readonly v: OrderView; readonly s: Specimen; readonly zone: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const o = v.order;
  const next = specimenCommand(p, o, s);
  // Nothing is pre-selected: the decision, the reason, the accession and the instant are explicit.
  const [accession, setAccession] = useState('');
  const [moment, setMoment] = useState<MomentDraft>(EMPTY_MOMENT);
  const [decision, setDecision] = useState<EvaluationDecision | null>(null);
  const [reason, setReason] = useState<SpecimenRejectionReason | null>(null);
  if (next === null) return <Caption testID="lab-specimen-no-commands">{t('lab.specimen.noNextStep')}</Caption>;
  const acc = accession.trim();
  const accessionOk = ACCESSION_PATTERN.test(acc);
  const at = momentValue(moment, zone);
  const base = { orderId: o.orderId, version: o.version, specimenId: s.specimenId };
  const step = { ...base, accession: acc === '' ? null : acc, occurredAt: at ?? null };
  const momentOk = at !== undefined;
  const choices: Choice[] = [];
  const rules: TranslationKey[] = ['lab.rule.stageOnce'];
  if (next === 'collect' || next === 'handover' || next === 'transfer') {
    if (momentOk && (acc === '' || accessionOk)) choices.push({ action: { kind: ACTION_OF[next], ...step }, labelKey: `lab.cmd.${next}` as TranslationKey, primary: true, confirm: null, testID: `lab-cmd-${next}` });
  } else if (next === 'receive') {
    rules.push('lab.rule.exactAccession');
    if (momentOk && accessionOk) choices.push({ action: { kind: 'receive', ...step, accession: acc }, labelKey: 'lab.cmd.receive', primary: true, confirm: null, testID: 'lab-cmd-receive' });
  } else if (next === 'evaluate') {
    rules.push('lab.rule.rejectionNeedsReplacement');
    if (momentOk && (acc === '' || accessionOk) && decision === 'ACCEPTED') choices.push({ action: { kind: 'evaluate', ...step, decision: 'ACCEPTED' }, labelKey: 'lab.cmd.accept', primary: true, confirm: confirmOf('accept'), testID: 'lab-cmd-evaluate' });
    if (momentOk && (acc === '' || accessionOk) && decision === 'REJECTED' && reason) choices.push({ action: { kind: 'evaluate', ...step, decision: 'REJECTED', reason }, labelKey: 'lab.cmd.reject', primary: true, confirm: confirmOf('reject'), testID: 'lab-cmd-evaluate' });
  } else {
    rules.push('lab.rule.oneReplacement');
    if (accessionOk) choices.push({ action: { kind: 'replaceSpecimen', ...base, accession: acc }, labelKey: 'lab.cmd.replaceSpecimen', primary: true, confirm: confirmOf('replaceSpecimen'), testID: 'lab-cmd-replace' });
  }
  const withMoment = next !== 'replace';
  return (
    <View style={{ gap: 12 }} testID="lab-specimen-commands">
      <SectionHeader title={t(`lab.specimen.next.${next}` as TranslationKey)} description={t('lab.specimen.commandsHint')} />
      {next === 'evaluate' ? (
        <View style={{ gap: 8 }}>
          <RadioGroup<EvaluationDecision>
            label={t('lab.form.decision')}
            layout="chips"
            options={EVALUATION_DECISIONS.map((x) => ({ value: x, label: t(`lab.decision.${x}` as TranslationKey) }))}
            value={decision}
            onChange={setDecision}
            testID="lab-evaluate-decision"
          />
          {decision === 'REJECTED' ? (
            <RadioGroup<SpecimenRejectionReason>
              label={t('lab.form.rejectionReason')}
              layout="chips"
              options={SPECIMEN_REJECTION_REASONS.map((x) => ({ value: x, label: t(`lab.specimenReason.${x}` as TranslationKey) }))}
              value={reason}
              onChange={setReason}
              testID="lab-evaluate-reason"
            />
          ) : null}
        </View>
      ) : null}
      <TextField
        label={t(next === 'receive' || next === 'replace' ? (next === 'replace' ? 'lab.form.newAccession' : 'lab.form.accession') : 'lab.form.accessionOptional')}
        value={accession}
        onChangeText={(x) => setAccession(x.toUpperCase())}
        optional={next !== 'receive' && next !== 'replace'}
        maxLength={48}
        errorText={acc === '' || accessionOk ? undefined : t('lab.form.accessionInvalid')}
        testID="lab-specimen-accession"
      />
      {withMoment ? (
        <View style={{ gap: 8 }}>
          <HospitalZoneNote zone={zone} testID="lab-specimen-zone-note" />
          <OptionalMomentInput zone={zone} label={t('lab.form.occurredAt')} draft={moment} onChange={setMoment} testID="lab-specimen-moment" />
          <Caption testID="lab-specimen-moment-rule">{t('lab.rule.occurredAt')}</Caption>
        </View>
      ) : null}
      <Rules keys={rules} testID="lab-specimen-rules" />
      {choices.length === 0 ? <Caption testID="lab-specimen-incomplete">{t('lab.specimen.incomplete')}</Caption> : null}
      {choices.length > 0 ? <LabRunner runnerKey={`${o.version}|${JSON.stringify(step)}|${decision ?? ''}|${reason ?? ''}`} choices={choices} onChanged={onChanged} testID="lab-specimen-actions" /> : null}
    </View>
  );
}

function CustodyList({ s, version }: { readonly s: Specimen; readonly version: number }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="lab-custody">
      <SectionHeader title={t('lab.custody.title')} description={t('lab.custody.scope')} />
      <EmPagedList<CustodyEvent>
        fetchPage={api.custodyPage(s.specimenId)}
        getKey={(e) => e.eventId}
        queryKey={`lab-custody|${s.specimenId}|${version}`}
        renderItem={(e) => (
          <ListRow
            title={custodyKindText(t, e.kind)}
            subtitle={t('lab.custody.rowSubtitle', { occurred: exact(e.occurredAt), recorded: exact(e.recordedAt), actor: labRef(e.actorStaffId) })}
            meta={e.rejectionReason ? t(`lab.specimenReason.${e.rejectionReason}` as TranslationKey) : e.processingId ? t('lab.custody.processing', { ref: labRef(e.processingId) }) : undefined}
            icon="history"
            testID={`lab-custody-${e.eventId}`}
          />
        )}
        emptyTitle={t('lab.custody.emptyTitle')}
        emptyBody={t('lab.custody.emptyBody')}
        testID="lab-custody-list"
      />
    </View>
  );
}
