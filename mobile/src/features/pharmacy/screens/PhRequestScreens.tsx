/**
 * One pharmacy request (P16.08-E): its items, history, one item (review,
 * correction, cancellation, dependency, assignment, server-FEFO reservation
 * and release), the item's preparations (prepare, independent verification,
 * issue) and one handover (issue, receipt, issued lines and returns).
 *
 *  - Every request command carries the REQUEST version exactly as last read;
 *    runners are keyed by it. Consequential acts confirm and re-read first.
 *  - Server FEFO: a reservation names a location only; the allocated lots
 *    are the server's allocation, listed as returned.
 *  - Independent verification: a preparation recorded in this session is
 *    never offered for this actor's verification; the server refuses the
 *    preparer (403) in every case.
 *  - Issue ≠ receipt ≠ administration: the handover shows the issue and the
 *    receipt as two separate facts; the receipt is custody evidence only;
 *    administration is not part of this contract.
 *  - Exact quantities: every quantity is shown and sent as exact text; the
 *    preparation quantity is the item's base quantity AS RETURNED.
 *  - No default for decision, reason, rule, staff, location or receiver.
 * See docs/p16-08/PHARMACY_LIFECYCLE.md.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Button } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canonicalQuantityInput } from '../../hospital-services/decimal';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { pharmacyScreens } from '../pharmacy-access';
import { usePharmacyApi, type PharmacyAction } from '../pharmacy-api';
import {
  DEPENDENCY_RULES,
  DISCREPANCIES,
  ITEM_REASONS,
  RETURN_CONDITIONS,
  REVIEW_DECISIONS,
  VERIFY_REASONS,
  type Allocation,
  type DependencyRule,
  type Discrepancy,
  type Handover,
  type HandoverLine,
  type HistoryEntry,
  type ItemReason,
  type Location,
  type Preparation,
  type RequestItem,
  type ReturnCondition,
  type ReviewDecision,
  type VerifyReason,
} from '../pharmacy-contracts';
import {
  allocationStatus,
  closeOffered,
  confirmOffered,
  custodyStatus,
  issueOffered,
  itemCommands,
  phRef,
  prepareOffered,
  quantityWithUnit,
  receiptStatus,
  reservationStatus,
  reservationsToPrepare,
  returnOffered,
  taskStatus,
  verifyOffered,
} from '../pharmacy-presentation';
import { confirmOf, PhNotFound, PhFrame, PhRunner, QuantityField, referenceError, referenceOf, RequestHeader, Rules, trimmedUuid, UnitChoice, unitLabel, useUnits, uuidError, WithRequest, type PharmacyNav, type RequestView } from './PhShared';

type Choice = CommandChoice<PharmacyAction>;
type Nav = { readonly nav: PharmacyNav };

const reasonLabel = (t: (k: TranslationKey, v?: Record<string, string>) => string, r: string | null): string =>
  r === null ? t('em.none') : (ITEM_REASONS as readonly string[]).includes(r) ? t(`ph.itemReason.${r}` as TranslationKey) : t('ph.status.unrecognised', { value: r });
const decisionLabel = (t: (k: TranslationKey, v?: Record<string, string>) => string, d: string | null): string =>
  d === null ? t('ph.item.notReviewed') : (REVIEW_DECISIONS as readonly string[]).includes(d) ? t(`ph.decision.${d}` as TranslationKey) : t('ph.status.unrecognised', { value: d });

// ---------------------------------------------------------------- request

export function PhRequestScreen({ nav, requestId }: Nav & { readonly requestId: string | undefined }) {
  const { t } = useI18n();
  return (
    <PhFrame nav={nav} ids={[requestId]} screen="request" title={t('ph.request.title')} subtitle={t('ph.request.scope')} testID="screen-ph-request">
      {([rid]) => (
        <WithRequest requestId={rid} testID="ph-request">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <RequestHeader r={v.request} testID="ph-request-header" />
              <ItemList nav={nav} v={v} />
              <RequestCommands v={v} onChanged={refresh} />
              <RequestLinks nav={nav} v={v} />
              <Caption testID="ph-request-boundary">{t('ph.boundary.administration')}</Caption>
            </View>
          )}
        </WithRequest>
      )}
    </PhFrame>
  );
}

function ItemRowView({ i, onPress }: { readonly i: RequestItem; readonly onPress?: () => void }) {
  const { t, locale } = useI18n();
  const units = useUnits();
  return (
    <ListRow
      title={t('ph.item.rowTitle', { n: String(i.itemPosition), name: i.displayName })}
      subtitle={t('ph.item.rowSubtitle', {
        ordered: quantityWithUnit(t, locale, i.orderedQuantity, unitLabel(units, i.orderedUnitId)),
        allocation: allocationStatus(t, i.allocationStatus).label,
        custody: custodyStatus(t, i.custodyStatus).label,
      })}
      status={taskStatus(t, i.taskStatus)}
      icon="check"
      onPress={onPress}
      testID={`ph-item-${i.itemId}`}
    />
  );
}

function ItemList({ nav, v }: Nav & { readonly v: RequestView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="ph-request-items">
      <SectionHeader title={t('ph.request.itemsTitle')} description={t('ph.request.itemsHint')} />
      {v.items.length === 0 ? <Caption testID="ph-request-no-items">{t('ph.request.noItems')}</Caption> : null}
      {v.items.map((i) => (
        <ItemRowView key={i.itemId} i={i} onPress={s.item ? () => nav.item(v.request.requestId, i.itemId) : undefined} />
      ))}
    </View>
  );
}

function RequestCommands({ v, onChanged }: { readonly v: RequestView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const r = v.request;
  const choices: Choice[] = closeOffered(p, r, v.items)
    ? [{ action: { kind: 'closeRequest', requestId: r.requestId, version: r.version }, labelKey: 'ph.cmd.closeRequest', primary: true, confirm: confirmOf('closeRequest'), testID: 'ph-cmd-close' }]
    : [];
  if (!canOp(p, 'closeRequestPharmacy')) return null;
  return (
    <View style={{ gap: 8 }} testID="ph-request-commands">
      <Rules keys={['ph.rule.closeWhenResolved']} testID="ph-request-rules" />
      {choices.length === 0 ? <Caption testID="ph-request-no-close">{t('ph.request.closeNotYet')}</Caption> : null}
      {choices.length > 0 ? <PhRunner runnerKey={String(r.version)} choices={choices} onChanged={onChanged} testID="ph-request-actions" /> : null}
    </View>
  );
}

function RequestLinks({ nav, v }: Nav & { readonly v: RequestView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  const r = v.request;
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="ph-request-links">
      {s.history ? <ListRow title={t('ph.history.title')} subtitle={t('ph.history.subtitle')} icon="clock" onPress={() => nav.history(r.requestId)} testID="ph-request-link-history" /> : null}
      {s.handover
        ? v.items
            .filter((i) => i.handoverId !== null)
            .map((i) => (
              <ListRow
                key={i.handoverId!}
                title={t('ph.handover.linkTitle', { n: String(i.itemPosition), name: i.displayName })}
                subtitle={custodyStatus(t, i.custodyStatus).label}
                icon="verified"
                onPress={() => nav.handover(r.requestId, i.handoverId!)}
                testID={`ph-request-link-handover-${i.handoverId}`}
              />
            ))
        : null}
    </View>
  );
}

export function PhHistoryScreen({ nav, requestId }: Nav & { readonly requestId: string | undefined }) {
  const { t } = useI18n();
  return (
    <PhFrame nav={nav} ids={[requestId]} screen="history" title={t('ph.history.title')} subtitle={t('ph.history.scope')} testID="screen-ph-history">
      {([rid]) => <HistoryBody requestId={rid} />}
    </PhFrame>
  );
}

function HistoryBody({ requestId }: { readonly requestId: string }) {
  const { t } = useI18n();
  const api = usePharmacyApi();
  const exact = useExactTimeText();
  return (
    <EmPagedList<HistoryEntry>
      fetchPage={api.historyPage(requestId)}
      getKey={(h) => `${h.eventType}|${h.resourceId}|${h.recordedAt}`}
      queryKey={`ph-history|${requestId}`}
      renderItem={(h) => <ListRow title={h.eventType} subtitle={t('ph.history.rowSubtitle', { resource: phRef(h.resourceId), at: exact(h.recordedAt) })} icon="clock" testID={`ph-history-${h.resourceId}-${h.recordedAt}`} />}
      emptyTitle={t('ph.history.emptyTitle')}
      emptyBody={t('ph.history.emptyBody')}
      testID="ph-history-list"
    />
  );
}

// ---------------------------------------------------------------- item

type ItemView = RequestView & { readonly item: RequestItem };

/** The request (version) and the item of the path; an item outside the request is "not found". */
function WithItem({ requestId, itemId, testID, children }: { readonly requestId: string; readonly itemId: string; readonly testID: string; readonly children: (v: ItemView, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  return (
    <WithRequest key={`${requestId}|${itemId}`} requestId={requestId} testID={testID}>
      {(v, refresh) => {
        const item = v.items.find((i) => i.itemId === itemId);
        return item ? children({ ...v, item }, refresh) : <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ph.item.notFound')} testID={`${testID}-item-not-found`} />;
      }}
    </WithRequest>
  );
}

function ItemHeader({ i, testID }: { readonly i: RequestItem; readonly testID: string }) {
  const { t, locale } = useI18n();
  const units = useUnits();
  return (
    <InfoCard title={t('ph.item.cardTitle', { n: String(i.itemPosition), name: i.displayName })} status={taskStatus(t, i.taskStatus)} icon="check" testID={testID}>
      <DetailList
        items={[
          { label: t('ph.item.task'), value: taskStatus(t, i.taskStatus).label },
          { label: t('ph.item.review'), value: decisionLabel(t, i.reviewDecision) },
          { label: t('ph.item.ordered'), value: quantityWithUnit(t, locale, i.orderedQuantity, unitLabel(units, i.orderedUnitId)) },
          { label: t('ph.item.base'), value: quantityWithUnit(t, locale, i.baseQuantity, unitLabel(units, i.baseUnitId)) },
          { label: t('ph.item.reserved'), value: quantityWithUnit(t, locale, i.reservedQuantity, unitLabel(units, i.baseUnitId)) },
          { label: t('ph.item.allocation'), value: allocationStatus(t, i.allocationStatus).label },
          { label: t('ph.item.verified'), value: i.verified === null ? t('ph.item.notVerified') : i.verified ? t('ph.item.verifiedYes') : t('ph.item.verifiedNo') },
          { label: t('ph.item.custody'), value: custodyStatus(t, i.custodyStatus).label },
          { label: t('ph.item.replaces'), value: i.replacesId ? phRef(i.replacesId) : t('em.none') },
          { label: t('ph.item.disposition'), value: reasonLabel(t, i.dispositionReason) },
        ]}
      />
    </InfoCard>
  );
}

export function PhItemScreen({ nav, requestId, itemId }: Nav & { readonly requestId: string | undefined; readonly itemId: string | undefined }) {
  const { t } = useI18n();
  // The assignment offered in THIS session (the contract returns no assignment identifier on the item).
  const [offered, setOffered] = useState<string | null>(null);
  return (
    <PhFrame nav={nav} ids={[requestId, itemId]} screen="item" title={t('ph.item.title')} subtitle={t('ph.item.scope')} testID="screen-ph-item">
      {([rid, iid]) => (
        <WithItem requestId={rid} itemId={iid} testID="ph-item">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <ItemHeader i={v.item} testID="ph-item-header" />
              <ItemCommands v={v} onChanged={refresh} offered={offered} onOffered={setOffered} />
              <AllocationList v={v} />
              <ItemLinks nav={nav} v={v} />
            </View>
          )}
        </WithItem>
      )}
    </PhFrame>
  );
}

