/**
 * One radiology order (P16.08-D): detail with its items, the closure, the
 * released reports with the acknowledgement, and the order history.
 *
 *  - Every command carries the ORDER version exactly as last read; the
 *    runner is keyed by that version so a refreshed state starts a new
 *    logical action. Consequential acts ask for confirmation and re-read
 *    immediately before sending.
 *  - A released narrative is shown exactly as returned; there is no image,
 *    viewer, link, finding or interpretation anywhere.
 *  - An acknowledgement belongs to the exact effective release; reading
 *    never acknowledges; the closure never waits for it; the Communication
 *    acknowledgement (P16.09) is a different act.
 * See docs/p16-08/RADIOLOGY_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { Checkbox } from '@/design-system/components/forms/SelectionControls';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { radiologyScreens } from '../radiology-access';
import { useRadiologyApi, type RadiologyAction } from '../radiology-api';
import type { HistoryEntry, OrderItem, ReportRelease } from '../radiology-contracts';
import { acknowledgeOffered, closeOffered, executionStatus, isResolved, phaseStatus, radRef, releaseStatus, taskStatus } from '../radiology-presentation';
import { confirmOf, OrderHeader, RadFrame, RadRunner, Rules, WithOrder, type OrderView, type RadiologyNav } from './RadShared';

type Choice = CommandChoice<RadiologyAction>;
type Props = { readonly nav: RadiologyNav; readonly orderId: string | undefined };

// ---------------------------------------------------------------- detail

export function RadOrderScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId]} screen="order" title={t('rad.order.title')} subtitle={t('rad.order.scope')} testID="screen-rad-order">
      {([id]) => (
        <WithOrder key={id} orderId={id} testID="rad-order">
          {(v, refresh) => (
            <View style={{ gap: 16 }}>
              <OrderHeader o={v.order} testID="rad-order-header" />
              <OrderCommands v={v} onChanged={refresh} />
              <ItemList nav={nav} v={v} />
              <OrderLinks nav={nav} v={v} />
            </View>
          )}
        </WithOrder>
      )}
    </RadFrame>
  );
}

export function ItemRowView({ i, onPress }: { readonly i: OrderItem; readonly onPress?: () => void }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('rad.item.rowTitle', { code: i.code, ref: radRef(i.itemId) })}
      subtitle={t('rad.item.rowSubtitle', {
        phase: i.reservationPhase ? phaseStatus(t, i.reservationPhase).label : t('rad.item.noSchedule'),
        execution: i.executionStatus ? executionStatus(t, i.executionStatus).label : t('rad.item.noExecution'),
        release: i.effectiveReleaseId ? radRef(i.effectiveReleaseId) : t('rad.item.noRelease'),
      })}
      status={taskStatus(t, i.taskStatus)}
      icon="search"
      onPress={onPress}
      testID={`rad-item-${i.itemId}`}
    />
  );
}

function ItemList({ nav, v }: { readonly nav: RadiologyNav; readonly v: OrderView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const open = radiologyScreens(p).item;
  return (
    <View style={{ gap: 8 }} testID="rad-order-items">
      <SectionHeader title={t('rad.order.itemsTitle')} />
      {v.items.length === 0 ? <Caption testID="rad-order-no-items">{t('rad.order.noItems')}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list">
        {v.items.map((i) => (
          <ItemRowView key={i.itemId} i={i} onPress={open ? () => nav.item(v.order.orderId, i.itemId) : undefined} />
        ))}
      </View>
    </View>
  );
}

function OrderLinks({ nav, v }: { readonly nav: RadiologyNav; readonly v: OrderView }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = radiologyScreens(p);
  const o = v.order;
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="rad-order-links">
      {s.releases ? <ListRow title={t('rad.releases.title')} subtitle={t('rad.releases.subtitle')} icon="verified" onPress={() => nav.releases(o.orderId)} testID="rad-order-link-releases" /> : null}
      {s.history ? <ListRow title={t('rad.history.title')} subtitle={t('rad.history.subtitle')} icon="history" onPress={() => nav.history(o.orderId)} testID="rad-order-link-history" /> : null}
    </View>
  );
}

function OrderCommands({ v, onChanged }: { readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const o = v.order;
  const choices: Choice[] = closeOffered(p, o) ? [{ action: { kind: 'closeOrder', orderId: o.orderId, version: o.version }, labelKey: 'rad.cmd.closeOrder', primary: true, confirm: confirmOf('closeOrder'), testID: 'rad-cmd-close' }] : [];
  const rules: TranslationKey[] = [];
  if (choices.length > 0) rules.push('rad.rule.closure', 'rad.rule.closureNoAck');
  if (o.status === 'OPEN' && v.items.some((i) => !isResolved(i))) rules.push('rad.rule.unresolvedItems');
  return (
    <View style={{ gap: 12 }} testID="rad-order-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('rad.order.commandsHint')} />
      <Rules keys={rules} testID="rad-order-rules" />
      {choices.length === 0 ? <Caption testID="rad-order-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <RadRunner runnerKey={`${o.version}`} choices={choices} onChanged={onChanged} testID="rad-order-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- history

export function RadHistoryScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId]} screen="history" title={t('rad.history.title')} subtitle={t('rad.history.scope')} testID="screen-rad-history">
      {([id]) => <HistoryBody orderId={id} />}
    </RadFrame>
  );
}

function HistoryBody({ orderId }: { readonly orderId: string }) {
  const { t } = useI18n();
  const api = useRadiologyApi();
  const exact = useExactTimeText();
  return (
    <EmPagedList<HistoryEntry>
      fetchPage={api.historyPage(orderId)}
      getKey={(h) => h.eventId}
      queryKey={`rad-history|${orderId}`}
      renderItem={(h) => <ListRow title={h.eventType} subtitle={t('rad.history.rowSubtitle', { ref: radRef(h.resourceId), at: exact(h.recordedAt) })} icon="history" testID={`rad-history-${h.eventId}`} />}
      emptyTitle={t('rad.history.emptyTitle')}
      emptyBody={t('rad.history.emptyBody')}
      testID="rad-history-list"
    />
  );
}

// ---------------------------------------------------------------- released reports and the acknowledgement

export function RadReleasesScreen({ nav, orderId }: Props) {
  const { t } = useI18n();
  return (
    <RadFrame nav={nav} ids={[orderId]} screen="releases" title={t('rad.releases.title')} subtitle={t('rad.releases.scope')} testID="screen-rad-releases">
      {([id]) => (
        <WithOrder key={id} orderId={id} testID="rad-releases">
          {(v, refresh) => <ReleasesBody v={v} onChanged={refresh} />}
        </WithOrder>
      )}
    </RadFrame>
  );
}

function ReleasesBody({ v, onChanged }: { readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useRadiologyApi();
  const [history, setHistory] = useState(false);
  const o = v.order;
  return (
    <View style={{ gap: 12 }}>
      <OrderHeader o={o} testID="rad-releases-order" />
      <Rules keys={['rad.rule.readingNeverAcknowledges', 'rad.rule.exactRelease', 'rad.rule.correctionUnacknowledged', 'rad.rule.communicationDistinct', 'rad.rule.noInterpretation']} testID="rad-releases-rules" />
      <Checkbox label={t('rad.releases.includeHistory')} description={t('rad.releases.includeHistoryHint')} checked={history} onChange={setHistory} testID="rad-releases-history" />
      <EmPagedList<ReportRelease>
        fetchPage={api.releasesPage(history)(o.orderId)}
        getKey={(r) => r.releaseId}
        queryKey={`rad-releases|${o.orderId}|${o.version}|${history}`}
        renderItem={(r) => <ReleaseCard r={r} v={v} onChanged={onChanged} />}
        emptyTitle={t('rad.releases.emptyTitle')}
        emptyBody={t('rad.releases.emptyBody')}
        testID="rad-releases-list"
      />
    </View>
  );
}

/** The narrative exactly as returned (no truncation, no formatting, no interpretation). */
export function Narrative({ text, testID }: { readonly text: string; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 4 }} testID={testID}>
      <Caption>{t('rad.report.narrativeAsReturned')}</Caption>
      <Caption testID={`${testID}-text`}>{text}</Caption>
    </View>
  );
}

