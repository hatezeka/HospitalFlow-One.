/**
 * One order item (P16.08-C): the task (cancellation, dependencies,
 * assignment and its response), its processing runs on canonical analyzers,
 * and its result versions (record, submit, verify, release, correct).
 *
 *  - Every command carries the ORDER version exactly as last read; the
 *    runner is keyed by it. Consequential acts confirm and re-read first.
 *  - Reservation ≠ availability ≠ use: a run shows its canonical reservation
 *    as returned; whether the analyzer may be used is Equipment's decision,
 *    projected by the server as INTERRUPTION_REQUIRED (finish blocked; no
 *    disposition contract after an interruption).
 *  - Exact decimals: numeric entries are canonical decimal text (no rounding,
 *    no exponent, the configured unit); returned values are shown exactly.
 *  - No default for reason, decision, rule, technician or acknowledgement
 *    policy; "not specified" is an explicit choice, never a fallback.
 * See docs/p16-08/LABORATORY_LIFECYCLE.md.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { laboratoryScreens } from '../laboratory-access';
import { useLaboratoryApi, type LaboratoryAction } from '../laboratory-api';
import {
  CANCEL_REASONS,
  CORRECTION_REASONS,
  DEPENDENCY_RULES,
  VERIFY_REJECTION_REASONS,
  type CancelReason,
  type CorrectionReason,
  type DependencyRule,
  type OrderItem,
  type ProcessingRun,
  type ResultComponent,
  type ResultVersion,
  type VerifyRejectionReason,
} from '../laboratory-contracts';
import {
  checkValues,
  correctOffered,
  itemCommands,
  labRef,
  prepareOffered,
  processingStatus,
  recordOffered,
  runCommands,
  taskStatus,
  versionCommands,
  versionStatus,
  type ValueEntries,
} from '../laboratory-presentation';
import { ValuesList } from './LabOrderScreens';
import { confirmOf, LabFrame, LabRunner, OrderHeader, Rules, trimmedUuid, uuidError, WithOrder, type LaboratoryNav, type OrderView } from './LabShared';

type Choice = CommandChoice<LaboratoryAction>;
type Props = { readonly nav: LaboratoryNav; readonly orderId: string | undefined; readonly itemId: string | undefined };
type ItemView = OrderView & { readonly item: OrderItem };

/** The order (version) and the item of the path; an item outside the order is "not found". */
function WithItem({ orderId, itemId, testID, children }: { readonly orderId: string; readonly itemId: string; readonly testID: string; readonly children: (v: ItemView, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  return (
    <WithOrder key={`${orderId}|${itemId}`} orderId={orderId} testID={testID}>
      {(v, refresh) => {
        const item = v.items.find((i) => i.itemId === itemId);
        return item ? children({ ...v, item }, refresh) : <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('lab.item.notFound')} testID={`${testID}-item-not-found`} />;
      }}
    </WithOrder>
  );
}

function ItemHeader({ i, testID }: { readonly i: OrderItem; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <InfoCard title={t('lab.item.cardTitle', { code: i.testCode, ref: labRef(i.itemId) })} status={taskStatus(t, i.taskStatus)} icon="check" testID={testID}>
      <DetailList
        items={[
          { label: t('lab.item.task'), value: taskStatus(t, i.taskStatus).label },
          { label: t('lab.item.revision'), value: labRef(i.testRevisionId) },
          { label: t('lab.item.assignment'), value: i.assignmentId ? labRef(i.assignmentId) : t('em.none') },
          { label: t('lab.item.specimen'), value: i.specimenId ? labRef(i.specimenId) : t('em.none') },
          { label: t('lab.item.processing'), value: i.processingStatus ? processingStatus(t, i.processingStatus).label : t('lab.item.noProcessing') },
          { label: t('lab.item.release'), value: i.effectiveReleaseId ? labRef(i.effectiveReleaseId) : t('lab.item.noRelease') },
        ]}
      />
    </InfoCard>
  );
}

// ---------------------------------------------------------------- item

export function LabItemScreen({ nav, orderId, itemId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId, itemId]} screen="item" title={t('lab.item.title')} subtitle={t('lab.item.scope')} testID="screen-lab-item">
      {([oid, iid]) => (
        <WithItem orderId={oid} itemId={iid} testID="lab-item">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <ItemHeader i={v.item} testID="lab-item-header" />
              <ItemCommands v={v} onChanged={refresh} />
              <ItemLinks nav={nav} v={v} />
            </View>
          )}
        </WithItem>
      )}
    </LabFrame>
  );
}