function ItemLinks({ nav, v }: Nav & { readonly v: ItemView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  const { request: r, item: i } = v;
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="ph-item-links">
      {s.preparation ? <ListRow title={t('ph.preparation.title')} subtitle={t('ph.preparation.subtitle')} icon="verified" onPress={() => nav.preparation(r.requestId, i.itemId)} testID="ph-item-link-preparation" /> : null}
      {s.handover && i.handoverId ? <ListRow title={t('ph.handover.title')} subtitle={custodyStatus(t, i.custodyStatus).label} icon="check" onPress={() => nav.handover(r.requestId, i.handoverId!)} testID="ph-item-link-handover" /> : null}
    </View>
  );
}

function ItemCommands({ v, onChanged, offered: offeredId, onOffered }: { readonly v: ItemView; readonly onChanged: () => void; readonly offered: string | null; readonly onOffered: (id: string) => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const { request: r, item: i } = v;
  const offered = itemCommands(p, r, i);
  const [decision, setDecision] = useState<ReviewDecision | null>(null);
  const [reviewReason, setReviewReason] = useState<ItemReason | null>(null);
  const [cancelReason, setCancelReason] = useState<ItemReason | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [predecessor, setPredecessor] = useState<string | null>(null);
  const [rule, setRule] = useState<DependencyRule | null>(null);
  const [staff, setStaff] = useState('');
  const [replaceActive, setReplaceActive] = useState(false);
  const [assignment, setAssignment] = useState('');
  const [location, setLocation] = useState<string | null>(null);
  const [allowPartial, setAllowPartial] = useState(false);
  const base = { requestId: r.requestId, version: r.version, itemId: i.itemId };
  const q = canonicalQuantityInput(quantity);
  const staffId = trimmedUuid(staff);
  const assignmentId = trimmedUuid(assignment);
  const others = v.items.filter((x) => x.itemId !== i.itemId);
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (offered.includes('review') && decision === 'APPROVED') choices.push({ action: { kind: 'reviewItem', ...base, decision: 'APPROVED' }, labelKey: 'ph.cmd.reviewItem', primary: true, confirm: confirmOf('reviewItem'), testID: 'ph-cmd-review' });
  if (offered.includes('review') && decision && decision !== 'APPROVED' && reviewReason)
    choices.push({ action: { kind: 'reviewItem', ...base, decision, reason: reviewReason }, labelKey: 'ph.cmd.reviewItem', primary: true, confirm: confirmOf('reviewItem'), testID: 'ph-cmd-review' });
  if (offered.includes('respond') && assignmentId) {
    choices.push({ action: { kind: 'respondAssignment', ...base, assignmentId, accept: true }, labelKey: 'ph.cmd.acceptAssignment', primary: true, confirm: null, testID: 'ph-cmd-respond-accept' });
    choices.push({ action: { kind: 'respondAssignment', ...base, assignmentId, accept: false }, labelKey: 'ph.cmd.declineAssignment', primary: false, confirm: confirmOf('decline'), testID: 'ph-cmd-respond-decline' });
  }
  if (offered.includes('respond')) rules.push('ph.rule.respondOwnOffer');
  if (offered.includes('assign') && staffId) choices.push({ action: { kind: 'assignItem', ...base, staffId, replaceActive }, labelKey: 'ph.cmd.assignItem', primary: false, confirm: null, testID: 'ph-cmd-assign' });
  if (offered.includes('assign')) rules.push('ph.rule.assignPharmacist');
  if (offered.includes('reserve') && location) choices.push({ action: { kind: 'reserveStock', ...base, locationId: location, allowPartial }, labelKey: 'ph.cmd.reserveStock', primary: true, confirm: null, testID: 'ph-cmd-reserve' });
  if (offered.includes('reserve')) rules.push('ph.rule.serverFefo', 'ph.rule.partialExplicit');
  if (offered.includes('release')) choices.push({ action: { kind: 'releaseStock', ...base }, labelKey: 'ph.cmd.releaseStock', primary: false, confirm: confirmOf('releaseStock'), testID: 'ph-cmd-release' });
  if (offered.includes('correct') && unit && q !== null) choices.push({ action: { kind: 'correctItem', ...base, unitId: unit, quantity: q }, labelKey: 'ph.cmd.correctItem', primary: false, confirm: confirmOf('correctItem'), testID: 'ph-cmd-correct' });
  if (offered.includes('correct')) rules.push('ph.rule.correctionCreatesItem');
  if (offered.includes('dependency') && predecessor && rule) choices.push({ action: { kind: 'addDependency', ...base, predecessorId: predecessor, rule }, labelKey: 'ph.cmd.addDependency', primary: false, confirm: null, testID: 'ph-cmd-dependency' });
  if (offered.includes('cancel') && cancelReason) choices.push({ action: { kind: 'cancelItem', ...base, reason: cancelReason }, labelKey: 'ph.cmd.cancelItem', primary: false, confirm: confirmOf('cancelItem'), testID: 'ph-cmd-cancel' });
  if (i.allocationStatus === 'ATTENTION_REQUIRED') rules.push('ph.rule.attentionRequired');
  const reasonOptions = ITEM_REASONS.map((x) => ({ value: x, label: t(`ph.itemReason.${x}` as TranslationKey) }));
  return (
    <View style={{ gap: 12 }} testID="ph-item-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('ph.item.commandsHint')} />
      {offered.includes('review') ? (
        <View style={{ gap: 8 }} testID="ph-review-form">
          <RadioGroup<ReviewDecision> label={t('ph.form.decision')} layout="chips" options={REVIEW_DECISIONS.map((x) => ({ value: x, label: t(`ph.decision.${x}` as TranslationKey) }))} value={decision} onChange={setDecision} testID="ph-review-decision" />
          {decision && decision !== 'APPROVED' ? <RadioGroup<ItemReason> label={t('ph.form.reason')} layout="chips" options={reasonOptions} value={reviewReason} onChange={setReviewReason} testID="ph-review-reason" /> : null}
        </View>
      ) : null}
      {offered.includes('respond') ? (
        <View style={{ gap: 8 }} testID="ph-respond-form">
          <TextField label={t('ph.form.assignmentId')} value={assignment} onChangeText={setAssignment} maxLength={36} errorText={uuidError(t, assignment)} helperText={t('ph.form.assignmentIdHint')} testID="ph-respond-assignment" />
        </View>
      ) : null}
      {offeredId ? <InlineMessage tone="info" message={t('ph.item.offeredInSession', { id: offeredId })} testID="ph-item-offered" /> : null}
      {offered.includes('assign') ? (
        <View style={{ gap: 8 }} testID="ph-assign-form">
          <TextField label={t('ph.form.pharmacistStaffId')} value={staff} onChangeText={setStaff} maxLength={36} errorText={uuidError(t, staff)} testID="ph-assign-staff" />
          <Checkbox label={t('ph.form.replaceActive')} description={t('ph.form.replaceActiveHint')} checked={replaceActive} onChange={setReplaceActive} testID="ph-assign-replace" />
        </View>
      ) : null}
      {offered.includes('reserve') ? <ReserveForm departmentId={r.departmentId} location={location} onLocation={setLocation} allowPartial={allowPartial} onAllowPartial={setAllowPartial} /> : null}
      {offered.includes('correct') ? (
        <View style={{ gap: 8 }} testID="ph-correct-form">
          <UnitChoice value={unit} onChange={setUnit} testID="ph-correct-unit" />
          <QuantityField label={t('ph.form.correctedQuantity')} value={quantity} onChange={setQuantity} testID="ph-correct-quantity" />
        </View>
      ) : null}
      {offered.includes('dependency') && others.length > 0 ? (
        <View style={{ gap: 8 }} testID="ph-dependency-form">
          <RadioGroup<string>
            label={t('ph.form.predecessor')}
            layout="chips"
            options={others.map((x) => ({ value: x.itemId, label: t('ph.item.rowTitle', { n: String(x.itemPosition), name: x.displayName }) }))}
            value={predecessor}
            onChange={setPredecessor}
            testID="ph-dependency-predecessor"
          />
          <RadioGroup<DependencyRule> label={t('ph.form.dependencyRule')} layout="chips" options={DEPENDENCY_RULES.map((x) => ({ value: x, label: t(`ph.dependency.${x}` as TranslationKey) }))} value={rule} onChange={setRule} testID="ph-dependency-rule" />
        </View>
      ) : null}
      {offered.includes('cancel') ? <RadioGroup<ItemReason> label={t('ph.form.cancelReason')} layout="chips" options={reasonOptions} value={cancelReason} onChange={setCancelReason} testID="ph-cancel-reason" /> : null}
      <Rules keys={rules} testID="ph-item-rules" />
      {choices.length === 0 ? <Caption testID="ph-item-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? (
        <PhRunner
          runnerKey={`${r.version}|${decision ?? ''}|${reviewReason ?? ''}|${cancelReason ?? ''}|${unit ?? ''}|${quantity}|${predecessor ?? ''}|${rule ?? ''}|${staff}|${replaceActive}|${assignment}|${location ?? ''}|${allowPartial}`}
          choices={choices}
          onChanged={onChanged}
          onConfirmed={(a, res) => {
            if (a.kind === 'assignItem') onOffered(res.id);
            onChanged();
          }}
          testID="ph-item-actions"
        />
      ) : null}
    </View>
  );
}

