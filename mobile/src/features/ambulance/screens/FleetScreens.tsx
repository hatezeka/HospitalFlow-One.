/**
 * Fleet directory, vehicle detail and history, vehicle registration, fleet
 * types and equipment requirements (P16.07-A).
 *
 * Administrative state (`retiredAt`) and operational availability
 * (`availability`) are shown as two separate facts, exactly as returned.
 * Maintenance, operational restriction and retirement are offered only for
 * the states the contract summaries name; every one is confirmed first and
 * sent with the vehicle `version` as last read.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup, SwitchField } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText, useHospitalTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { ambulanceScreens } from '../ambulance-access';
import { sameAmbulanceAction, useAmbulanceApi, type AmbulanceAction, type AmbulanceActionResult } from '../ambulance-api';
import { isAmbulanceCode, isAmbulanceLabel, RECORD_STATES, VEHICLE_AVAILABILITIES, type AmbulanceVehicle, type FleetType, type RecordState, type VehicleAvailability } from '../ambulance-contracts';
import { availabilityStatus, recordStatus, vehicleCommands, type VehicleCommand } from '../ambulance-presentation';
import { AmbulanceScreen, lookupCode, useFleetTypeLookup, VehicleRow, type AmbulanceNav } from './AmbulanceShared';

type Choice = CommandChoice<AmbulanceAction>;

// ---------------------------------------------------------------- directory

export function AmbulanceVehiclesScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).vehicles;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.vehicles.title')} subtitle={t('em.vehicles.scope')} testID="screen-ambulance-vehicles">
      {allowed ? <VehicleDirectory nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function VehicleDirectory({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const types = useFleetTypeLookup(p);
  const [state, setState] = useState<RecordState>('ACTIVE');
  const [availability, setAvailability] = useState<VehicleAvailability | null>(null);
  const filter = { state, availability, typeId: null };
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup<RecordState> label={t('em.filter.record')} layout="chips" options={RECORD_STATES.map((s) => ({ value: s, label: t(`em.recordFilter.${s}` as TranslationKey) }))} value={state} onChange={setState} testID="ambulance-vehicles-state" />
      <SelectField<VehicleAvailability | 'ALL'>
        label={t('em.filter.availability')}
        options={[{ value: 'ALL', label: t('em.filter.all') }, ...VEHICLE_AVAILABILITIES.map((a) => ({ value: a, label: availabilityStatus(t, a).label }))]}
        value={availability ?? 'ALL'}
        onChange={(v) => setAvailability(v === 'ALL' ? null : v)}
        testID="ambulance-vehicles-availability"
      />
      <Caption>{t('em.vehicles.twoStates')}</Caption>
      <EmPagedList<AmbulanceVehicle>
        fetchPage={api.vehiclesPage(filter)}
        getKey={(v) => v.vehicleId}
        queryKey={`amb-vehicles|${state}|${availability ?? 'ALL'}`}
        renderItem={(v) => (
          <VehicleRow vehicle={v} typeCode={lookupCode(types, (x) => x.typeId === v.typeId, v.typeId)} onOpen={canOp(p, 'getAmbulanceVehicle') ? () => nav.vehicle(v.vehicleId) : undefined} testID={`ambulance-vehicle-${v.code}`} />
        )}
        emptyTitle={t('em.vehicles.emptyTitle')}
        emptyBody={t('em.vehicles.emptyBody')}
        testID="ambulance-vehicles"
      />
    </View>
  );
}

// ---------------------------------------------------------------- vehicle detail

export function AmbulanceVehicleScreen({ nav, vehicleId }: { readonly nav: AmbulanceNav; readonly vehicleId: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const valid = isBackendUuid(vehicleId) && ambulanceScreens(p).vehicle;
  return (
    <AmbulanceScreen nav={nav} allowed={valid} title={t('em.vehicle.title')} testID="screen-ambulance-vehicle">
      {valid ? <VehicleDetail nav={nav} vehicleId={vehicleId as string} /> : null}
    </AmbulanceScreen>
  );
}

function VehicleDetail({ nav, vehicleId }: { readonly nav: AmbulanceNav; readonly vehicleId: string }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const [token, setToken] = useState(0);
  const view = useApiResource(`amb-vehicle|${vehicleId}`, () => api.vehicle(vehicleId));
  const refresh = () => {
    view.reload();
    setToken((x) => x + 1);
  };
  return (
    <ResourceStates view={view} testID="ambulance-vehicle" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.vehicle.notFound')} testID="ambulance-vehicle-not-found" />}>
      {(v) => <VehicleBody nav={nav} vehicle={v} token={token} refreshing={view.status === 'ready' && view.refreshing} onRefresh={refresh} />}
    </ResourceStates>
  );
}

const VEHICLE_CMD: Readonly<Record<VehicleCommand, { readonly label: TranslationKey; readonly action: (v: AmbulanceVehicle) => AmbulanceAction; readonly primary: boolean }>> = {
  enterMaintenance: { label: 'em.cmd.enterMaintenance', action: (v) => ({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'MAINTENANCE' }), primary: false },
  leaveMaintenance: { label: 'em.cmd.leaveMaintenance', action: (v) => ({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'OFF_DUTY' }), primary: true },
  restrictUnavailable: { label: 'em.cmd.restrictUnavailable', action: (v) => ({ kind: 'restriction', vehicleId: v.vehicleId, version: v.version, state: 'UNAVAILABLE' }), primary: false },
  requireInspection: { label: 'em.cmd.requireInspection', action: (v) => ({ kind: 'restriction', vehicleId: v.vehicleId, version: v.version, state: 'INSPECTION_REQUIRED' }), primary: false },
  retire: { label: 'em.cmd.retireVehicle', action: (v) => ({ kind: 'retireVehicle', vehicleId: v.vehicleId, version: v.version }), primary: false },
};

function VehicleBody({ nav, vehicle: v, token, refreshing, onRefresh }: { readonly nav: AmbulanceNav; readonly vehicle: AmbulanceVehicle; readonly token: number; readonly refreshing: boolean; readonly onRefresh: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const time = useHospitalTimeText();
  const types = useFleetTypeLookup(p);
  const commands = vehicleCommands(p, v);
  const choices: Choice[] = commands.map((c) => ({
    action: VEHICLE_CMD[c].action(v),
    labelKey: VEHICLE_CMD[c].label,
    primary: VEHICLE_CMD[c].primary,
    confirm: { titleKey: `em.cmd.${c}.title` as TranslationKey, messageKey: `em.cmd.${c}.body` as TranslationKey },
    testID: `ambulance-cmd-${c}`,
  }));
  return (
    <View style={{ gap: 16 }}>
      <InfoCard title={t('em.vehicle.rowTitle', { code: v.code, label: v.label })} subtitle={t('em.ref', { ref: emRef(v.vehicleId) })} status={availabilityStatus(t, v.availability)} icon="ambulance" testID="ambulance-vehicle-card">
        <DetailList
          items={[
            { label: t('em.vehicle.availability'), value: availabilityStatus(t, v.availability).label },
            { label: t('em.vehicle.record'), value: v.retiredAt ? t('em.vehicle.retiredAt', { time: exact(v.retiredAt) }) : recordStatus(t, null).label },
            { label: t('em.vehicle.type'), value: lookupCode(types, (x) => x.typeId === v.typeId, v.typeId) },
            { label: t('em.vehicle.registered'), value: time(v.createdAt) },
            { label: t('em.vehicle.shift'), value: v.currentShiftId ? emRef(v.currentShiftId) : t('em.none') },
            { label: t('em.vehicle.mission'), value: v.currentMissionId ? emRef(v.currentMissionId) : t('em.none') },
            { label: t('em.version'), value: String(v.version) },
          ]}
        />
      </InfoCard>
      <Caption testID="ambulance-vehicle-states-note">{t('em.vehicle.statesNote')}</Caption>
      {/* P16.08 (FCM:36 "pa rikuperim"): no operational restriction during post-mission recovery. */}
      {!v.retiredAt && v.availability === 'RECOVERY_REQUIRED' && canOp(p, 'setAmbulanceOperationalRestriction') ? (
        <InlineMessage tone="info" message={t('em.vehicle.restrictionRecovery')} testID="ambulance-vehicle-restriction-recovery" />
      ) : null}
      {v.currentShiftId && ambulanceScreens(p).shift ? (
        <SecondaryButton label={t('em.vehicle.openShift')} icon="chevronRight" onPress={() => nav.shift(v.currentShiftId!)} testID="ambulance-vehicle-open-shift" />
      ) : null}
      {choices.length > 0 ? (
        <View style={{ gap: 8 }} testID="ambulance-vehicle-commands">
          <SectionHeader title={t('ops.actions.title')} description={t('em.vehicle.commandsHint')} />
          <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
            key={`${v.vehicleId}:${v.version}`}
            run={api.run}
            same={sameAmbulanceAction}
            choices={choices}
            onConfirmed={onRefresh}
            onRefresh={onRefresh}
            refreshing={refreshing}
            testID="ambulance-vehicle-actions"
          />
        </View>
      ) : (
        <Caption testID="ambulance-vehicle-no-commands">{t('ops.actions.none')}</Caption>
      )}
      {canOp(p, 'listAmbulanceVehicleHistory') ? <VehicleHistory key={token} vehicleId={v.vehicleId} /> : null}
    </View>
  );
}

