/**
 * Shifts, readiness and recovery (P16.07-A).
 *
 *  - Activation: an ELIGIBLE crew (server `eligible`) and an OFF_DUTY,
 *    active vehicle, sent with the vehicle `version` as read.
 *  - Readiness: the crew records the equipment checklist and the cleaning /
 *    restocking attestations (evidence), then asks the server to EVALUATE
 *    readiness. The screen shows the availability the server returns
 *    afterwards; it never concludes readiness itself, and neither a vehicle,
 *    a crew, an active shift nor an attestation implies it.
 *  - Recovery: after a mission, renewed availability only through the
 *    recovery inspection and the server's `readyForConfirmation`, then the
 *    explicit recovery confirmation.
 * Shift times are shown in the hospital zone (the record's own `timeZone`
 * is stated if it differs) with the exact UTC instant.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText, usePageFailureText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useHospitalZone, ZoneMismatchNotice } from '../../ops/OpsShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { ambulanceScreens } from '../ambulance-access';
import { sameAmbulanceAction, useAmbulanceApi, type AmbulanceAction, type AmbulanceActionResult } from '../ambulance-api';
import {
  CHECK_RESULTS,
  SHIFT_STATES,
  type AmbulanceCrew,
  type AmbulanceInspection,
  type AmbulanceRecovery,
  type AmbulanceShift,
  type AmbulanceVehicle,
  type CheckResult,
  type ChecklistRequirement,
  type InspectionItem,
  type ShiftState,
} from '../ambulance-contracts';
import {
  availabilityStatus,
  checkResultStatus,
  EMPTY_DRAFT,
  inspectionEvidence,
  recoveryCommands,
  shiftCommands,
  shiftLeadContext,
  shiftLeadNotice,
  shiftStatus,
  type InspectionDraft,
  type ShiftLeadContext,
} from '../ambulance-presentation';
import { AmbulanceScreen, lookupCode, ShiftRow, useCrewLookup, useVehicleLookup, type AmbulanceNav } from './AmbulanceShared';
import { useMissionCrewRole } from './MissionShared';

type Choice = CommandChoice<AmbulanceAction>;

// ---------------------------------------------------------------- list

export function AmbulanceShiftsScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).shifts;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.shifts.title')} subtitle={t('em.shifts.scope')} testID="screen-ambulance-shifts">
      {allowed ? <Shifts nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function Shifts({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const vehicles = useVehicleLookup(p);
  const crews = useCrewLookup(p);
  const [state, setState] = useState<ShiftState>('CURRENT');
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup<ShiftState> label={t('em.shifts.filter')} layout="chips" options={SHIFT_STATES.map((s) => ({ value: s, label: t(`em.shiftFilter.${s}` as TranslationKey) }))} value={state} onChange={setState} testID="ambulance-shifts-state" />
      <EmPagedList<AmbulanceShift>
        fetchPage={api.shiftsPage({ state, vehicleId: null, crewId: null })}
        getKey={(s) => s.shiftId}
        queryKey={`amb-shifts|${state}`}
        renderItem={(s) => (
          <ShiftRow
            shift={s}
            vehicleCode={lookupCode(vehicles, (v) => v.vehicleId === s.vehicleId, s.vehicleId)}
            crewCode={lookupCode(crews, (c) => c.crewId === s.crewId, s.crewId)}
            onOpen={() => nav.shift(s.shiftId)}
            testID={`ambulance-shift-${s.shiftId}`}
          />
        )}
        emptyTitle={t('em.shifts.emptyTitle')}
        emptyBody={t('em.shifts.emptyBody')}
        testID="ambulance-shifts"
      />
    </View>
  );
}

// ---------------------------------------------------------------- activation

export function AmbulanceActivateShiftScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).activateShift;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.activate.title')} subtitle={t('em.activate.scope')} testID="screen-ambulance-activate">
      {allowed ? <ActivateForm nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function ActivateForm({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const failureText = usePageFailureText();
  const [token, setToken] = useState(0);
  const crews = useAllPages<AmbulanceCrew>({ fetchPage: api.crewsPage('ACTIVE'), getKey: (c) => c.crewId, queryKey: `amb-activate-crews|${token}` });
  const vehicles = useAllPages<AmbulanceVehicle>({
    fetchPage: api.vehiclesPage({ state: 'ACTIVE', availability: 'OFF_DUTY', typeId: null }),
    getKey: (v) => v.vehicleId,
    queryKey: `amb-activate-vehicles|${token}`,
  });
  const [crewId, setCrewId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const eligible = crews.status === 'ready' ? crews.items.filter((c) => c.eligible && !c.retiredAt) : [];
  const ineligible = crews.status === 'ready' ? crews.items.length - eligible.length : 0;
  const offDuty = vehicles.status === 'ready' ? vehicles.items.filter((v) => v.availability === 'OFF_DUTY' && !v.retiredAt) : [];
  const vehicle = offDuty.find((v) => v.vehicleId === vehicleId) ?? null;
  const crew = eligible.find((c) => c.crewId === crewId) ?? null;
  const action: AmbulanceAction | null = vehicle && crew ? { kind: 'activateShift', vehicleId: vehicle.vehicleId, crewId: crew.crewId, version: vehicle.version } : null;
  for (const view of [crews, vehicles]) {
    if (view.status === 'error') {
      const f = failureText(view.error);
      return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.retry} testID="ambulance-activate-error" />;
    }
  }
  return (
    <View style={{ gap: 12 }} testID="ambulance-activate-form">
      <SelectField
        label={t('em.activate.crew')}
        requirement="required"
        options={eligible.map((c) => ({ value: c.crewId, label: c.code, description: c.label }))}
        value={crewId}
        onChange={setCrewId}
        loading={crews.status === 'loading'}
        helperText={crews.status === 'ready' && eligible.length === 0 ? t('em.activate.noCrew') : undefined}
        testID="ambulance-activate-crew"
      />
      {ineligible > 0 ? <Caption testID="ambulance-activate-ineligible">{t('em.activate.ineligible', { count: ineligible })}</Caption> : null}
      <SelectField
        label={t('em.activate.vehicle')}
        requirement="required"
        options={offDuty.map((v) => ({ value: v.vehicleId, label: v.code, description: v.label }))}
        value={vehicleId}
        onChange={setVehicleId}
        loading={vehicles.status === 'loading'}
        helperText={vehicles.status === 'ready' && offDuty.length === 0 ? t('em.activate.noVehicle') : undefined}
        testID="ambulance-activate-vehicle"
      />
      {(crews.status === 'ready' && crews.truncated) || (vehicles.status === 'ready' && vehicles.truncated) ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      <Caption>{t('em.activate.notReady')}</Caption>
      {action ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[{ action, labelKey: 'em.cmd.activateShift', primary: true, confirm: null, testID: 'ambulance-activate-submit' }]}
          onConfirmed={(_, r) => nav.shift(r.id)}
          onRefresh={() => setToken((x) => x + 1)}
          refreshing={false}
          testID="ambulance-activate-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- shift detail

export function AmbulanceShiftScreen({ nav, shiftId }: { readonly nav: AmbulanceNav; readonly shiftId: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const valid = isBackendUuid(shiftId) && ambulanceScreens(p).shift;
  return (
    <AmbulanceScreen nav={nav} allowed={valid} title={t('em.shift.title')} testID="screen-ambulance-shift">
      {valid ? <ShiftDetail nav={nav} shiftId={shiftId as string} /> : null}
    </AmbulanceScreen>
  );
}

function ShiftDetail({ nav, shiftId }: { readonly nav: AmbulanceNav; readonly shiftId: string }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const canShift = canOp(p, 'getAmbulanceShift');
  const view = useApiResource(canShift ? `amb-shift|${shiftId}` : null, () => api.shift(shiftId));
  // P16.08 (FCM:44, ATH:44): the shift lead from the server context (own record + CURRENT crew rows).
  const crew = useMissionCrewRole(p, view.status === 'ready' ? view.data.crewId : null);
  const lead: ShiftLeadContext = canShift && view.status === 'loading' ? 'loading' : shiftLeadContext(crew);
  const refresh = () => {
    if (canShift) view.reload();
    setToken((x) => x + 1);
  };
  return (
    <View style={{ gap: 16 }}>
      {canShift ? (
        <ResourceStates view={view} testID="ambulance-shift" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.shift.notFound')} testID="ambulance-shift-not-found" />}>
          {(shift) => <ShiftBody nav={nav} shift={shift} token={token} lead={lead} onRefresh={refresh} />}
        </ResourceStates>
      ) : (
        <InlineMessage tone="info" message={t('em.shift.noShiftRead')} testID="ambulance-shift-no-read" />
      )}
      {canOp(p, 'listAmbulanceInspections') ? <Inspections key={`i|${token}`} shiftId={shiftId} /> : null}
      {canOp(p, 'getAmbulanceRecovery') ? <Recovery key={`r|${shiftId}`} shiftId={shiftId} token={token} lead={lead} onChanged={refresh} /> : null}
    </View>
  );
}

function ShiftBody({ nav, shift, token, lead, onRefresh }: { readonly nav: AmbulanceNav; readonly shift: AmbulanceShift; readonly token: number; readonly lead: ShiftLeadContext; readonly onRefresh: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const zone = useHospitalZone();
  const crews = useCrewLookup(p);
  const canVehicle = canOp(p, 'getAmbulanceVehicle');
  const vehicleView = useApiResource(canVehicle ? `amb-shift-vehicle|${shift.vehicleId}|${token}` : null, () => api.vehicle(shift.vehicleId));
  const vehicle = vehicleView.status === 'ready' ? vehicleView.data : null;
  const [evaluated, setEvaluated] = useState(false);
  const commands = canVehicle && vehicleView.status !== 'ready' ? [] : shiftCommands(p, shift, vehicle, lead);
  // The readiness step the caller would otherwise see (code + waiting vehicle), for the lead-only notice.
  const readinessStep = !shift.closedAt && canOp(p, 'confirmAmbulanceReadiness') && (vehicle === null || vehicle.availability === 'INSPECTION_REQUIRED') && !(canVehicle && vehicleView.status !== 'ready');
  return (
    <View style={{ gap: 16 }}>
      <InfoCard title={t('em.shift.cardTitle', { ref: emRef(shift.shiftId) })} status={shiftStatus(t, shift)} icon="clock" testID="ambulance-shift-card">
        <DetailList
          items={[
            { label: t('em.shift.vehicle'), value: vehicle ? t('em.vehicle.rowTitle', { code: vehicle.code, label: vehicle.label }) : emRef(shift.vehicleId) },
            { label: t('em.shift.crew'), value: lookupCode(crews, (c) => c.crewId === shift.crewId, shift.crewId) },
            { label: t('em.shift.opened'), value: exact(shift.openedAt) },
            { label: t('em.shift.closedAt'), value: shift.closedAt ? exact(shift.closedAt) : t('em.shift.stillOpen') },
            { label: t('em.shift.zone'), value: shift.timeZone },
            { label: t('em.version'), value: String(shift.vehicleVersion) },
          ]}
        />
      </InfoCard>
      {zone.status === 'available' ? <ZoneMismatchNotice recordZone={shift.timeZone} hospitalZone={zone.iana} testID="ambulance-shift-zone-mismatch" /> : null}
      {canVehicle ? (
        <View style={{ gap: 8 }} testID="ambulance-shift-availability">
          <SectionHeader title={t('em.readiness.title')} description={t('em.readiness.description')} />
          {vehicleView.status === 'loading' ? <LoadingState testID="ambulance-shift-vehicle-loading" /> : null}
          {vehicleView.status === 'error' ? <ErrorState onRetry={vehicleView.reload} testID="ambulance-shift-vehicle-error" /> : null}
          {vehicle ? (
            <ListRow
              title={t('em.readiness.serverSays')}
              subtitle={vehicle.currentShiftId === shift.shiftId ? t('em.readiness.onThisShift') : t('em.readiness.notThisShift')}
              status={availabilityStatus(t, vehicle.availability)}
              icon="ambulance"
              onPress={() => nav.vehicle(vehicle.vehicleId)}
              testID="ambulance-shift-vehicle-availability"
            />
          ) : null}
          {evaluated && vehicle ? (
            <InlineMessage
              tone={vehicle.availability === 'AVAILABLE' ? 'success' : 'warning'}
              message={t('em.readiness.result', { availability: availabilityStatus(t, vehicle.availability).label })}
              testID="ambulance-readiness-result"
            />
          ) : null}
        </View>
      ) : null}
      {commands.includes('recordInspection') ? (
        <InspectionForm key={`insp|${shift.vehicleVersion}|${token}`} shiftId={shift.shiftId} version={shift.vehicleVersion} kind="recordInspection" onChanged={onRefresh} />
      ) : null}
      {readinessStep && shiftLeadNotice(lead) ? <InlineMessage tone="info" message={t('em.shift.leadOnlyReadiness')} testID="ambulance-shift-lead-only" /> : null}
      <ShiftCommands
        shift={shift}
        commands={commands.filter((c) => c !== 'recordInspection')}
        onConfirmed={(a) => {
          if (a.kind === 'confirmReadiness') setEvaluated(true);
          onRefresh();
        }}
        onRefresh={onRefresh}
      />
    </View>
  );
}

function ShiftCommands({
  shift,
  commands,
  onConfirmed,
  onRefresh,
}: {
  readonly shift: AmbulanceShift;
  readonly commands: readonly ('confirmReadiness' | 'complete')[];
  readonly onConfirmed: (a: AmbulanceAction) => void;
  readonly onRefresh: () => void;
}) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const choices: Choice[] = [];
  if (commands.includes('confirmReadiness'))
    choices.push({
      action: { kind: 'confirmReadiness', shiftId: shift.shiftId, version: shift.vehicleVersion },
      labelKey: 'em.cmd.confirmReadiness',
      primary: true,
      confirm: { titleKey: 'em.cmd.confirmReadiness.title', messageKey: 'em.cmd.confirmReadiness.body' },
      testID: 'ambulance-cmd-confirmReadiness',
    });
  if (commands.includes('complete'))
    choices.push({
      action: { kind: 'completeShift', shiftId: shift.shiftId, version: shift.vehicleVersion },
      labelKey: 'em.cmd.completeShift',
      primary: false,
      confirm: { titleKey: 'em.cmd.completeShift.title', messageKey: 'em.cmd.completeShift.body' },
      testID: 'ambulance-cmd-completeShift',
    });
  if (choices.length === 0) return <Caption testID="ambulance-shift-no-commands">{t('ops.actions.none')}</Caption>;
  return (
    <View style={{ gap: 8 }} testID="ambulance-shift-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.shift.commandsHint')} />
      <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
        key={`${shift.shiftId}:${shift.vehicleVersion}:${shift.closedAt ?? 'open'}`}
        run={api.run}
        same={sameAmbulanceAction}
        choices={choices}
        onConfirmed={onConfirmed}
        onRefresh={onRefresh}
        refreshing={false}
        testID="ambulance-shift-actions"
      />
    </View>
  );
}

// ---------------------------------------------------------------- inspection evidence

/**
 * Equipment checklist of the caller's active shift plus the two crew
 * attestations. A complete form is evidence, not readiness.
 */
