/**
 * Shared Radiology building blocks (P16.08-D): navigation targets, the
 * screen frame, the order / item frames (identifiers and the screen's own
 * read checked BEFORE any request), the headers and the runner.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the identifier and a refresh token: an answer for a previously shown order
 * is never shown (`useApiResource` derives the view from its key).
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { ApiResult } from '@/services/api/client/api-client';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmScreen, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { radiologyScreens, type RadiologyScreenKey } from '../radiology-access';
import { sameRadiologyAction, useRadiologyApi, type RadiologyAction, type RadiologyActionKind, type RadiologyActionResult } from '../radiology-api';
import type { Order, OrderItem } from '../radiology-contracts';
import { dispositionText, executionStatus, orderStatus, phaseStatus, radRef, taskStatus } from '../radiology-presentation';

export type RadiologyNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly catalog: () => void;
  readonly catalogAdmin: () => void;
  readonly create: () => void;
  readonly revision: (revisionId: string) => void;
  readonly order: (orderId: string) => void;
  readonly history: (orderId: string) => void;
  readonly releases: (orderId: string) => void;
  readonly item: (orderId: string, itemId: string) => void;
  readonly scheduleForm: (orderId: string, itemId: string) => void;
  readonly report: (orderId: string, itemId: string) => void;
  readonly schedule: (orderId: string, itemId: string, scheduleId: string) => void;
};

/** Frame of every Radiology route (workspace entry re-checked; denied = no request). */
export function RadScreen(props: { readonly nav: RadiologyNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="radiology" />;
}

/** Frame of an identified route: every identifier valid and the screen's own reads granted, checked first. */
export function RadFrame({
  nav,
  ids,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: RadiologyNav;
  readonly ids: readonly (string | undefined)[];
  readonly screen: RadiologyScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (ids: readonly string[]) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = ids.every((x) => isBackendUuid(x)) && radiologyScreens(p)[screen];
  return (
    <RadScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(ids as readonly string[]) : null}
    </RadScreen>
  );
}

export type OrderView = { readonly order: Order; readonly items: readonly OrderItem[] };
export type ItemView = OrderView & { readonly item: OrderItem };

/** The authoritative order and its items (one view; the items are read after the order) with a refresh token. */
export function WithOrder({ orderId, testID, children }: { readonly orderId: string; readonly testID: string; readonly children: (v: OrderView, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  const api = useRadiologyApi();
  const [token, setToken] = useState(0);
  const view = useApiResource<OrderView>(`rad-order|${orderId}|${token}`, async (): Promise<ApiResult<OrderView>> => {
    const o = await api.order(orderId);
    if (!o.ok) return o;
    const i = await api.items(orderId);
    return i.ok ? { ...i, data: { order: o.data, items: i.data } } : i;
  });
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('rad.order.notFound')} testID={`${testID}-not-found`} />}>
      {(v) => children(v, () => setToken((x) => x + 1))}
    </ResourceStates>
  );
}

