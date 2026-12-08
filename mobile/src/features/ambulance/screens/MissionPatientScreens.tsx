/**
 * Prehospital encounter, pickup and evidence of one mission (P16.07-B),
 * for the CLINICAL crew of the assigned crew only (a driver is never
 * offered these; the server refuses them too).
 *
 *  - Encounter: associate an authorized patient by identifier, or register
 *    an explicitly UNVERIFIED prehospital identity (`patientId: null`).
 *    Minimal data: identifiers as published, no names, no free text.
 *  - Pickup: the crew assumes CUSTODY. It is not clinical responsibility
 *    transfer, which only the receiving acceptance performs.
 *  - Evidence: published as attributed, versioned METADATA (kind, time it
 *    occurred, time recorded, author). New evidence and authorized
 *    corrections / retractions are APPENDED (`supersedesId`); nothing is
 *    overwritten, every earlier row stays listed in the server's order.
 *  - No suggestion, triage, severity or treatment is ever produced here.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';

import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { parseMinutesAgo } from '../../emergency/em-location';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import type { CrewRole } from '../ambulance-access';
import { useAmbulanceApi } from '../ambulance-api';
import { sameMissionAction, useMissionApi, type MissionAction, type MissionActionResult } from '../mission-api';
import { EVIDENCE_KINDS, type AmbulanceMission, type EvidenceKind, type PrehospitalEncounter, type PrehospitalEvidence } from '../mission-contracts';
import { clinicalCommands, correctable } from '../mission-presentation';
import type { AmbulanceNav } from './AmbulanceShared';
import { MissionFrame, MissionHeader, useMissionCore } from './MissionShared';

export function AmbulanceMissionPatientScreen({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <MissionFrame nav={nav} missionId={missionId} screen="patient" title={t('em.patient.title')} testID="screen-ambulance-mission-patient">
      {(id) => <PatientBody key={id} missionId={id} />}
    </MissionFrame>
  );
}

/** P16.08 (ATH:28): what the crew LEAD would be offered, to tell a non-lead clinician that the pickup is the lead's act. */
const LEAD: CrewRole = { duty: 'CLINICIAN', lead: true };

function PatientBody({ missionId }: { readonly missionId: string }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const [token, setToken] = useState(0);
  const core = useMissionCore(missionId, token);
  const refresh = () => setToken((x) => x + 1);
  const canEncounter = canOp(core.p, 'getAmbulancePrehospitalEncounter');
  const encounter = useApiResource(canEncounter ? `amb-encounter|${missionId}|${token}` : null, () => api.encounter(missionId));
  const m = core.mission.status === 'ready' ? core.mission.data : null;
  const e = encounter.status === 'ready' ? encounter.data.encounter : null;
  const commands = m && (encounter.status === 'ready' || !canEncounter) ? clinicalCommands(core.p, m.status, e !== null, core.crew.role) : [];
  return (
    <View style={{ gap: 16 }}>
      {m ? <MissionHeader mission={m} role={core.crew.role} roleStatus={core.crew.status} testID="ambulance-patient-header" /> : null}
      {core.crew.role?.duty === 'DRIVER' ? <InlineMessage tone="info" message={t('em.patient.driverNote')} testID="ambulance-patient-driver" /> : null}
      {canEncounter ? (
        <View style={{ gap: 8 }} testID="ambulance-encounter-section">
          <SectionHeader title={t('em.encounter.title')} description={t('em.encounter.description')} />
          <ResourceStates view={encounter} testID="ambulance-encounter" notFound={<InlineMessage tone="info" message={t('em.encounter.notFound')} />}>
            {(read) => (read.encounter ? <EncounterCard encounter={read.encounter} /> : <InlineMessage tone="info" message={t('em.encounter.none')} testID="ambulance-encounter-none" />)}
          </ResourceStates>
        </View>
      ) : null}
      {m && commands.includes('registerEncounter') ? <RegisterEncounter key={`enc|${m.version}`} mission={m} onChanged={refresh} /> : null}
      {m && !commands.includes('pickUp') && clinicalCommands(core.p, m.status, e !== null, LEAD).includes('pickUp') && core.crew.role?.duty === 'CLINICIAN' ? (
        <InlineMessage tone="info" message={t('em.pickup.leadOnly')} testID="ambulance-pickup-lead-only" />
      ) : null}
      {m && commands.includes('pickUp') ? (
        <View style={{ gap: 8 }} testID="ambulance-pickup">
          <SectionHeader title={t('em.pickup.title')} description={t('em.pickup.description')} />
          <Caption testID="ambulance-pickup-custody">{t('em.pickup.custodyOnly')}</Caption>
          <EmActionRunner<MissionAction, MissionActionResult>
            key={`pickup|${m.version}`}
            run={api.run}
            same={sameMissionAction}
            choices={[{ action: { kind: 'pickUp', missionId, version: m.version }, labelKey: 'em.cmd.pickUp', primary: true, confirm: { titleKey: 'em.cmd.pickUp.title', messageKey: 'em.cmd.pickUp.body' }, testID: 'ambulance-cmd-pickUp' }]}
            onConfirmed={refresh}
            onRefresh={refresh}
            refreshing={false}
            testID="ambulance-pickup-actions"
          />
        </View>
      ) : null}
      {canOp(core.p, 'listAmbulancePrehospitalEvidence') ? <Evidence missionId={missionId} token={token} mission={m} role={core.crew.role} canAppend={commands} onChanged={refresh} /> : null}
    </View>
  );
}