function ItemLinks({ nav, v }: { readonly nav: LaboratoryNav; readonly v: ItemView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = laboratoryScreens(p);
  const { order: o, item: i } = v;
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="lab-item-links">
      {s.processing ? <ListRow title={t('lab.processing.title')} subtitle={t('lab.processing.subtitle')} icon="clock" onPress={() => nav.processing(o.orderId, i.itemId)} testID="lab-item-link-processing" /> : null}
      {s.results ? <ListRow title={t('lab.results.title')} subtitle={t('lab.results.subtitle')} icon="verified" onPress={() => nav.results(o.orderId, i.itemId)} testID="lab-item-link-results" /> : null}
      {s.specimen && i.specimenId ? <ListRow title={t('lab.specimen.title')} subtitle={labRef(i.specimenId)} icon="check" onPress={() => nav.specimen(o.orderId, i.specimenId!)} testID="lab-item-link-specimen" /> : null}
    </View>
  );
}

function ItemCommands({ v, onChanged }: { readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { order: o, item: i } = v;
  const offered = itemCommands(p, o, i);
  // Nothing is pre-selected: reason, technician, predecessor and rule are explicit choices.
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [staff, setStaff] = useState('');
  const [replaceActive, setReplaceActive] = useState(false);
  const [predecessor, setPredecessor] = useState<string | null>(null);
  const [rule, setRule] = useState<DependencyRule | null>(null);
  const base = { orderId: o.orderId, version: o.version, itemId: i.itemId };
  const staffId = trimmedUuid(staff);
  const others = v.items.filter((x) => x.itemId !== i.itemId);
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (offered.includes('respond') && i.assignmentId) {
    choices.push({ action: { kind: 'respond', ...base, assignmentId: i.assignmentId, accept: true }, labelKey: 'lab.cmd.acceptAssignment', primary: true, confirm: null, testID: 'lab-cmd-respond-accept' });
    choices.push({ action: { kind: 'respond', ...base, assignmentId: i.assignmentId, accept: false }, labelKey: 'lab.cmd.declineAssignment', primary: false, confirm: confirmOf('decline'), testID: 'lab-cmd-respond-decline' });
    rules.push('lab.rule.respondOwnOffer');
  }
  if (offered.includes('assign') && staffId) choices.push({ action: { kind: 'assign', ...base, staffId, replaceActive }, labelKey: 'lab.cmd.assign', primary: false, confirm: null, testID: 'lab-cmd-assign' });
  if (offered.includes('assign')) rules.push('lab.rule.assignLabTechnician');
  if (offered.includes('dependency') && predecessor && rule) choices.push({ action: { kind: 'addDependency', ...base, predecessorId: predecessor, rule }, labelKey: 'lab.cmd.addDependency', primary: false, confirm: null, testID: 'lab-cmd-dependency' });
  if (offered.includes('cancel') && reason) choices.push({ action: { kind: 'cancelItem', ...base, reason }, labelKey: 'lab.cmd.cancelItem', primary: false, confirm: confirmOf('cancelItem'), testID: 'lab-cmd-cancel-item' });
  if (offered.includes('cancel')) rules.push('lab.rule.cancelBlocked');
  return (
    <View style={{ gap: 12 }} testID="lab-item-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('lab.item.commandsHint')} />
      {offered.includes('assign') ? (
        <View style={{ gap: 8 }} testID="lab-assign-form">
          <TextField label={t('lab.form.technicianStaffId')} value={staff} onChangeText={setStaff} maxLength={36} errorText={uuidError(t, staff)} testID="lab-assign-staff" />
          {i.assignmentId ? <Checkbox label={t('lab.form.replaceActive')} description={t('lab.form.replaceActiveHint')} checked={replaceActive} onChange={setReplaceActive} testID="lab-assign-replace" /> : null}
        </View>
      ) : null}
      {offered.includes('dependency') && others.length > 0 ? (
        <View style={{ gap: 8 }} testID="lab-dependency-form">
          <RadioGroup<string>
            label={t('lab.form.predecessor')}
            layout="chips"
            options={others.map((x) => ({ value: x.itemId, label: t('lab.item.rowTitle', { code: x.testCode, ref: labRef(x.itemId) }) }))}
            value={predecessor}
            onChange={setPredecessor}
            testID="lab-dependency-predecessor"
          />
          <RadioGroup<DependencyRule>
            label={t('lab.form.dependencyRule')}
            layout="chips"
            options={DEPENDENCY_RULES.map((x) => ({ value: x, label: t(`lab.dependency.${x}` as TranslationKey) }))}
            value={rule}
            onChange={setRule}
            testID="lab-dependency-rule"
          />
        </View>
      ) : null}
      {offered.includes('cancel') ? (
        <RadioGroup<CancelReason>
          label={t('lab.form.cancelReason')}
          layout="chips"
          options={CANCEL_REASONS.map((x) => ({ value: x, label: t(`lab.cancelReason.${x}` as TranslationKey) }))}
          value={reason}
          onChange={setReason}
          testID="lab-cancel-reason"
        />
      ) : null}
      <Rules keys={rules} testID="lab-item-rules" />
      {choices.length === 0 ? <Caption testID="lab-item-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <LabRunner runnerKey={`${o.version}|${reason ?? ''}|${staff}|${replaceActive}|${predecessor ?? ''}|${rule ?? ''}`} choices={choices} onChanged={onChanged} testID="lab-item-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- processing

export function LabProcessingScreen({ nav, orderId, itemId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId, itemId]} screen="processing" title={t('lab.processing.title')} subtitle={t('lab.processing.scope')} testID="screen-lab-processing">
      {([oid, iid]) => (
        <WithItem orderId={oid} itemId={iid} testID="lab-processing">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <ItemHeader i={v.item} testID="lab-processing-item" />
              <PrepareForm v={v} onChanged={refresh} />
              <RunList v={v} onChanged={refresh} />
            </View>
          )}
        </WithItem>
      )}
    </LabFrame>
  );
}

