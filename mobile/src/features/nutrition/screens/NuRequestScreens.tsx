/**
 * One Nutrition request (P16.08-F): the request and its request-level
 * commands, the work (preparation, independent verification, issue,
 * delivery, receipt) and the history.
 *
 *  - Every request command carries the REQUEST version exactly as last read;
 *    runners are keyed by it. Consequential acts confirm and re-read first.
 *  - Review approval is offered only on the server's current
 *    NO_KNOWN_CONFLICT; REVIEW_REQUIRED and MISSING_INFORMATION are distinct
 *    and never shown as "no known conflict".
 *  - Capacity is the server's: a hold is requested, never computed.
 *  - Independent verification: a preparation recorded in this session is
 *    never offered for this actor's verification; the server refuses the
 *    preparer (403) in every case. An exception reported in this session is
 *    never offered for this actor's resolution.
 *  - Stale evidence: when the server says the verification no longer matches
 *    the patient context, issue and delivery are withheld and a new
 *    preparation is offered; the old evidence stays readable.
 *  - Issue, delivery and receipt are three separate facts. The receipt is
 *    custody evidence, never consumption.
 *  - The offered worker answers the offer of THIS session or enters the
 *    assignment identifier (no read returns it, INT-72).
 *  - No default for decision, reason, outcome, source, staff or room.
 * See docs/p16-08/NUTRITION_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { nutritionScreens } from '../nutrition-access';
import { useNutritionApi, type NutritionAction } from '../nutrition-api';
import { ELIGIBILITY, EXCEPTION_OUTCOMES, EXCEPTION_REASONS, SOURCES, type ActorSource, type Custody, type Eligibility, type ExceptionOutcome, type ExceptionReason, type HistoryEntry, type NutritionRequest, type Preparation } from '../nutrition-contracts';
import {
  approveOffered,
  assignOffered,
  cancelOffered,
  completeOffered,
  custodySteps,
  deliverOffered,
  issueOffered,
  modifyOffered,
  prepareOffered,
  receiptOffered,
  releaseOffered,
  reportExceptionOffered,
  reserveOffered,
  resolveOffered,
  respondOffered,
  reviewOffered,
  verifyOffered,
} from '../nutrition-presentation';
import {
  confirmOf,
  countError,
  countOf,
  decisionText,
  eligibilityText,
  NuFrame,
  NuNotFound,
  NuRunner,
  nuRef,
  referenceError,
  referenceOf,
  RequestHeader,
  Rules,
  sourceText,
  trimmedUuid,
  uuidError,
  WithRequest,
  type NutritionNav,
} from './NuShared';

type Props = { readonly nav: NutritionNav };
type Choice = CommandChoice<NutritionAction>;

const sourceOptions = (t: (k: TranslationKey) => string) => SOURCES.map((x) => ({ value: x, label: t(`nu.source.${x}` as TranslationKey) }));

// ---------------------------------------------------------------- request

export function NuRequestScreen({ nav, requestId }: Props & { readonly requestId: string | undefined }) {
  const { t } = useI18n();
  // Session-only facts (no read returns them): the assignment offered here, the exceptions reported here.
  const [offered, setOffered] = useState<string | null>(null);
  const [reportedHere, setReportedHere] = useState<ReadonlySet<string>>(new Set());
  return (
    <NuFrame nav={nav} ids={[requestId]} screen="request" title={t('nu.request.title')} subtitle={t('nu.request.scope')} testID="screen-nu-request">
      {([rid]) => (
        <WithRequest requestId={rid} testID="nu-request">
          {(r, refresh) => (
            <View style={{ gap: 16 }}>
              <RequestHeader r={r} testID="nu-request-header" />
              <EligibilityNote r={r} />
              <RequestLinks nav={nav} r={r} />
              <RequestCommands
                r={r}
                onChanged={refresh}
                offered={offered}
                onOffered={setOffered}
                reportedHere={reportedHere}
                onReported={(id) => setReportedHere((cur) => new Set([...cur, id]))}
              />
            </View>
          )}
        </WithRequest>
      )}
    </NuFrame>
  );
}

function EligibilityNote({ r }: { readonly r: NutritionRequest }) {
  const { t } = useI18n();
  const e = eligibilityText(t, r.eligibility);
  return (
    <View style={{ gap: 4 }} testID="nu-request-eligibility">
      <InlineMessage tone={e.tone === 'success' ? 'success' : e.tone === 'error' ? 'error' : e.tone === 'warning' ? 'warning' : 'info'} message={t('nu.eligibility.shown', { value: e.label })} testID={`nu-request-eligibility-${r.eligibility}`} />
      <Caption testID="nu-request-eligibility-scope">{t('nu.eligibility.scope')}</Caption>
    </View>
  );
}

function RequestLinks({ nav, r }: Props & { readonly r: NutritionRequest }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="nu-request-links">
      {s.work ? <ListRow title={t('nu.work.title')} subtitle={t('nu.work.subtitle')} icon="verified" onPress={() => nav.work(r.requestId)} testID="nu-request-link-work" /> : null}
      {s.history ? <ListRow title={t('nu.history.title')} subtitle={t('nu.history.subtitle')} icon="history" onPress={() => nav.history(r.requestId)} testID="nu-request-link-history" /> : null}
      {s.meal ? <ListRow title={t('nu.meal.title')} subtitle={r.displayName} icon="filter" onPress={() => nav.meal(r.mealRevisionId)} testID="nu-request-link-meal" /> : null}
    </View>
  );
}

type ReviewChoice = 'approve' | 'refuse';

function RequestCommands({
  r,
  onChanged,
  offered: offeredId,
  onOffered,
  reportedHere,
  onReported,
}: {
  readonly r: NutritionRequest;
  readonly onChanged: () => void;
  readonly offered: string | null;
  readonly onOffered: (id: string) => void;
  readonly reportedHere: ReadonlySet<string>;
  readonly onReported: (id: string) => void;
}) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [review, setReview] = useState<ReviewChoice | null>(null);
  const [refusal, setRefusal] = useState<Eligibility | null>(null);
  const [offer, setOffer] = useState('');
  const [portions, setPortions] = useState('');
  const [modifySource, setModifySource] = useState<ActorSource | null>(null);
  const [preference, setPreference] = useState('');
  const [staff, setStaff] = useState('');
  const [replaceActive, setReplaceActive] = useState(false);
  const [assignment, setAssignment] = useState('');
  const [cancelSource, setCancelSource] = useState<ActorSource | null>(null);
  const [reason, setReason] = useState<ExceptionReason | null>(null);
  const [asPatient, setAsPatient] = useState(false);
  const [outcome, setOutcome] = useState<ExceptionOutcome | null>(null);
  const [reference, setReference] = useState('');
  const base = { requestId: r.requestId, version: r.version };
  const offerId = trimmedUuid(offer);
  const n = countOf(portions);
  const preferenceId = preference.trim() === '' ? null : trimmedUuid(preference);
  const preferenceOk = preference.trim() === '' || preferenceId !== null;
  const staffId = trimmedUuid(staff);
  const assignmentId = trimmedUuid(assignment);
  const ref = referenceOf(reference);
  const can = {
    review: reviewOffered(p, r),
    approve: approveOffered(p, r),
    modify: modifyOffered(p, r),
    assign: assignOffered(p, r),
    respond: respondOffered(p, r, assignmentId),
    respondForm: respondOffered(p, r, ''),
    reserve: reserveOffered(p, r),
    release: releaseOffered(p, r),
    cancel: cancelOffered(p, r),
    report: reportExceptionOffered(p, r),
    resolve: resolveOffered(p, r, reportedHere),
    complete: completeOffered(p, r),
  };
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (can.review && review === 'approve' && can.approve) choices.push({ action: { kind: 'reviewRequest', ...base, approved: true }, labelKey: 'nu.cmd.approve', primary: true, confirm: confirmOf('approve'), testID: 'nu-cmd-approve' });
  if (can.review && review === 'refuse' && refusal) choices.push({ action: { kind: 'reviewRequest', ...base, approved: false, reason: refusal }, labelKey: 'nu.cmd.refuse', primary: false, confirm: confirmOf('refuse'), testID: 'nu-cmd-refuse' });
  if (can.review && !can.approve) rules.push('nu.rule.approveOnlyNoKnownConflict');
  if (can.modify && offerId && n !== null && modifySource && preferenceOk)
    choices.push({ action: { kind: 'modifyRequest', ...base, offerId, portions: n, preferenceId, source: modifySource }, labelKey: 'nu.cmd.modifyRequest', primary: false, confirm: null, testID: 'nu-cmd-modify' });
  if (can.modify) rules.push('nu.rule.modifyNewRevision');
  if (can.assign && staffId) choices.push({ action: { kind: 'assignTask', ...base, staffId, replaceActive }, labelKey: 'nu.cmd.assignTask', primary: false, confirm: null, testID: 'nu-cmd-assign' });
  if (can.assign) rules.push('nu.rule.assignAnotherWorker');
  if (can.respond && assignmentId) {
    choices.push({ action: { kind: 'respondAssignment', ...base, assignmentId, accepted: true }, labelKey: 'nu.cmd.acceptAssignment', primary: true, confirm: null, testID: 'nu-cmd-respond-accept' });
    choices.push({ action: { kind: 'respondAssignment', ...base, assignmentId, accepted: false }, labelKey: 'nu.cmd.declineAssignment', primary: false, confirm: confirmOf('decline'), testID: 'nu-cmd-respond-decline' });
  }
  if (can.respondForm) rules.push('nu.rule.respondOwnOffer');
  if (can.reserve) choices.push({ action: { kind: 'reservePortions', ...base }, labelKey: 'nu.cmd.reservePortions', primary: true, confirm: null, testID: 'nu-cmd-reserve' });
  if (can.reserve) rules.push('nu.rule.capacityServer');
  if (can.release) choices.push({ action: { kind: 'releasePortions', ...base }, labelKey: 'nu.cmd.releasePortions', primary: false, confirm: confirmOf('releasePortions'), testID: 'nu-cmd-release' });
  if (can.cancel && cancelSource) choices.push({ action: { kind: 'cancelRequest', ...base, source: cancelSource }, labelKey: 'nu.cmd.cancelRequest', primary: false, confirm: confirmOf('cancelRequest'), testID: 'nu-cmd-cancel' });
  if (!can.cancel && r.requestStatus === 'OPEN' && r.preparationId !== null) rules.push('nu.rule.cancelBeforePreparation');
  if (can.report && reason)
    choices.push({ action: { kind: 'reportException', ...base, reason, asPatient }, labelKey: 'nu.cmd.reportException', primary: false, confirm: confirmOf('reportException'), testID: 'nu-cmd-report-exception' });
  if (can.resolve && outcome && ref)
    choices.push({
      action: { kind: 'resolveException', ...base, exceptionId: r.openExceptionId!, outcome, reference: ref },
      labelKey: 'nu.cmd.resolveException',
      primary: true,
      confirm: confirmOf('resolveException'),
      testID: 'nu-cmd-resolve-exception',
    });
  if (r.openExceptionId && reportedHere.has(r.openExceptionId)) rules.push('nu.rule.resolveByAnother');
  if (can.resolve) rules.push('nu.rule.continueBeforeDelivery');
  if (can.complete) choices.push({ action: { kind: 'completeRequest', ...base }, labelKey: 'nu.cmd.completeRequest', primary: true, confirm: confirmOf('completeRequest'), testID: 'nu-cmd-complete' });
  const refusalOptions = ELIGIBILITY.map((x) => ({ value: x, label: t(`nu.eligibility.${x}` as TranslationKey) }));
  return (
    <View style={{ gap: 12 }} testID="nu-request-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('nu.request.commandsHint')} />
      {can.review ? (
        <View style={{ gap: 8 }} testID="nu-review-form">
          <RadioGroup<ReviewChoice>
            label={t('nu.form.review')}
            layout="chips"
            options={[...(can.approve ? [{ value: 'approve' as const, label: t('nu.review.approve') }] : []), { value: 'refuse' as const, label: t('nu.review.refuse') }]}
            value={review}
            onChange={setReview}
            testID="nu-review-decision"
          />
          {review === 'refuse' ? <RadioGroup<Eligibility> label={t('nu.form.refusalReason')} layout="chips" options={refusalOptions} value={refusal} onChange={setRefusal} testID="nu-review-reason" /> : null}
        </View>
      ) : null}
      {can.modify ? (
        <View style={{ gap: 8 }} testID="nu-modify-form">
          <TextField label={t('nu.form.offerId')} value={offer} onChangeText={setOffer} maxLength={36} errorText={uuidError(t, offer)} testID="nu-modify-offer" />
          <TextField label={t('nu.form.portions')} value={portions} onChangeText={setPortions} keyboardType="number-pad" maxLength={10} errorText={countError(t, portions)} testID="nu-modify-portions" />
          <RadioGroup<ActorSource> label={t('nu.form.source')} layout="chips" options={sourceOptions(t)} value={modifySource} onChange={setModifySource} testID="nu-modify-source" />
          <TextField label={t('nu.form.preferenceId')} value={preference} onChangeText={setPreference} optional maxLength={36} errorText={uuidError(t, preference)} testID="nu-modify-preference" />
        </View>
      ) : null}
      {can.assign ? (
        <View style={{ gap: 8 }} testID="nu-assign-form">
          <TextField label={t('nu.form.workerStaffId')} value={staff} onChangeText={setStaff} maxLength={36} errorText={uuidError(t, staff)} testID="nu-assign-staff" />
          <Checkbox label={t('nu.form.replaceActive')} description={t('nu.form.replaceActiveHint')} checked={replaceActive} onChange={setReplaceActive} testID="nu-assign-replace" />
        </View>
      ) : null}
      {offeredId ? <InlineMessage tone="info" message={t('nu.request.offeredInSession', { id: offeredId })} testID="nu-request-offered" /> : null}
      {can.respondForm ? (
        <TextField label={t('nu.form.assignmentId')} value={assignment} onChangeText={setAssignment} maxLength={36} errorText={uuidError(t, assignment)} helperText={t('nu.form.assignmentIdHint')} testID="nu-respond-assignment" />
      ) : null}
      {can.cancel ? <RadioGroup<ActorSource> label={t('nu.form.cancelSource')} layout="chips" options={sourceOptions(t)} value={cancelSource} onChange={setCancelSource} testID="nu-cancel-source" /> : null}
      {can.report ? (
        <View style={{ gap: 8 }} testID="nu-report-exception-form">
          <RadioGroup<ExceptionReason> label={t('nu.form.exceptionReason')} layout="chips" options={EXCEPTION_REASONS.map((x) => ({ value: x, label: t(`nu.exceptionReason.${x}` as TranslationKey) }))} value={reason} onChange={setReason} testID="nu-exception-reason" />
          <Checkbox label={t('nu.form.asPatient')} description={t('nu.form.asPatientHint')} checked={asPatient} onChange={setAsPatient} testID="nu-exception-as-patient" />
        </View>
      ) : null}
      {can.resolve ? (
        <View style={{ gap: 8 }} testID="nu-resolve-form">
          <RadioGroup<ExceptionOutcome> label={t('nu.form.exceptionOutcome')} layout="chips" options={EXCEPTION_OUTCOMES.map((x) => ({ value: x, label: t(`nu.exceptionOutcome.${x}` as TranslationKey) }))} value={outcome} onChange={setOutcome} testID="nu-resolve-outcome" />
          <TextField label={t('nu.form.resolutionReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID="nu-resolve-reference" />
        </View>
      ) : null}
      <Rules keys={rules} testID="nu-request-rules" />
      {choices.length === 0 ? <Caption testID="nu-request-no-commands">{t('ops.actions.none')}</Caption> : null}
      <NuRunner
        revision={String(r.version)}
        choices={choices}
        onChanged={onChanged}
        onConfirmed={(a, res) => {
          if (a.kind === 'assignTask') onOffered(res.id);
          if (a.kind === 'reportException') onReported(res.id);
          onChanged();
        }}
        testID="nu-request-actions"
      />
    </View>
  );
}

// ---------------------------------------------------------------- work: preparation, verification, issue, delivery, receipt

export function NuWorkScreen({ nav, requestId }: Props & { readonly requestId: string | undefined }) {
  const { t } = useI18n();
  // Preparations recorded in THIS session: never offered for this actor's own verification.
  const [own, setOwn] = useState<ReadonlySet<string>>(new Set());
  return (
    <NuFrame nav={nav} ids={[requestId]} screen="work" title={t('nu.work.title')} subtitle={t('nu.work.scope')} testID="screen-nu-work">
      {([rid]) => (
        <WithRequest requestId={rid} testID="nu-work">
          {(r, refresh, token) => (
            <View style={{ gap: 16 }}>
              <RequestHeader r={r} testID="nu-work-header" />
              {r.preparationApproved === true && !r.verificationCurrent ? <InlineMessage tone="warning" message={t('nu.work.staleEvidence')} testID="nu-work-stale-evidence" /> : null}
              <WorkCommands r={r} onChanged={refresh} onPrepared={(id) => setOwn((cur) => new Set([...cur, id]))} />
              <PreparationList r={r} own={own} token={token} onChanged={refresh} />
              <CustodyView r={r} token={token} />
              <Caption testID="nu-work-receipt-boundary">{t('nu.boundary.receiptOnly')}</Caption>
            </View>
          )}
        </WithRequest>
      )}
    </NuFrame>
  );
}

function WorkCommands({ r, onChanged, onPrepared }: { readonly r: NutritionRequest; readonly onChanged: () => void; readonly onPrepared: (id: string) => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [issueRoom, setIssueRoom] = useState('');
  const [deliveryRoom, setDeliveryRoom] = useState('');
  const [receipt, setReceipt] = useState<'accept' | 'discrepancy' | null>(null);
  const [reported, setReported] = useState('');
  const [receiptSource, setReceiptSource] = useState<ActorSource | null>(null);
  const base = { requestId: r.requestId, version: r.version };
  const issueRoomId = trimmedUuid(issueRoom);
  const deliveryRoomId = trimmedUuid(deliveryRoom);
  const reportedPortions = countOf(reported, 0);
  const can = { prepare: prepareOffered(p, r), issue: issueOffered(p, r), deliver: deliverOffered(p, r), receipt: receiptOffered(p, r) };
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  // The exact meal revision and portions of the request AS RETURNED (nothing substituted).
  if (can.prepare) choices.push({ action: { kind: 'prepareMeal', ...base, mealRevisionId: r.mealRevisionId, portions: r.portions }, labelKey: 'nu.cmd.prepareMeal', primary: true, confirm: confirmOf('prepareMeal'), testID: 'nu-cmd-prepare' });
  if (can.prepare) rules.push('nu.rule.prepareExactMeal');
  if (can.issue && issueRoomId && r.preparationId)
    choices.push({ action: { kind: 'issueMeal', ...base, preparationId: r.preparationId, portions: r.portions, roomId: issueRoomId }, labelKey: 'nu.cmd.issueMeal', primary: true, confirm: confirmOf('issueMeal'), testID: 'nu-cmd-issue' });
  if (can.issue) rules.push('nu.rule.issueCurrentRoom');
  if (can.deliver && deliveryRoomId && r.issueId)
    choices.push({ action: { kind: 'recordDelivery', ...base, issueId: r.issueId, roomId: deliveryRoomId }, labelKey: 'nu.cmd.recordDelivery', primary: true, confirm: confirmOf('recordDelivery'), testID: 'nu-cmd-deliver' });
  if (can.receipt && receipt && reportedPortions !== null && receiptSource && r.deliveryId)
    choices.push({
      action: { kind: 'confirmDelivery', ...base, deliveryId: r.deliveryId, accepted: receipt === 'accept', reportedPortions, source: receiptSource },
      labelKey: receipt === 'accept' ? 'nu.cmd.confirmDelivery' : 'nu.cmd.reportDiscrepancy',
      primary: receipt === 'accept',
      confirm: receipt === 'accept' ? confirmOf('confirmDelivery') : confirmOf('discrepancy'),
      testID: 'nu-cmd-receipt',
    });
  if (can.receipt) rules.push('nu.rule.receiptIsCustody');
  return (
    <View style={{ gap: 12 }} testID="nu-work-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('nu.work.commandsHint')} />
      {can.prepare ? <Caption testID="nu-prepare-exact">{t('nu.work.prepareExact', { meal: r.displayName, portions: String(r.portions) })}</Caption> : null}
      {can.issue ? <TextField label={t('nu.form.issueRoomId')} value={issueRoom} onChangeText={setIssueRoom} maxLength={36} errorText={uuidError(t, issueRoom)} testID="nu-issue-room" /> : null}
      {can.deliver ? <TextField label={t('nu.form.deliveryRoomId')} value={deliveryRoom} onChangeText={setDeliveryRoom} maxLength={36} errorText={uuidError(t, deliveryRoom)} testID="nu-delivery-room" /> : null}
      {can.receipt ? (
        <View style={{ gap: 8 }} testID="nu-receipt-form">
          <RadioGroup<'accept' | 'discrepancy'>
            label={t('nu.form.receipt')}
            layout="chips"
            options={[
              { value: 'accept', label: t('nu.receipt.accept') },
              { value: 'discrepancy', label: t('nu.receipt.reportDiscrepancy') },
            ]}
            value={receipt}
            onChange={setReceipt}
            testID="nu-receipt-decision"
          />
          <TextField label={t('nu.form.reportedPortions')} value={reported} onChangeText={setReported} keyboardType="number-pad" maxLength={10} errorText={countError(t, reported, 0)} helperText={t('nu.form.reportedPortionsHint')} testID="nu-receipt-portions" />
          <RadioGroup<ActorSource> label={t('nu.form.source')} layout="chips" options={sourceOptions(t)} value={receiptSource} onChange={setReceiptSource} testID="nu-receipt-source" />
        </View>
      ) : null}
      <Rules keys={rules} testID="nu-work-rules" />
      {choices.length === 0 ? <Caption testID="nu-work-no-commands">{t('ops.actions.none')}</Caption> : null}
      <NuRunner
        revision={String(r.version)}
        choices={choices}
        onChanged={onChanged}
        onConfirmed={(a, res) => {
          if (a.kind === 'prepareMeal') onPrepared(res.id);
          onChanged();
        }}
        testID="nu-work-actions"
      />
    </View>
  );
}

function PreparationList({ r, own, token, onChanged }: { readonly r: NutritionRequest; readonly own: ReadonlySet<string>; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useNutritionApi();
  return (
    <View style={{ gap: 8 }} testID="nu-preparations">
      <SectionHeader title={t('nu.preparation.title')} description={t('nu.preparation.hint')} />
      <EmPagedList<Preparation>
        fetchPage={api.preparationsPage(r.requestId)}
        getKey={(x) => x.preparationId}
        queryKey={`nu-preparations|${r.requestId}|${token}`}
        renderItem={(x) => <PreparationCard r={r} x={x} own={own} onChanged={onChanged} />}
        emptyTitle={t('nu.preparation.emptyTitle')}
        emptyBody={t('nu.preparation.emptyBody')}
        testID="nu-preparations-list"
      />
    </View>
  );
}

function PreparationCard({ r, x, own, onChanged }: { readonly r: NutritionRequest; readonly x: Preparation; readonly own: ReadonlySet<string>; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState<ExceptionReason | null>(null);
  const canVerify = verifyOffered(p, r, x, own);
  const base = { requestId: r.requestId, version: r.version, preparationId: x.preparationId };
  const choices: Choice[] = [];
  if (canVerify && decision === 'approve') choices.push({ action: { kind: 'verifyPreparation', ...base, approved: true }, labelKey: 'nu.cmd.verifyApprove', primary: true, confirm: confirmOf('verifyPreparation'), testID: `nu-cmd-verify-${x.preparationId}` });
  if (canVerify && decision === 'reject' && reason)
    choices.push({ action: { kind: 'verifyPreparation', ...base, approved: false, reason }, labelKey: 'nu.cmd.verifyReject', primary: false, confirm: confirmOf('reject'), testID: `nu-cmd-verify-${x.preparationId}` });
  const current = x.preparationId === r.preparationId;
  return (
    <View style={{ gap: 8 }} testID={`nu-preparation-${x.preparationId}`}>
      <InfoCard
        title={t('nu.preparation.cardTitle', { ref: nuRef(x.preparationId), revision: String(x.revision) })}
        status={x.approved === null ? { label: t('nu.preparation.pending'), tone: 'warning' } : x.approved ? { label: t('nu.preparation.approved'), tone: 'success' } : { label: t('nu.preparation.rejected'), tone: 'error' }}
        icon="verified"
        testID={`nu-preparation-card-${x.preparationId}`}
      >
        <DetailList
          items={[
            { label: t('nu.preparation.portions'), value: String(x.portions) },
            { label: t('nu.preparation.contextVersion'), value: String(x.contextVersion) },
            { label: t('nu.preparation.preparedBy'), value: t('nu.preparation.byAt', { staff: nuRef(x.preparedByStaffId), at: exact(x.preparedAt) }) },
            { label: t('nu.preparation.verifiedBy'), value: x.verifiedByStaffId && x.verifiedAt ? t('nu.preparation.byAt', { staff: nuRef(x.verifiedByStaffId), at: exact(x.verifiedAt) }) : t('nu.notYet') },
            { label: t('nu.preparation.rejectionReason'), value: x.rejectionReason ?? t('em.none') },
            { label: t('nu.preparation.current'), value: current ? t('nu.meal.yes') : t('nu.meal.no') },
          ]}
        />
      </InfoCard>
      {own.has(x.preparationId) && x.approved === null ? <Caption testID={`nu-preparation-own-${x.preparationId}`}>{t('nu.rule.independentVerification')}</Caption> : null}
      {canVerify ? (
        <View style={{ gap: 8 }} testID={`nu-verify-form-${x.preparationId}`}>
          <RadioGroup<'approve' | 'reject'>
            label={t('nu.form.verification')}
            layout="chips"
            options={[
              { value: 'approve', label: t('nu.verify.approve') },
              { value: 'reject', label: t('nu.verify.reject') },
            ]}
            value={decision}
            onChange={setDecision}
            testID={`nu-verify-decision-${x.preparationId}`}
          />
          {decision === 'reject' ? (
            <RadioGroup<ExceptionReason> label={t('nu.form.rejectionReason')} layout="chips" options={EXCEPTION_REASONS.map((y) => ({ value: y, label: t(`nu.exceptionReason.${y}` as TranslationKey) }))} value={reason} onChange={setReason} testID={`nu-verify-reason-${x.preparationId}`} />
          ) : null}
          <NuRunner revision={String(r.version)} choices={choices} onChanged={onChanged} testID={`nu-verify-actions-${x.preparationId}`} />
        </View>
      ) : null}
    </View>
  );
}

/** Issue, delivery and receipt as three separate facts (custody only; read once an issue exists). */
function CustodyView({ r, token }: { readonly r: NutritionRequest; readonly token: number }) {
  const { t } = useI18n();
  const api = useNutritionApi();
  const exact = useExactTimeText();
  const view = useApiResource<Custody>(r.issueId ? `nu-custody|${r.requestId}|${token}` : null, () => api.custody(r.requestId));
  if (!r.issueId) return <Caption testID="nu-custody-none">{t('nu.custody.none')}</Caption>;
  return (
    <ResourceStates view={view} testID="nu-custody" notFound={<NuNotFound testID="nu-custody-not-found" />}>
      {(c) => (
        <InfoCard title={t('nu.custody.title')} icon="check" testID="nu-custody-card">
          <DetailList
            items={[
              ...custodySteps(c).map((s) => ({ label: t(`nu.custody.step.${s.step}` as TranslationKey), value: s.done ? t('nu.custody.done') : t('nu.notYet') })),
              { label: t('nu.custody.issued'), value: t('nu.preparation.byAt', { staff: nuRef(c.issuedByStaffId), at: exact(c.issuedAt) }) },
              { label: t('nu.custody.delivered'), value: c.deliveredByStaffId && c.deliveredAt ? t('nu.preparation.byAt', { staff: nuRef(c.deliveredByStaffId), at: exact(c.deliveredAt) }) : t('nu.notYet') },
              { label: t('nu.custody.receipt'), value: decisionText(t, c.accepted, 'nu.receipt.accepted', 'nu.receipt.discrepancy') },
              { label: t('nu.custody.reportedPortions'), value: c.reportedPortions === null ? t('nu.notYet') : String(c.reportedPortions) },
              { label: t('nu.custody.receivedAt'), value: c.receivedAt ? exact(c.receivedAt) : t('nu.notYet') },
              { label: t('nu.custody.receiptSource'), value: c.receiptSource ? sourceText(t, c.receiptSource) : t('em.none') },
            ]}
          />
        </InfoCard>
      )}
    </ResourceStates>
  );
}