function VehicleHistory({ vehicleId }: { readonly vehicleId: string }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }}>
      <SectionHeader title={t('em.history.title')} description={t('em.history.description')} />
      <EmPagedList
        fetchPage={api.vehicleHistoryPage(vehicleId)}
        getKey={(e) => e.eventId}
        queryKey={`amb-vehicle-history|${vehicleId}`}
        renderItem={(e) => <ListRow title={t(`em.event.${e.eventType}` as TranslationKey)} subtitle={exact(e.occurredAt)} icon="history" testID={`ambulance-event-${e.eventId}`} />}
        emptyTitle={t('em.history.emptyTitle')}
        emptyBody={t('em.history.emptyBody')}
        testID="ambulance-vehicle-history"
      />
    </View>
  );
}

// ---------------------------------------------------------------- registration

export function AmbulanceRegisterVehicleScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).registerVehicle;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.vehicle.register.title')} subtitle={t('em.vehicle.register.scope')} testID="screen-ambulance-register">
      {allowed ? <RegisterVehicleForm nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function RegisterVehicleForm({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const types = useAllPages<FleetType>({ fetchPage: api.fleetTypesPage('ACTIVE'), getKey: (x) => x.typeId, queryKey: 'amb-types-active' });
  const [typeId, setTypeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const options = types.status === 'ready' ? types.items : [];
  const action: AmbulanceAction | null = typeId && isAmbulanceCode(code) && isAmbulanceLabel(label) ? { kind: 'registerVehicle', code, label, typeId } : null;
  return (
    <View style={{ gap: 12 }} testID="ambulance-register-form">
      <SelectField
        label={t('em.vehicle.type')}
        requirement="required"
        options={options.map((x) => ({ value: x.typeId, label: x.code, description: x.label }))}
        value={typeId}
        onChange={setTypeId}
        loading={types.status === 'loading'}
        helperText={types.status === 'ready' && options.length === 0 ? t('em.types.noneActive') : undefined}
        testID="ambulance-register-type"
      />
      {types.status === 'ready' && types.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      <CodeLabelFields code={code} label={label} onCode={setCode} onLabel={setLabel} testID="ambulance-register" />
      <Caption>{t('em.vehicle.register.offDuty')}</Caption>
      {action ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[{ action, labelKey: 'em.cmd.registerVehicle', primary: true, confirm: null, testID: 'ambulance-register-submit' }]}
          onConfirmed={(_, r) => nav.vehicle(r.id)}
          onRefresh={nav.vehicles}
          refreshing={false}
          testID="ambulance-register-actions"
        />
      ) : null}
    </View>
  );
}

/** Code and label inputs with the published write rules. */
export function CodeLabelFields({ code, label, onCode, onLabel, testID }: { readonly code: string; readonly label: string; readonly onCode: (v: string) => void; readonly onLabel: (v: string) => void; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <>
      <TextField label={t('em.form.code')} value={code} onChangeText={(v) => onCode(v.toUpperCase())} autoCapitalize="characters" maxLength={32} required errorText={code && !isAmbulanceCode(code) ? t('em.form.codeInvalid') : undefined} testID={`${testID}-code`} />
      <TextField label={t('em.form.label')} value={label} onChangeText={onLabel} maxLength={120} required errorText={label && !isAmbulanceLabel(label) ? t('em.form.labelInvalid') : undefined} testID={`${testID}-label`} />
    </>
  );
}

// ---------------------------------------------------------------- fleet types and equipment requirements

export function AmbulanceFleetTypesScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).fleetTypes;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.types.title')} subtitle={t('em.types.scope')} testID="screen-ambulance-types">
      {allowed ? <FleetTypes /> : null}
    </AmbulanceScreen>
  );
}