function PrepareForm({ v, onChanged }: { readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { order: o, item: i } = v;
  const [asset, setAsset] = useState('');
  if (!prepareOffered(p, o, i) || i.specimenId === null) return null;
  const assetId = trimmedUuid(asset);
  const assetOk = asset.trim() === '' || assetId !== null;
  const choices: Choice[] = assetOk
    ? [{ action: { kind: 'prepare', orderId: o.orderId, version: o.version, itemId: i.itemId, specimenId: i.specimenId, assetId }, labelKey: 'lab.cmd.prepare', primary: true, confirm: null, testID: 'lab-cmd-prepare' }]
    : [];
  return (
    <View style={{ gap: 12 }} testID="lab-prepare-form">
      <SectionHeader title={t('lab.processing.prepareTitle')} description={t('lab.processing.prepareHint', { specimen: labRef(i.specimenId) })} />
      <TextField label={t('lab.form.assetId')} value={asset} onChangeText={setAsset} optional maxLength={36} errorText={uuidError(t, asset)} testID="lab-prepare-asset" />
      <Rules keys={['lab.rule.equipmentRequired', 'lab.rule.reservationNotAvailability', 'lab.rule.dependenciesFirst', 'lab.rule.noAssetListing']} testID="lab-prepare-rules" />
      {choices.length > 0 ? <LabRunner runnerKey={`${o.version}|${asset}`} choices={choices} onChanged={onChanged} testID="lab-prepare-actions" /> : null}
    </View>
  );
}

function RunList({ v, onChanged }: { readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  return (
    <View style={{ gap: 8 }} testID="lab-runs">
      <SectionHeader title={t('lab.processing.runsTitle')} />
      <EmPagedList<ProcessingRun>
        fetchPage={api.processingPage(v.item.itemId)}
        getKey={(r) => r.processingId}
        queryKey={`lab-runs|${v.item.itemId}|${v.order.version}`}
        renderItem={(r) => <RunCard r={r} v={v} onChanged={onChanged} />}
        emptyTitle={t('lab.processing.emptyTitle')}
        emptyBody={t('lab.processing.emptyBody')}
        testID="lab-runs-list"
      />
    </View>
  );
}

function RunCard({ r, v, onChanged }: { readonly r: ProcessingRun; readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const o = v.order;
  const choices: Choice[] = runCommands(p, o, r).map((kind) => ({
    action: { kind, orderId: o.orderId, version: o.version, processingId: r.processingId },
    labelKey: `lab.cmd.${kind}` as TranslationKey,
    primary: kind === 'start' || kind === 'finish',
    confirm: kind === 'start' ? null : confirmOf(kind),
    testID: `lab-cmd-${kind}-${r.processingId}`,
  }));
  return (
    <InfoCard title={t('lab.run.cardTitle', { ref: labRef(r.processingId) })} status={processingStatus(t, r.status)} icon="clock" testID={`lab-run-${r.processingId}`}>
      <View style={{ gap: 8 }}>
        <DetailList
          items={[
            { label: t('lab.run.status'), value: processingStatus(t, r.status).label },
            { label: t('lab.run.specimen'), value: labRef(r.specimenId) },
            { label: t('lab.run.asset'), value: r.assetId ? labRef(r.assetId) : t('lab.run.manual') },
            { label: t('lab.run.reservation'), value: r.reservationId ? labRef(r.reservationId) : t('em.none') },
            { label: t('lab.run.prepared'), value: exact(r.preparedAt) },
            { label: t('lab.run.started'), value: r.startedAt ? exact(r.startedAt) : t('em.none') },
            { label: t('lab.run.ended'), value: r.endedAt ? exact(r.endedAt) : t('em.none') },
          ]}
        />
        {r.status === 'INTERRUPTION_REQUIRED' ? <InlineMessage tone="warning" message={t('lab.run.interruptionRequiredExplain')} testID={`lab-run-interruption-${r.processingId}`} /> : null}
        {r.status === 'INTERRUPTED' ? <Caption testID={`lab-run-no-disposition-${r.processingId}`}>{t('lab.rule.noDisposition')}</Caption> : null}
        {choices.length > 0 ? <LabRunner runnerKey={`${o.version}|${r.processingId}`} choices={choices} onChanged={onChanged} testID={`lab-run-actions-${r.processingId}`} /> : null}
      </View>
    </InfoCard>
  );
}

// ---------------------------------------------------------------- results

export function LabResultsScreen({ nav, orderId, itemId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId, itemId]} screen="results" title={t('lab.results.title')} subtitle={t('lab.results.scope')} testID="screen-lab-results">
      {([oid, iid]) => (
        <WithItem orderId={oid} itemId={iid} testID="lab-results">
          {(v, refresh) => <ResultsBody v={v} onChanged={refresh} />}
        </WithItem>
      )}
    </LabFrame>
  );
}

type ResultsData = { readonly components: readonly ResultComponent[]; readonly versions: readonly ResultVersion[]; readonly truncated: boolean };

function ResultsBody({ v, onChanged }: { readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const { order: o, item: i } = v;
  const view = useApiResource<ResultsData>(`lab-results|${i.itemId}|${o.version}`, async () => {
    const c = await api.components(i.testRevisionId);
    if (!c.ok) return c;
    const all = await api.allVersions(i.itemId);
    return all.ok ? { ...all, data: { components: c.data, versions: all.data.versions, truncated: all.data.truncated } } : all;
  });
  return (
    <View style={{ gap: 16 }}>
      <OrderHeader o={o} testID="lab-results-order" />
      <ItemHeader i={i} testID="lab-results-item" />
      <Rules keys={['lab.rule.exactDecimal', 'lab.rule.noInterpretation', 'lab.rule.authorNotVerifier']} testID="lab-results-rules" />
      <ResourceStates view={view} testID="lab-results-data" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('lab.item.notFound')} testID="lab-results-not-found" />}>
        {(d) => (
          <View style={{ gap: 16 }}>
            {d.truncated ? <InlineMessage tone="warning" message={t('lab.results.truncated')} testID="lab-results-truncated" /> : null}
            <EntryForm v={v} d={d} onChanged={onChanged} />
            <SectionHeader title={t('lab.results.versionsTitle')} />
            {d.versions.length === 0 ? <Caption testID="lab-results-none">{t('lab.results.none')}</Caption> : null}
            {[...d.versions].reverse().map((x) => (
              <VersionCard key={x.versionId} x={x} v={v} onChanged={onChanged} />
            ))}
          </View>
        )}
      </ResourceStates>
    </View>
  );
}

