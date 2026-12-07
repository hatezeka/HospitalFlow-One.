/**
 * Scene, position and trajectory of one mission (P16.07-B). Attributed TEXT
 * only (docs/p16-07/LOCATION_AND_ETA_SEMANTICS.md):
 *
 *  - the scene evidence with its source (dispatch report, crew report, crew
 *    confirmation) and recording time; the crew may record a report or an
 *    explicit confirmation;
 *  - the latest effective position with the server's freshness verdict
 *    (current / stale / missing), measurement time and receipt time shown
 *    separately, GPS accuracy as uncertainty (never a distance);
 *  - a trajectory in an exact, bounded measurement-time window (`from` /
 *    `to` exactly per the contract), in the order the server returns;
 *  - position reporting only as an explicit crew action with values the
 *    crew enters: this app reads no device location and simulates nothing.
 * No position ever confirms an arrival: arrival is a separate human act.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import { ObservationRow, PositionStateCard } from '../../emergency/EmergencyLocation';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useExactTimeText } from '../../emergency/EmergencyShared';
import { accuracyMetres, coordinateText, parseObservation, parseSceneDraft, TRAJECTORY_SPANS, trajectoryWindow, utcInstant, type CoordinateDraft, type TrajectorySpan } from '../../emergency/em-location';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import type { CrewRole } from '../ambulance-access';
import { sameMissionAction, useMissionApi, type MissionAction, type MissionActionResult } from '../mission-api';
import { SCENE_RECORD_SOURCES, type AmbulanceMission, type AmbulanceTransport, type EffectivePosition, type PositionObservation, type SceneRecordSource } from '../mission-contracts';
import { isClosedMission, transportCommands } from '../mission-presentation';
import type { AmbulanceNav } from './AmbulanceShared';
import { MissionFrame, MissionHeader, useMissionCore } from './MissionShared';

export function AmbulanceMissionLocationScreen({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <MissionFrame nav={nav} missionId={missionId} screen="location" title={t('em.location.title')} testID="screen-ambulance-mission-location">
      {(id) => <LocationBody key={id} missionId={id} />}
    </MissionFrame>
  );
}

function LocationBody({ missionId }: { readonly missionId: string }) {
  const { t } = useI18n();
  const [token, setToken] = useState(0);
  const core = useMissionCore(missionId, token);
  const refresh = () => setToken((x) => x + 1);
  const m = core.mission.status === 'ready' ? core.mission.data : null;
  const tr = core.transport.status === 'ready' ? core.transport.data : null;
  const commands = tr ? transportCommands(core.p, tr, core.crew.role) : [];
  return (
    <View style={{ gap: 16 }}>
      {m ? <MissionHeader mission={m} role={core.crew.role} roleStatus={core.crew.status} testID="ambulance-location-header" /> : null}
      {m && isClosedMission(m.status) ? <InlineMessage tone="info" message={t('em.location.closed')} testID="ambulance-location-closed" /> : null}
      <InlineMessage tone="info" message={t('em.location.noArrival')} testID="ambulance-location-no-arrival" />
      {canOp(core.p, 'getAmbulanceMissionScene') ? <Scene missionId={missionId} token={token} mission={m} transport={tr} canRecord={commands.includes('recordScene')} onChanged={refresh} /> : null}
      {canOp(core.p, 'getAmbulanceMissionPosition') ? <Position missionId={missionId} token={token} withTrajectory={canOp(core.p, 'listAmbulanceMissionTrajectory')} /> : null}
      {commands.includes('publishPosition') ? <PublishPosition key={`pub|${token}`} missionId={missionId} role={core.crew.role} onChanged={refresh} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- scene

const SCENE_SOURCE_KEY = (s: string) => `em.scene.source.${s}` as TranslationKey;

function Scene({
  missionId,
  token,
  mission,
  transport,
  canRecord,
  onChanged,
}: {
  readonly missionId: string;
  readonly token: number;
  readonly mission: AmbulanceMission | null;
  readonly transport: AmbulanceTransport | null;
  readonly canRecord: boolean;
  readonly onChanged: () => void;
}) {
  const { t } = useI18n();
  const api = useMissionApi();
  const exact = useExactTimeText();
  const view = useApiResource(`amb-scene|${missionId}|${token}`, () => api.scene(missionId));
  return (
    <View style={{ gap: 8 }} testID="ambulance-scene-section">
      <SectionHeader title={t('em.scene.title')} description={t('em.scene.description')} />
      <ResourceStates view={view} testID="ambulance-scene" notFound={<InlineMessage tone="info" message={t('em.scene.notActive')} testID="ambulance-scene-not-active" />}>
        {(read) =>
          read.scene ? (
            <InfoCard title={t('em.scene.cardTitle')} status={{ label: t(SCENE_SOURCE_KEY(read.scene.source)), tone: read.scene.source === 'CREW_CONFIRMED' ? 'success' : 'info' }} icon="info" testID="ambulance-scene-card">
              <DetailList
                items={[
                  { label: t('em.scene.address'), value: read.scene.address ?? t('em.none') },
                  { label: t('em.scene.coordinates'), value: read.scene.latitude !== null && read.scene.longitude !== null ? coordinateText(read.scene.latitude, read.scene.longitude) : t('em.none') },
                  { label: t('em.position.accuracy'), value: read.scene.accuracyMeters !== null ? t('em.position.accuracyValue', { metres: accuracyMetres(read.scene.accuracyMeters) }) : t('em.scene.noAccuracy') },
                  { label: t('em.scene.source'), value: t(SCENE_SOURCE_KEY(read.scene.source)) },
                  { label: t('em.scene.recordedAt'), value: exact(read.scene.recordedAt) },
                ]}
              />
            </InfoCard>
          ) : (
            <InlineMessage tone="info" message={t('em.scene.none')} testID="ambulance-scene-none" />
          )
        }
      </ResourceStates>
      {canRecord && mission && transport ? <SceneForm key={`scene|${mission.version}`} mission={mission} onChanged={onChanged} /> : null}
    </View>
  );
}

const EMPTY_COORDS: CoordinateDraft = { latitude: '', longitude: '', accuracy: '' };

function SceneForm({ mission, onChanged }: { readonly mission: AmbulanceMission; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const [draft, setDraft] = useState<CoordinateDraft & { address: string }>({ ...EMPTY_COORDS, address: '' });
  const [source, setSource] = useState<SceneRecordSource>('CREW_REPORT');
  const parsed = parseSceneDraft(draft);
  const action: MissionAction | null = parsed ? { kind: 'recordScene', missionId: mission.missionId, version: mission.version, source, ...parsed } : null;
  return (
    <View style={{ gap: 8 }} testID="ambulance-scene-form">
      <SectionHeader title={t('em.scene.formTitle')} description={t('em.scene.formHint')} />
      <RadioGroup<SceneRecordSource> label={t('em.scene.source')} layout="chips" options={SCENE_RECORD_SOURCES.map((s) => ({ value: s, label: t(SCENE_SOURCE_KEY(s)) }))} value={source} onChange={setSource} testID="ambulance-scene-source" />
      <TextField label={t('em.scene.address')} value={draft.address} onChangeText={(v) => setDraft((d) => ({ ...d, address: v }))} maxLength={200} optional testID="ambulance-scene-address" />
      <CoordinateFields draft={draft} onChange={(c) => setDraft((d) => ({ ...d, ...c }))} accuracyOptional testID="ambulance-scene" />
      {!parsed && (draft.address || draft.latitude || draft.longitude || draft.accuracy) ? <InlineMessage tone="warning" message={t('em.scene.invalid')} testID="ambulance-scene-invalid" /> : null}
      {action ? (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameMissionAction}
          choices={[{ action, labelKey: 'em.cmd.recordScene', primary: true, confirm: null, testID: 'ambulance-scene-submit' }]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-scene-actions"
        />
      ) : null}
    </View>
  );
}

function CoordinateFields({ draft, onChange, accuracyOptional = false, testID }: { readonly draft: CoordinateDraft; readonly onChange: (d: Partial<CoordinateDraft>) => void; readonly accuracyOptional?: boolean; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 8 }}>
      <TextField label={t('em.position.latitude')} value={draft.latitude} onChangeText={(v) => onChange({ latitude: v })} keyboardType="numbers-and-punctuation" maxLength={12} optional={accuracyOptional} required={!accuracyOptional} testID={`${testID}-latitude`} />
      <TextField label={t('em.position.longitude')} value={draft.longitude} onChangeText={(v) => onChange({ longitude: v })} keyboardType="numbers-and-punctuation" maxLength={12} optional={accuracyOptional} required={!accuracyOptional} testID={`${testID}-longitude`} />
      <TextField
        label={t('em.position.accuracyInput')}
        value={draft.accuracy}
        onChangeText={(v) => onChange({ accuracy: v })}
        keyboardType="decimal-pad"
        maxLength={8}
        optional={accuracyOptional}
        required={!accuracyOptional}
        helperText={t('em.position.accuracyHelp')}
        testID={`${testID}-accuracy`}
      />
    </View>
  );
}

// ---------------------------------------------------------------- position and trajectory

function Position({ missionId, token, withTrajectory }: { readonly missionId: string; readonly token: number; readonly withTrajectory: boolean }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const view = useApiResource(`amb-position|${missionId}|${token}`, () => api.position(missionId));
  return (
    <View style={{ gap: 8 }} testID="ambulance-position-section">
      <SectionHeader title={t('em.position.sectionTitle')} description={t('em.position.description')} />
      <ResourceStates view={view} testID="ambulance-position" notFound={<InlineMessage tone="info" message={t('em.position.notActive')} testID="ambulance-position-not-active" />}>
        {(read) => (
          <View style={{ gap: 12 }}>
            <PositionStateCard position={read.position} sourceLabel={t('em.position.source.CREW_DEVICE')} testID="ambulance-position-card" />
            {withTrajectory ? <Trajectory missionId={missionId} anchor={read.position} token={token} /> : null}
          </View>
        )}
      </ResourceStates>
    </View>
  );
}

function Trajectory({ missionId, anchor, token }: { readonly missionId: string; readonly anchor: EffectivePosition | null; readonly token: number }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const exact = useExactTimeText();
  const [span, setSpan] = useState<TrajectorySpan>(60);
  // The window ends at the latest effective MEASUREMENT (or now, rounded to the minute, without one).
  const [nowMs] = useState(() => Date.now());
  const window = trajectoryWindow(anchor?.measuredAt ?? null, nowMs, span);
  return (
    <View style={{ gap: 8 }} testID="ambulance-trajectory">
      <SectionHeader title={t('em.trajectory.title')} description={t('em.trajectory.description')} />
      <RadioGroup<`${TrajectorySpan}`>
        label={t('em.trajectory.span')}
        layout="chips"
        options={TRAJECTORY_SPANS.map((s) => ({ value: `${s}` as const, label: t('em.trajectory.spanValue', { minutes: s }) }))}
        value={`${span}`}
        onChange={(v) => setSpan(Number(v) as TrajectorySpan)}
        testID="ambulance-trajectory-span"
      />
      <Caption testID="ambulance-trajectory-window">{t('em.trajectory.window', { from: exact(window.from as Instant), to: exact(window.to as Instant) })}</Caption>
      <EmPagedList<PositionObservation>
        fetchPage={api.trajectoryPage(missionId, window)}
        getKey={(o) => o.observationId}
        queryKey={`amb-trajectory|${missionId}|${window.from}|${window.to}|${token}`}
        renderItem={(o) => <ObservationRow {...o} testID={`ambulance-trajectory-${o.observationId}`} />}
        emptyTitle={t('em.trajectory.emptyTitle')}
        emptyBody={t('em.trajectory.emptyBody')}
        testID="ambulance-trajectory-list"
      />
      <Caption>{t('em.trajectory.order')}</Caption>
    </View>
  );
}

/**
 * Explicit crew report of an observation: the crew enters the values; the
 * measurement time is the moment the values were last edited, shown before
 * sending. Nothing is read from the device and nothing is sent periodically.
 */
