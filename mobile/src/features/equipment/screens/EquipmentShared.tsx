/**
 * Shared Equipment and Maintenance building blocks (P16.08-B): navigation
 * targets, the screen frame, the asset / request frames (identifier and the
 * screen's own read checked BEFORE any request), the headers and the runner.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the identifier and a refresh token: an answer for a previously shown row is
 * never shown (`useApiResource` derives the view from its key).
 */
import { useState, type ReactNode } from 'react';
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
import { equipmentScreens, type EquipmentScreenKey } from '../equipment-access';
import { sameEquipmentAction, useEquipmentApi, type EquipmentAction, type EquipmentActionKind, type EquipmentActionResult } from '../equipment-api';
import type { Asset, MaintenanceRequest } from '../equipment-contracts';
import { assignmentStatus, conditionStatus, eqRef, lifecycleText, taskStatus, usabilityStatus } from '../equipment-presentation';

export type EquipmentNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly assets: () => void;
  readonly register: () => void;
  readonly catalog: () => void;
  readonly maintenance: () => void;
  readonly asset: (assetId: string) => void;
  readonly reservations: (assetId: string) => void;
  readonly history: (assetId: string) => void;
  readonly inspection: (assetId: string) => void;
  readonly schedule: (assetId: string) => void;
  readonly newMaintenance: (assetId: string) => void;
  readonly request: (requestId: string) => void;
  readonly assignment: (requestId: string) => void;
  readonly plans: (requestId: string) => void;
  readonly requestHistory: (requestId: string) => void;
};

/** Frame of every Equipment route (workspace entry re-checked; denied = no request). */
export function EquipmentScreen(props: { readonly nav: EquipmentNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="equipment" />;
}

/** Frame of an asset or request route: valid identifier and the screen's own read, checked first. */
export function IdFrame({
  nav,
  id,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: EquipmentNav;
  readonly id: string | undefined;
  readonly screen: EquipmentScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (id: string) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = isBackendUuid(id) && equipmentScreens(p)[screen];
  return (
    <EquipmentScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(id as string) : null}
    </EquipmentScreen>
  );
}

/** The authoritative asset with its loading / not-found / error states and a refresh token. */
export function WithAsset({ assetId, testID, children }: { readonly assetId: string; readonly testID: string; readonly children: (a: Asset, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  const api = useEquipmentApi();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const view = useApiResource(canOp(p, 'getEquipmentAsset') ? `eq-asset|${assetId}|${token}` : null, () => api.asset(assetId));
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('eq.asset.notFound')} testID={`${testID}-not-found`} />}>
      {(a) => children(a, () => setToken((x) => x + 1))}
    </ResourceStates>
  );
}

/** The authoritative maintenance request with its states and a refresh token. */
export function WithRequest({ requestId, testID, children }: { readonly requestId: string; readonly testID: string; readonly children: (m: MaintenanceRequest, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  const api = useEquipmentApi();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const view = useApiResource(canOp(p, 'getEquipmentMaintenanceRequest') ? `eq-request|${requestId}|${token}` : null, () => api.request(requestId));
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('eq.request.notFound')} testID={`${testID}-not-found`} />}>
      {(m) => children(m, () => setToken((x) => x + 1))}
    </ResourceStates>
  );
}

/**
 * Asset header: identity, lifecycle, technical condition and usability as
 * three separate texts (registered ≠ serviceable; reservation ≠ availability),
 * the steward, location and checklist revision as returned.
 */
