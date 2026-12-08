/**
 * One asset (P16.08-B): detail and its safety / custody commands, the
 * reservations (Operations / Inspection holds, release of the caller's own),
 * the history (events, defects, inspections) with the authorized return to
 * service, inspection recording, the preventive schedule and the creation of
 * maintenance work.
 *
 *  - Every command carries the asset (or schedule) version exactly as last
 *    read; the runner is keyed by that version so a refreshed state starts a
 *    new logical action. Consequential acts ask for confirmation and re-read
 *    immediately before sending.
 *  - A defect or restriction never offers an override: the only way back to
 *    SERVICEABLE is a new positive inspection AND the separate restoration by
 *    another authorized person (stated on screen; the server decides).
 *  - Reservation ≠ availability ≠ use: the phase of each reservation (held,
 *    in use, planned) is shown as returned; other domains' reservations are
 *    shown but never released here.
 * See docs/p16-08/EQUIPMENT_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import type { LocalDate } from '@/design-system/components/forms/date-time-values';
import { DateField, NumericField } from '@/design-system/components/forms/ParsedFields';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { equipmentScreens } from '../equipment-access';
import { useEquipmentApi, type EquipmentAction, type LocationDraft } from '../equipment-api';
import {
  CREATE_KINDS,
  DEFECT_SEVERITIES,
  DESCRIPTION_MAX,
  HISTORY_KINDS,
  OUTCOMES,
  RESTRICTION_REASONS,
  type Asset,
  type AssetEvent,
  type AssetHistoryKind,
  type CreateKind,
  type DefectEntry,
  type DefectSeverity,
  type InspectionEntry,
  type Occurrence,
  type Outcome,
  type PreventiveSchedule,
  type Reservation,
  type RestrictionReason,
} from '../equipment-contracts';
import { assetCommands, eqRef, inspectionHolds, phaseStatus, releaseOffered, reservePurposes, restoreOffered } from '../equipment-presentation';
import { MaintenanceRowView, uuidError } from './EquipmentHomeScreens';
import { AssetHeader, confirmOf, EquipmentRunner, IdFrame, Rules, WithAsset, type EquipmentNav } from './EquipmentShared';

type Choice = CommandChoice<EquipmentAction>;
type Props = { readonly nav: EquipmentNav; readonly assetId: string | undefined };
const onAsset = (a: Asset) => ({ assetId: a.assetId, version: a.version });

// ---------------------------------------------------------------- detail

export function EquipmentAssetScreen({ nav, assetId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={assetId} screen="asset" title={t('eq.asset.title')} subtitle={t('eq.asset.scope')} testID="screen-eq-asset">
      {(id) => (
        <WithAsset key={id} assetId={id} testID="eq-asset">
          {(a, refresh) => (
            <View style={{ gap: 16 }}>
              <AssetHeader a={a} testID="eq-asset-header" />
              <AssetCommands a={a} onChanged={refresh} />
              <AssetLinks nav={nav} a={a} />
            </View>
          )}
        </WithAsset>
      )}
    </IdFrame>
  );
}

function AssetLinks({ nav, a }: { readonly nav: EquipmentNav; readonly a: Asset }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const s = equipmentScreens(p);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 8 }} accessibilityRole="list" testID="eq-asset-links">
        {s.reservations ? <ListRow title={t('eq.reservations.title')} subtitle={t('eq.reservations.subtitle')} icon="calendar" onPress={() => nav.reservations(a.assetId)} testID="eq-asset-link-reservations" /> : null}
        {s.history ? <ListRow title={t('eq.history.title')} subtitle={t('eq.history.subtitle')} icon="history" onPress={() => nav.history(a.assetId)} testID="eq-asset-link-history" /> : null}
        {s.inspection && a.lifecycle !== 'RETIRED' ? <ListRow title={t('eq.inspection.title')} subtitle={t('eq.inspection.subtitle')} icon="verified" onPress={() => nav.inspection(a.assetId)} testID="eq-asset-link-inspection" /> : null}
        {s.schedule ? <ListRow title={t('eq.schedule.title')} subtitle={t('eq.schedule.subtitle')} icon="clock" onPress={() => nav.schedule(a.assetId)} testID="eq-asset-link-schedule" /> : null}
        {s.createMaintenance && assetCommands(p, a).includes('createMaintenance') ? <ListRow title={t('eq.newMaintenance.title')} subtitle={t('eq.newMaintenance.subtitle')} icon="add" onPress={() => nav.newMaintenance(a.assetId)} testID="eq-asset-link-new-maintenance" /> : null}
      </View>
      {s.maintenance ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('eq.asset.maintenanceTitle')} />
          <EmPagedList
            fetchPage={api.maintenancePage({ assetId: a.assetId, departmentId: null })}
            getKey={(m) => m.requestId}
            queryKey={`eq-asset-maintenance|${a.assetId}|${a.version}`}
            renderItem={(m) => <MaintenanceRowView m={m} onPress={s.maintenanceRequest ? () => nav.request(m.requestId) : undefined} />}
            emptyTitle={t('eq.maintenance.emptyTitle')}
            emptyBody={t('eq.asset.noMaintenance')}
            testID="eq-asset-maintenance"
          />
        </View>
      ) : null}
    </View>
  );
}

function AssetCommands({ a, onChanged }: { readonly a: Asset; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const offered = assetCommands(p, a);
  // Nothing is pre-selected: severity, reason and the target department are explicit choices.
  const [severity, setSeverity] = useState<DefectSeverity | null>(null);
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState<RestrictionReason | null>(null);
  const [steward, setSteward] = useState('');
  const [loc, setLoc] = useState({ buildingId: '', floorId: '', roomId: '', departmentId: '', wardId: '' });
  const v = onAsset(a);
  const choices: Choice[] = [];
  const rules: TranslationKey[] = [];
  const text = description.trim();
  if (offered.includes('reportDefect') && severity && text !== '' && [...text].length <= DESCRIPTION_MAX) choices.push({ action: { kind: 'reportDefect', ...v, severity, description: text }, labelKey: 'eq.cmd.reportDefect', primary: true, confirm: null, testID: 'eq-cmd-report-defect' });
  if (offered.includes('reportDefect')) rules.push('eq.rule.defectInvalidates');
  if (offered.includes('restrict') && reason) choices.push({ action: { kind: 'restrict', ...v, reason }, labelKey: 'eq.cmd.restrict', primary: false, confirm: confirmOf('restrict'), testID: 'eq-cmd-restrict' });
  if (offered.includes('restrict')) rules.push('eq.rule.restrictKeepsHold');
  if (offered.includes('activate')) choices.push({ action: { kind: 'setActivation', ...v, active: true }, labelKey: 'eq.cmd.activate', primary: false, confirm: confirmOf('activate'), testID: 'eq-cmd-activate' });
  if (offered.includes('deactivate')) choices.push({ action: { kind: 'setActivation', ...v, active: false }, labelKey: 'eq.cmd.deactivate', primary: false, confirm: confirmOf('deactivate'), testID: 'eq-cmd-deactivate' });
  if (offered.includes('retire')) choices.push({ action: { kind: 'retire', ...v }, labelKey: 'eq.cmd.retire', primary: false, confirm: confirmOf('retire'), testID: 'eq-cmd-retire' });
  if (offered.includes('assignSteward') && isBackendUuid(steward.trim())) choices.push({ action: { kind: 'assignSteward', ...v, departmentId: steward.trim() }, labelKey: 'eq.cmd.assignSteward', primary: false, confirm: confirmOf('assignSteward'), testID: 'eq-cmd-assign-steward' });
  const parts = Object.fromEntries(Object.entries(loc).filter(([, x]) => x.trim() !== '').map(([k, x]) => [k, x.trim()]));
  const partsOk = Object.values(parts).every((x) => isBackendUuid(x));
  if (offered.includes('relocate') && Object.keys(parts).length > 0 && partsOk) choices.push({ action: { kind: 'relocate', ...v, location: parts as LocationDraft }, labelKey: 'eq.cmd.relocate', primary: false, confirm: confirmOf('relocate'), testID: 'eq-cmd-relocate' });
  if (offered.includes('relocate') && a.location !== null) choices.push({ action: { kind: 'relocate', ...v, location: null }, labelKey: 'eq.cmd.closeLocation', primary: false, confirm: confirmOf('relocate'), testID: 'eq-cmd-close-location' });
  if (offered.some((x) => x === 'retire' || x === 'activate' || x === 'deactivate' || x === 'assignSteward' || x === 'relocate')) rules.push('eq.rule.custodyNeedsNoHold');
  if (a.reserved && canOp(p, 'retireEquipmentAsset')) rules.push('eq.rule.reservedBlocksCustody');
  if (a.lifecycle === 'RETIRED') rules.push('eq.rule.retiredTerminal');
  if (a.technicalCondition !== 'SERVICEABLE' && a.lifecycle !== 'RETIRED') rules.push('eq.rule.noOverride');
  return (
    <View style={{ gap: 12 }} testID="eq-asset-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('eq.asset.commandsHint')} />
      {offered.includes('reportDefect') ? (
        <View style={{ gap: 8 }} testID="eq-defect-form">
          <RadioGroup<DefectSeverity>
            label={t('eq.form.severity')}
            layout="chips"
            options={DEFECT_SEVERITIES.map((x) => ({ value: x, label: t(`eq.severity.${x}` as TranslationKey) }))}
            value={severity}
            onChange={setSeverity}
            testID="eq-defect-severity"
          />
          <TextField label={t('eq.form.defectDescription')} value={description} onChangeText={setDescription} maxLength={DESCRIPTION_MAX} testID="eq-defect-description" />
        </View>
      ) : null}
      {offered.includes('restrict') ? (
        <RadioGroup<RestrictionReason>
          label={t('eq.form.restrictionReason')}
          layout="chips"
          options={RESTRICTION_REASONS.map((x) => ({ value: x, label: t(`eq.restriction.${x}` as TranslationKey) }))}
          value={reason}
          onChange={setReason}
          testID="eq-restrict-reason"
        />
      ) : null}
      {offered.includes('assignSteward') ? <TextField label={t('eq.form.stewardDepartmentId')} value={steward} onChangeText={setSteward} maxLength={36} errorText={uuidError(t, steward)} testID="eq-steward-department" /> : null}
      {offered.includes('relocate') ? (
        <View style={{ gap: 8 }} testID="eq-relocate-form">
          {(['buildingId', 'floorId', 'roomId', 'departmentId', 'wardId'] as const).map((k) => (
            <TextField key={k} label={t(`eq.form.location.${k}` as TranslationKey)} value={loc[k]} onChangeText={(x) => setLoc({ ...loc, [k]: x })} optional maxLength={36} errorText={uuidError(t, loc[k])} testID={`eq-relocate-${k}`} />
          ))}
        </View>
      ) : null}
      <Rules keys={rules} testID="eq-asset-rules" />
      {choices.length === 0 ? <Caption testID="eq-asset-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${a.version}|${severity ?? ''}|${text}|${reason ?? ''}|${steward}|${JSON.stringify(parts)}`} choices={choices} onChanged={onChanged} testID="eq-asset-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- reservations

export function EquipmentReservationsScreen({ nav, assetId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={assetId} screen="reservations" title={t('eq.reservations.title')} subtitle={t('eq.reservations.scope')} testID="screen-eq-reservations">
      {(id) => <ReservationsBody assetId={id} />}
    </IdFrame>
  );
}

export function ReservationRow({ r, selected, onPress }: { readonly r: Reservation; readonly selected?: boolean; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const window = r.startsAt && r.endsAt ? t('eq.reservation.window', { from: exact(r.startsAt), until: exact(r.endsAt) }) : t('eq.reservation.immediate');
  return (
    <ListRow
      title={t('eq.reservation.rowTitle', { ref: eqRef(r.reservationId), purpose: t(`eq.purpose.${r.purpose}` as TranslationKey) })}
      subtitle={t('eq.reservation.rowSubtitle', { window, reserved: exact(r.reservedAt), mine: t(r.heldByCaller ? 'eq.reservation.mine' : 'eq.reservation.notMine') })}
      meta={selected ? t('eq.selected') : r.startedAt ? t('eq.reservation.startedAt', { at: exact(r.startedAt) }) : undefined}
      status={phaseStatus(t, r.phase)}
      icon="calendar"
      onPress={onPress}
      testID={`eq-reservation-${r.reservationId}`}
    />
  );
}

function ReservationsBody({ assetId }: { readonly assetId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [selected, setSelected] = useState<string | null>(null);
  const reader = canOp(p, 'getEquipmentAsset');
  const list = (a: Asset | null) => (
    <EmPagedList<Reservation>
      fetchPage={api.reservationsPage(assetId)}
      getKey={(r) => r.reservationId}
      queryKey={`eq-reservations|${assetId}|${a?.version ?? ''}`}
      renderItem={(r) => <ReservationRow r={r} selected={selected === r.reservationId} onPress={a && releaseOffered(p, r) ? () => setSelected(r.reservationId) : undefined} />}
      emptyTitle={t('eq.reservations.emptyTitle')}
      emptyBody={t('eq.reservations.emptyBody')}
      testID="eq-reservations"
    />
  );
  if (!reader) return list(null);
  return (
    <WithAsset assetId={assetId} testID="eq-reservations-asset">
      {(a, refresh) => {
        const purposes = reservePurposes(p, a);
        const choices: Choice[] = purposes.map((purpose) => ({ action: { kind: 'reserve', ...onAsset(a), purpose }, labelKey: `eq.cmd.reserve.${purpose}` as TranslationKey, primary: purpose === 'OPERATIONS', confirm: null, testID: `eq-cmd-reserve-${purpose.toLowerCase()}` }));
        if (selected) choices.push({ action: { kind: 'release', ...onAsset(a), reservationId: selected }, labelKey: 'eq.cmd.release', primary: false, confirm: confirmOf('release'), testID: 'eq-cmd-release' });
        return (
          <View style={{ gap: 12 }}>
            <InlineMessage tone="info" message={t('eq.reservations.state', { reserved: t(a.reserved ? 'em.yes' : 'em.no'), available: t(a.available ? 'em.yes' : 'em.no') })} testID="eq-reservations-state" />
            <Rules keys={['eq.rule.reservationNotAvailability', 'eq.rule.ownDomainReleases', ...(a.lifecycle === 'ACTIVE' && purposes.length === 0 && !a.reserved ? (['eq.rule.operationsNeedsUsable'] as TranslationKey[]) : [])]} testID="eq-reservations-rules" />
            {list(a)}
            {choices.length > 0 ? <EquipmentRunner runnerKey={`${a.version}|${selected ?? ''}`} choices={choices} onChanged={() => { setSelected(null); refresh(); }} testID="eq-reservations-actions" /> : null}
          </View>
        );
      }}
    </WithAsset>
  );
}

// ---------------------------------------------------------------- history and restoration

export function EquipmentHistoryScreen({ nav, assetId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={assetId} screen="history" title={t('eq.history.title')} subtitle={t('eq.history.scope')} testID="screen-eq-history">
      {(id) => <HistoryBody assetId={id} />}
    </IdFrame>
  );
}

function HistoryBody({ assetId }: { readonly assetId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [kind, setKind] = useState<AssetHistoryKind>('event');
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup<AssetHistoryKind> label={t('eq.history.kind')} layout="chips" options={HISTORY_KINDS.map((k) => ({ value: k, label: t(`eq.history.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="eq-history-kind" />
      {kind === 'event' ? <EventList assetId={assetId} /> : null}
      {kind === 'defect' ? <DefectList assetId={assetId} /> : null}
      {kind === 'inspection' ? canOp(p, 'getEquipmentAsset') && canOp(p, 'restoreEquipmentService') ? <WithAsset assetId={assetId} testID="eq-history-asset">{(a, refresh) => <InspectionList assetId={assetId} asset={a} onChanged={refresh} />}</WithAsset> : <InspectionList assetId={assetId} asset={null} onChanged={() => undefined} /> : null}
    </View>
  );
}

function EventList({ assetId }: { readonly assetId: string }) {
  const { t } = useI18n();
  const api = useEquipmentApi();
  const exact = useExactTimeText();
  const facts = (e: AssetEvent) =>
    [
      e.facts.reason ? t('eq.event.reason', { reason: e.facts.reason }) : null,
      e.facts.reservationState ? t('eq.event.reservationState', { state: t(`eq.reservationState.${e.facts.reservationState}` as TranslationKey) }) : null,
      e.facts.attentionRequired ? t('eq.event.attentionRequired') : null,
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <EmPagedList<AssetEvent>
      fetchPage={api.historyPage('event')(assetId)}
      getKey={(e) => e.eventId}
      queryKey={`eq-history-event|${assetId}`}
      renderItem={(e) => (
        <ListRow
          title={t('eq.event.title', { type: e.eventType })}
          subtitle={[exact(e.occurredAt), facts(e)].filter(Boolean).join(' · ')}
          status={e.facts.attentionRequired ? { label: t('eq.event.attention'), tone: 'warning' } : undefined}
          icon="history"
          testID={`eq-event-${e.eventId}`}
        />
      )}
      emptyTitle={t('eq.history.emptyTitle')}
      emptyBody={t('eq.history.emptyBody')}
      testID="eq-history-events"
    />
  );
}

function DefectList({ assetId }: { readonly assetId: string }) {
  const { t } = useI18n();
  const api = useEquipmentApi();
  return (
    <EmPagedList<DefectEntry>
      fetchPage={api.historyPage('defect')(assetId)}
      getKey={(d) => d.defectId}
      queryKey={`eq-history-defect|${assetId}`}
      renderItem={(d) => <DefectRow d={d} />}
      emptyTitle={t('eq.history.emptyTitle')}
      emptyBody={t('eq.history.noDefects')}
      testID="eq-history-defects"
    />
  );
}

export function DefectRow({ d, selected, onPress }: { readonly d: DefectEntry; readonly selected?: boolean; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('eq.defect.title', { ref: eqRef(d.defectId), severity: t(`eq.severity.${d.severity}` as TranslationKey) })}
      subtitle={t('eq.defect.subtitle', { description: d.description, at: exact(d.reportedAt) })}
      meta={selected ? t('eq.selected') : undefined}
      status={d.resolvedAt ? { label: t('eq.defect.resolved'), tone: 'neutral' } : { label: t('eq.defect.open'), tone: 'error' }}
      icon="warning"
      onPress={onPress}
      testID={`eq-defect-${d.defectId}`}
    />
  );
}

function InspectionList({ assetId, asset, onChanged }: { readonly assetId: string; readonly asset: Asset | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const exact = useExactTimeText();
  const [selected, setSelected] = useState<string | null>(null);
  const offered = !!asset && restoreOffered(p, asset);
  const choices: Choice[] = asset && offered && selected ? [{ action: { kind: 'restoreService', ...onAsset(asset), inspectionId: selected }, labelKey: 'eq.cmd.restoreService', primary: true, confirm: confirmOf('restoreService'), testID: 'eq-cmd-restore' }] : [];
  return (
    <View style={{ gap: 12 }}>
      {offered ? <Rules keys={['eq.rule.restoreSeparate', 'eq.rule.restoreEvidence', 'eq.rule.restoreOtherPerson']} testID="eq-restore-rules" /> : null}
      <EmPagedList<InspectionEntry>
        fetchPage={api.historyPage('inspection')(assetId)}
        getKey={(x) => x.inspectionId}
        queryKey={`eq-history-inspection|${assetId}|${asset?.version ?? ''}`}
        renderItem={(x) => (
          <View style={{ gap: 4 }}>
            <ListRow
              title={t('eq.inspectionEntry.title', { ref: eqRef(x.inspectionId), revision: eqRef(x.revisionId) })}
              subtitle={t('eq.inspectionEntry.subtitle', { at: exact(x.inspectedAt), hold: eqRef(x.reservationId) })}
              meta={selected === x.inspectionId ? t('eq.selected') : undefined}
              status={x.passed ? { label: t('eq.inspectionEntry.passed'), tone: 'success' } : { label: t('eq.inspectionEntry.failed'), tone: 'error' }}
              icon="verified"
              onPress={offered && x.passed ? () => setSelected(x.inspectionId) : undefined}
              testID={`eq-inspection-${x.inspectionId}`}
            />
            <Caption>{x.items.map((i) => t('eq.inspectionEntry.item', { code: i.code, outcome: t(`eq.outcome.${i.outcome}` as TranslationKey) })).join(' · ')}</Caption>
          </View>
        )}
        emptyTitle={t('eq.history.emptyTitle')}
        emptyBody={t('eq.history.noInspections')}
        testID="eq-history-inspections"
      />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${asset!.version}|${selected}`} choices={choices} onChanged={() => { setSelected(null); onChanged(); }} testID="eq-restore-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- inspection recording

export function EquipmentInspectionScreen({ nav, assetId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={assetId} screen="inspection" title={t('eq.inspection.title')} subtitle={t('eq.inspection.scope')} testID="screen-eq-inspection">
      {(id) => (
        <WithAsset key={id} assetId={id} testID="eq-inspection-asset">
          {(a, refresh) => <InspectionBody a={a} onChanged={refresh} />}
        </WithAsset>
      )}
    </IdFrame>
  );
}

function InspectionBody({ a, onChanged }: { readonly a: Asset; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useEquipmentApi();
  const [hold, setHold] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Outcome>>({});
  const view = useApiResource(`eq-inspection-checklist|${a.categoryId}|${a.version}`, () => api.checklist(a.categoryId));
  return (
    <View style={{ gap: 12 }}>
      <SectionHeader title={t('eq.inspection.holdTitle')} description={t('eq.inspection.holdHint')} />
      <EmPagedList<Reservation>
        fetchPage={api.reservationsPage(a.assetId)}
        getKey={(r) => r.reservationId}
        queryKey={`eq-inspection-holds|${a.assetId}|${a.version}`}
        renderItem={(r) => <ReservationRow r={r} selected={hold === r.reservationId} onPress={inspectionHolds([r]).length > 0 ? () => setHold(r.reservationId) : undefined} />}
        emptyTitle={t('eq.reservations.emptyTitle')}
        emptyBody={t('eq.inspection.noHold')}
        testID="eq-inspection-holds"
      />
      <ResourceStates view={view} testID="eq-inspection-checklist" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('eq.checklist.none')} />}>
        {(c) =>
          c.checklist ? (
            <View style={{ gap: 8 }} testID="eq-inspection-form">
              <Caption testID="eq-inspection-revision">{t('eq.inspection.revision', { revision: c.checklist.revision })}</Caption>
              {c.checklist.items.map((item) => (
                <RadioGroup<Outcome>
                  key={item.code}
                  label={t(item.mandatory ? 'eq.inspection.itemMandatory' : 'eq.inspection.itemOptional', { label: item.label })}
                  layout="chips"
                  options={OUTCOMES.map((o) => ({ value: o, label: t(`eq.outcome.${o}` as TranslationKey) }))}
                  value={results[item.code] ?? null}
                  onChange={(o) => setResults({ ...results, [item.code]: o })}
                  testID={`eq-inspection-item-${item.code}`}
                />
              ))}
              <Rules keys={['eq.rule.missingIsNotTested', 'eq.rule.mandatoryBlocks', 'eq.rule.inspectionNotRestoration']} testID="eq-inspection-rules" />
              {hold ? (
                <EquipmentRunner
                  runnerKey={`${a.version}|${hold}|${JSON.stringify(results)}`}
                  choices={[{ action: { kind: 'recordInspection', ...onAsset(a), reservationId: hold, revisionId: c.checklist.revisionId, results }, labelKey: 'eq.cmd.recordInspection', primary: true, confirm: null, testID: 'eq-cmd-record-inspection' }]}
                  onChanged={() => {
                    setHold(null);
                    setResults({});
                    onChanged();
                  }}
                  testID="eq-inspection-actions"
                />
              ) : (
                <Caption testID="eq-inspection-select-hold">{t('eq.inspection.selectHold')}</Caption>
              )}
            </View>
          ) : (
            <InlineMessage tone="warning" message={t('eq.checklist.none')} testID="eq-inspection-no-checklist" />
          )
        }
      </ResourceStates>
    </View>
  );
}

// ---------------------------------------------------------------- preventive schedule

export function EquipmentScheduleScreen({ nav, assetId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={assetId} screen="schedule" title={t('eq.schedule.title')} subtitle={t('eq.schedule.scope')} testID="screen-eq-schedule">
      {(id) => <ScheduleBody assetId={id} />}
    </IdFrame>
  );
}

function ScheduleBody({ assetId }: { readonly assetId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  const view = useApiResource(`eq-schedule|${assetId}|${token}`, () => api.schedule(assetId));
  const configure = canOp(p, 'configureEquipmentPreventiveSchedule');
  return (
    <ResourceStates
      view={view}
      testID="eq-schedule"
      notFound={
        <View style={{ gap: 12 }}>
          <NotificationBanner tone="info" title={t('eq.schedule.noneTitle')} message={t('eq.schedule.noneBody')} testID="eq-schedule-none" />
          {configure ? <ConfigureSchedule assetId={assetId} current={null} onChanged={refresh} /> : null}
        </View>
      }
    >
      {(s) => (
        <View style={{ gap: 12 }}>
          <ScheduleCard s={s} />
          {configure ? <ConfigureSchedule assetId={assetId} current={s} onChanged={refresh} /> : null}
          {canOp(p, 'generateEquipmentPreventiveOccurrence') ? <GenerateOccurrence s={s} onChanged={refresh} /> : null}
          {canOp(p, 'listEquipmentPreventiveOccurrences') ? (
            <View style={{ gap: 8 }}>
              <SectionHeader title={t('eq.schedule.occurrencesTitle')} />
              <EmPagedList<Occurrence>
                fetchPage={api.occurrencesPage(s.scheduleId)}
                getKey={(o) => o.occurrenceId}
                queryKey={`eq-occurrences|${s.scheduleId}|${token}`}
                renderItem={(o) => <ListRow title={t('eq.occurrence.title', { date: o.dueDate })} subtitle={t('eq.occurrence.subtitle', { request: eqRef(o.requestId), revision: eqRef(o.revisionId) })} icon="calendar" testID={`eq-occurrence-${o.occurrenceId}`} />}
                emptyTitle={t('eq.schedule.noOccurrencesTitle')}
                emptyBody={t('eq.schedule.noOccurrencesBody')}
                testID="eq-occurrences"
              />
            </View>
          ) : null}
          {canOp(p, 'listEquipmentPreventiveScheduleRevisions') ? (
            <View style={{ gap: 8 }}>
              <SectionHeader title={t('eq.schedule.revisionsTitle')} />
              <EmPagedList<PreventiveSchedule>
                fetchPage={api.scheduleRevisionsPage(s.scheduleId)}
                getKey={(r) => r.revisionId}
                queryKey={`eq-schedule-revisions|${s.scheduleId}|${token}`}
                renderItem={(r) => <ListRow title={t('eq.schedule.revisionTitle', { ref: eqRef(r.revisionId), version: r.version })} subtitle={t('eq.schedule.window', { start: r.startDate, end: r.endDate, days: r.intervalDays, zone: r.timeZone })} status={r.active ? { label: t('eq.schedule.active'), tone: 'success' } : { label: t('eq.schedule.inactive'), tone: 'neutral' }} icon="history" testID={`eq-schedule-revision-${r.revisionId}`} />}
                emptyTitle={t('eq.history.emptyTitle')}
                emptyBody={t('eq.history.emptyBody')}
                testID="eq-schedule-revisions"
              />
            </View>
          ) : null}
        </View>
      )}
    </ResourceStates>
  );
}

function ScheduleCard({ s }: { readonly s: PreventiveSchedule }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('eq.schedule.cardTitle')} status={s.active ? { label: t('eq.schedule.active'), tone: 'success' } : { label: t('eq.schedule.inactive'), tone: 'neutral' }} icon="clock" testID="eq-schedule-card">
      <DetailList
        items={[
          { label: t('eq.schedule.window.label'), value: t('eq.schedule.window', { start: s.startDate, end: s.endDate, days: s.intervalDays, zone: s.timeZone }) },
          { label: t('eq.schedule.department'), value: eqRef(s.departmentId) },
          { label: t('eq.schedule.revised'), value: exact(s.revisedAt) },
          { label: t('em.version'), value: String(s.version) },
        ]}
      />
    </InfoCard>
  );
}

function ConfigureSchedule({ assetId, current, onChanged }: { readonly assetId: string; readonly current: PreventiveSchedule | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [department, setDepartment] = useState('');
  const [active, setActive] = useState<'true' | 'false' | null>(null);
  const [start, setStart] = useState<LocalDate | null>(null);
  const [end, setEnd] = useState<LocalDate | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const ok = isBackendUuid(department.trim()) && active !== null && start !== null && end !== null && start < end && days !== null && Number.isInteger(days) && days >= 1;
  const choices: Choice[] = ok
    ? [{ action: { kind: 'configureSchedule', assetId, version: current?.version ?? 0, departmentId: department.trim(), active: active === 'true', startDate: start!, endDate: end!, intervalDays: days! }, labelKey: 'eq.cmd.configureSchedule', primary: true, confirm: confirmOf('configureSchedule'), testID: 'eq-cmd-configure-schedule' }]
    : [];
  return (
    <View style={{ gap: 8 }} testID="eq-configure-schedule">
      <SectionHeader title={t(current ? 'eq.schedule.reviseTitle' : 'eq.schedule.createTitle')} description={t('eq.schedule.configureHint')} />
      <TextField label={t('eq.form.departmentId')} value={department} onChangeText={setDepartment} required maxLength={36} errorText={uuidError(t, department)} testID="eq-schedule-department" />
      <RadioGroup<'true' | 'false'>
        label={t('eq.form.scheduleActive')}
        layout="chips"
        options={[
          { value: 'true', label: t('eq.schedule.active') },
          { value: 'false', label: t('eq.schedule.inactive') },
        ]}
        value={active}
        onChange={setActive}
        requirement="required"
        testID="eq-schedule-active"
      />
      <DateField label={t('eq.form.startDate')} value={start} onChange={setStart} required testID="eq-schedule-start" />
      <DateField label={t('eq.form.endDate')} value={end} onChange={setEnd} required errorText={start && end && start >= end ? t('eq.form.endAfterStart') : undefined} testID="eq-schedule-end" />
      <NumericField label={t('eq.form.intervalDays')} value={days} onChange={setDays} integer min={1} required testID="eq-schedule-interval" />
      <Rules keys={['eq.rule.scheduleHalfOpen', 'eq.rule.scheduleNotProof']} testID="eq-schedule-rules" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${current?.version ?? 0}|${department}|${active}|${start}|${end}|${days}`} choices={choices} onChanged={onChanged} testID="eq-schedule-actions" /> : null}
    </View>
  );
}

function GenerateOccurrence({ s, onChanged }: { readonly s: PreventiveSchedule; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [due, setDue] = useState<LocalDate | null>(null);
  const choices: Choice[] = due ? [{ action: { kind: 'generateOccurrence', assetId: s.assetId, scheduleId: s.scheduleId, version: s.version, dueDate: due }, labelKey: 'eq.cmd.generateOccurrence', primary: true, confirm: null, testID: 'eq-cmd-generate' }] : [];
  return (
    <View style={{ gap: 8 }} testID="eq-generate">
      <SectionHeader title={t('eq.schedule.generateTitle')} description={t('eq.schedule.generateHint', { zone: s.timeZone })} />
      <DateField label={t('eq.form.dueDate')} value={due} onChange={setDue} required testID="eq-generate-due" />
      <Rules keys={['eq.rule.generateSameDate']} testID="eq-generate-rules" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${s.version}|${due}`} choices={choices} onChanged={onChanged} testID="eq-generate-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- new maintenance request

export function EquipmentNewMaintenanceScreen({ nav, assetId }: Props) {
  const { t } = useI18n();
  return (
    <IdFrame nav={nav} id={assetId} screen="createMaintenance" title={t('eq.newMaintenance.title')} subtitle={t('eq.newMaintenance.scope')} testID="screen-eq-new-maintenance">
      {(id) => (
        <WithAsset key={id} assetId={id} testID="eq-new-maintenance-asset">
          {(a) => <NewMaintenanceForm nav={nav} a={a} />}
        </WithAsset>
      )}
    </IdFrame>
  );
}

function NewMaintenanceForm({ nav, a }: { readonly nav: EquipmentNav; readonly a: Asset }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [kind, setKind] = useState<CreateKind | null>(null);
  const [defect, setDefect] = useState<string | null>(null);
  if (a.stewardDepartmentId === null || a.lifecycle === 'RETIRED') return <InlineMessage tone="warning" message={t('eq.newMaintenance.needsSteward')} testID="eq-new-maintenance-unavailable" />;
  const ready = kind === 'INSPECTION' || (kind === 'CORRECTIVE' && defect !== null);
  const choices: Choice[] = ready
    ? [{ action: { kind: 'createMaintenance', ...onAsset(a), departmentId: a.stewardDepartmentId, maintenanceKind: kind!, defectId: kind === 'CORRECTIVE' ? defect : null }, labelKey: 'eq.cmd.createMaintenance', primary: true, confirm: null, testID: 'eq-cmd-create-maintenance' }]
    : [];
  return (
    <View style={{ gap: 12 }} testID="eq-new-maintenance-form">
      <InlineMessage tone="info" message={t('eq.newMaintenance.department', { ref: eqRef(a.stewardDepartmentId) })} testID="eq-new-maintenance-department" />
      <RadioGroup<CreateKind>
        label={t('eq.form.maintenanceKind')}
        layout="chips"
        options={CREATE_KINDS.map((k) => ({ value: k, label: t(`eq.kind.${k}` as TranslationKey) }))}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setDefect(null);
        }}
        requirement="required"
        testID="eq-new-maintenance-kind"
      />
      {kind === 'CORRECTIVE' ? (
        canOp(p, 'listEquipmentAssetHistory') ? (
          <View style={{ gap: 8 }}>
            <SectionHeader title={t('eq.newMaintenance.defectTitle')} description={t('eq.newMaintenance.defectHint')} />
            <EmPagedList<DefectEntry>
              fetchPage={api.historyPage('defect')(a.assetId)}
              getKey={(d) => d.defectId}
              queryKey={`eq-new-maintenance-defects|${a.assetId}`}
              renderItem={(d) => <DefectRow d={d} selected={defect === d.defectId} onPress={d.resolvedAt === null ? () => setDefect(d.defectId) : undefined} />}
              emptyTitle={t('eq.history.emptyTitle')}
              emptyBody={t('eq.history.noDefects')}
              testID="eq-new-maintenance-defects"
            />
          </View>
        ) : (
          <InlineMessage tone="warning" message={t('eq.newMaintenance.defectsUnreadable')} testID="eq-new-maintenance-no-history" />
        )
      ) : null}
      <Rules keys={['eq.rule.oneOpenWork', 'eq.rule.correctiveNeedsDefect']} testID="eq-new-maintenance-rules" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${a.version}|${kind}|${defect ?? ''}`} choices={choices} onChanged={() => nav.asset(a.assetId)} onConfirmed={(_, r) => nav.request(r.id)} testID="eq-new-maintenance-actions" /> : null}
    </View>
  );
}