/** The order (version) and the item of the path; an item outside the order is "not found". */
export function WithItem({ orderId, itemId, testID, children }: { readonly orderId: string; readonly itemId: string; readonly testID: string; readonly children: (v: ItemView, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  return (
    <WithOrder key={`${orderId}|${itemId}`} orderId={orderId} testID={testID}>
      {(v, refresh) => {
        const item = v.items.find((i) => i.itemId === itemId);
        return item ? children({ ...v, item }, refresh) : <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('rad.item.notFound')} testID={`${testID}-item-not-found`} />;
      }}
    </WithOrder>
  );
}

/** Order header: status and priority as text, item counts exactly as returned. */
export function OrderHeader({ o, testID }: { readonly o: Order; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('rad.order.cardTitle', { ref: radRef(o.orderId) })} status={orderStatus(t, o.status)} icon="search" testID={testID}>
      <DetailList
        items={[
          { label: t('rad.order.status'), value: orderStatus(t, o.status).label },
          { label: t('rad.order.priority'), value: t(`rad.priority.${o.priority}` as TranslationKey) },
          { label: t('rad.order.patient'), value: radRef(o.patientId) },
          { label: t('rad.order.encounter'), value: radRef(o.encounterId) },
          { label: t('rad.order.requester'), value: radRef(o.requesterStaffId) },
          { label: t('rad.order.source'), value: radRef(o.sourceDepartmentId) },
          { label: t('rad.order.radiology'), value: radRef(o.departmentId) },
          { label: t('rad.order.ordered'), value: exact(o.orderedAt) },
          { label: t('rad.order.items'), value: t('rad.order.itemsValue', { resolved: String(o.resolvedItems), total: String(o.totalItems) }) },
          { label: t('em.version'), value: String(o.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Item header: every returned item fact as text (task, disposition, phase, execution, release). */
export function ItemHeader({ i, testID }: { readonly i: OrderItem; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('rad.item.cardTitle', { code: i.code, ref: radRef(i.itemId) })} status={taskStatus(t, i.taskStatus)} icon="search" testID={testID}>
      <DetailList
        items={[
          { label: t('rad.item.task'), value: taskStatus(t, i.taskStatus).label },
          { label: t('rad.item.reviewed'), value: i.reviewedAt ? exact(i.reviewedAt) : t('rad.item.notReviewed') },
          { label: t('rad.item.disposition'), value: dispositionText(t, i.disposition) },
          { label: t('rad.item.revision'), value: radRef(i.examRevisionId) },
          { label: t('rad.item.schedule'), value: i.latestScheduleId ? radRef(i.latestScheduleId) : t('em.none') },
          { label: t('rad.item.phase'), value: i.reservationPhase ? phaseStatus(t, i.reservationPhase).label : t('em.none') },
          { label: t('rad.item.arrival'), value: i.arrivalId ? radRef(i.arrivalId) : t('em.none') },
          { label: t('rad.item.execution'), value: i.executionStatus ? executionStatus(t, i.executionStatus).label : t('rad.item.noExecution') },
          { label: t('rad.item.release'), value: i.effectiveReleaseId ? radRef(i.effectiveReleaseId) : t('rad.item.noRelease') },
        ]}
      />
    </InfoCard>
  );
}

/** Runner of the Radiology commands (one submission model; keyed by the authoritative version). */
export function RadRunner({
  choices,
  onChanged,
  onConfirmed,
  runnerKey,
  testID,
}: {
  readonly choices: CommandChoice<RadiologyAction>[];
  readonly onChanged: () => void;
  readonly onConfirmed?: (a: RadiologyAction, r: RadiologyActionResult) => void;
  readonly runnerKey: string;
  readonly testID: string;
}) {
  const api = useRadiologyApi();
  return (
    <EmActionRunner<RadiologyAction, RadiologyActionResult>
      key={runnerKey}
      run={api.run}
      same={sameRadiologyAction}
      choices={choices}
      onConfirmed={onConfirmed ?? onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: RadiologyActionKind | 'reject' | 'approve' | 'decline' | 'missed' | 'interrupt' | 'deactivate') => ({
  titleKey: `rad.cmd.${kind}.title` as TranslationKey,
  messageKey: `rad.cmd.${kind}.body` as TranslationKey,
});

/** A list of rule captions (each a server rule the UI states but never decides). */
export function Rules({ keys, testID }: { readonly keys: readonly TranslationKey[]; readonly testID: string }) {
  const { t } = useI18n();
  if (keys.length === 0) return null;
  return (
    <View style={{ gap: 4 }} testID={testID}>
      {keys.map((k) => (
        <Caption key={k} testID={`${testID}-${k.split('.').pop()}`}>
          {t(k)}
        </Caption>
      ))}
    </View>
  );
}

export const uuidError = (t: (k: TranslationKey) => string, v: string) => (v.trim() === '' || isBackendUuid(v.trim()) ? undefined : t('rad.form.uuidInvalid'));
export const trimmedUuid = (v: string): string | null => (isBackendUuid(v.trim()) ? v.trim() : null);
