/**
 * Transport of one mission (P16.07-B): operational status, custody,
 * destination, ETA, pre-arrival declarations and support requests.
 *
 *  - The destination is a receiving hospital the server accepts as active;
 *    arrival there is a separate human act (mission screen), never a
 *    pre-arrival / nearby declaration and never a position.
 *  - The ETA is the crew's estimate, always shown with its source, the time
 *    it was made and its uncertainty, and never as a guarantee; the server
 *    says whether it is current or stale.
 *  - Support requests: the contract lists no support requests, only their
 *    open count; a request can be withdrawn here only with the identifier
 *    returned when it was made in this screen (in memory, never persisted).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { EtaSummary } from '../../emergency/EmergencyLocation';
import { Caption, EmActionRunner, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { parseEtaDraft, utcInstant } from '../../emergency/em-location';
import { ResourceStates } from '../../patient/screens/PatientShared';
import type { CrewRole } from '../ambulance-access';
import { sameMissionAction, useMissionApi, type MissionAction, type MissionActionResult } from '../mission-api';
import { PREARRIVAL_KINDS, SUPPORT_KINDS, type AmbulanceTransport, type SupportKind } from '../mission-contracts';
import { custodyStatus, missionStatus, transportCommands, transportLeadOnlyWithheld } from '../mission-presentation';
import type { AmbulanceNav } from './AmbulanceShared';
import { MissionFrame, ResponsibilitiesCard, useMissionCore } from './MissionShared';

export function AmbulanceMissionTransportScreen({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <MissionFrame nav={nav} missionId={missionId} screen="transport" title={t('em.transport.title')} testID="screen-ambulance-mission-transport">
      {(id) => <TransportBody key={id} missionId={id} />}
    </MissionFrame>
  );
}

function TransportBody({ missionId }: { readonly missionId: string }) {
  const { t } = useI18n();
  const [token, setToken] = useState(0);
  const core = useMissionCore(missionId, token);
  const refresh = () => setToken((x) => x + 1);
  return (
    <ResourceStates view={core.transport} testID="ambulance-transport" notFound={<InlineMessage tone="info" message={t('em.transport.none')} testID="ambulance-transport-none" />}>
      {(tr) => (
        <View style={{ gap: 16 }}>
          <TransportCard transport={tr} />
          <ResponsibilitiesCard transport={tr} testID="transport-responsibilities" />
          <Destination transport={tr} role={core.crew.role} onChanged={refresh} />
          <Support transport={tr} role={core.crew.role} onChanged={refresh} />
        </View>
      )}
    </ResourceStates>
  );
}

function TransportCard({ transport: tr }: { readonly transport: AmbulanceTransport }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('em.transport.cardTitle')} status={missionStatus(t, tr.status)} icon="ambulance" testID="ambulance-transport-card">
      <DetailList
        items={[
          { label: t('em.resp.custody'), value: custodyStatus(t, tr.custody).label },
          { label: t('em.transport.allocation'), value: tr.allocation ? t('em.transport.allocationValue', { vehicle: emRef(tr.allocation.vehicleId), shift: emRef(tr.allocation.shiftId), time: exact(tr.allocation.assignedAt) }) : t('em.none') },
          { label: t('em.mission.closed'), value: tr.closedAt ? exact(tr.closedAt) : t('em.mission.open') },
          { label: t('em.version'), value: String(tr.version) },
        ]}
      />
    </InfoCard>
  );
}

// ---------------------------------------------------------------- destination, ETA, pre-arrival

function Destination({ transport: tr, role, onChanged }: { readonly transport: AmbulanceTransport; readonly role: CrewRole | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { ready, permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const commands = transportCommands(p, tr, role);
  const d = tr.destination;
  const hospitalLabel = (id: string) => (ready && id === ready.hospitalId ? t('em.destination.thisHospital', { name: ready.hospital.status === 'available' ? ready.hospital.name : emRef(ready.hospitalId) }) : t('em.ref', { ref: emRef(id) }));
  return (
    <View style={{ gap: 12 }} testID="ambulance-destination-section">
      <SectionHeader title={t('em.destination.title')} description={t('em.destination.description')} />
      {d ? (
        <InfoCard
          title={hospitalLabel(d.receivingHospitalId)}
          status={d.arrived ? { label: t('em.destination.arrived'), tone: 'success' } : { label: t('em.destination.notArrived'), tone: 'info' }}
          icon="bed"
          testID="ambulance-destination-card">
          <DetailList
            items={[
              { label: t('em.destination.selection'), value: emRef(d.destinationSelectionId) },
              { label: t('em.destination.arrival'), value: t(d.arrived ? 'em.resp.arrivedConfirmed' : 'em.resp.notArrived') },
            ]}
          />
        </InfoCard>
      ) : (
        <InlineMessage tone="info" message={t('em.resp.noDestination')} testID="ambulance-destination-none" />
      )}
      {d ? <EtaSummary facts={d} testID="ambulance-eta" /> : null}
      {d && !d.arrived ? <Caption testID="ambulance-destination-arrival-rule">{t('em.destination.arrivalRule')}</Caption> : null}
      {transportLeadOnlyWithheld(p, tr, role).length > 0 ? <InlineMessage tone="info" message={t('em.destination.leadOnly')} testID="ambulance-destination-lead-only" /> : null}
      {commands.includes('selectDestination') ? <SelectDestination key={`dest|${tr.version}`} transport={tr} onChanged={onChanged} /> : null}
      {commands.includes('setEstimate') && d ? <EstimateForm key={`eta|${tr.version}`} transport={tr} destinationSelectionId={d.destinationSelectionId} onChanged={onChanged} /> : null}
      {commands.includes('prearrival') && d ? (
        <View style={{ gap: 8 }} testID="ambulance-prearrival">
          <SectionHeader title={t('em.prearrival.title')} description={t('em.prearrival.description')} />
          <Runner
            transport={tr}
            onChanged={onChanged}
            testID="ambulance-prearrival-actions"
            choices={PREARRIVAL_KINDS.map((k) => ({
              action: { kind: 'prearrival', missionId: tr.missionId, version: tr.version, destinationSelectionId: d.destinationSelectionId, declaration: k },
              labelKey: `em.cmd.prearrival.${k}` as TranslationKey,
              primary: false,
              confirm: null,
              testID: `ambulance-prearrival-${k}`,
            }))}
          />
        </View>
      ) : null}
      {d?.arrivalEstimate && d.estimatedAt ? <Caption>{t('em.eta.recordedNote', { time: exact(d.estimatedAt) })}</Caption> : null}
    </View>
  );

}

function SelectDestination({ transport, onChanged }: { readonly transport: AmbulanceTransport; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { ready } = useEmReady();
  const [choice, setChoice] = useState<'this' | 'other'>('this');
  const [other, setOther] = useState('');
  const receivingHospitalId = choice === 'this' ? (ready?.hospitalId ?? null) : isBackendUuid(other.trim()) ? other.trim() : null;
  const action: MissionAction | null = receivingHospitalId ? { kind: 'selectDestination', missionId: transport.missionId, version: transport.version, receivingHospitalId } : null;
  return (
    <View style={{ gap: 8 }} testID="ambulance-select-destination">
      <SectionHeader title={t('em.destination.selectTitle')} description={t('em.destination.selectHint')} />
      <RadioGroup<'this' | 'other'>
        label={t('em.destination.receiving')}
        layout="list"
        options={[
          { value: 'this', label: ready ? t('em.destination.thisHospital', { name: ready.hospital.status === 'available' ? ready.hospital.name : emRef(ready.hospitalId) }) : t('em.unknown') },
          { value: 'other', label: t('em.destination.other') },
        ]}
        value={choice}
        onChange={setChoice}
        testID="ambulance-destination-choice"
      />
      {choice === 'other' ? (
        <TextField
          label={t('em.destination.otherId')}
          value={other}
          onChangeText={setOther}
          autoCapitalize="none"
          maxLength={36}
          required
          errorText={other && !isBackendUuid(other.trim()) ? t('em.destination.otherInvalid') : undefined}
          testID="ambulance-destination-other"
        />
      ) : null}
      {action ? (
        <Runner
          transport={transport}
          onChanged={onChanged}
          testID="ambulance-select-destination-actions"
          choices={[{ action, labelKey: 'em.cmd.selectDestination', primary: true, confirm: null, testID: 'ambulance-select-destination-submit' }]}
        />
      ) : null}
    </View>
  );
}

/** The crew estimate: minutes until arrival and an optional reported uncertainty, labelled as an estimate. */
function EstimateForm({ transport: tr, destinationSelectionId, onChanged }: { readonly transport: AmbulanceTransport; readonly destinationSelectionId: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const [minutes, setMinutes] = useState('');
  const [uncertainty, setUncertainty] = useState('');
  const [madeAt, setMadeAt] = useState<number | null>(null);
  const parsed = parseEtaDraft(minutes, uncertainty);
  const arrivalEstimate = parsed && madeAt !== null ? utcInstant(madeAt + parsed.minutes * 60000) : null;
  const action: MissionAction | null =
    parsed && arrivalEstimate ? { kind: 'setEstimate', missionId: tr.missionId, version: tr.version, destinationSelectionId, arrivalEstimate, uncertaintySeconds: parsed.uncertaintySeconds } : null;
  const edit = (f: (v: string) => void) => (v: string) => {
    f(v);
    setMadeAt(Date.now());
  };
  return (
    <View style={{ gap: 8 }} testID="ambulance-eta-form">
      <SectionHeader title={t('em.eta.formTitle')} description={t('em.eta.formHint')} />
      <TextField label={t('em.eta.minutes')} value={minutes} onChangeText={edit(setMinutes)} keyboardType="number-pad" maxLength={4} required testID="ambulance-eta-minutes" />
      <TextField label={t('em.eta.uncertaintyInput')} value={uncertainty} onChangeText={edit(setUncertainty)} keyboardType="number-pad" maxLength={4} optional helperText={t('em.eta.uncertaintyHelp')} testID="ambulance-eta-uncertainty" />
      {arrivalEstimate ? (
        <Caption testID="ambulance-eta-preview">
          {parsed!.uncertaintySeconds === null
            ? t('em.eta.preview', { time: exact(arrivalEstimate as Instant) })
            : t('em.eta.previewUncertain', { time: exact(arrivalEstimate as Instant), minutes: parsed!.uncertaintySeconds / 60 })}
        </Caption>
      ) : null}
      <Caption>{t('em.eta.notGuarantee')}</Caption>
      {action ? <Runner transport={tr} onChanged={onChanged} testID="ambulance-eta-actions" choices={[{ action, labelKey: 'em.cmd.setEstimate', primary: true, confirm: null, testID: 'ambulance-eta-submit' }]} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- support requests

function Support({ transport: tr, role, onChanged }: { readonly transport: AmbulanceTransport; readonly role: CrewRole | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const { permissions: p } = useEmReady();
  const commands = transportCommands(p, tr, role);
  const [kind, setKind] = useState<SupportKind>('AMBULANCE');
  /** Identifiers returned by this screen's own requests (in memory only). */
  const [mine, setMine] = useState<readonly { readonly id: string; readonly kind: SupportKind }[]>([]);
  return (
    <View style={{ gap: 8 }} testID="ambulance-support-section">
      <SectionHeader title={t('em.support.title')} description={t('em.support.description')} />
      <Caption testID="ambulance-support-open">{t('em.support.open', { count: tr.openSupportRequests })}</Caption>
      {commands.includes('requestSupport') ? (
        <View style={{ gap: 8 }}>
          <RadioGroup<SupportKind> label={t('em.support.kind')} layout="chips" options={SUPPORT_KINDS.map((k) => ({ value: k, label: t(`em.support.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="ambulance-support-kind" />
          <EmActionRunner<MissionAction, MissionActionResult>
            key={`support|${tr.version}|${kind}`}
            run={api.run}
            same={sameMissionAction}
            choices={[{ action: { kind: 'requestSupport', missionId: tr.missionId, version: tr.version, support: kind }, labelKey: 'em.cmd.requestSupport', primary: false, confirm: null, testID: 'ambulance-support-submit' }]}
            onConfirmed={(a, r) => {
              if (a.kind === 'requestSupport') setMine((x) => [...x, { id: r.id, kind: a.support }]);
              onChanged();
            }}
            onRefresh={onChanged}
            refreshing={false}
            testID="ambulance-support-actions"
          />
        </View>
      ) : null}
      {mine.map((s) => (
        <View key={s.id} style={{ gap: 4 }}>
          <ListRow title={t(`em.support.kind.${s.kind}` as TranslationKey)} subtitle={t('em.ref', { ref: emRef(s.id) })} icon="pending" testID={`ambulance-support-mine-${s.kind}`} />
          <EmActionRunner<MissionAction, MissionActionResult>
            key={`withdraw|${s.id}|${tr.version}`}
            run={api.run}
            same={sameMissionAction}
            choices={[{ action: { kind: 'withdrawSupport', supportRequestId: s.id, version: tr.version }, labelKey: 'em.cmd.withdrawSupport', primary: false, confirm: null, testID: `ambulance-support-withdraw-${s.kind}` }]}
            onConfirmed={() => {
              setMine((x) => x.filter((y) => y.id !== s.id));
              onChanged();
            }}
            onRefresh={onChanged}
            refreshing={false}
            testID={`ambulance-support-withdraw-actions-${s.kind}`}
          />
        </View>
      ))}
      {tr.openSupportRequests > mine.length ? <Caption testID="ambulance-support-not-listed">{t('em.support.notListed')}</Caption> : null}
    </View>
  );
}

function Runner({ transport, choices, onChanged, testID }: { readonly transport: AmbulanceTransport; readonly choices: readonly CommandChoice<MissionAction>[]; readonly onChanged: () => void; readonly testID: string }) {
  const api = useMissionApi();
  return (
    <EmActionRunner<MissionAction, MissionActionResult>
      key={`${testID}|${transport.version}|${JSON.stringify(choices.map((c) => c.action))}`}
      run={api.run}
      same={sameMissionAction}
      choices={choices}
      onConfirmed={onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}
