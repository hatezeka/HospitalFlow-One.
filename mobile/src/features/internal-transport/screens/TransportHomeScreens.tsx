/**
 * Internal Transport home, request lists (all / my assignments), creation,
 * the canonical transport equipment and the mode catalog (P16.08-A).
 *
 *  - The home offers only the screens whose operations the caller may use;
 *    perspectives are derived from operation codes, never from a role name.
 *  - Lists are cursor-paginated (opaque cursors, explicit "load more"): no
 *    list is ever truncated at a page size.
 *  - Creation sends exactly the published body. Kind, purpose and mode have
 *    NO default; PERMANENT is CARE_RELOCATION and TEMPORARY is an examination
 *    or an internal service (the published pairing). The requested moment is
 *    entered in HOSPITAL time and sent with the hospital offset.
 *  - Equipment is the canonical Equipment and Maintenance registry as
 *    Transport reads it: `operationallyAvailable` and `reserved` are shown as
 *    returned, never computed.
 * See docs/p16-08/INTERNAL_TRANSPORT_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { DateField, TimeField } from '@/design-system/components/forms/ParsedFields';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { EMPTY_MOMENT, offsetLabel, resolveMoment, type MomentDraft } from '../../ops/hospital-time';
import { HospitalZoneGate, HospitalZoneNote } from '../../ops/OpsShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { transportPerspectives, transportScreens, canOpenTransportHome } from '../transport-access';
import { sameTransportAction, useTransportApi, type CreateTransportDraft, type TransportAction, type TransportActionResult } from '../transport-api';
import { CREATE_PURPOSES, TRANSPORT_KINDS, type CreatePurpose, type RequestView, type TransportEquipment, type TransportKind, type TransportModeRow, type TransportRequest } from '../transport-contracts';
import { assignmentStatus, itRef, phaseStatus } from '../transport-presentation';
import { TransportScreen, type TransportNav } from './TransportShared';

type Props = { readonly nav: TransportNav };

export function TransportHomeScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = transportScreens(p);
  const perspectives = transportPerspectives(p);
  return (
    <TransportScreen nav={nav} allowed={canOpenTransportHome(p)} title={t('it.home.title')} subtitle={t('it.home.subtitle')} testID="screen-it-home">
      {perspectives.length > 0 ? <Caption testID="it-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`it.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="it-links">
        {s.requests ? <ListRow title={t('it.requests.title')} subtitle={t('it.requests.subtitle')} icon="pending" onPress={nav.requests} testID="it-link-requests" /> : null}
        {s.inbox ? <ListRow title={t('it.inbox.title')} subtitle={t('it.inbox.subtitle')} icon="person" onPress={nav.inbox} testID="it-link-inbox" /> : null}
        {s.create ? <ListRow title={t('it.create.title')} subtitle={t('it.create.subtitle')} icon="add" onPress={nav.create} testID="it-link-create" /> : null}
        {s.equipmentCatalog ? <ListRow title={t('it.equipmentCatalog.title')} subtitle={t('it.equipmentCatalog.subtitle')} icon="check" onPress={nav.equipmentCatalog} testID="it-link-equipment" /> : null}
        {s.modes ? <ListRow title={t('it.modes.title')} subtitle={t('it.modes.subtitle')} icon="filter" onPress={nav.modes} testID="it-link-modes" /> : null}
      </View>
      <Caption testID="it-home-boundaries">{t('it.home.boundaries')}</Caption>
      <Caption>{t('ops.presentationOnly')}</Caption>
    </TransportScreen>
  );
}

// ---------------------------------------------------------------- request lists

function RequestRow({ r, onOpen }: { readonly r: TransportRequest; readonly onOpen?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('it.request.rowTitle', { ref: itRef(r.requestId), kind: t(`it.kind.${r.kind}` as TranslationKey), purpose: t(`it.purpose.${r.purpose}` as TranslationKey) })}
      subtitle={t('it.request.rowSubtitle', {
        mode: t(`it.mode.${r.mode}` as TranslationKey),
        from: itRef(r.pickupRoomId),
        to: itRef(r.destinationRoomId),
        at: r.requestedAt ? exact(r.requestedAt) : t('it.request.asSoonAsPossible'),
      })}
      meta={r.assignmentStatus ? assignmentStatus(t, r.assignmentStatus).label : undefined}
      status={phaseStatus(t, r.phase)}
      icon="team"
      onPress={onOpen}
      testID={`it-request-${r.requestId}`}
    />
  );
}

function RequestList({ nav, view, testID }: { readonly nav: TransportNav; readonly view: RequestView; readonly testID: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTransportApi();
  return (
    <EmPagedList<TransportRequest>
      fetchPage={api.requestsPage(view)}
      getKey={(r) => r.requestId}
      queryKey={`it-requests|${view}`}
      renderItem={(r) => <RequestRow r={r} onOpen={transportScreens(p).request ? () => nav.request(r.requestId) : undefined} />}
      emptyTitle={t(view === 'ALL' ? 'it.requests.emptyTitle' : 'it.inbox.emptyTitle')}
      emptyBody={t(view === 'ALL' ? 'it.requests.emptyBody' : 'it.inbox.emptyBody')}
      testID={testID}
    />
  );
}

export function TransportRequestsScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = transportScreens(p).requests;
  return (
    <TransportScreen nav={nav} allowed={allowed} title={t('it.requests.title')} subtitle={t('it.requests.scope')} testID="screen-it-requests">
      {allowed ? <RequestList nav={nav} view="ALL" testID="it-requests" /> : null}
    </TransportScreen>
  );
}

export function TransportInboxScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = transportScreens(p).inbox;
  return (
    <TransportScreen nav={nav} allowed={allowed} title={t('it.inbox.title')} subtitle={t('it.inbox.scope')} testID="screen-it-inbox">
      {allowed ? <RequestList nav={nav} view="ASSIGNED" testID="it-inbox" /> : null}
    </TransportScreen>
  );
}

// ---------------------------------------------------------------- canonical equipment and modes

export function EquipmentRow({ e, onPress, selected }: { readonly e: TransportEquipment; readonly onPress?: () => void; readonly selected?: boolean }) {
  const { t } = useI18n();
  const state = !e.operationallyAvailable ? { label: t('it.equipment.unavailable'), tone: 'error' as const } : e.reserved ? { label: t('it.equipment.reserved'), tone: 'warning' as const } : { label: t('it.equipment.free'), tone: 'success' as const };
  return (
    <ListRow
      title={t('it.equipment.rowTitle', { reference: e.reference, kind: t(`it.equipmentKind.${e.kind}` as TranslationKey) })}
      subtitle={t('it.equipment.rowSubtitle', { available: t(e.operationallyAvailable ? 'em.yes' : 'em.no'), reserved: t(e.reserved ? 'em.yes' : 'em.no') })}
      meta={selected ? t('it.equipment.selected') : undefined}
      status={state}
      icon="check"
      onPress={onPress}
      testID={`it-equipment-${e.equipmentId}`}
    />
  );
}

export function TransportEquipmentCatalogScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTransportApi();
  const allowed = transportScreens(p).equipmentCatalog;
  return (
    <TransportScreen nav={nav} allowed={allowed} title={t('it.equipmentCatalog.title')} subtitle={t('it.equipmentCatalog.scope')} testID="screen-it-equipment-catalog">
      {allowed ? (
        <View style={{ gap: 8 }}>
          <Caption testID="it-equipment-canonical">{t('it.equipment.canonical')}</Caption>
          <EmPagedList<TransportEquipment>
            fetchPage={api.equipmentPage}
            getKey={(e) => e.equipmentId}
            queryKey="it-equipment-catalog"
            renderItem={(e) => <EquipmentRow e={e} />}
            emptyTitle={t('it.equipment.emptyTitle')}
            emptyBody={t('it.equipment.emptyBody')}
            testID="it-equipment-catalog"
          />
        </View>
      ) : null}
    </TransportScreen>
  );
}

export function TransportModesScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = transportScreens(p).modes;
  return (
    <TransportScreen nav={nav} allowed={allowed} title={t('it.modes.title')} subtitle={t('it.modes.scope')} testID="screen-it-modes">
      {allowed ? <ModeList /> : null}
    </TransportScreen>
  );
}

function ModeList() {
  const { t } = useI18n();
  const api = useTransportApi();
  const view = useApiResource('it-modes', api.modes);
  return (
    <ResourceStates view={view} testID="it-modes" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('it.modes.emptyBody')} />}>
      {(modes) =>
        modes.length === 0 ? (
          <NotificationBanner tone="info" title={t('it.modes.emptyTitle')} message={t('it.modes.emptyBody')} testID="it-modes-empty" />
        ) : (
          <View style={{ gap: 8 }} accessibilityRole="list" testID="it-modes-list">
            {modes.map((m) => (
              <ListRow
                key={m.modeId}
                title={t(`it.mode.${m.code}` as TranslationKey)}
                subtitle={m.equipmentKind ? t('it.modes.needs', { kind: t(`it.equipmentKind.${m.equipmentKind}` as TranslationKey) }) : t('it.modes.noEquipment')}
                status={m.active ? { label: t('it.modes.active'), tone: 'success' } : { label: t('it.modes.inactive'), tone: 'neutral' }}
                icon="filter"
                testID={`it-mode-${m.modeId}`}
              />
            ))}
          </View>
        )
      }
    </ResourceStates>
  );
}

// ---------------------------------------------------------------- hospital-local moment (optional)

/** An OPTIONAL hospital-local moment (date + time, repeated hour resolved explicitly). Empty = "as soon as possible" (null). */
export function OptionalMomentInput({ zone, label, draft, onChange, testID }: { readonly zone: string; readonly label: string; readonly draft: MomentDraft; readonly onChange: (d: MomentDraft) => void; readonly testID: string }) {
  const { t } = useI18n();
  const { resolution } = resolveMoment(draft, zone);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <DateField label={t('ops.appointment.moment.date', { label })} value={draft.date} onChange={(date) => onChange({ ...draft, date, offset: null })} optional testID={`${testID}-date`} />
      <TimeField
        label={t('ops.appointment.moment.time', { label })}
        value={draft.time}
        onChange={(time) => onChange({ ...draft, time, offset: null })}
        optional
        errorText={resolution?.kind === 'nonexistent' ? t('ops.time.nonexistent', { zone }) : undefined}
        testID={`${testID}-time`}
      />
      {resolution?.kind === 'repeated' ? (
        <RadioGroup<string>
          label={t('ops.time.repeated', { zone })}
          options={resolution.options.map((o, i) => ({ value: String(o.offsetMinutes), label: t(i === 0 ? 'ops.time.firstOccurrence' : 'ops.time.secondOccurrence', { offset: offsetLabel(o.offsetMinutes) }) }))}
          value={draft.offset}
          onChange={(offset) => onChange({ ...draft, offset })}
          requirement="required"
          testID={`${testID}-offset`}
        />
      ) : null}
    </View>
  );
}

