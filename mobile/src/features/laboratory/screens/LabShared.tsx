/**
 * Shared Laboratory building blocks (P16.08-C): navigation targets, the
 * screen frame, the order frame (identifiers and the screen's own read
 * checked BEFORE any request), the order header and the runner.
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
import { laboratoryScreens, type LaboratoryScreenKey } from '../laboratory-access';
import { sameLaboratoryAction, useLaboratoryApi, type LaboratoryAction, type LaboratoryActionKind, type LaboratoryActionResult } from '../laboratory-api';
import type { Order, OrderItem } from '../laboratory-contracts';
import { labRef, orderStatus, pendingAcksText } from '../laboratory-presentation';

export type LaboratoryNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly catalog: () => void;
  readonly create: () => void;
  readonly order: (orderId: string) => void;
  readonly history: (orderId: string) => void;
  readonly releases: (orderId: string) => void;
  readonly registerSpecimen: (orderId: string) => void;
  readonly specimen: (orderId: string, specimenId: string) => void;
  readonly item: (orderId: string, itemId: string) => void;
  readonly processing: (orderId: string, itemId: string) => void;
  readonly results: (orderId: string, itemId: string) => void;
};

/** Frame of every Laboratory route (workspace entry re-checked; denied = no request). */
export function LabScreen(props: { readonly nav: LaboratoryNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="laboratory" />;
}

/** Frame of an identified route: every identifier valid and the screen's own reads granted, checked first. */
export function LabFrame({
  nav,
  ids,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: LaboratoryNav;
  readonly ids: readonly (string | undefined)[];
  readonly screen: LaboratoryScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (ids: readonly string[]) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = ids.every((x) => isBackendUuid(x)) && laboratoryScreens(p)[screen];
  return (
    <LabScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(ids as readonly string[]) : null}
    </LabScreen>
  );
}

export type OrderView = { readonly order: Order; readonly items: readonly OrderItem[] };

/** The authoritative order and its items (one view; the items are read after the order) with a refresh token. */
export function WithOrder({ orderId, testID, children }: { readonly orderId: string; readonly testID: string; readonly children: (v: OrderView, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const [token, setToken] = useState(0);
  const view = useApiResource<OrderView>(`lab-order|${orderId}|${token}`, async (): Promise<ApiResult<OrderView>> => {
    const o = await api.order(orderId);
    if (!o.ok) return o;
    const i = await api.items(orderId);
    return i.ok ? { ...i, data: { order: o.data, items: i.data } } : i;
  });
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('lab.order.notFound')} testID={`${testID}-not-found`} />}>
      {(v) => children(v, () => setToken((x) => x + 1))}
    </ResourceStates>
  );
}

/** Order header: status as text, review, item counts and the acknowledgement count exactly as returned. */
export function OrderHeader({ o, testID }: { readonly o: Order; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('lab.order.cardTitle', { ref: labRef(o.orderId) })} status={orderStatus(t, o.status)} icon="filter" testID={testID}>
      <DetailList
        items={[
          { label: t('lab.order.status'), value: orderStatus(t, o.status).label },
          { label: t('lab.order.patient'), value: labRef(o.patientId) },
          { label: t('lab.order.encounter'), value: labRef(o.encounterId) },
          { label: t('lab.order.requester'), value: labRef(o.requesterStaffId) },
          { label: t('lab.order.source'), value: labRef(o.sourceDepartmentId) },
          { label: t('lab.order.laboratory'), value: labRef(o.departmentId) },
          { label: t('lab.order.ordered'), value: exact(o.orderedAt) },
          { label: t('lab.order.reviewed'), value: o.reviewedAt ? exact(o.reviewedAt) : t('lab.order.notReviewed') },
          { label: t('lab.order.items'), value: t('lab.order.itemsValue', { resolved: String(o.resolvedItems), total: String(o.totalItems) }) },
          { label: t('lab.order.pendingAcks'), value: pendingAcksText(t, o) },
          { label: t('em.version'), value: String(o.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Runner of the Laboratory commands (one submission model; keyed by the authoritative order version). */
export function LabRunner({
  choices,
  onChanged,
  onConfirmed,
  runnerKey,
  testID,
}: {
  readonly choices: CommandChoice<LaboratoryAction>[];
  readonly onChanged: () => void;
  readonly onConfirmed?: (a: LaboratoryAction, r: LaboratoryActionResult) => void;
  readonly runnerKey: string;
  readonly testID: string;
}) {
  const api = useLaboratoryApi();
  return (
    <EmActionRunner<LaboratoryAction, LaboratoryActionResult>
      key={runnerKey}
      run={api.run}
      same={sameLaboratoryAction}
      choices={choices}
      onConfirmed={onConfirmed ?? onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: LaboratoryActionKind | 'accept' | 'reject' | 'approve' | 'decline') => ({ titleKey: `lab.cmd.${kind}.title` as TranslationKey, messageKey: `lab.cmd.${kind}.body` as TranslationKey });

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

export const uuidError = (t: (k: TranslationKey) => string, v: string) => (v.trim() === '' || isBackendUuid(v.trim()) ? undefined : t('lab.form.uuidInvalid'));
export const trimmedUuid = (v: string): string | null => (isBackendUuid(v.trim()) ? v.trim() : null);