export function AssetHeader({ a, testID }: { readonly a: Asset; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const yes = (b: boolean) => t(b ? 'em.yes' : 'em.no');
  return (
    <InfoCard title={t('eq.asset.cardTitle', { code: a.assetCode, name: a.displayName })} status={conditionStatus(t, a.technicalCondition)} icon="check" testID={testID}>
      <DetailList
        items={[
          { label: t('eq.asset.category'), value: t('eq.asset.categoryValue', { category: t(`eq.category.${a.category}` as TranslationKey), state: t(a.categoryActive ? 'eq.category.active' : 'eq.category.inactive') }) },
          { label: t('eq.asset.lifecycle'), value: lifecycleText(t, a.lifecycle) },
          { label: t('eq.asset.condition'), value: conditionStatus(t, a.technicalCondition).label },
          { label: t('eq.asset.usability'), value: usabilityStatus(t, a).label },
          { label: t('eq.asset.operationalEnabled'), value: yes(a.operationalEnabled) },
          { label: t('eq.asset.eligible'), value: yes(a.eligible) },
          { label: t('eq.asset.reserved'), value: yes(a.reserved) },
          { label: t('eq.asset.available'), value: yes(a.available) },
          { label: t('eq.asset.capabilities'), value: a.capabilities.map((c) => t(`eq.capability.${c}` as TranslationKey)).join(', ') || t('em.none') },
          { label: t('eq.asset.steward'), value: a.stewardDepartmentId ? eqRef(a.stewardDepartmentId) : t('eq.asset.noSteward') },
          { label: t('eq.asset.location'), value: a.location ? t('eq.asset.locationValue', { ref: eqRef(a.location.locationId), at: exact(a.location.assignedAt) }) : t('em.none') },
          { label: t('eq.asset.checklistRevision'), value: a.checklistRevisionId ? eqRef(a.checklistRevisionId) : t('em.none') },
          { label: t('eq.asset.transportReference'), value: a.transportReference ?? t('em.none') },
          { label: t('eq.asset.manufacturer'), value: a.manufacturer ?? t('em.none') },
          { label: t('eq.asset.model'), value: a.model ?? t('em.none') },
          { label: t('eq.asset.serialNumber'), value: a.serialNumber ?? t('em.none') },
          { label: t('eq.asset.created'), value: exact(a.createdAt) },
          ...(a.retiredAt ? [{ label: t('eq.asset.retired'), value: exact(a.retiredAt) }] : []),
          { label: t('em.version'), value: String(a.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Maintenance header: kind, task and request status as text, assignment, attempt, evidence references. */
export function RequestHeader({ m, testID }: { readonly m: MaintenanceRequest; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('eq.request.cardTitle', { ref: eqRef(m.requestId), kind: t(`eq.kind.${m.kind}` as TranslationKey) })} status={taskStatus(t, m.taskStatus)} icon="history" testID={testID}>
      <DetailList
        items={[
          { label: t('eq.request.task'), value: taskStatus(t, m.taskStatus).label },
          { label: t('eq.request.status'), value: t(`eq.requestStatus.${m.requestStatus}` as TranslationKey) },
          { label: t('eq.request.priority'), value: t(`eq.priority.${m.priority}` as TranslationKey) },
          { label: t('eq.request.asset'), value: eqRef(m.assetId) },
          { label: t('eq.request.department'), value: eqRef(m.departmentId) },
          { label: t('eq.request.defect'), value: m.defectId ? eqRef(m.defectId) : t('em.none') },
          { label: t('eq.request.attempt'), value: String(m.attempt) },
          {
            label: t('eq.request.assignment'),
            value: m.assignmentStatus ? t('eq.request.assignmentValue', { status: assignmentStatus(t, m.assignmentStatus).label, mine: t(m.assignedToCaller ? 'eq.request.mine' : 'eq.request.notMine') }) : t('em.none'),
          },
          { label: t('eq.request.hold'), value: m.reservationId ? eqRef(m.reservationId) : t('em.none') },
          { label: t('eq.request.inspection'), value: m.inspectionId ? eqRef(m.inspectionId) : t('em.none') },
          { label: t('eq.request.submission'), value: m.submissionId ? eqRef(m.submissionId) : t('em.none') },
          { label: t('eq.request.created'), value: exact(m.createdAt) },
          ...(m.closedAt ? [{ label: t('eq.request.closed'), value: exact(m.closedAt) }] : []),
          { label: t('em.version'), value: String(m.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Runner of the Equipment commands (one submission model; keyed by the authoritative version). */
export function EquipmentRunner({
  choices,
  onChanged,
  onConfirmed,
  runnerKey,
  testID,
}: {
  readonly choices: CommandChoice<EquipmentAction>[];
  readonly onChanged: () => void;
  readonly onConfirmed?: (a: EquipmentAction, r: EquipmentActionResult) => void;
  readonly runnerKey: string;
  readonly testID: string;
}) {
  const api = useEquipmentApi();
  return (
    <EmActionRunner<EquipmentAction, EquipmentActionResult>
      key={runnerKey}
      run={api.run}
      same={sameEquipmentAction}
      choices={choices}
      onConfirmed={onConfirmed ?? onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: EquipmentActionKind | 'complete' | 'cancel' | 'activate' | 'deactivate' | 'approve' | 'reject') => ({ titleKey: `eq.cmd.${kind}.title` as TranslationKey, messageKey: `eq.cmd.${kind}.body` as TranslationKey });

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