function InspectionForm({ shiftId, version, kind, onChanged }: { readonly shiftId: string; readonly version: number; readonly kind: 'recordInspection' | 'recordRecoveryInspection'; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const failureText = usePageFailureText();
  const checklist = useAllPages<ChecklistRequirement>({ fetchPage: api.checklistPage(shiftId), getKey: (r) => r.requirementId, queryKey: `amb-checklist|${shiftId}` });
  const [draft, setDraft] = useState<InspectionDraft>(EMPTY_DRAFT);
  const prefix = kind === 'recordInspection' ? 'ambulance-inspection' : 'ambulance-recovery-inspection';
  if (checklist.status === 'loading' || checklist.status === 'idle') return <LoadingState testID={`${prefix}-loading`} />;
  if (checklist.status === 'error') {
    const f = failureText(checklist.error);
    return <ErrorState message={f.message} requestId={f.requestId} onRetry={checklist.retry} testID={`${prefix}-error`} />;
  }
  const requirements = checklist.items;
  const evidence = checklist.truncated ? null : inspectionEvidence(requirements, draft);
  const action: AmbulanceAction | null = evidence ? { kind, shiftId, version, ...evidence } : null;
  return (
    <View style={{ gap: 12 }} testID={prefix}>
      <SectionHeader title={t(kind === 'recordInspection' ? 'em.inspection.title' : 'em.recovery.inspectionTitle')} description={t('em.inspection.description')} />
      {requirements.length === 0 ? <InlineMessage tone="info" message={t('em.inspection.noRequirements')} testID={`${prefix}-empty`} /> : null}
      {requirements.map((r) => (
        <RadioGroup<CheckResult>
          key={r.requirementId}
          label={t(r.mandatory ? 'em.inspection.itemMandatory' : 'em.inspection.itemOptional', { code: r.code, label: r.label })}
          layout="chips"
          options={CHECK_RESULTS.map((c) => ({ value: c, label: t(`em.check.${c}` as TranslationKey) }))}
          value={draft.results[r.requirementId] ?? null}
          onChange={(v) => setDraft((d) => ({ ...d, results: { ...d.results, [r.requirementId]: v } }))}
          requirement="required"
          testID={`${prefix}-item-${r.code}`}
        />
      ))}
      <Checkbox label={t('em.inspection.cleaned')} checked={draft.cleaned} onChange={(v) => setDraft((d) => ({ ...d, cleaned: v }))} description={t('em.inspection.attestation')} testID={`${prefix}-cleaned`} />
      <Checkbox label={t('em.inspection.restocked')} checked={draft.restocked} onChange={(v) => setDraft((d) => ({ ...d, restocked: v }))} description={t('em.inspection.attestation')} testID={`${prefix}-restocked`} />
      {checklist.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      <Caption>{t('em.inspection.notReadiness')}</Caption>
      {action ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={`${kind}|${version}`}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[{ action, labelKey: kind === 'recordInspection' ? 'em.cmd.recordInspection' : 'em.cmd.recordRecoveryInspection', primary: true, confirm: null, testID: `${prefix}-submit` }]}
          onConfirmed={() => {
            setDraft(EMPTY_DRAFT);
            onChanged();
          }}
          onRefresh={onChanged}
          refreshing={false}
          testID={`${prefix}-actions`}
        />
      ) : null}
    </View>
  );
}

