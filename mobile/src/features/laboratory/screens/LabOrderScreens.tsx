/**
 * One laboratory order (P16.08-C): detail with its items and specimens,
 * review / completion, items added before the review, specimen
 * registration, the released results with the acknowledgement, and the
 * order history.
 *
 *  - Every command carries the ORDER version exactly as last read; the
 *    runner is keyed by that version so a refreshed state starts a new
 *    logical action. Consequential acts ask for confirmation and re-read
 *    immediately before sending.
 *  - Released values are shown exactly as returned (exact decimal text and
 *    unit); there is no interpretation, flag or range anywhere.
 *  - The acknowledgement policy and the pending count are shown as returned
 *    (unspecified ≠ not required; absent ≠ zero). An acknowledgement belongs
 *    to the exact effective release; reading never acknowledges; the
 *    Communication acknowledgement (P16.09) is a different act.
 * See docs/p16-08/LABORATORY_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { Checkbox } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { laboratoryScreens } from '../laboratory-access';
import { useLaboratoryApi, type LaboratoryAction } from '../laboratory-api';
import { ACCESSION_PATTERN, type CatalogEntry, type HistoryEntry, type OrderItem, type ResultRelease, type Specimen } from '../laboratory-contracts';
import { ackPolicyText, ackSatisfiedText, acknowledgeOffered, addItemOffered, componentValueText, isResolved, labRef, orderCommands, processingStatus, registerOffered, releaseStatus, stageStatus, taskStatus } from '../laboratory-presentation';
import { equipmentText } from './LabHomeScreens';
import { confirmOf, LabFrame, LabRunner, OrderHeader, Rules, WithOrder, type LaboratoryNav, type OrderView } from './LabShared';

type Choice = CommandChoice<LaboratoryAction>;
type Props = { readonly nav: LaboratoryNav; readonly orderId: string | undefined };

// ---------------------------------------------------------------- detail

export function LabOrderScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId]} screen="order" title={t('lab.order.title')} subtitle={t('lab.order.scope')} testID="screen-lab-order">
      {([id]) => (
        <WithOrder key={id} orderId={id} testID="lab-order">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <OrderHeader o={v.order} testID="lab-order-header" />
              <OrderCommands v={v} onChanged={refresh} />
              <ItemList nav={nav} v={v} />
              <OrderLinks nav={nav} v={v} />
            </View>
          )}
        </WithOrder>
      )}
    </LabFrame>
  );
}

export function ItemRowView({ i, onPress }: { readonly i: OrderItem; readonly onPress?: () => void }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('lab.item.rowTitle', { code: i.testCode, ref: labRef(i.itemId) })}
      subtitle={t('lab.item.rowSubtitle', {
        processing: i.processingStatus ? processingStatus(t, i.processingStatus).label : t('lab.item.noProcessing'),
        release: i.effectiveReleaseId ? labRef(i.effectiveReleaseId) : t('lab.item.noRelease'),
      })}
      status={taskStatus(t, i.taskStatus)}
      icon="check"
      onPress={onPress}
      testID={`lab-item-${i.itemId}`}
    />
  );
}

function ItemList({ nav, v }: { readonly nav: LaboratoryNav; readonly v: OrderView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const open = laboratoryScreens(p).item;
  return (
    <View style={{ gap: 8 }} testID="lab-order-items">
      <SectionHeader title={t('lab.order.itemsTitle')} />
      {v.items.length === 0 ? <Caption testID="lab-order-no-items">{t('lab.order.noItems')}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list">
        {v.items.map((i) => (
          <ItemRowView key={i.itemId} i={i} onPress={open ? () => nav.item(v.order.orderId, i.itemId) : undefined} />
        ))}
      </View>
    </View>
  );
}

function OrderLinks({ nav, v }: { readonly nav: LaboratoryNav; readonly v: OrderView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useLaboratoryApi();
  const s = laboratoryScreens(p);
  const o = v.order;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 8 }} accessibilityRole="list" testID="lab-order-links">
        {s.releases ? <ListRow title={t('lab.releases.title')} subtitle={t('lab.releases.subtitle')} icon="verified" onPress={() => nav.releases(o.orderId)} testID="lab-order-link-releases" /> : null}
        {s.history ? <ListRow title={t('lab.history.title')} subtitle={t('lab.history.subtitle')} icon="history" onPress={() => nav.history(o.orderId)} testID="lab-order-link-history" /> : null}
        {s.registerSpecimen && registerOffered(p, o) ? <ListRow title={t('lab.register.title')} subtitle={t('lab.register.subtitle')} icon="add" onPress={() => nav.registerSpecimen(o.orderId)} testID="lab-order-link-register" /> : null}
      </View>
      {canOp(p, 'readLaboratorySpecimens') ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('lab.specimens.title')} />
          <EmPagedList<Specimen>
            fetchPage={api.specimensPage(o.orderId)}
            getKey={(x) => x.specimenId}
            queryKey={`lab-order-specimens|${o.orderId}|${o.version}`}
            renderItem={(x) => <SpecimenRowView s={x} onPress={s.specimen ? () => nav.specimen(o.orderId, x.specimenId) : undefined} />}
            emptyTitle={t('lab.specimens.emptyTitle')}
            emptyBody={t('lab.specimens.emptyBody')}
            testID="lab-order-specimens"
          />
        </View>
      ) : null}
    </View>
  );
}

export function SpecimenRowView({ s, onPress }: { readonly s: Specimen; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('lab.specimen.rowTitle', { accession: s.accession })}
      subtitle={t('lab.specimen.rowSubtitle', { at: exact(s.registeredAt), replaces: s.replacesId ? labRef(s.replacesId) : t('em.none') })}
      status={stageStatus(t, s.stage)}
      icon="check"
      onPress={onPress}
      testID={`lab-specimen-${s.specimenId}`}
    />
  );
}

function OrderCommands({ v, onChanged }: { readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useLaboratoryApi();
  const o = v.order;
  const offered = orderCommands(p, o);
  const adding = addItemOffered(p, o);
  // Nothing is pre-selected: the test to add is an explicit choice.
  const [testId, setTestId] = useState<string | null>(null);
  const base = { orderId: o.orderId, version: o.version };
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  if (offered.includes('review')) choices.push({ action: { kind: 'reviewOrder', ...base }, labelKey: 'lab.cmd.reviewOrder', primary: true, confirm: null, testID: 'lab-cmd-review' });
  if (offered.includes('complete')) choices.push({ action: { kind: 'completeOrder', ...base }, labelKey: 'lab.cmd.completeOrder', primary: true, confirm: confirmOf('completeOrder'), testID: 'lab-cmd-complete' });
  if (adding && testId) choices.push({ action: { kind: 'addItem', ...base, testId }, labelKey: 'lab.cmd.addItem', primary: false, confirm: null, testID: 'lab-cmd-add-item' });
  if (offered.includes('review') || adding) rules.push('lab.rule.itemsBeforeReview');
  if (offered.includes('complete')) rules.push('lab.rule.closure');
  if (o.status === 'OPEN' && v.items.some((i) => !isResolved(i))) rules.push('lab.rule.unresolvedItems');
  return (
    <View style={{ gap: 12 }} testID="lab-order-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('lab.order.commandsHint')} />
      {adding ? (
        <View style={{ gap: 8 }} testID="lab-add-item-form">
          <Caption>{t('lab.order.addItemHint')}</Caption>
          <EmPagedList<CatalogEntry>
            fetchPage={api.catalogPage(o.departmentId)}
            getKey={(c) => c.testId}
            queryKey={`lab-add-item|${o.departmentId}`}
            renderItem={(c) => (
              <Checkbox label={t('lab.catalog.rowTitle', { code: c.code, label: c.label })} description={equipmentText(t, c)} checked={testId === c.testId} onChange={(on) => setTestId(on ? c.testId : null)} testID={`lab-add-item-${c.testId}`} />
            )}
            emptyTitle={t('lab.catalog.emptyTitle')}
            emptyBody={t('lab.catalog.emptyBody')}
            testID="lab-add-item-catalog"
          />
        </View>
      ) : null}
      <Rules keys={rules} testID="lab-order-rules" />
      {choices.length === 0 ? <Caption testID="lab-order-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <LabRunner runnerKey={`${o.version}|${testId ?? ''}`} choices={choices} onChanged={onChanged} testID="lab-order-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- history

export function LabHistoryScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId]} screen="history" title={t('lab.history.title')} subtitle={t('lab.history.scope')} testID="screen-lab-history">
      {([id]) => <HistoryBody orderId={id} />}
    </LabFrame>
  );
}

function HistoryBody({ orderId }: { readonly orderId: string }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const exact = useExactTimeText();
  return (
    <EmPagedList<HistoryEntry>
      fetchPage={api.historyPage(orderId)}
      getKey={(h) => `${h.recordedAt}|${h.eventType}|${h.resourceId}`}
      queryKey={`lab-history|${orderId}`}
      renderItem={(h) => <ListRow title={h.eventType} subtitle={t('lab.history.rowSubtitle', { ref: labRef(h.resourceId), at: exact(h.recordedAt) })} icon="history" testID={`lab-history-${h.resourceId}-${h.eventType}`} />}
      emptyTitle={t('lab.history.emptyTitle')}
      emptyBody={t('lab.history.emptyBody')}
      testID="lab-history-list"
    />
  );
}

// ---------------------------------------------------------------- released results and the acknowledgement

export function LabReleasesScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId]} screen="releases" title={t('lab.releases.title')} subtitle={t('lab.releases.scope')} testID="screen-lab-releases">
      {([id]) => (
        <WithOrder key={id} orderId={id} testID="lab-releases">
          {(v, refresh) => <ReleasesBody v={v} onChanged={refresh} />}
        </WithOrder>
      )}
    </LabFrame>
  );
}

function ReleasesBody({ v, onChanged }: { readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const [history, setHistory] = useState(false);
  const o = v.order;
  return (
    <View style={{ gap: 12 }}>
      <OrderHeader o={o} testID="lab-releases-order" />
      <Rules keys={['lab.rule.readingNeverAcknowledges', 'lab.rule.exactRelease', 'lab.rule.correctionNoInherit', 'lab.rule.communicationDistinct', 'lab.rule.noInterpretation']} testID="lab-releases-rules" />
      <Checkbox label={t('lab.releases.includeHistory')} description={t('lab.releases.includeHistoryHint')} checked={history} onChange={setHistory} testID="lab-releases-history" />
      <EmPagedList<ResultRelease>
        fetchPage={api.releasesPage(history)(o.orderId)}
        getKey={(r) => r.releaseId}
        queryKey={`lab-releases|${o.orderId}|${o.version}|${history}`}
        renderItem={(r) => <ReleaseCard r={r} v={v} onChanged={onChanged} />}
        emptyTitle={t('lab.releases.emptyTitle')}
        emptyBody={t('lab.releases.emptyBody')}
        testID="lab-releases-list"
      />
    </View>
  );
}

export function ValuesList({ values, testID }: { readonly values: ResultRelease['componentValues']; readonly testID: string }) {
  const { t, locale } = useI18n();
  const entries = Object.entries(values);
  if (entries.length === 0) return <Caption testID={`${testID}-empty`}>{t('lab.value.none')}</Caption>;
  return (
    <View testID={testID}>
      <DetailList items={entries.map(([code, x]) => ({ label: code, value: componentValueText(t, locale, x) }))} />
    </View>
  );
}

function ReleaseCard({ r, v, onChanged }: { readonly r: ResultRelease; readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const item = v.items.find((i) => i.itemId === r.itemId);
  const choices: Choice[] = acknowledgeOffered(p, r)
    ? [{ action: { kind: 'acknowledge', orderId: v.order.orderId, version: v.order.version, releaseId: r.releaseId }, labelKey: 'lab.cmd.acknowledge', primary: true, confirm: confirmOf('acknowledge'), testID: `lab-cmd-acknowledge-${r.releaseId}` }]
    : [];
  return (
    <InfoCard title={t('lab.release.cardTitle', { code: item?.testCode ?? labRef(r.itemId), number: String(r.number) })} status={releaseStatus(t, r)} icon="verified" testID={`lab-release-${r.releaseId}`}>
      <View style={{ gap: 8 }}>
        <DetailList
          items={[
            { label: t('lab.release.state'), value: releaseStatus(t, r).label },
            { label: t('lab.release.version'), value: labRef(r.versionId) },
            { label: t('lab.release.important'), value: t(r.important ? 'em.yes' : 'em.no') },
            { label: t('lab.release.releasedAt'), value: exact(r.releasedAt) },
            { label: t('lab.release.policy'), value: ackPolicyText(t, r.acknowledgementRequired) },
            { label: t('lab.release.policyNumber'), value: r.acknowledgementPolicyNumber === null ? t('lab.notReturned') : String(r.acknowledgementPolicyNumber) },
            { label: t('lab.release.satisfied'), value: ackSatisfiedText(t, r.acknowledgementSatisfied) },
            { label: t('lab.release.myAcknowledgement'), value: r.acknowledgedAt ? exact(r.acknowledgedAt) : t('lab.release.notAcknowledgedByMe') },
          ]}
        />
        <ValuesList values={r.componentValues} testID={`lab-release-values-${r.releaseId}`} />
        {!r.effective ? <Caption testID={`lab-release-superseded-${r.releaseId}`}>{t('lab.rule.supersededNoAck')}</Caption> : null}
        {choices.length > 0 ? <LabRunner runnerKey={`${v.order.version}|${r.releaseId}`} choices={choices} onChanged={onChanged} testID={`lab-release-actions-${r.releaseId}`} /> : null}
      </View>
    </InfoCard>
  );
}

// ---------------------------------------------------------------- specimen registration

export function LabRegisterSpecimenScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <LabFrame nav={nav} ids={[orderId]} screen="registerSpecimen" title={t('lab.register.title')} subtitle={t('lab.register.scope')} testID="screen-lab-register">
      {([id]) => (
        <WithOrder key={id} orderId={id} testID="lab-register">
          {(v, refresh) => <RegisterBody nav={nav} v={v} onChanged={refresh} />}
        </WithOrder>
      )}
    </LabFrame>
  );
}

function RegisterBody({ nav, v, onChanged }: { readonly nav: LaboratoryNav; readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useLaboratoryApi();
  const o = v.order;
  // Nothing is pre-selected: the specimen type, the items and the accession are explicit.
  const [type, setType] = useState<CatalogEntry | null>(null);
  const [itemIds, setItemIds] = useState<readonly string[]>([]);
  const [accession, setAccession] = useState('');
  const linkable = v.items.filter((i) => !isResolved(i) && i.specimenId === null);
  const acc = accession.trim();
  const accessionOk = ACCESSION_PATTERN.test(acc);
  const choices: Choice[] = [];
  if (registerOffered(p, o) && type && itemIds.length > 0 && accessionOk)
    choices.push({
      action: { kind: 'registerSpecimen', orderId: o.orderId, version: o.version, patientId: o.patientId, encounterId: o.encounterId, typeRevisionId: type.specimenTypeRevisionId, accession: acc, itemIds },
      labelKey: 'lab.cmd.registerSpecimen',
      primary: true,
      confirm: null,
      testID: 'lab-cmd-register',
    });
  if (!registerOffered(p, o)) return <Caption testID="lab-register-not-offered">{t('lab.register.notOffered')}</Caption>;
  return (
    <View style={{ gap: 12 }} testID="lab-register-form">
      <OrderHeader o={o} testID="lab-register-order" />
      <SectionHeader title={t('lab.register.typeTitle')} description={t('lab.register.typeHint')} />
      {canOp(p, 'readLaboratoryCatalog') ? (
        <EmPagedList<CatalogEntry>
          fetchPage={api.catalogPage(o.departmentId)}
          getKey={(c) => c.testId}
          queryKey={`lab-register-types|${o.departmentId}`}
          renderItem={(c) => (
            <Checkbox
              label={t('lab.register.typeOption', { specimen: c.specimenLabel, code: c.code })}
              description={labRef(c.specimenTypeRevisionId)}
              checked={type?.testId === c.testId}
              onChange={(on) => setType(on ? c : null)}
              testID={`lab-register-type-${c.testId}`}
            />
          )}
          emptyTitle={t('lab.catalog.emptyTitle')}
          emptyBody={t('lab.catalog.emptyBody')}
          testID="lab-register-types"
        />
      ) : (
        <Caption testID="lab-register-no-catalog">{t('lab.register.needsCatalog')}</Caption>
      )}
      <SectionHeader title={t('lab.register.itemsTitle')} />
      {linkable.length === 0 ? <Caption testID="lab-register-no-items">{t('lab.register.noItems')}</Caption> : null}
      {linkable.map((i) => (
        <Checkbox
          key={i.itemId}
          label={t('lab.item.rowTitle', { code: i.testCode, ref: labRef(i.itemId) })}
          checked={itemIds.includes(i.itemId)}
          onChange={(on) => setItemIds((cur) => (on ? [...cur, i.itemId] : cur.filter((x) => x !== i.itemId)))}
          testID={`lab-register-item-${i.itemId}`}
        />
      ))}
      <TextField label={t('lab.form.accession')} value={accession} onChangeText={(x) => setAccession(x.toUpperCase())} maxLength={48} errorText={acc === '' || accessionOk ? undefined : t('lab.form.accessionInvalid')} testID="lab-register-accession" />
      <Rules keys={['lab.rule.registerSameType', 'lab.rule.accessionUnique']} testID="lab-register-rules" />
      {choices.length > 0 ? (
        <LabRunner
          runnerKey={`${o.version}|${type?.testId ?? ''}|${itemIds.join(',')}|${acc}`}
          choices={choices}
          onChanged={onChanged}
          onConfirmed={(_a, r) => nav.specimen(o.orderId, r.id)}
          testID="lab-register-actions"
        />
      ) : (
        <Caption testID="lab-register-incomplete">{t('lab.register.incomplete')}</Caption>
      )}
    </View>
  );
}