/** The location of a reservation: ordinary, active locations of the request's pharmacy department as returned (never a quarantine location). */
function ReserveForm({
  departmentId,
  location,
  onLocation,
  allowPartial,
  onAllowPartial,
}: {
  readonly departmentId: string;
  readonly location: string | null;
  readonly onLocation: (v: string | null) => void;
  readonly allowPartial: boolean;
  readonly onAllowPartial: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const readable = canOp(p, 'readPharmacyLocations');
  const view = useApiResource<readonly Location[]>(readable ? `ph-reserve-locations|${departmentId}` : null, () => api.locations(departmentId));
  const [typed, setTyped] = useState('');
  return (
    <View style={{ gap: 8 }} testID="ph-reserve-form">
      {readable ? (
        <ResourceStates view={view} testID="ph-reserve-locations" notFound={<PhNotFound testID="ph-reserve-locations-not-found" />}>
          {(list) => (
            <RadioGroup<string>
              label={t('ph.form.reserveLocation')}
              layout="chips"
              options={list.filter((l) => l.kind === 'ORDINARY' && l.active).map((l) => ({ value: l.locationId, label: t('ph.locations.rowTitle', { code: l.code, label: l.label }) }))}
              value={location}
              onChange={onLocation}
              testID="ph-reserve-location"
            />
          )}
        </ResourceStates>
      ) : (
        <TextField
          label={t('ph.form.reserveLocationId')}
          value={typed}
          onChangeText={(x) => {
            setTyped(x);
            onLocation(trimmedUuid(x));
          }}
          maxLength={36}
          errorText={uuidError(t, typed)}
          testID="ph-reserve-location-typed"
        />
      )}
      <Checkbox label={t('ph.form.allowPartial')} description={t('ph.form.allowPartialHint')} checked={allowPartial} onChange={onAllowPartial} testID="ph-reserve-partial" />
    </View>
  );
}

/** The server's allocation (lots, quantities, status), in the server's order. */
function AllocationList({ v }: { readonly v: ItemView }) {
  const { t, locale } = useI18n();
  const api = usePharmacyApi();
  const units = useUnits();
  return (
    <View style={{ gap: 8 }} testID="ph-allocations">
      <SectionHeader title={t('ph.allocations.title')} description={t('ph.allocations.scope')} />
      <EmPagedList<Allocation>
        fetchPage={api.allocationsPage(v.item.itemId)}
        getKey={(a) => a.reservationId}
        queryKey={`ph-allocations|${v.item.itemId}|${v.request.version}`}
        renderItem={(a) => (
          <ListRow
            title={t('ph.allocations.rowTitle', { lot: a.lotCode, quantity: quantityWithUnit(t, locale, a.quantity, unitLabel(units, a.baseUnitId)) })}
            subtitle={t('ph.allocations.rowSubtitle', { location: phRef(a.locationId), end: a.endReason ?? t('em.none') })}
            status={reservationStatus(t, a.status)}
            icon="check"
            testID={`ph-allocation-${a.reservationId}`}
          />
        )}
        emptyTitle={t('ph.allocations.emptyTitle')}
        emptyBody={t('ph.allocations.emptyBody')}
        testID="ph-allocations-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- preparation

export function PhPreparationScreen({ nav, requestId, itemId }: Nav & { readonly requestId: string | undefined; readonly itemId: string | undefined }) {
  const { t } = useI18n();
  // Preparations recorded in THIS session: never offered for this actor's own verification.
  const [own, setOwn] = useState<ReadonlySet<string>>(new Set());
  return (
    <PhFrame nav={nav} ids={[requestId, itemId]} screen="preparation" title={t('ph.preparation.title')} subtitle={t('ph.preparation.scope')} testID="screen-ph-preparation">
      {([rid, iid]) => (
        <WithItem requestId={rid} itemId={iid} testID="ph-preparation">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <ItemHeader i={v.item} testID="ph-preparation-item" />
              <PrepareForm v={v} onChanged={refresh} onPrepared={(id) => setOwn((cur) => new Set([...cur, id]))} />
              <PreparationList nav={nav} v={v} own={own} onChanged={refresh} />
            </View>
          )}
        </WithItem>
      )}
    </PhFrame>
  );
}

function PrepareForm({ v, onChanged, onPrepared }: { readonly v: ItemView; readonly onChanged: () => void; readonly onPrepared: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const units = useUnits();
  const { request: r, item: i } = v;
  const offered = prepareOffered(p, r, i);
  const view = useApiResource(offered ? `ph-prepare-allocations|${i.itemId}|${r.version}` : null, () => api.allAllocations(i.itemId));
  const [full, setFull] = useState(false);
  if (!offered) return null;
  return (
    <View style={{ gap: 8 }} testID="ph-prepare-form">
      <SectionHeader title={t('ph.preparation.prepareTitle')} description={t('ph.preparation.prepareHint')} />
      <ResourceStates view={view} testID="ph-prepare-allocations" notFound={<PhNotFound testID="ph-prepare-allocations-not-found" />}>
        {(scan) => {
          if (scan.truncated) return <NotificationBanner tone="warning" title={t('ph.scan.limitTitle')} message={t('ph.scan.limitAllocations')} testID="ph-prepare-scan-limit" />;
          const ids = reservationsToPrepare(scan.allocations);
          if (ids === null) return <InlineMessage tone="warning" message={t('ph.preparation.reviewNeeded')} testID="ph-prepare-review-needed" />;
          const choices: Choice[] = full
            ? [{ action: { kind: 'prepareItem', requestId: r.requestId, version: r.version, itemId: i.itemId, reservationIds: ids, quantity: i.baseQuantity }, labelKey: 'ph.cmd.prepareItem', primary: true, confirm: confirmOf('prepareItem'), testID: 'ph-cmd-prepare' }]
            : [];
          return (
            <View style={{ gap: 8 }}>
              <Caption testID="ph-prepare-reservations">{t('ph.preparation.reservations', { list: ids.map(phRef).join(', ') })}</Caption>
              <Checkbox
                label={t('ph.preparation.fullQuantity', { quantity: quantityWithUnit(t, locale, i.baseQuantity, unitLabel(units, i.baseUnitId)) })}
                checked={full}
                onChange={setFull}
                testID="ph-prepare-full"
              />
              <Rules keys={['ph.rule.exactReservations', 'ph.rule.independentVerification']} testID="ph-prepare-rules" />
              {choices.length > 0 ? (
                <PhRunner
                  runnerKey={`${r.version}|${full}`}
                  choices={choices}
                  onChanged={onChanged}
                  onConfirmed={(_a, res) => {
                    onPrepared(res.id);
                    onChanged();
                  }}
                  testID="ph-prepare-actions"
                />
              ) : null}
            </View>
          );
        }}
      </ResourceStates>
    </View>
  );
}

function PreparationList({ nav, v, own, onChanged }: Nav & { readonly v: ItemView; readonly own: ReadonlySet<string>; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = usePharmacyApi();
  return (
    <View style={{ gap: 8 }} testID="ph-preparations">
      <SectionHeader title={t('ph.preparation.listTitle')} />
      <EmPagedList<Preparation>
        fetchPage={api.preparationsPage(v.item.itemId)}
        getKey={(x) => x.preparationId}
        queryKey={`ph-preparations|${v.item.itemId}|${v.request.version}`}
        renderItem={(x) => <PreparationCard nav={nav} x={x} v={v} own={own} onChanged={onChanged} />}
        emptyTitle={t('ph.preparation.emptyTitle')}
        emptyBody={t('ph.preparation.emptyBody')}
        testID="ph-preparations-list"
      />
    </View>
  );
}

const preparationState = (t: (k: TranslationKey) => string, x: Preparation) =>
  x.approved === null ? { label: t('ph.preparation.pending'), tone: 'warning' as const } : x.approved ? { label: t('ph.preparation.approved'), tone: 'success' as const } : { label: t('ph.preparation.rejected'), tone: 'error' as const };

function PreparationCard({ nav, x, v, own, onChanged }: Nav & { readonly x: Preparation; readonly v: ItemView; readonly own: ReadonlySet<string>; readonly onChanged: () => void }) {
  const { t, locale } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const units = useUnits();
  const { request: r, item: i } = v;
  const [reason, setReason] = useState<VerifyReason | null>(null);
  const [receiver, setReceiver] = useState('');
  const receiverId = trimmedUuid(receiver);
  const base = { requestId: r.requestId, version: r.version, preparationId: x.preparationId };
  const canVerify = verifyOffered(p, r, x, own);
  const canIssue = issueOffered(p, r, i, x);
  const choices: Choice[] = [];
  if (canVerify) choices.push({ action: { kind: 'verifyPreparation', ...base, approve: true }, labelKey: 'ph.cmd.approvePreparation', primary: true, confirm: confirmOf('approve'), testID: `ph-cmd-approve-${x.preparationId}` });
  if (canVerify && reason) choices.push({ action: { kind: 'verifyPreparation', ...base, approve: false, reason }, labelKey: 'ph.cmd.rejectPreparation', primary: false, confirm: confirmOf('reject'), testID: `ph-cmd-reject-${x.preparationId}` });
  if (canIssue && receiverId) choices.push({ action: { kind: 'issueItem', ...base, receiverStaffId: receiverId }, labelKey: 'ph.cmd.issueItem', primary: true, confirm: confirmOf('issueItem'), testID: `ph-cmd-issue-${x.preparationId}` });
  return (
    <View style={{ gap: 6 }} testID={`ph-preparation-${x.preparationId}`}>
      <InfoCard title={t('ph.preparation.cardTitle', { revision: String(x.revision) })} status={preparationState(t, x)} icon="verified">
        <DetailList
          items={[
            { label: t('ph.preparation.quantity'), value: quantityWithUnit(t, locale, x.quantity, unitLabel(units, i.baseUnitId)) },
            { label: t('ph.preparation.preparedBy'), value: phRef(x.preparedByStaffId) },
            { label: t('ph.preparation.preparedAt'), value: exact(x.preparedAt) },
            { label: t('ph.preparation.verifiedBy'), value: x.verifiedByStaffId ? phRef(x.verifiedByStaffId) : t('em.none') },
            { label: t('ph.preparation.verifiedAt'), value: x.verifiedAt ? exact(x.verifiedAt) : t('em.none') },
            { label: t('ph.preparation.rejection'), value: x.rejectionReason ? ((VERIFY_REASONS as readonly string[]).includes(x.rejectionReason) ? t(`ph.verifyReason.${x.rejectionReason}` as TranslationKey) : x.rejectionReason) : t('em.none') },
          ]}
        />
      </InfoCard>
      {own.has(x.preparationId) && x.approved === null ? <Caption testID={`ph-preparation-own-${x.preparationId}`}>{t('ph.rule.independentVerification')}</Caption> : null}
      {canVerify ? (
        <RadioGroup<VerifyReason>
          label={t('ph.form.rejectionReason')}
          layout="chips"
          options={VERIFY_REASONS.map((k) => ({ value: k, label: t(`ph.verifyReason.${k}` as TranslationKey) }))}
          value={reason}
          onChange={setReason}
          testID={`ph-verify-reason-${x.preparationId}`}
        />
      ) : null}
      {canIssue ? (
        <View style={{ gap: 6 }}>
          <TextField label={t('ph.form.receiverStaffId')} value={receiver} onChangeText={setReceiver} maxLength={36} errorText={uuidError(t, receiver)} helperText={t('ph.form.receiverHint')} testID={`ph-issue-receiver-${x.preparationId}`} />
          <Rules keys={['ph.rule.issueNotReceipt']} testID={`ph-issue-rules-${x.preparationId}`} />
        </View>
      ) : null}
      {choices.length > 0 ? (
        <PhRunner
          runnerKey={`${r.version}|${x.preparationId}|${reason ?? ''}|${receiver}`}
          choices={choices}
          onChanged={onChanged}
          onConfirmed={(a, res) => (a.kind === 'issueItem' ? nav.handover(r.requestId, res.id) : onChanged())}
          testID={`ph-preparation-actions-${x.preparationId}`}
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- handover

export function PhHandoverScreen({ nav, requestId, handoverId }: Nav & { readonly requestId: string | undefined; readonly handoverId: string | undefined }) {
  const { t } = useI18n();
  return (
    <PhFrame nav={nav} ids={[requestId, handoverId]} screen="handover" title={t('ph.handover.title')} subtitle={t('ph.handover.scope')} testID="screen-ph-handover">
      {([rid, hid]) => (
        <WithRequest key={`${rid}|${hid}`} requestId={rid} testID="ph-handover-request">
          {(v, refresh) => <HandoverBody v={v} handoverId={hid} onChanged={refresh} />}
        </WithRequest>
      )}
    </PhFrame>
  );
}

function HandoverBody({ v, handoverId, onChanged }: { readonly v: RequestView; readonly handoverId: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = usePharmacyApi();
  const item = v.items.find((i) => i.handoverId === handoverId) ?? null;
  const view = useApiResource<Handover>(`ph-handover|${handoverId}|${v.request.version}`, () => api.handover(handoverId));
  if (!item) return <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ph.handover.notFound')} testID="ph-handover-not-in-request" />;
  return (
    <ResourceStates view={view} testID="ph-handover" notFound={<PhNotFound testID="ph-handover-not-found" />}>
      {(h) => (
        <View style={{ gap: 16 }}>
          <IssueCard h={h} item={item} />
          <ReceiptCard h={h} item={item} />
          <Caption testID="ph-handover-boundary">{t('ph.boundary.administration')}</Caption>
          <ConfirmForm v={v} h={h} onChanged={onChanged} />
          <LineList v={v} h={h} onChanged={onChanged} />
        </View>
      )}
    </ResourceStates>
  );
}

/** The issue: the pharmacy side of the custody transfer (the debit of the ledger), shown alone. */
function IssueCard({ h, item }: { readonly h: Handover; readonly item: RequestItem }) {
  const { t, locale } = useI18n();
  const exact = useExactTimeText();
  const units = useUnits();
  return (
    <InfoCard title={t('ph.handover.issueTitle')} status={{ label: t('ph.handover.issued'), tone: 'info' }} icon="check" testID="ph-handover-issue">
      <DetailList
        items={[
          { label: t('ph.handover.issuedQuantity'), value: quantityWithUnit(t, locale, h.issuedQuantity, unitLabel(units, item.baseUnitId)) },
          { label: t('ph.handover.issuedBy'), value: phRef(h.issuedByStaffId) },
          { label: t('ph.handover.receiver'), value: phRef(h.receiverStaffId) },
          { label: t('ph.handover.issuedAt'), value: exact(h.issuedAt) },
          { label: t('ph.handover.preparation'), value: phRef(h.preparationId) },
        ]}
      />
    </InfoCard>
  );
}

/** The receipt: the receiver side, a separate fact (custody evidence only; never administration). */
function ReceiptCard({ h, item }: { readonly h: Handover; readonly item: RequestItem }) {
  const { t, locale } = useI18n();
  const exact = useExactTimeText();
  const units = useUnits();
  const state = h.accepted === null ? { label: t('ph.handover.awaitingReceipt'), tone: 'warning' as const } : h.accepted ? { label: t('ph.handover.accepted'), tone: 'success' as const } : { label: t('ph.handover.discrepancy'), tone: 'error' as const };
  return (
    <InfoCard title={t('ph.handover.receiptTitle')} status={state} icon="verified" testID="ph-handover-receipt">
      <DetailList
        items={[
          { label: t('ph.handover.receiptState'), value: state.label },
          { label: t('ph.handover.receivedQuantity'), value: h.receivedQuantity === null ? t('ph.handover.notReceived') : quantityWithUnit(t, locale, h.receivedQuantity, unitLabel(units, item.baseUnitId)) },
          { label: t('ph.handover.receivedBy'), value: h.receivedByStaffId ? phRef(h.receivedByStaffId) : t('ph.handover.notReceived') },
          { label: t('ph.handover.receivedAt'), value: h.receivedAt ? exact(h.receivedAt) : t('ph.handover.notReceived') },
        ]}
      />
    </InfoCard>
  );
}

function ConfirmForm({ v, h, onChanged }: { readonly v: RequestView; readonly h: Handover; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [mode, setMode] = useState<'accept' | 'discrepancy' | null>(null);
  const [discrepancy, setDiscrepancy] = useState<Discrepancy | null>(null);
  const [quantity, setQuantity] = useState('');
  if (!confirmOffered(p, v.request, h)) return null;
  const r = v.request;
  const base = { requestId: r.requestId, version: r.version, handoverId: h.handoverId };
  const q = canonicalQuantityInput(quantity);
  const choices: Choice[] = [];
  // Acceptance states the issued quantity exactly as returned (nothing is computed).
  if (mode === 'accept') choices.push({ action: { kind: 'confirmHandover', ...base, accepted: true, quantity: h.issuedQuantity }, labelKey: 'ph.cmd.acceptHandover', primary: true, confirm: confirmOf('accept'), testID: 'ph-cmd-accept-handover' });
  if (mode === 'discrepancy' && discrepancy && q !== null)
    choices.push({ action: { kind: 'confirmHandover', ...base, accepted: false, quantity: q, discrepancy }, labelKey: 'ph.cmd.reportDiscrepancy', primary: true, confirm: confirmOf('discrepancy'), testID: 'ph-cmd-discrepancy' });
  return (
    <View style={{ gap: 8 }} testID="ph-confirm-form">
      <SectionHeader title={t('ph.handover.confirmTitle')} description={t('ph.handover.confirmHint')} />
      <RadioGroup<'accept' | 'discrepancy'>
        label={t('ph.form.receiptOutcome')}
        layout="chips"
        options={[
          { value: 'accept', label: t('ph.handover.outcomeAccept') },
          { value: 'discrepancy', label: t('ph.handover.outcomeDiscrepancy') },
        ]}
        value={mode}
        onChange={setMode}
        testID="ph-confirm-mode"
      />
      {mode === 'discrepancy' ? (
        <View style={{ gap: 6 }}>
          <RadioGroup<Discrepancy> label={t('ph.form.discrepancy')} layout="chips" options={DISCREPANCIES.map((x) => ({ value: x, label: t(`ph.discrepancy.${x}` as TranslationKey) }))} value={discrepancy} onChange={setDiscrepancy} testID="ph-confirm-discrepancy" />
          <QuantityField label={t('ph.form.receivedQuantity')} value={quantity} onChange={setQuantity} testID="ph-confirm-quantity" />
        </View>
      ) : null}
      <Rules keys={['ph.rule.namedReceiver', 'ph.boundary.administration']} testID="ph-confirm-rules" />
      {choices.length > 0 ? <PhRunner runnerKey={`${r.version}|${mode ?? ''}|${discrepancy ?? ''}|${quantity}`} choices={choices} onChanged={onChanged} testID="ph-confirm-actions" /> : null}
    </View>
  );
}

function LineList({ v, h, onChanged }: { readonly v: RequestView; readonly h: Handover; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = usePharmacyApi();
  return (
    <View style={{ gap: 8 }} testID="ph-lines">
      <SectionHeader title={t('ph.lines.title')} description={t('ph.lines.scope')} />
      <EmPagedList<HandoverLine>
        fetchPage={api.handoverLinesPage(h.handoverId)}
        getKey={(l) => l.lineId}
        queryKey={`ph-lines|${h.handoverId}|${v.request.version}`}
        renderItem={(l) => <LineCard v={v} line={l} onChanged={onChanged} />}
        emptyTitle={t('ph.lines.emptyTitle')}
        emptyBody={t('ph.lines.emptyBody')}
        testID="ph-lines-list"
      />
    </View>
  );
}

function LineCard({ v, line, onChanged }: { readonly v: RequestView; readonly line: HandoverLine; readonly onChanged: () => void }) {
  const { t, locale } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const units = useUnits();
  const unit = unitLabel(units, line.baseUnitId);
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }} testID={`ph-line-${line.lineId}`}>
      <ListRow
        title={t('ph.lines.rowTitle', { lot: line.lotCode, issued: quantityWithUnit(t, locale, line.issuedQuantity, unit) })}
        subtitle={t('ph.lines.rowSubtitle', {
          returned: quantityWithUnit(t, locale, line.returnedQuantity, unit),
          at: exact(line.issuedAt),
          discrepancy: line.discrepancy ? ((DISCREPANCIES as readonly string[]).includes(line.discrepancy) ? t(`ph.discrepancy.${line.discrepancy}` as TranslationKey) : line.discrepancy) : t('em.none'),
        })}
        status={receiptStatus(t, line.receiptStatus)}
        icon="check"
        testID={`ph-line-row-${line.lineId}`}
      />
      {returnOffered(p, line) ? (
        open ? (
          <ReturnForm v={v} line={line} onChanged={onChanged} />
        ) : (
          <Button label={t('ph.lines.recordReturn')} variant="secondary" onPress={() => setOpen(true)} testID={`ph-line-return-open-${line.lineId}`} />
        )
      ) : null}
    </View>
  );
}

function ReturnForm({ v, line, onChanged }: { readonly v: RequestView; readonly line: HandoverLine; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const readable = canOp(p, 'readPharmacyLocations');
  const view = useApiResource<readonly Location[]>(readable ? `ph-return-locations|${v.request.departmentId}` : null, () => api.locations(v.request.departmentId));
  const [location, setLocation] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [condition, setCondition] = useState<ReturnCondition | null>(null);
  const [reference, setReference] = useState('');
  const q = canonicalQuantityInput(quantity);
  const ref = referenceOf(reference);
  const choices: Choice[] =
    location && unit && q !== null && condition && ref
      ? [
          {
            action: { kind: 'recordReturn', requestId: v.request.requestId, lineId: line.lineId, productId: line.productId, batchId: line.batchId, quarantineLocationId: location, unitId: unit, quantity: q, condition, reference: ref },
            labelKey: 'ph.cmd.recordReturn',
            primary: true,
            confirm: confirmOf('recordReturn'),
            testID: `ph-cmd-return-${line.lineId}`,
          },
        ]
      : [];
  return (
    <View style={{ gap: 8 }} testID={`ph-return-form-${line.lineId}`}>
      {readable ? (
        <ResourceStates view={view} testID={`ph-return-locations-${line.lineId}`} notFound={<PhNotFound testID={`ph-return-locations-${line.lineId}-not-found`} />}>
          {(list) => (
            <RadioGroup<string>
              label={t('ph.form.quarantineLocation')}
              layout="chips"
              options={list.filter((l) => l.kind === 'QUARANTINE' && l.active).map((l) => ({ value: l.locationId, label: t('ph.locations.rowTitle', { code: l.code, label: l.label }) }))}
              value={location}
              onChange={setLocation}
              testID={`ph-return-location-${line.lineId}`}
            />
          )}
        </ResourceStates>
      ) : (
        <TextField
          label={t('ph.form.quarantineLocationId')}
          value={typed}
          onChangeText={(x) => {
            setTyped(x);
            setLocation(trimmedUuid(x));
          }}
          maxLength={36}
          errorText={uuidError(t, typed)}
          testID={`ph-return-location-typed-${line.lineId}`}
        />
      )}
      <UnitChoice value={unit} onChange={setUnit} testID={`ph-return-unit-${line.lineId}`} />
      <QuantityField label={t('ph.form.quantity')} value={quantity} onChange={setQuantity} testID={`ph-return-quantity-${line.lineId}`} />
      <RadioGroup<ReturnCondition>
        label={t('ph.form.returnCondition')}
        layout="chips"
        options={RETURN_CONDITIONS.map((x) => ({ value: x, label: t(`ph.returnCondition.${x}` as TranslationKey) }))}
        value={condition}
        onChange={setCondition}
        testID={`ph-return-condition-${line.lineId}`}
      />
      <TextField label={t('ph.form.reference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID={`ph-return-reference-${line.lineId}`} />
      <Rules keys={['ph.rule.returnToQuarantine']} testID={`ph-return-rules-${line.lineId}`} />
      {choices.length > 0 ? <PhRunner runnerKey={`${line.lineId}|${location ?? ''}|${unit ?? ''}|${quantity}|${condition ?? ''}|${reference}`} choices={choices} onChanged={onChanged} testID={`ph-return-actions-${line.lineId}`} /> : null}
    </View>
  );
}