function FleetTypes() {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const time = useHospitalTimeText();
  const [state, setState] = useState<RecordState>('ACTIVE');
  const [token, setToken] = useState(0);
  const [selected, setSelected] = useState<FleetType | null>(null);
  return (
    <View style={{ gap: 16 }}>
      <RadioGroup<RecordState> label={t('em.filter.record')} layout="chips" options={RECORD_STATES.map((s) => ({ value: s, label: t(`em.recordFilter.${s}` as TranslationKey) }))} value={state} onChange={setState} testID="ambulance-types-state" />
      <EmPagedList<FleetType>
        fetchPage={api.fleetTypesPage(state)}
        getKey={(x) => x.typeId}
        queryKey={`amb-types|${state}|${token}`}
        renderItem={(x) => (
          <ListRow
            title={t('em.vehicle.rowTitle', { code: x.code, label: x.label })}
            subtitle={t('em.types.created', { time: time(x.createdAt) })}
            status={selected?.typeId === x.typeId ? { label: t('ops.selected'), tone: 'info' } : recordStatus(t, x.retiredAt)}
            icon="filter"
            onPress={canOp(p, 'createAmbulanceEquipmentRequirement') && !x.retiredAt ? () => setSelected(x) : undefined}
            testID={`ambulance-type-${x.code}`}
          />
        )}
        emptyTitle={t('em.types.emptyTitle')}
        emptyBody={t('em.types.emptyBody')}
        testID="ambulance-types"
      />
      {canOp(p, 'createAmbulanceFleetType') ? <CreateFleetType onCreated={() => setToken((x) => x + 1)} /> : null}
      {selected ? <CreateRequirement key={selected.typeId} type={selected} /> : null}
      {canOp(p, 'createAmbulanceEquipmentRequirement') && !selected ? <Caption>{t('em.requirement.pickType')}</Caption> : null}
    </View>
  );
}