/** The moment to send: null when empty; undefined while partially entered or unresolved (not sendable). */
export function momentValue(draft: MomentDraft, zone: string): string | null | undefined {
  if (!draft.date && !draft.time) return null;
  return resolveMoment(draft, zone).value?.input;
}

// ---------------------------------------------------------------- creation

/** The published pairing: PERMANENT ⇔ CARE_RELOCATION. */
export const purposesFor = (kind: TransportKind | null): readonly CreatePurpose[] => (kind === 'PERMANENT' ? ['CARE_RELOCATION'] : kind === 'TEMPORARY' ? CREATE_PURPOSES.filter((x) => x !== 'CARE_RELOCATION') : []);

export function TransportCreateScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = transportScreens(p).create;
  return (
    <TransportScreen nav={nav} allowed={allowed} title={t('it.create.title')} subtitle={t('it.create.scope')} testID="screen-it-create">
      {allowed ? <HospitalZoneGate testID="it-create">{(zone) => <CreateWithModes zone={zone} nav={nav} />}</HospitalZoneGate> : null}
    </TransportScreen>
  );
}

function CreateWithModes({ zone, nav }: { readonly zone: string; readonly nav: TransportNav }) {
  const { t } = useI18n();
  const api = useTransportApi();
  const view = useApiResource('it-create-modes', api.modes);
  return (
    <ResourceStates view={view} testID="it-create-modes" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('it.modes.emptyBody')} />}>
      {(modes) => <CreateForm zone={zone} modes={modes} nav={nav} />}
    </ResourceStates>
  );
}