/** One input per component; NUMERIC as exact text with its configured unit, CODED / QUALITATIVE as the configured choices. */
function ValueInputs({ components, entries, invalid, onChange, testID }: { readonly components: readonly ResultComponent[]; readonly entries: ValueEntries; readonly invalid: readonly string[]; readonly onChange: (e: ValueEntries) => void; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {components.map((c) => {
        const label = t(c.required ? 'lab.value.labelRequired' : 'lab.value.label', { label: c.label, code: c.code });
        if (c.kind === 'CODED' || c.kind === 'QUALITATIVE')
          return (
            <RadioGroup<string>
              key={c.code}
              label={label}
              layout="chips"
              options={(c.choices ?? []).map((x) => ({ value: x, label: x }))}
              value={entries[c.code] ? entries[c.code] : null}
              onChange={(x) => onChange({ ...entries, [c.code]: x })}
              testID={`${testID}-${c.code}`}
            />
          );
        return (
          <TextField
            key={c.code}
            label={c.kind === 'NUMERIC' && c.unit ? t('lab.value.labelUnit', { label, unit: c.unit }) : label}
            value={entries[c.code] ?? ''}
            onChangeText={(x) => onChange({ ...entries, [c.code]: x })}
            optional={!c.required}
            maxLength={c.kind === 'TEXT' ? 240 : 40}
            keyboardType={c.kind === 'NUMERIC' ? 'numbers-and-punctuation' : undefined}
            errorText={invalid.includes(c.code) ? t(c.kind === 'NUMERIC' ? 'lab.value.numericInvalid' : 'lab.value.textInvalid') : undefined}
            testID={`${testID}-${c.code}`}
          />
        );
      })}
    </View>
  );
}