function ReleaseCard({ r, v, onChanged }: { readonly r: ReportRelease; readonly v: OrderView; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const item = v.items.find((i) => i.itemId === r.itemId);
  const choices: Choice[] = acknowledgeOffered(p, r)
    ? [
        {
          action: { kind: 'acknowledgeReport', orderId: v.order.orderId, version: v.order.version, releaseId: r.releaseId },
          labelKey: 'rad.cmd.acknowledgeReport',
          primary: true,
          confirm: confirmOf('acknowledgeReport'),
          testID: `rad-cmd-acknowledge-${r.releaseId}`,
        },
      ]
    : [];
  return (
    <InfoCard title={t('rad.release.cardTitle', { code: item?.code ?? radRef(r.itemId), number: String(r.number) })} status={releaseStatus(t, r)} icon="verified" testID={`rad-release-${r.releaseId}`}>
      <View style={{ gap: 8 }}>
        <DetailList
          items={[
            { label: t('rad.release.state'), value: releaseStatus(t, r).label },
            { label: t('rad.release.version'), value: radRef(r.versionId) },
            { label: t('rad.release.important'), value: t(r.important ? 'em.yes' : 'em.no') },
            { label: t('rad.release.releasedAt'), value: exact(r.releasedAt) },
            { label: t('rad.release.study'), value: r.studyId ? radRef(r.studyId) : t('em.none') },
            { label: t('rad.release.myAcknowledgement'), value: r.acknowledgedAt ? exact(r.acknowledgedAt) : t('rad.release.notAcknowledgedByMe') },
          ]}
        />
        <Narrative text={r.narrative} testID={`rad-release-narrative-${r.releaseId}`} />
        {!r.effective ? <Caption testID={`rad-release-superseded-${r.releaseId}`}>{t('rad.rule.supersededNoAck')}</Caption> : null}
        {choices.length > 0 ? <RadRunner runnerKey={`${v.order.version}|${r.releaseId}`} choices={choices} onChanged={onChanged} testID={`rad-release-actions-${r.releaseId}`} /> : null}
      </View>
    </InfoCard>
  );
}