function Inspections({ shiftId }: { readonly shiftId: string }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const exact = useExactTimeText();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={{ gap: 8 }} testID="ambulance-inspections-section">
      <SectionHeader title={t('em.inspections.title')} description={t('em.inspections.description')} />
      <EmPagedList<AmbulanceInspection>
        fetchPage={api.inspectionsPage(shiftId)}
        getKey={(i) => i.inspectionId}
        queryKey={`amb-inspections|${shiftId}`}
        renderItem={(i) => (
          <View style={{ gap: 4 }}>
            <ListRow
              title={t('em.inspections.rowTitle', { time: exact(i.recordedAt) })}
              subtitle={t('em.inspections.rowSubtitle', {
                cleaned: t(i.cleaned ? 'em.inspection.attested' : 'em.inspection.notAttested'),
                restocked: t(i.restocked ? 'em.inspection.attested' : 'em.inspection.notAttested'),
                version: i.vehicleVersion,
              })}
              icon="history"
              onPress={() => setOpen(open === i.inspectionId ? null : i.inspectionId)}
              testID={`ambulance-inspection-${i.inspectionId}`}
            />
            {open === i.inspectionId ? <InspectionItems shiftId={shiftId} inspectionId={i.inspectionId} /> : null}
          </View>
        )}
        emptyTitle={t('em.inspections.emptyTitle')}
        emptyBody={t('em.inspections.emptyBody')}
        testID="ambulance-inspections"
      />
    </View>
  );
}