function CreateFleetType({ onCreated }: { readonly onCreated: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const action: AmbulanceAction | null = isAmbulanceCode(code) && isAmbulanceLabel(label) ? { kind: 'createFleetType', code, label } : null;
  return (
    <View style={{ gap: 12 }} testID="ambulance-type-form">
      <SectionHeader title={t('em.types.new')} />
      <CodeLabelFields code={code} label={label} onCode={setCode} onLabel={setLabel} testID="ambulance-type" />
      {action ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[{ action, labelKey: 'em.cmd.createFleetType', primary: true, confirm: null, testID: 'ambulance-type-create' }]}
          onConfirmed={onCreated}
          onRefresh={onCreated}
          refreshing={false}
          testID="ambulance-type-actions"
        />
      ) : null}
    </View>
  );
}

function CreateRequirement({ type }: { readonly type: FleetType }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [mandatory, setMandatory] = useState(true);
  const action: AmbulanceAction | null = isAmbulanceCode(code) && isAmbulanceLabel(label) ? { kind: 'createRequirement', typeId: type.typeId, code, label, mandatory } : null;
  return (
    <View style={{ gap: 12 }} testID="ambulance-requirement-form">
      <SectionHeader title={t('em.requirement.new', { type: type.code })} description={t('em.requirement.description')} />
      <CodeLabelFields code={code} label={label} onCode={setCode} onLabel={setLabel} testID="ambulance-requirement" />
      <SwitchField label={t('em.requirement.mandatory')} value={mandatory} onChange={setMandatory} testID="ambulance-requirement-mandatory" />
      {action ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[{ action, labelKey: 'em.cmd.createRequirement', primary: true, confirm: null, testID: 'ambulance-requirement-create' }]}
          onConfirmed={() => undefined}
          onRefresh={() => undefined}
          refreshing={false}
          testID="ambulance-requirement-actions"
        />
      ) : null}
      <Caption>{t('em.requirement.noList')}</Caption>
    </View>
  );
}
