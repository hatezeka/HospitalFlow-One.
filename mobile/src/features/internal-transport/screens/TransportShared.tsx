/**
 * Shared Internal Transport building blocks (P16.08-A): navigation targets,
 * the screen frame, the request frame (identifier and the screen's own read
 * checked BEFORE any request), the request header and the runner.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the request id: an answer for a previously shown request is never shown
 * (`useApiResource` derives the view from its key).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmScreen, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { transportScreens, type TransportScreenKey } from '../transport-access';
import { sameTransportAction, useTransportApi, type TransportAction, type TransportActionKind, type TransportActionResult } from '../transport-api';
import type { TransportRequest } from '../transport-contracts';
import { itRef, phaseStatus, taskStatusText } from '../transport-presentation';

export type TransportNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly requests: () => void;
  readonly inbox: () => void;
  readonly create: () => void;
  readonly equipmentCatalog: () => void;
  readonly modes: () => void;
  readonly request: (requestId: string) => void;
  readonly assignment: (requestId: string) => void;
  readonly equipment: (requestId: string) => void;
  readonly destination: (requestId: string) => void;
  readonly history: (requestId: string) => void;
};

/** Frame of every Internal Transport route (workspace entry re-checked; denied = no request). */
export function TransportScreen(props: { readonly nav: TransportNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="transport" />;
}

/** Frame of a request route: valid identifier and the screen's own read, checked first. */
export function RequestFrame({
  nav,
  requestId,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: TransportNav;
  readonly requestId: string | undefined;
  readonly screen: TransportScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (requestId: string) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = isBackendUuid(requestId) && transportScreens(p)[screen];
  return (
    <TransportScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(requestId as string) : null}
    </TransportScreen>
  );
}

/** The authoritative request, keyed by id and a refresh token (only when the request read is permitted). */
export function useTransportRequest(requestId: string, token: number) {
  const api = useTransportApi();
  const { permissions: p } = useEmReady();
  return useApiResource(canOp(p, 'getInternalTransportRequest') ? `it-request|${requestId}|${token}` : null, () => api.request(requestId));
}

/** The request read with its loading / not-found / error states; children get the returned request. */
export function WithRequest({ requestId, token, testID, children }: { readonly requestId: string; readonly token: number; readonly testID: string; readonly children: (r: TransportRequest) => ReactNode }) {
  const { t } = useI18n();
  const view = useTransportRequest(requestId, token);
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('it.request.notFound')} testID={`${testID}-not-found`} />}>
      {children}
    </ResourceStates>
  );
}

/**
 * Request header: phase and task as text, kind and purpose, mode and
 * equipment kind, the effective plan, custody and the awaited return as
 * returned, the Care placement facts (original / applied) and the open
 * escalations. The patient reference is shown only when the server
 * published it (to the accepted worker).
 */
export function RequestHeader({ r, testID }: { readonly r: TransportRequest; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const yes = (b: boolean) => t(b ? 'em.yes' : 'em.no');
  return (
    <InfoCard title={t('it.request.cardTitle', { ref: itRef(r.requestId) })} status={phaseStatus(t, r.phase)} icon="team" testID={testID}>
      <DetailList
        items={[
          { label: t('it.request.phase'), value: phaseStatus(t, r.phase).label },
          { label: t('it.request.task'), value: taskStatusText(t, r.taskStatus) },
          { label: t('it.request.kind'), value: t(`it.kind.${r.kind}` as TranslationKey) },
          { label: t('it.request.purpose'), value: t(`it.purpose.${r.purpose}` as TranslationKey) },
          { label: t('it.request.priority'), value: t(`it.priority.${r.priority}` as TranslationKey) },
          { label: t('it.request.mode'), value: t(`it.mode.${r.mode}` as TranslationKey) },
          { label: t('it.request.equipmentKind'), value: r.equipmentKind ? t(`it.equipmentKind.${r.equipmentKind}` as TranslationKey) : t('it.request.noEquipment') },
          { label: t('it.request.plan'), value: t('it.request.planValue', { ref: itRef(r.planId), revision: r.planRevision }) },
          { label: t('it.request.requestedAt'), value: r.requestedAt ? exact(r.requestedAt) : t('it.request.asSoonAsPossible') },
          { label: t('it.request.pickupRoom'), value: itRef(r.pickupRoomId) },
          { label: t('it.request.destinationRoom'), value: itRef(r.destinationRoomId) },
          { label: t('it.request.destinationBed'), value: r.destinationBedId ? itRef(r.destinationBedId) : t('em.none') },
          { label: t('it.request.worker'), value: r.workerStaffId ? t('it.request.workerValue', { ref: itRef(r.workerStaffId), status: r.assignmentStatus ? t(`it.assignment.status.${r.assignmentStatus}` as TranslationKey) : t('em.unknown') }) : t('em.none') },
          { label: t('it.request.custody'), value: yes(r.custodyActive) },
          { label: t('it.request.awaitingReturn'), value: yes(r.awaitingReturn) },
          { label: t('it.request.returnOf'), value: r.returnOf ? itRef(r.returnOf) : t('em.none') },
          { label: t('it.request.originalLocation'), value: itRef(r.originalLocationId) },
          { label: t('it.request.appliedLocation'), value: r.appliedLocationId ? itRef(r.appliedLocationId) : t('it.request.notApplied') },
          { label: t('it.request.receiver'), value: r.receivingStaffId ? itRef(r.receivingStaffId) : t('em.none') },
          { label: t('it.request.openEscalations'), value: String(r.openEscalations) },
          ...(r.patientReference !== null ? [{ label: t('it.request.patientReference'), value: r.patientReference }] : []),
          { label: t('it.request.created'), value: exact(r.createdAt) },
          { label: t('em.version'), value: String(r.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Runner of the Internal Transport commands (one submission model; keyed by the authoritative version). */
export function TransportRunner({ choices, onChanged, runnerKey, testID }: { readonly choices: CommandChoice<TransportAction>[]; readonly onChanged: () => void; readonly runnerKey: string; readonly testID: string }) {
  const api = useTransportApi();
  return (
    <EmActionRunner<TransportAction, TransportActionResult>
      key={runnerKey}
      run={api.run}
      same={sameTransportAction}
      choices={choices}
      onConfirmed={onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: TransportActionKind) => ({ titleKey: `it.cmd.${kind}.title` as TranslationKey, messageKey: `it.cmd.${kind}.body` as TranslationKey });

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