const uuidError = (t: (k: TranslationKey) => string, v: string) => (v.trim() === '' || isBackendUuid(v.trim()) ? undefined : t('it.form.uuidInvalid'));

function CreateForm({ zone, modes, nav }: { readonly zone: string; readonly modes: readonly TransportModeRow[]; readonly nav: TransportNav }) {
  const { t } = useI18n();
  const api = useTransportApi();
  const [patientId, setPatientId] = useState('');
  const [encounterId, setEncounterId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [bedId, setBedId] = useState('');
  const [modeId, setModeId] = useState<string | null>(null);
  const [kind, setKind] = useState<TransportKind | null>(null);
  const [purpose, setPurpose] = useState<CreatePurpose | null>(null);
  const [moment, setMoment] = useState<MomentDraft>(EMPTY_MOMENT);
  const usable = modes.filter((m) => m.active);
  const requestedAt = momentValue(moment, zone);
  const ids = [patientId, encounterId, locationId, roomId].map((x) => x.trim());
  const bed = bedId.trim();
  const complete = ids.every((x) => isBackendUuid(x)) && (bed === '' || isBackendUuid(bed)) && modeId !== null && kind !== null && purpose !== null && purposesFor(kind).includes(purpose) && requestedAt !== undefined;
  const draft: CreateTransportDraft | null = complete
    ? { patientId: ids[0], encounterId: ids[1], expectedLocationId: ids[2], destinationRoomId: ids[3], destinationBedId: bed === '' ? null : bed, modeId: modeId!, kind: kind!, purpose: purpose!, requestedAt: requestedAt ?? null }
    : null;
  const choices: CommandChoice<TransportAction>[] = draft ? [{ action: { kind: 'create', draft }, labelKey: 'it.cmd.create', primary: true, confirm: null, testID: 'it-create-submit' }] : [];
  return (
    <View style={{ gap: 12 }} testID="it-create-form">
      <HospitalZoneNote zone={zone} testID="it-create-zone" />
      <SectionHeader title={t('it.create.patientSection')} description={t('it.create.patientHint')} />
      <TextField label={t('it.form.patientId')} value={patientId} onChangeText={setPatientId} required maxLength={36} errorText={uuidError(t, patientId)} testID="it-create-patient" />
      <TextField label={t('it.form.encounterId')} value={encounterId} onChangeText={setEncounterId} required maxLength={36} errorText={uuidError(t, encounterId)} testID="it-create-encounter" />
      <TextField label={t('it.form.expectedLocationId')} value={locationId} onChangeText={setLocationId} required maxLength={36} errorText={uuidError(t, locationId)} testID="it-create-location" />
      <SectionHeader title={t('it.create.destinationSection')} description={t('it.create.destinationHint')} />
      <TextField label={t('it.form.destinationRoomId')} value={roomId} onChangeText={setRoomId} required maxLength={36} errorText={uuidError(t, roomId)} testID="it-create-room" />
      <TextField label={t('it.form.destinationBedId')} value={bedId} onChangeText={setBedId} optional maxLength={36} errorText={uuidError(t, bedId)} testID="it-create-bed" />
      <RadioGroup<TransportKind>
        label={t('it.form.kind')}
        layout="chips"
        options={TRANSPORT_KINDS.map((k) => ({ value: k, label: t(`it.kind.${k}` as TranslationKey) }))}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setPurpose(null);
        }}
        requirement="required"
        testID="it-create-kind"
      />
      {kind ? (
        <RadioGroup<CreatePurpose>
          label={t('it.form.purpose')}
          layout="chips"
          options={purposesFor(kind).map((x) => ({ value: x, label: t(`it.purpose.${x}` as TranslationKey) }))}
          value={purpose}
          onChange={setPurpose}
          requirement="required"
          testID="it-create-purpose"
        />
      ) : null}
      <Caption testID="it-create-kind-rule">{t(kind === 'PERMANENT' ? 'it.create.permanentRule' : 'it.create.temporaryRule')}</Caption>
      {usable.length > 0 ? (
        <RadioGroup<string>
          label={t('it.form.mode')}
          layout="chips"
          options={usable.map((m) => ({ value: m.modeId, label: t(`it.mode.${m.code}` as TranslationKey) }))}
          value={modeId}
          onChange={setModeId}
          requirement="required"
          testID="it-create-mode"
        />
      ) : (
        <NotificationBanner tone="warning" title={t('it.modes.emptyTitle')} message={t('it.create.noModes')} testID="it-create-no-modes" />
      )}
      <OptionalMomentInput zone={zone} label={t('it.form.requestedAt')} draft={moment} onChange={setMoment} testID="it-create-moment" />
      <Caption testID="it-create-moment-rule">{t('it.create.momentRule')}</Caption>
      {draft ? null : <Caption testID="it-create-incomplete">{t('it.form.incomplete')}</Caption>}
      {choices.length > 0 ? (
        <EmActionRunner<TransportAction, TransportActionResult>
          key={JSON.stringify(draft)}
          run={api.run}
          same={sameTransportAction}
          choices={choices}
          onConfirmed={(_, result) => nav.request(result.id)}
          onRefresh={nav.requests}
          refreshing={false}
          testID="it-create-actions"
        />
      ) : null}
    </View>
  );
}