function EntryForm({ v, d, onChanged }: { readonly v: ItemView; readonly d: ResultsData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { order: o, item: i } = v;
  const record = recordOffered(p, o, i, d.versions) && !d.truncated;
  const correct = correctOffered(p, o, i, d.versions) && !d.truncated;
  const [entries, setEntries] = useState<ValueEntries>({});
  const [reason, setReason] = useState<CorrectionReason | null>(null);
  if (!record && !correct) return null;
  const check = checkValues(d.components, entries);
  const sendable = check.invalid.length === 0 && Object.keys(check.values).length > 0;
  const base = { orderId: o.orderId, version: o.version, itemId: i.itemId };
  const choices: Choice[] = [];
  if (record && sendable) choices.push({ action: { kind: 'record', ...base, values: check.values }, labelKey: 'lab.cmd.record', primary: true, confirm: null, testID: 'lab-cmd-record' });
  if (correct && sendable && reason && i.effectiveReleaseId)
    choices.push({ action: { kind: 'correct', ...base, values: check.values, priorReleaseId: i.effectiveReleaseId, reason }, labelKey: 'lab.cmd.correct', primary: true, confirm: confirmOf('correct'), testID: 'lab-cmd-correct' });
  return (
    <View style={{ gap: 12 }} testID="lab-entry-form">
      <SectionHeader title={t(record ? 'lab.results.recordTitle' : 'lab.results.correctTitle')} description={t(record ? 'lab.results.recordHint' : 'lab.results.correctHint', { release: i.effectiveReleaseId ? labRef(i.effectiveReleaseId) : '' })} />
      <ValueInputs components={d.components} entries={entries} invalid={check.invalid} onChange={setEntries} testID="lab-entry" />
      {correct ? (
        <RadioGroup<CorrectionReason>
          label={t('lab.form.correctionReason')}
          layout="chips"
          options={CORRECTION_REASONS.map((x) => ({ value: x, label: t(`lab.correctionReason.${x}` as TranslationKey) }))}
          value={reason}
          onChange={setReason}
          testID="lab-correct-reason"
        />
      ) : null}
      {check.missingRequired.length > 0 ? <Caption testID="lab-entry-missing">{t('lab.results.missingRequired', { codes: check.missingRequired.join(', ') })}</Caption> : null}
      <Rules keys={correct ? ['lab.rule.correctionExactRelease', 'lab.rule.correctionNoInherit'] : ['lab.rule.recordImmutable']} testID="lab-entry-rules" />
      {choices.length > 0 ? <LabRunner runnerKey={`${o.version}|${JSON.stringify(check.values)}|${reason ?? ''}`} choices={choices} onChanged={onChanged} testID="lab-entry-actions" /> : null}
    </View>
  );
}

type PolicyChoice = 'required' | 'notRequired' | 'unspecified';
const POLICY_CHOICES: readonly PolicyChoice[] = ['required', 'notRequired', 'unspecified'];
const policyValue = (c: PolicyChoice): boolean | null => (c === 'required' ? true : c === 'notRequired' ? false : null);

function VersionCard({ x, v, onChanged }: { readonly x: ResultVersion; readonly v: ItemView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const o = v.order;
  const offered = versionCommands(p, o, x);
  // Nothing is pre-selected: the verification outcome, the rejection reason, `important` and the policy are explicit.
  const [rejectReason, setRejectReason] = useState<VerifyRejectionReason | null>(null);
  const [important, setImportant] = useState<boolean | null>(null);
  const [policy, setPolicy] = useState<PolicyChoice | null>(null);
  const base = { orderId: o.orderId, version: o.version, versionId: x.versionId };
  const choices: Choice[] = [];
  if (offered.includes('submit')) choices.push({ action: { kind: 'submit', ...base }, labelKey: 'lab.cmd.submit', primary: true, confirm: null, testID: `lab-cmd-submit-${x.versionId}` });
  if (offered.includes('verify')) choices.push({ action: { kind: 'verify', ...base, approve: true }, labelKey: 'lab.cmd.approve', primary: true, confirm: confirmOf('approve'), testID: `lab-cmd-approve-${x.versionId}` });
  if (offered.includes('verify') && rejectReason) choices.push({ action: { kind: 'verify', ...base, approve: false, reason: rejectReason }, labelKey: 'lab.cmd.rejectVersion', primary: false, confirm: confirmOf('reject'), testID: `lab-cmd-reject-${x.versionId}` });
  if (offered.includes('release') && important !== null && policy)
    choices.push({ action: { kind: 'release', ...base, important, acknowledgementRequired: policyValue(policy) }, labelKey: 'lab.cmd.release', primary: true, confirm: confirmOf('release'), testID: `lab-cmd-release-${x.versionId}` });
  return (
    <InfoCard title={t('lab.version.cardTitle', { number: String(x.number) })} status={versionStatus(t, x)} icon="verified" testID={`lab-version-${x.versionId}`}>
      <View style={{ gap: 8 }}>
        <DetailList
          items={[
            { label: t('lab.version.state'), value: versionStatus(t, x).label },
            { label: t('lab.version.correction'), value: x.correctionReason ? t(`lab.correctionReason.${x.correctionReason}` as TranslationKey) : t('em.none') },
            { label: t('lab.version.rejection'), value: x.rejectionReason ? t(`lab.verifyReason.${x.rejectionReason}` as TranslationKey) : t('em.none') },
            { label: t('lab.version.release'), value: x.releaseId ? labRef(x.releaseId) : t('em.none') },
          ]}
        />
        <ValuesList values={x.componentValues} testID={`lab-version-values-${x.versionId}`} />
        {offered.includes('verify') ? (
          <RadioGroup<VerifyRejectionReason>
            label={t('lab.form.verifyRejectionReason')}
            layout="chips"
            options={VERIFY_REJECTION_REASONS.map((r) => ({ value: r, label: t(`lab.verifyReason.${r}` as TranslationKey) }))}
            value={rejectReason}
            onChange={setRejectReason}
            testID={`lab-verify-reason-${x.versionId}`}
          />
        ) : null}
        {offered.includes('release') ? (
          <View style={{ gap: 8 }} testID={`lab-release-form-${x.versionId}`}>
            <RadioGroup<'yes' | 'no'>
              label={t('lab.form.important')}
              layout="chips"
              options={[
                { value: 'yes', label: t('em.yes') },
                { value: 'no', label: t('em.no') },
              ]}
              value={important === null ? null : important ? 'yes' : 'no'}
              onChange={(y) => setImportant(y === 'yes')}
              testID={`lab-release-important-${x.versionId}`}
            />
            <RadioGroup<PolicyChoice>
              label={t('lab.form.ackPolicy')}
              layout="chips"
              options={POLICY_CHOICES.map((c) => ({ value: c, label: t(`lab.form.ackPolicy.${c}` as TranslationKey) }))}
              value={policy}
              onChange={setPolicy}
              testID={`lab-release-policy-${x.versionId}`}
            />
            <Rules keys={['lab.rule.releaseNotAuthor', 'lab.rule.policyInherited']} testID={`lab-release-rules-${x.versionId}`} />
          </View>
        ) : null}
        {choices.length > 0 ? (
          <LabRunner runnerKey={`${o.version}|${x.versionId}|${rejectReason ?? ''}|${String(important)}|${policy ?? ''}`} choices={choices} onChanged={onChanged} testID={`lab-version-actions-${x.versionId}`} />
        ) : null}
      </View>
    </InfoCard>
  );
}