// ---------------------------------------------------------------- history

export function NuHistoryScreen({ nav, requestId }: Props & { readonly requestId: string | undefined }) {
  const { t } = useI18n();
  return (
    <NuFrame nav={nav} ids={[requestId]} screen="history" title={t('nu.history.title')} subtitle={t('nu.history.scope')} testID="screen-nu-history">
      {([rid]) => <HistoryList requestId={rid} />}
    </NuFrame>
  );
}

function HistoryList({ requestId }: { readonly requestId: string }) {
  const { t } = useI18n();
  const api = useNutritionApi();
  const exact = useExactTimeText();
  return (
    <EmPagedList<HistoryEntry>
      fetchPage={api.historyPage(requestId)}
      getKey={(h) => `${h.eventType}|${h.resourceId}|${h.recordedAt}`}
      queryKey={`nu-history|${requestId}`}
      // Event names are free strings (INT-79): shown exactly as returned.
      renderItem={(h) => <ListRow title={h.eventType} subtitle={t('nu.history.row', { ref: nuRef(h.resourceId), at: exact(h.recordedAt) })} icon="history" testID={`nu-history-${h.resourceId}-${h.eventType}`} />}
      emptyTitle={t('nu.history.emptyTitle')}
      emptyBody={t('nu.history.emptyBody')}
      testID="nu-history-list"
    />
  );
}