function PublishPosition({ missionId, role, onChanged }: { readonly missionId: string; readonly role: CrewRole | null; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const exact = useExactTimeText();
  const [draft, setDraft] = useState<CoordinateDraft>(EMPTY_COORDS);
  const [measuredAt, setMeasuredAt] = useState<string | null>(null);
  const parsed = parseObservation(draft);
  const action: MissionAction | null = parsed && measuredAt && role ? { kind: 'publishPosition', missionId, ...parsed, measuredAt } : null;
  return (
    <View style={{ gap: 8 }} testID="ambulance-publish-position">
      <SectionHeader title={t('em.publish.title')} description={t('em.publish.description')} />
      <CoordinateFields
        draft={draft}
        onChange={(c) => {
          setDraft((d) => ({ ...d, ...c }));
          setMeasuredAt(utcInstant(Date.now()));
        }}
        testID="ambulance-publish"
      />
      {measuredAt ? <Caption testID="ambulance-publish-measured">{t('em.publish.measuredAt', { time: exact(measuredAt as Instant) })}</Caption> : null}
      <Caption>{t('em.publish.noDevice')}</Caption>
      {action ? (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameMissionAction}
          choices={[{ action, labelKey: 'em.cmd.publishPosition', primary: true, confirm: null, testID: 'ambulance-publish-submit' }]}
          onConfirmed={() => {
            setDraft(EMPTY_COORDS);
            setMeasuredAt(null);
            onChanged();
          }}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-publish-actions"
        />
      ) : null}
    </View>
  );
}