function EncounterCard({ encounter: e }: { readonly encounter: PrehospitalEncounter }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('em.encounter.cardTitle')} icon="person" testID="ambulance-encounter-card">
      <DetailList
        items={[
          { label: t('em.encounter.patient'), value: t('em.ref', { ref: emRef(e.patientId) }) },
          { label: t('em.encounter.recordedAt'), value: exact(e.recordedAt) },
        ]}
      />
    </InfoCard>
  );
}

function RegisterEncounter({ mission: m, onChanged }: { readonly mission: AmbulanceMission; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const [mode, setMode] = useState<'authorized' | 'unverified'>('authorized');
  const [patientId, setPatientId] = useState('');
  const action: MissionAction | null =
    mode === 'unverified' ? { kind: 'registerEncounter', missionId: m.missionId, version: m.version, patientId: null } : isBackendUuid(patientId.trim()) ? { kind: 'registerEncounter', missionId: m.missionId, version: m.version, patientId: patientId.trim() } : null;
  return (
    <View style={{ gap: 8 }} testID="ambulance-register-encounter">
      <SectionHeader title={t('em.encounter.registerTitle')} description={t('em.encounter.registerHint')} />
      <RadioGroup<'authorized' | 'unverified'>
        label={t('em.encounter.identity')}
        layout="list"
        options={[
          { value: 'authorized', label: t('em.encounter.authorized') },
          { value: 'unverified', label: t('em.encounter.unverified') },
        ]}
        value={mode}
        onChange={setMode}
        testID="ambulance-encounter-mode"
      />
      {mode === 'authorized' ? (
        <TextField
          label={t('em.encounter.patientId')}
          value={patientId}
          onChangeText={setPatientId}
          autoCapitalize="none"
          maxLength={36}
          required
          errorText={patientId && !isBackendUuid(patientId.trim()) ? t('em.encounter.patientIdInvalid') : undefined}
          testID="ambulance-encounter-patient"
        />
      ) : (
        <Caption testID="ambulance-encounter-unverified-note">{t('em.encounter.unverifiedNote')}</Caption>
      )}
      {action ? (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameMissionAction}
          choices={[{ action, labelKey: 'em.cmd.registerEncounter', primary: true, confirm: { titleKey: 'em.cmd.registerEncounter.title', messageKey: 'em.cmd.registerEncounter.body' }, testID: 'ambulance-cmd-registerEncounter' }]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-register-encounter-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- evidence

function Evidence({
  missionId,
  token,
  mission,
  role,
  canAppend,
  onChanged,
}: {
  readonly missionId: string;
  readonly token: number;
  readonly mission: AmbulanceMission | null;
  readonly role: CrewRole | null;
  readonly canAppend: readonly string[];
  readonly onChanged: () => void;
}) {
  const { t } = useI18n();
  const api = useMissionApi();
  const ambulance = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const own = useApiResource(canOp(p, 'getOwnAmbulancePersonnel') ? 'amb-own-evidence' : null, ambulance.ownPersonnel);
  const ownStaffId = own.status === 'ready' ? own.data.staffId : null;
  const appendable = EVIDENCE_KINDS.filter((k) => canAppend.includes(k === 'ASSESSMENT' ? 'recordAssessment' : 'recordIntervention'));
  // All rows of this mission (bounded traversal) to offer correction targets.
  const rows = useAllPages<PrehospitalEvidence>({ fetchPage: api.evidencePage(missionId), getKey: (r) => r.evidenceId, queryKey: appendable.length > 0 ? `amb-evidence-all|${missionId}|${token}` : null });
  return (
    <View style={{ gap: 8 }} testID="ambulance-evidence-section">
      <SectionHeader title={t('em.evidence.title')} description={t('em.evidence.description')} />
      <EmPagedList<PrehospitalEvidence>
        fetchPage={api.evidencePage(missionId)}
        getKey={(r) => r.evidenceId}
        queryKey={`amb-evidence|${missionId}|${token}`}
        renderItem={(r) => (
          <ListRow
            title={t('em.evidence.rowTitle', { kind: t(`em.evidence.kind.${r.kind}` as TranslationKey), occurred: exact(r.occurredAt) })}
            subtitle={t('em.evidence.rowSubtitle', {
              recorded: exact(r.recordedAt),
              author: r.authorStaffId === ownStaffId ? t('em.evidence.you') : t('em.ref', { ref: emRef(r.authorStaffId) }),
              supersedes: r.supersedesId ? t('em.evidence.supersedes', { ref: emRef(r.supersedesId) }) : t('em.evidence.original'),
            })}
            status={r.retracted ? { label: t('em.evidence.retracted'), tone: 'warning' } : r.effective ? { label: t('em.evidence.effective'), tone: 'info' } : { label: t('em.evidence.superseded'), tone: 'neutral' }}
            icon="history"
            testID={`ambulance-evidence-${r.evidenceId}`}
          />
        )}
        emptyTitle={t('em.evidence.emptyTitle')}
        emptyBody={t('em.evidence.emptyBody')}
        testID="ambulance-evidence"
      />
      <Caption>{t('em.evidence.appendOnly')}</Caption>
      {mission && appendable.length > 0 && role ? (
        <EvidenceForm key={`ev|${mission.version}`} mission={mission} kinds={appendable} targets={rows.status === 'ready' ? correctable(rows.items) : []} onChanged={onChanged} />
      ) : null}
    </View>
  );
}

type EvidenceMode = 'new' | 'correct' | 'retract';

function EvidenceForm({ mission: m, kinds, targets, onChanged }: { readonly mission: AmbulanceMission; readonly kinds: readonly EvidenceKind[]; readonly targets: readonly PrehospitalEvidence[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const exact = useExactTimeText();
  const [kind, setKind] = useState<EvidenceKind>(kinds[0]);
  const [mode, setMode] = useState<EvidenceMode>('new');
  const [target, setTarget] = useState<string | null>(null);
  const [minutesAgo, setMinutesAgo] = useState('0');
  const [clock, setClock] = useState(() => Date.now());
  const occurredAt = parseMinutesAgo(minutesAgo, clock);
  const ofKind = targets.filter((x) => x.kind === kind);
  const supersedesId = mode === 'new' ? null : (ofKind.find((x) => x.evidenceId === target)?.evidenceId ?? null);
  const action: MissionAction | null =
    occurredAt && (mode === 'new' || supersedesId) ? { kind: 'recordEvidence', missionId: m.missionId, version: m.version, evidence: kind, occurredAt, supersedesId, retracted: mode === 'retract' } : null;
  return (
    <View style={{ gap: 8 }} testID="ambulance-evidence-form">
      <SectionHeader title={t('em.evidence.formTitle')} description={t('em.evidence.formHint')} />
      <RadioGroup<EvidenceKind> label={t('em.evidence.kind')} layout="chips" options={kinds.map((k) => ({ value: k, label: t(`em.evidence.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="ambulance-evidence-kind" />
      <RadioGroup<EvidenceMode>
        label={t('em.evidence.mode')}
        layout="chips"
        options={(['new', 'correct', 'retract'] as const).map((x) => ({ value: x, label: t(`em.evidence.mode.${x}` as TranslationKey) }))}
        value={mode}
        onChange={setMode}
        testID="ambulance-evidence-mode"
      />
      {mode !== 'new' ? (
        <SelectField
          label={t('em.evidence.target')}
          requirement="required"
          options={ofKind.map((x) => ({ value: x.evidenceId, label: t('em.ref', { ref: emRef(x.evidenceId) }), description: exact(x.occurredAt) }))}
          value={target}
          onChange={setTarget}
          helperText={ofKind.length === 0 ? t('em.evidence.noTarget') : undefined}
          testID="ambulance-evidence-target"
        />
      ) : null}
      <TextField
        label={t('em.evidence.minutesAgo')}
        value={minutesAgo}
        onChangeText={(v) => {
          setMinutesAgo(v);
          setClock(Date.now());
        }}
        keyboardType="number-pad"
        maxLength={3}
        required
        testID="ambulance-evidence-minutes"
      />
      {occurredAt ? <Caption testID="ambulance-evidence-occurred">{t('em.evidence.occurredPreview', { time: exact(occurredAt as Instant) })}</Caption> : null}
      {action ? (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameMissionAction}
          choices={[{ action, labelKey: `em.cmd.recordEvidence.${mode}` as TranslationKey, primary: true, confirm: null, testID: 'ambulance-evidence-submit' }]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-evidence-actions"
        />
      ) : null}
    </View>
  );
}