function InspectionItems({ shiftId, inspectionId }: { readonly shiftId: string; readonly inspectionId: string }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  return (
    <EmPagedList<InspectionItem>
      fetchPage={api.inspectionItemsPage(shiftId, inspectionId)}
      getKey={(x) => x.requirementId}
      queryKey={`amb-inspection-items|${inspectionId}`}
      renderItem={(x) => (
        <ListRow
          title={t('em.vehicle.rowTitle', { code: x.code, label: x.label })}
          subtitle={t(x.mandatory ? 'em.inspection.mandatory' : 'em.inspection.optional')}
          status={checkResultStatus(t, x.result)}
          icon="check"
          testID={`ambulance-inspection-item-${x.code}`}
        />
      )}
      emptyTitle={t('em.inspections.itemsEmptyTitle')}
      emptyBody={t('em.inspections.itemsEmptyBody')}
      testID={`ambulance-inspection-items-${inspectionId}`}
    />
  );
}

// ---------------------------------------------------------------- recovery

function Recovery({ shiftId, token, lead, onChanged }: { readonly shiftId: string; readonly token: number; readonly lead: ShiftLeadContext; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const view = useApiResource(`amb-recovery|${shiftId}|${token}`, () => api.recovery(shiftId));
  return (
    <View style={{ gap: 8 }} testID="ambulance-recovery-section">
      <SectionHeader title={t('em.recovery.title')} description={t('em.recovery.description')} />
      <ResourceStates view={view} testID="ambulance-recovery" notFound={<InlineMessage tone="info" message={t('em.recovery.none')} testID="ambulance-recovery-none" />}>
        {(r) => <RecoveryBody recovery={r} lead={lead} onChanged={onChanged} />}
      </ResourceStates>
    </View>
  );
}

function RecoveryBody({ recovery: r, lead, onChanged }: { readonly recovery: AmbulanceRecovery; readonly lead: ShiftLeadContext; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const commands = recoveryCommands(p, r, lead);
  const confirmStep = r.recoveryRequired && r.readyForConfirmation && canOp(p, 'confirmAmbulanceRecovery');
  return (
    <View style={{ gap: 12 }}>
      <InfoCard
        title={t('em.recovery.cardTitle')}
        status={r.recoveryRequired ? (r.readyForConfirmation ? { label: t('em.recovery.ready'), tone: 'info' } : { label: t('em.recovery.required'), tone: 'warning' }) : { label: t('em.recovery.notRequired'), tone: 'neutral' }}
        icon="refresh"
        testID="ambulance-recovery-card">
        <DetailList
          items={[
            { label: t('em.recovery.required'), value: t(r.recoveryRequired ? 'em.yes' : 'em.no') },
            { label: t('em.recovery.readyField'), value: t(r.readyForConfirmation ? 'em.yes' : 'em.no') },
            {
              label: t('em.recovery.previous'),
              value: r.previousRecovery
                ? t('em.recovery.previousValue', { mission: emRef(r.previousRecovery.missionId), disposition: t(`em.disposition.${r.previousRecovery.disposition}` as TranslationKey), time: exact(r.previousRecovery.releasedAt) })
                : t('em.none'),
            },
            {
              label: t('em.recovery.inspection'),
              value: r.inspection
                ? t('em.recovery.inspectionValue', {
                    time: exact(r.inspection.recordedAt),
                    cleaned: t(r.inspection.cleaned ? 'em.inspection.attested' : 'em.inspection.notAttested'),
                    restocked: t(r.inspection.restocked ? 'em.inspection.attested' : 'em.inspection.notAttested'),
                  })
                : t('em.none'),
            },
            { label: t('em.version'), value: String(r.version) },
          ]}
        />
      </InfoCard>
      <Caption>{t('em.recovery.rule')}</Caption>
      {commands.includes('recordRecoveryInspection') ? (
        <InspectionForm key={`rec|${r.version}|${r.inspection?.inspectionId ?? '-'}`} shiftId={r.shiftId} version={r.version} kind="recordRecoveryInspection" onChanged={onChanged} />
      ) : null}
      {r.recoveryRequired && !r.readyForConfirmation ? <InlineMessage tone="info" message={t('em.recovery.notYet')} testID="ambulance-recovery-not-ready" /> : null}
      {confirmStep && shiftLeadNotice(lead) ? <InlineMessage tone="info" message={t('em.recovery.leadOnly')} testID="ambulance-recovery-lead-only" /> : null}
      {commands.includes('confirmRecovery') ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={`recovery|${r.shiftId}|${r.version}`}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[
            {
              action: { kind: 'confirmRecovery', shiftId: r.shiftId, version: r.version },
              labelKey: 'em.cmd.confirmRecovery',
              primary: true,
              confirm: { titleKey: 'em.cmd.confirmRecovery.title', messageKey: 'em.cmd.confirmRecovery.body' },
              testID: 'ambulance-cmd-confirmRecovery',
            },
          ]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-recovery-actions"
        />
      ) : null}
    </View>
  );
}
