/**
 * Report versions of one radiology item (P16.08-D): record, submit, verify,
 * release and correct.
 *
 *  - The narrative is human-authored text, sent as typed and shown exactly
 *    as returned (no template, no generated text, no interpretation, no
 *    image or link). A study reference is optional in the form; whether the
 *    revision requires one is the server's rule.
 *  - Versions are immutable; one open version at a time; after a release
 *    only a correction against the EXACT effective release creates a new
 *    version (a new verify and release follow; the correcting release starts
 *    unacknowledged).
 *  - Every version of the item is read (bounded): a longer history fails
 *    closed for record / correct and is shown as a warning.
 *  - Every command carries the ORDER version exactly as last read.
 * See docs/p16-08/RADIOLOGY_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { useRadiologyApi, type RadiologyAction } from '../radiology-api';
import { CORRECTION_REASONS, NARRATIVE_MAX, VERIFY_REJECTION_REASONS, type CorrectionReason, type ReportVersion, type Study, type VerifyRejectionReason } from '../radiology-contracts';
import { correctOffered, radRef, recordOffered, versionCommands, versionStatus } from '../radiology-presentation';
import { Narrative } from './RadOrderScreens';
import { confirmOf, ItemHeader, OrderHeader, RadFrame, RadRunner, Rules, WithItem, type ItemView, type RadiologyNav } from './RadShared';

type Choice = CommandChoice<RadiologyAction>;
type Props = { readonly nav: RadiologyNav; readonly orderId: string | undefined; readonly itemId: string | undefined };
type VersionsData = { readonly versions: readonly ReportVersion[]; readonly truncated: boolean };

export function RadReportScreen({ nav, orderId, itemId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId, itemId]} screen="report" title={t('rad.report.title')} subtitle={t('rad.report.scope')} testID="screen-rad-report">
      {([oid, iid]) => (
        <WithItem orderId={oid} itemId={iid} testID="rad-report">
          {(v, refresh) => <ReportBody v={v} onChanged={refresh} />}
        </WithItem>
      )}
    </RadFrame>
  );
}

function ReportBody({ v, onChanged }: { readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useRadiologyApi();
  const { order: o, item: i } = v;
  const view = useApiResource<VersionsData>(`rad-report|${i.itemId}|${o.version}`, () => api.allVersions(i.itemId));
  return (
    <View style={{ gap: 16 }}>
      <OrderHeader o={o} testID="rad-report-order" />
      <ItemHeader i={i} testID="rad-report-item" />
      <Rules keys={['rad.rule.noInterpretation', 'rad.rule.versionsImmutable', 'rad.rule.authorNotVerifier', 'rad.rule.versionsVisibility']} testID="rad-report-rules" />
      <ResourceStates view={view} testID="rad-report-data" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('rad.item.notFound')} testID="rad-report-not-found" />}>
        {(d) => (
          <View style={{ gap: 16 }}>
            {d.truncated ? <InlineMessage tone="warning" message={t('rad.report.truncated')} testID="rad-report-truncated" /> : null}
            <EntryForm v={v} d={d} onChanged={onChanged} />
            <SectionHeader title={t('rad.report.versionsTitle')} />
            {d.versions.length === 0 ? <Caption testID="rad-report-none">{t('rad.report.none')}</Caption> : null}
            {[...d.versions].reverse().map((x) => (
              <VersionCard key={x.versionId} x={x} v={v} onChanged={onChanged} />
            ))}
          </View>
        )}
      </ResourceStates>
    </View>
  );
}

function EntryForm({ v, d, onChanged }: { readonly v: ItemView; readonly d: VersionsData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const { order: o, item: i } = v;
  const record = recordOffered(p, o, i, d.versions) && !d.truncated;
  const correct = correctOffered(p, o, i, d.versions) && !d.truncated;
  // Nothing is pre-selected: the narrative, the study reference and the correction reason are explicit.
  const [narrative, setNarrative] = useState('');
  const [studyId, setStudyId] = useState<string | null>(null);
  const [reason, setReason] = useState<CorrectionReason | null>(null);
  if (!record && !correct) return null;
  const n = narrative.trim();
  const narrativeOk = n !== '' && [...narrative].length <= NARRATIVE_MAX;
  const base = { orderId: o.orderId, version: o.version, itemId: i.itemId };
  const choices: Choice[] = [];
  // The narrative is sent exactly as typed (only blank input is refused).
  if (record && narrativeOk) choices.push({ action: { kind: 'recordReport', ...base, narrative, studyId }, labelKey: 'rad.cmd.recordReport', primary: true, confirm: null, testID: 'rad-cmd-record' });
  if (correct && narrativeOk && reason && i.effectiveReleaseId)
    choices.push({ action: { kind: 'correctReport', ...base, narrative, studyId, priorReleaseId: i.effectiveReleaseId, reason }, labelKey: 'rad.cmd.correctReport', primary: true, confirm: confirmOf('correctReport'), testID: 'rad-cmd-correct' });
  return (
    <View style={{ gap: 12 }} testID="rad-entry-form">
      <SectionHeader title={t(record ? 'rad.report.recordTitle' : 'rad.report.correctTitle')} description={t(record ? 'rad.report.recordHint' : 'rad.report.correctHint', { release: i.effectiveReleaseId ? radRef(i.effectiveReleaseId) : '' })} />
      <TextField label={t('rad.form.narrative')} value={narrative} onChangeText={setNarrative} multiline numberOfLines={6} maxLength={NARRATIVE_MAX} testID="rad-entry-narrative" />
      {i.executionId && canOp(p, 'readRadiologyStudies') ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('rad.report.studyTitle')} description={t('rad.report.studyHint')} />
          <EmPagedList<Study>
            fetchPage={api.studiesPage(i.executionId)}
            getKey={(x) => x.studyId}
            queryKey={`rad-entry-studies|${i.executionId}|${o.version}`}
            renderItem={(x) => (
              <Checkbox label={t('rad.study.rowTitle', { source: x.sourceSystem, accession: x.accession })} checked={studyId === x.studyId} onChange={(on) => setStudyId(on ? x.studyId : null)} testID={`rad-entry-study-${x.studyId}`} />
            )}
            emptyTitle={t('rad.study.emptyTitle')}
            emptyBody={t('rad.study.emptyBody')}
            testID="rad-entry-studies"
          />
        </View>
      ) : (
        <Caption testID="rad-entry-no-studies">{t('rad.report.studiesNotReadable')}</Caption>
      )}
      {correct ? (
        <RadioGroup<CorrectionReason>
          label={t('rad.form.correctionReason')}
          layout="chips"
          options={CORRECTION_REASONS.map((x) => ({ value: x, label: t(`rad.correctionReason.${x}` as TranslationKey) }))}
          value={reason}
          onChange={setReason}
          testID="rad-correct-reason"
        />
      ) : null}
      <Rules keys={correct ? ['rad.rule.correctionExactRelease', 'rad.rule.correctionUnacknowledged', 'rad.rule.studyRequirement'] : ['rad.rule.recordAssignedAuthor', 'rad.rule.studyRequirement']} testID="rad-entry-rules" />
      {choices.length > 0 ? <RadRunner runnerKey={`${o.version}|${narrative}|${studyId ?? ''}|${reason ?? ''}`} choices={choices} onChanged={onChanged} testID="rad-entry-actions" /> : null}
    </View>
  );
}

function VersionCard({ x, v, onChanged }: { readonly x: ReportVersion; readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const o = v.order;
  const offered = versionCommands(p, o, x);
  // Nothing is pre-selected: the rejection reason and `important` are explicit.
  const [rejectReason, setRejectReason] = useState<VerifyRejectionReason | null>(null);
  const [important, setImportant] = useState<boolean | null>(null);
  const base = { orderId: o.orderId, version: o.version, versionId: x.versionId };
  const choices: Choice[] = [];
  if (offered.includes('submit')) choices.push({ action: { kind: 'submitReport', ...base }, labelKey: 'rad.cmd.submitReport', primary: true, confirm: null, testID: `rad-cmd-submit-${x.versionId}` });
  if (offered.includes('verify')) choices.push({ action: { kind: 'verifyReport', ...base, approve: true }, labelKey: 'rad.cmd.approveReport', primary: true, confirm: confirmOf('approve'), testID: `rad-cmd-approve-${x.versionId}` });
  if (offered.includes('verify') && rejectReason)
    choices.push({ action: { kind: 'verifyReport', ...base, approve: false, reason: rejectReason }, labelKey: 'rad.cmd.rejectReport', primary: false, confirm: confirmOf('reject'), testID: `rad-cmd-reject-${x.versionId}` });
  if (offered.includes('release') && important !== null)
    choices.push({ action: { kind: 'releaseReport', ...base, important }, labelKey: 'rad.cmd.releaseReport', primary: true, confirm: confirmOf('releaseReport'), testID: `rad-cmd-release-${x.versionId}` });
  return (
    <InfoCard title={t('rad.version.cardTitle', { number: String(x.number) })} status={versionStatus(t, x)} icon="verified" testID={`rad-version-${x.versionId}`}>
      <View style={{ gap: 8 }}>
        <DetailList
          items={[
            { label: t('rad.version.state'), value: versionStatus(t, x).label },
            { label: t('rad.version.author'), value: radRef(x.authorStaffId) },
            { label: t('rad.version.recorded'), value: exact(x.recordedAt) },
            { label: t('rad.version.replaces'), value: x.replacesNumber === null ? t('em.none') : String(x.replacesNumber) },
            { label: t('rad.version.correction'), value: x.correctionReason ? t(`rad.correctionReason.${x.correctionReason}` as TranslationKey) : t('em.none') },
            { label: t('rad.version.rejection'), value: x.rejectionReason ? t(`rad.verifyReason.${x.rejectionReason}` as TranslationKey) : t('em.none') },
            { label: t('rad.version.study'), value: x.studyId ? radRef(x.studyId) : t('em.none') },
            { label: t('rad.version.release'), value: x.releaseId ? radRef(x.releaseId) : t('em.none') },
          ]}
        />
        <Narrative text={x.narrative} testID={`rad-version-narrative-${x.versionId}`} />
        {offered.includes('verify') ? (
          <RadioGroup<VerifyRejectionReason>
            label={t('rad.form.verifyRejectionReason')}
            layout="chips"
            options={VERIFY_REJECTION_REASONS.map((r) => ({ value: r, label: t(`rad.verifyReason.${r}` as TranslationKey) }))}
            value={rejectReason}
            onChange={setRejectReason}
            testID={`rad-verify-reason-${x.versionId}`}
          />
        ) : null}
        {offered.includes('release') ? (
          <View style={{ gap: 8 }} testID={`rad-release-form-${x.versionId}`}>
            <RadioGroup<'yes' | 'no'>
              label={t('rad.form.important')}
              layout="chips"
              options={[
                { value: 'yes', label: t('em.yes') },
                { value: 'no', label: t('em.no') },
              ]}
              value={important === null ? null : important ? 'yes' : 'no'}
              onChange={(y) => setImportant(y === 'yes')}
              testID={`rad-release-important-${x.versionId}`}
            />
            <Rules keys={['rad.rule.releaseNotAuthor', 'rad.rule.oneEffectiveRelease']} testID={`rad-release-rules-${x.versionId}`} />
          </View>
        ) : null}
        {choices.length > 0 ? <RadRunner runnerKey={`${o.version}|${x.versionId}|${rejectReason ?? ''}|${String(important)}`} choices={choices} onChanged={onChanged} testID={`rad-version-actions-${x.versionId}`} /> : null}
      </View>
    </InfoCard>
  );
}
