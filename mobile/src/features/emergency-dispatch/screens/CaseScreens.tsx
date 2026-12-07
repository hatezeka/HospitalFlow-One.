/**
 * Emergency Dispatch cases (P16.07-C): queue, registration with an unknown
 * patient identity, case detail, incident location revisions and the
 * minimized history.
 *
 *  - Operational priority and the classifier designation are dispatcher
 *    settings and are kept strictly apart from the classification.
 *  - The classification is a HUMAN attestation recorded only by the
 *    designated emergency doctor (the server checks the caller): nothing is
 *    pre-selected, nothing is suggested (no triage, severity or treatment).
 *  - Mission assignment reserves an eligible active shift from the bounded
 *    snapshot exactly as returned; the server re-checks eligibility.
 *  - Closure is a separate authority from transport completion; it is offered
 *    only when the complete list of linked missions shows no obligation, and
 *    the unresolved obligations are listed otherwise.
 * See docs/p16-07/EMERGENCY_DISPATCH_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';

import type { AmbulanceMission } from '../../ambulance/mission-contracts';
import { missionStatus } from '../../ambulance/mission-presentation';
import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText, useHospitalTimeText, usePageFailureText } from '../../emergency/EmergencyShared';
import { accuracyMetres, coordinateText } from '../../emergency/em-location';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { dispatchScreens } from '../dispatch-access';
import { sameDispatchAction, useDispatchApi, type DispatchAction, type DispatchActionResult } from '../dispatch-api';
import {
  CASE_OUTCOMES,
  CASE_PRIORITIES,
  CASE_STATE_FILTERS,
  CLASSIFICATION_ATTESTATIONS,
  isDispatchReference,
  LOCATION_SOURCES,
  type CaseOutcome,
  type CasePriority,
  type CaseStateFilter,
  type ClassificationAttestation,
  type DispatchCase,
  type DispatchEvent,
  type DispatchMissionRow,
  type IncidentLocation,
} from '../dispatch-contracts';
import {
  caseCommands,
  caseObligations,
  caseStatus,
  classificationState,
  closureOffered,
  dispatchEventLabel,
  parseIncidentLocation,
  priorityStatus,
  type IncidentLocationDraft,
} from '../dispatch-presentation';
import { AmbulanceSnapshotList } from './DispatchHomeScreens';
import { CaseFrame, CaseHeader, DispatchScreen, staffRef, useDispatchCase, type DispatchNav } from './DispatchShared';

type Choice = CommandChoice<DispatchAction>;
const outcomeKey = (o: CaseOutcome) => `em.dispatch.outcome.${o}` as TranslationKey;
const attestationKey = (a: ClassificationAttestation) => `em.dispatch.attestation.${a}` as TranslationKey;
const priorityKey = (p: CasePriority) => `em.dispatch.priority.${p}` as TranslationKey;

function Runner({ choices, onChanged, runnerKey, testID }: { readonly choices: Choice[]; readonly onChanged: () => void; readonly runnerKey: string; readonly testID: string }) {
  const api = useDispatchApi();
  return (
    <EmActionRunner<DispatchAction, DispatchActionResult>
      key={runnerKey}
      run={api.run}
      same={sameDispatchAction}
      choices={choices}
      onConfirmed={onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

const confirmOf = (kind: string) => ({ titleKey: `em.dispatch.cmd.${kind}.title` as TranslationKey, messageKey: `em.dispatch.cmd.${kind}.body` as TranslationKey });

// ---------------------------------------------------------------- queue

export function DispatchCasesScreen({ nav }: { readonly nav: DispatchNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = dispatchScreens(p).cases;
  return (
    <DispatchScreen nav={nav} allowed={allowed} title={t('em.dispatch.cases.title')} subtitle={t('em.dispatch.cases.scope')} testID="screen-dispatch-cases">
      {allowed ? <CaseQueue nav={nav} /> : null}
    </DispatchScreen>
  );
}

function CaseQueue({ nav }: { readonly nav: DispatchNav }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const { permissions: p } = useEmReady();
  const time = useHospitalTimeText();
  const [state, setState] = useState<CaseStateFilter>('OPEN');
  return (
    <View style={{ gap: 12 }}>
      {dispatchScreens(p).registerCase ? <ListRow title={t('em.dispatch.register.title')} subtitle={t('em.dispatch.register.subtitle')} icon="add" onPress={nav.registerCase} testID="dispatch-cases-register" /> : null}
      <RadioGroup<CaseStateFilter>
        label={t('em.dispatch.cases.filter')}
        layout="chips"
        options={CASE_STATE_FILTERS.map((s) => ({ value: s, label: t(`em.dispatch.cases.state.${s}` as TranslationKey) }))}
        value={state}
        onChange={setState}
        testID="dispatch-cases-state"
      />
      <EmPagedList<DispatchCase>
        fetchPage={api.casesPage(state)}
        getKey={(c) => c.caseId}
        queryKey={`dsp-cases|${state}`}
        renderItem={(c) => (
          <ListRow
            title={t('em.dispatch.case.rowTitle', { reference: c.reference })}
            subtitle={t('em.dispatch.case.rowSubtitle', { priority: priorityStatus(t, c.priority).label, created: time(c.createdAt) })}
            status={caseStatus(t, c.status)}
            icon="pending"
            onPress={() => nav.caseDetail(c.caseId)}
            testID={`dispatch-case-${c.reference}`}
          />
        )}
        emptyTitle={t('em.dispatch.cases.emptyTitle')}
        emptyBody={t('em.dispatch.cases.emptyBody')}
        testID="dispatch-cases"
      />
    </View>
  );
}

// ---------------------------------------------------------------- registration

export function DispatchRegisterCaseScreen({ nav }: { readonly nav: DispatchNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = dispatchScreens(p).registerCase;
  return (
    <DispatchScreen nav={nav} allowed={allowed} title={t('em.dispatch.register.title')} subtitle={t('em.dispatch.register.scope')} testID="screen-dispatch-register">
      {allowed ? <RegisterForm nav={nav} /> : null}
    </DispatchScreen>
  );
}

function RegisterForm({ nav }: { readonly nav: DispatchNav }) {
  const { t } = useI18n();
  const [reference, setReference] = useState('');
  const [priority, setPriority] = useState<CasePriority | null>(null);
  const action: DispatchAction | null = isDispatchReference(reference) ? { kind: 'registerCase', reference, priority } : null;
  const api = useDispatchApi();
  return (
    <View style={{ gap: 12 }} testID="dispatch-register-form">
      <TextField
        label={t('em.dispatch.register.reference')}
        value={reference}
        onChangeText={(v) => setReference(v.toUpperCase())}
        autoCapitalize="characters"
        maxLength={32}
        required
        helperText={t('em.dispatch.register.referenceHint')}
        errorText={reference && !isDispatchReference(reference) ? t('em.form.codeInvalid') : undefined}
        testID="dispatch-register-reference"
      />
      <RadioGroup<CasePriority>
        label={t('em.dispatch.priority.label')}
        layout="chips"
        options={CASE_PRIORITIES.map((x) => ({ value: x, label: t(priorityKey(x)) }))}
        value={priority}
        onChange={setPriority}
        helperText={t('em.dispatch.register.priorityHint')}
        testID="dispatch-register-priority"
      />
      <InlineMessage tone="info" message={t('em.dispatch.register.identity')} testID="dispatch-register-identity" />
      <Caption>{t('em.dispatch.priority.notClinical')}</Caption>
      {action ? (
        <EmActionRunner<DispatchAction, DispatchActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameDispatchAction}
          choices={[{ action, labelKey: 'em.dispatch.cmd.registerCase', primary: true, confirm: null, testID: 'dispatch-register-submit' }]}
          onConfirmed={(_, r) => nav.caseDetail(r.id)}
          onRefresh={() => undefined}
          refreshing={false}
          testID="dispatch-register-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- detail

export function DispatchCaseScreen({ nav, caseId }: { readonly nav: DispatchNav; readonly caseId: string | undefined }) {
  const { t } = useI18n();
  return (
    <CaseFrame nav={nav} caseId={caseId} screen="case" title={t('em.dispatch.case.title')} testID="screen-dispatch-case">
      {(id) => <CaseDetail key={id} nav={nav} caseId={id} />}
    </CaseFrame>
  );
}

function CaseDetail({ nav, caseId }: { readonly nav: DispatchNav; readonly caseId: string }) {
  const { t } = useI18n();
  const [token, setToken] = useState(0);
  const view = useDispatchCase(caseId, token);
  const refresh = () => setToken((x) => x + 1);
  return (
    <ResourceStates view={view} testID="dispatch-case" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.dispatch.case.notFound')} testID="dispatch-case-not-found" />}>
      {(c) => (
        <View style={{ gap: 16 }}>
          <CaseHeader c={c} testID="dispatch-case-card" />
          <Coordination c={c} onChanged={refresh} />
          <Classification c={c} onChanged={refresh} />
          <LinkedMissions nav={nav} c={c} token={token} onChanged={refresh} />
          <CaseLinks nav={nav} caseId={caseId} />
        </View>
      )}
    </ResourceStates>
  );
}

// ---- operational coordination (priority, classifier designation)

function Coordination({ c, onChanged }: { readonly c: DispatchCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const can = caseCommands(p, c).includes('coordinate');
  return (
    <View style={{ gap: 8 }} testID="dispatch-coordination">
      <SectionHeader title={t('em.dispatch.coord.title')} description={t('em.dispatch.coord.description')} />
      <DetailList
        items={[
          { label: t('em.dispatch.priority.label'), value: t(priorityKey(c.priority)) },
          { label: t('em.dispatch.coord.classifier'), value: c.classifierStaffId ? staffRef(c.classifierStaffId) : t('em.dispatch.coord.noClassifier') },
        ]}
      />
      <Caption>{t('em.dispatch.priority.notClinical')}</Caption>
      {can ? <CoordinationForm key={`coord|${c.version}`} c={c} onChanged={onChanged} /> : null}
    </View>
  );
}

function CoordinationForm({ c, onChanged }: { readonly c: DispatchCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  // Operational values start from the server-returned state (not a clinical field).
  const [priority, setPriority] = useState<CasePriority>(c.priority);
  const [classifier, setClassifier] = useState(c.classifierStaffId ?? '');
  const trimmed = classifier.trim().toLowerCase();
  const valid = trimmed === '' || isBackendUuid(trimmed);
  const action: DispatchAction | null = valid ? { kind: 'coordinate', caseId: c.caseId, version: c.version, priority, classifierStaffId: trimmed === '' ? null : trimmed } : null;
  const unchanged = priority === c.priority && (trimmed === '' ? null : trimmed) === c.classifierStaffId;
  return (
    <View style={{ gap: 8 }} testID="dispatch-coord-form">
      <RadioGroup<CasePriority> label={t('em.dispatch.priority.label')} layout="chips" options={CASE_PRIORITIES.map((x) => ({ value: x, label: t(priorityKey(x)) }))} value={priority} onChange={setPriority} testID="dispatch-coord-priority" />
      <TextField
        label={t('em.dispatch.coord.classifierInput')}
        value={classifier}
        onChangeText={setClassifier}
        autoCapitalize="none"
        maxLength={36}
        optional
        helperText={t('em.dispatch.coord.classifierHint')}
        errorText={valid ? undefined : t('em.dispatch.coord.classifierInvalid')}
        testID="dispatch-coord-classifier"
      />
      {action && !unchanged ? (
        <Runner runnerKey={JSON.stringify(action)} onChanged={onChanged} testID="dispatch-coord-actions" choices={[{ action, labelKey: 'em.dispatch.cmd.coordinate', primary: true, confirm: null, testID: 'dispatch-coord-submit' }]} />
      ) : null}
    </View>
  );
}

// ---- classification attestation (designated human only)

function Classification({ c, onChanged }: { readonly c: DispatchCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const state = classificationState(p, c);
  return (
    <View style={{ gap: 8 }} testID="dispatch-classification">
      <SectionHeader title={t('em.dispatch.class.title')} description={t('em.dispatch.class.description')} />
      {c.classification ? (
        <InfoCard title={t(attestationKey(c.classification.attestation))} icon="verified" testID="dispatch-classification-card">
          <DetailList
            items={[
              { label: t('em.dispatch.class.revision'), value: String(c.classification.revision) },
              { label: t('em.dispatch.class.recordedAt'), value: exact(c.classification.recordedAt) },
              { label: t('em.dispatch.class.designated'), value: c.classifierStaffId ? staffRef(c.classifierStaffId) : t('em.dispatch.coord.noClassifier') },
            ]}
          />
        </InfoCard>
      ) : (
        <InlineMessage tone="info" message={t('em.dispatch.class.none')} testID="dispatch-classification-none" />
      )}
      {c.classification ? <Caption testID="dispatch-classification-author">{t('em.dispatch.class.authorNote')}</Caption> : null}
      <Caption testID="dispatch-classification-no-suggestion">{t('em.dispatch.class.noSuggestion')}</Caption>
      {state === 'noDesignation' ? <InlineMessage tone="info" message={t('em.dispatch.class.noDesignation')} testID="dispatch-classification-no-designation" /> : null}
      {state === 'designated' && caseCommands(p, c).includes('classify') ? <AttestationForm key={`class|${c.version}`} c={c} onChanged={onChanged} /> : null}
    </View>
  );
}

function AttestationForm({ c, onChanged }: { readonly c: DispatchCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  // No clinical value is pre-selected: the doctor chooses explicitly.
  const [attestation, setAttestation] = useState<ClassificationAttestation | null>(null);
  const action: DispatchAction | null = attestation ? { kind: 'classify', caseId: c.caseId, version: c.version, attestation, designation: c.classifierStaffId } : null;
  return (
    <View style={{ gap: 8 }} testID="dispatch-attestation-form">
      <Caption testID="dispatch-attestation-designated-only">{t('em.dispatch.class.designatedOnly', { staff: staffRef(c.classifierStaffId!) })}</Caption>
      <RadioGroup<ClassificationAttestation>
        label={t('em.dispatch.class.attestation')}
        options={CLASSIFICATION_ATTESTATIONS.map((a) => ({ value: a, label: t(attestationKey(a)), description: t(`em.dispatch.attestation.${a}.hint` as TranslationKey) }))}
        value={attestation}
        onChange={setAttestation}
        requirement="required"
        testID="dispatch-attestation"
      />
      {action ? (
        <Runner runnerKey={JSON.stringify(action)} onChanged={onChanged} testID="dispatch-attestation-actions" choices={[{ action, labelKey: 'em.dispatch.cmd.classify', primary: true, confirm: confirmOf('classify'), testID: 'dispatch-attestation-submit' }]} />
      ) : null}
    </View>
  );
}

// ---- linked missions, assignment, link and closure

const PATIENT_IDENTITY_KEY = (x: DispatchMissionRow['patientIdentity']) => `em.dispatch.identity.${x}` as TranslationKey;

function LinkedMissions({ nav, c, token, onChanged }: { readonly nav: DispatchNav; readonly c: DispatchCase; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const { permissions: p } = useEmReady();
  const failureText = usePageFailureText();
  const exact = useExactTimeText();
  const can = canOp(p, 'listEmergencyDispatchMissions');
  const linked = useAllPages<DispatchMissionRow>({ fetchPage: api.missionsPage(c.caseId), getKey: (m) => m.missionId, queryKey: can ? `dsp-missions|${c.caseId}|${token}` : null });
  const commands = caseCommands(p, c);
  const obligations = linked.status === 'ready' ? caseObligations(linked.items) : [];
  return (
    <View style={{ gap: 12 }} testID="dispatch-linked">
      <SectionHeader title={t('em.dispatch.missions.title')} description={t('em.dispatch.missions.description')} />
      {!can ? <Caption testID="dispatch-linked-no-permission">{t('em.dispatch.missions.noPermission')}</Caption> : null}
      {linked.status === 'loading' ? <LoadingState testID="dispatch-linked-loading" /> : null}
      {linked.status === 'error' ? <ErrorState message={failureText(linked.error).message} onRetry={linked.retry} testID="dispatch-linked-error" /> : null}
      {linked.status === 'ready' && linked.items.length === 0 ? <InlineMessage tone="info" message={t('em.dispatch.missions.none')} testID="dispatch-linked-none" /> : null}
      {linked.status === 'ready' ? (
        <View style={{ gap: 8 }} accessibilityRole="list">
          {linked.items.map((m) => (
            <ListRow
              key={m.missionId}
              title={t('em.dispatch.missions.rowTitle', { ref: emRef(m.missionId) })}
              subtitle={t('em.dispatch.missions.rowSubtitle', {
                linked: exact(m.linkedAt),
                identity: t(PATIENT_IDENTITY_KEY(m.patientIdentity)),
                vehicle: m.activeAllocation ? emRef(m.activeAllocation.vehicleId) : t('em.none'),
                support: m.openSupport,
                grant: m.grantId ? emRef(m.grantId) : t('em.none'),
              })}
              status={missionStatus(t, m.status)}
              icon="ambulance"
              onPress={dispatchScreens(p).mission ? () => nav.mission(c.caseId, m.missionId) : undefined}
              testID={`dispatch-linked-${m.missionId}`}
            />
          ))}
        </View>
      ) : null}
      {linked.status === 'ready' && linked.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      {commands.includes('assign') ? <AssignForm key={`assign|${c.version}`} c={c} onChanged={onChanged} /> : null}
      {commands.includes('link') ? <LinkForm key={`link|${c.version}`} c={c} linkedIds={linked.status === 'ready' ? linked.items.map((m) => m.missionId) : []} onChanged={onChanged} /> : null}
      {commands.includes('close') ? (
        <Closure c={c} linkedState={linked.status} complete={linked.status === 'ready' && !linked.truncated} rows={linked.status === 'ready' ? linked.items : []} obligations={obligations} onChanged={onChanged} />
      ) : null}
    </View>
  );
}

function AssignForm({ c, onChanged }: { readonly c: DispatchCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [snapshotToken, setSnapshotToken] = useState(0);
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const action: DispatchAction | null = shiftId && isDispatchReference(reference) ? { kind: 'assign', caseId: c.caseId, caseVersion: c.version, reference, shiftId } : null;
  return (
    <View style={{ gap: 8 }} testID="dispatch-assign">
      <SectionHeader title={t('em.dispatch.assign.title')} description={t('em.dispatch.assign.description')} />
      <AmbulanceSnapshotList
        token={snapshotToken}
        testID="dispatch-assign-snapshot"
        render={(rows) => (
          <SelectField
            label={t('em.dispatch.assign.shift')}
            requirement="required"
            options={rows.map((a) => ({ value: a.shiftId, label: a.vehicleCode, description: t('em.dispatch.ambulances.row', { shift: emRef(a.shiftId), crew: emRef(a.crewId) }) }))}
            value={shiftId}
            onChange={setShiftId}
            helperText={rows.length === 0 ? t('em.dispatch.ambulances.emptyBody') : undefined}
            testID="dispatch-assign-shift"
          />
        )}
      />
      <TextField
        label={t('em.dispatch.assign.reference')}
        value={reference}
        onChangeText={(v) => setReference(v.toUpperCase())}
        autoCapitalize="characters"
        maxLength={32}
        required
        helperText={t('em.dispatch.assign.referenceHint')}
        errorText={reference && !isDispatchReference(reference) ? t('em.form.codeInvalid') : undefined}
        testID="dispatch-assign-reference"
      />
      {action ? (
        <Runner
          runnerKey={JSON.stringify(action)}
          onChanged={() => {
            setSnapshotToken((x) => x + 1);
            onChanged();
          }}
          testID="dispatch-assign-actions"
          choices={[{ action, labelKey: 'em.dispatch.cmd.assign', primary: true, confirm: confirmOf('assign'), testID: 'dispatch-assign-submit' }]}
        />
      ) : null}
    </View>
  );
}

function LinkForm({ c, linkedIds, onChanged }: { readonly c: DispatchCase; readonly linkedIds: readonly string[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const failureText = usePageFailureText();
  const missions = useAllPages<AmbulanceMission>({ fetchPage: api.linkableMissionsPage, getKey: (m) => m.missionId, queryKey: `dsp-linkable|${c.caseId}|${c.version}` });
  const [missionId, setMissionId] = useState<string | null>(null);
  if (missions.status === 'loading' || missions.status === 'idle') return <LoadingState testID="dispatch-link-loading" />;
  if (missions.status === 'error') return <ErrorState message={failureText(missions.error).message} onRetry={missions.retry} testID="dispatch-link-error" />;
  const rows = missions.items.filter((m) => !linkedIds.includes(m.missionId));
  const chosen = rows.find((m) => m.missionId === missionId) ?? null;
  const action: DispatchAction | null = chosen ? { kind: 'link', caseId: c.caseId, missionId: chosen.missionId, caseVersion: c.version, missionVersion: chosen.version } : null;
  return (
    <View style={{ gap: 8 }} testID="dispatch-link">
      <SectionHeader title={t('em.dispatch.link.title')} description={t('em.dispatch.link.description')} />
      <SelectField
        label={t('em.dispatch.link.mission')}
        requirement="required"
        options={rows.map((m) => ({ value: m.missionId, label: m.reference, description: missionStatus(t, m.status).label }))}
        value={missionId}
        onChange={setMissionId}
        helperText={rows.length === 0 ? t('em.dispatch.link.none') : undefined}
        testID="dispatch-link-mission"
      />
      {missions.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      <Caption>{t('em.dispatch.link.serverDecides')}</Caption>
      {action ? <Runner runnerKey={JSON.stringify(action)} onChanged={onChanged} testID="dispatch-link-actions" choices={[{ action, labelKey: 'em.dispatch.cmd.link', primary: true, confirm: confirmOf('link'), testID: 'dispatch-link-submit' }]} /> : null}
    </View>
  );
}

function Closure({
  c,
  linkedState,
  complete,
  rows,
  obligations,
  onChanged,
}: {
  readonly c: DispatchCase;
  readonly linkedState: string;
  readonly complete: boolean;
  readonly rows: readonly DispatchMissionRow[];
  readonly obligations: ReturnType<typeof caseObligations>;
  readonly onChanged: () => void;
}) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const offered = closureOffered(p, c, { complete, rows });
  // No outcome is pre-selected.
  const [outcome, setOutcome] = useState<CaseOutcome | null>(null);
  const action: DispatchAction | null = offered && outcome ? { kind: 'close', caseId: c.caseId, version: c.version, outcome } : null;
  return (
    <View style={{ gap: 8 }} testID="dispatch-closure">
      <SectionHeader title={t('em.dispatch.close.title')} description={t('em.dispatch.close.description')} />
      <Caption testID="dispatch-closure-separate">{t('em.dispatch.close.separate')}</Caption>
      {linkedState !== 'ready' ? <Caption testID="dispatch-closure-pending">{t('em.dispatch.close.needsMissions')}</Caption> : null}
      {linkedState === 'ready' && !complete ? <InlineMessage tone="warning" message={t('em.dispatch.close.incomplete')} testID="dispatch-closure-incomplete" /> : null}
      {obligations.length > 0 ? (
        <View style={{ gap: 6 }} testID="dispatch-closure-obligations">
          <InlineMessage tone="warning" message={t('em.dispatch.close.obligations')} testID="dispatch-closure-obligations-title" />
          {obligations.map((o) => (
            <Caption key={o.missionId} testID={`dispatch-closure-obligation-${o.missionId}`}>
              {t('em.dispatch.close.obligationRow', { ref: emRef(o.missionId), list: o.items.map((i) => t(`em.dispatch.obligation.${i}` as TranslationKey)).join(', ') })}
            </Caption>
          ))}
        </View>
      ) : null}
      {offered ? (
        <View style={{ gap: 8 }}>
          <RadioGroup<CaseOutcome>
            label={t('em.dispatch.close.outcome')}
            options={CASE_OUTCOMES.map((o) => ({ value: o, label: t(outcomeKey(o)), description: t(`em.dispatch.outcome.${o}.hint` as TranslationKey) }))}
            value={outcome}
            onChange={setOutcome}
            requirement="required"
            testID="dispatch-close-outcome"
          />
          <Caption>{t('em.dispatch.close.serverDecides')}</Caption>
          {action ? <Runner runnerKey={JSON.stringify(action)} onChanged={onChanged} testID="dispatch-close-actions" choices={[{ action, labelKey: 'em.dispatch.cmd.close', primary: true, confirm: confirmOf('close'), testID: 'dispatch-close-submit' }]} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function CaseLinks({ nav, caseId }: { readonly nav: DispatchNav; readonly caseId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = dispatchScreens(p);
  return (
    <View style={{ gap: 8 }} accessibilityRole="list" testID="dispatch-case-links">
      {s.locations ? <ListRow title={t('em.dispatch.locations.title')} subtitle={t('em.dispatch.locations.subtitle')} icon="info" onPress={() => nav.locations(caseId)} testID="dispatch-case-link-locations" /> : null}
      {s.history ? <ListRow title={t('em.dispatch.history.title')} subtitle={t('em.dispatch.history.subtitle')} icon="history" onPress={() => nav.history(caseId)} testID="dispatch-case-link-history" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- incident locations

const sourceKey = (s: IncidentLocation['source']) => `em.dispatch.location.source.${s}` as TranslationKey;

export function DispatchLocationsScreen({ nav, caseId }: { readonly nav: DispatchNav; readonly caseId: string | undefined }) {
  const { t } = useI18n();
  return (
    <CaseFrame nav={nav} caseId={caseId} screen="locations" title={t('em.dispatch.locations.title')} subtitle={t('em.dispatch.locations.scope')} testID="screen-dispatch-locations">
      {(id) => <Locations key={id} caseId={id} />}
    </CaseFrame>
  );
}

function Locations({ caseId }: { readonly caseId: string }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const [token, setToken] = useState(0);
  const view = useDispatchCase(caseId, token);
  const c = view.status === 'ready' ? view.data : null;
  return (
    <View style={{ gap: 16 }}>
      {c ? <CaseHeader c={c} testID="dispatch-locations-case" /> : null}
      {c && caseCommands(p, c).includes('recordLocation') ? <LocationForm key={`loc|${c.version}`} c={c} onChanged={() => setToken((x) => x + 1)} /> : null}
      <Caption>{t('em.dispatch.location.provenance')}</Caption>
      <EmPagedList<IncidentLocation>
        fetchPage={api.locationsPage(caseId)}
        getKey={(l) => l.locationId}
        queryKey={`dsp-locations|${caseId}|${token}`}
        renderItem={(l) => (
          <InfoCard title={t('em.dispatch.location.revision', { revision: l.revision })} status={{ label: t(sourceKey(l.source)), tone: l.source === 'DISPATCH_VERIFICATION' ? 'success' : 'info' }} icon="info" testID={`dispatch-location-${l.revision}`}>
            <DetailList
              items={[
                { label: t('em.dispatch.location.source'), value: t(sourceKey(l.source)) },
                { label: t('em.scene.coordinates'), value: l.latitude !== null && l.longitude !== null ? coordinateText(l.latitude, l.longitude) : t('em.none') },
                { label: t('em.position.accuracy'), value: l.accuracyMeters !== null ? t('em.position.accuracyValue', { metres: accuracyMetres(l.accuracyMeters) }) : t('em.scene.noAccuracy') },
                { label: t('em.dispatch.location.description'), value: l.description ?? t('em.none') },
                { label: t('em.dispatch.location.recordedAt'), value: exact(l.recordedAt) },
              ]}
            />
          </InfoCard>
        )}
        emptyTitle={t('em.dispatch.locations.emptyTitle')}
        emptyBody={t('em.dispatch.locations.emptyBody')}
        testID="dispatch-locations"
      />
      <Caption>{t('em.position.accuracyNote')}</Caption>
    </View>
  );
}

const EMPTY_LOCATION: IncidentLocationDraft = { source: null, latitude: '', longitude: '', accuracy: '', description: '' };

function LocationForm({ c, onChanged }: { readonly c: DispatchCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<IncidentLocationDraft>(EMPTY_LOCATION);
  const parsed = parseIncidentLocation(draft);
  const action: DispatchAction | null = parsed ? { kind: 'recordLocation', caseId: c.caseId, version: c.version, location: parsed } : null;
  const touched = draft.source !== null || draft.latitude || draft.longitude || draft.accuracy || draft.description;
  const detailed = draft.source !== null && draft.source !== 'UNKNOWN';
  return (
    <View style={{ gap: 8 }} testID="dispatch-location-form">
      <SectionHeader title={t('em.dispatch.location.formTitle')} description={t('em.dispatch.location.formHint')} />
      <RadioGroup<IncidentLocation['source']>
        label={t('em.dispatch.location.source')}
        options={LOCATION_SOURCES.map((s) => ({ value: s, label: t(sourceKey(s)) }))}
        value={draft.source}
        onChange={(source) => setDraft((d) => ({ ...d, source }))}
        requirement="required"
        testID="dispatch-location-source"
      />
      {detailed ? (
        <View style={{ gap: 8 }}>
          <TextField label={t('em.position.latitude')} value={draft.latitude} onChangeText={(v) => setDraft((d) => ({ ...d, latitude: v }))} keyboardType="numbers-and-punctuation" maxLength={12} optional testID="dispatch-location-latitude" />
          <TextField label={t('em.position.longitude')} value={draft.longitude} onChangeText={(v) => setDraft((d) => ({ ...d, longitude: v }))} keyboardType="numbers-and-punctuation" maxLength={12} optional testID="dispatch-location-longitude" />
          <TextField
            label={t('em.dispatch.location.accuracyInput')}
            value={draft.accuracy}
            onChangeText={(v) => setDraft((d) => ({ ...d, accuracy: v }))}
            keyboardType="number-pad"
            maxLength={6}
            optional
            helperText={t('em.dispatch.location.accuracyHelp')}
            testID="dispatch-location-accuracy"
          />
          <TextField label={t('em.dispatch.location.description')} value={draft.description} onChangeText={(v) => setDraft((d) => ({ ...d, description: v }))} maxLength={200} optional testID="dispatch-location-description" />
        </View>
      ) : null}
      {touched && !parsed ? <InlineMessage tone="warning" message={t('em.dispatch.location.invalid')} testID="dispatch-location-invalid" /> : null}
      {action ? <Runner runnerKey={JSON.stringify(action)} onChanged={onChanged} testID="dispatch-location-actions" choices={[{ action, labelKey: 'em.dispatch.cmd.recordLocation', primary: true, confirm: null, testID: 'dispatch-location-submit' }]} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- minimized history

export function DispatchHistoryScreen({ nav, caseId }: { readonly nav: DispatchNav; readonly caseId: string | undefined }) {
  const { t } = useI18n();
  return (
    <CaseFrame nav={nav} caseId={caseId} screen="history" title={t('em.dispatch.history.title')} subtitle={t('em.dispatch.history.scope')} testID="screen-dispatch-history">
      {(id) => <History key={id} caseId={id} />}
    </CaseFrame>
  );
}

function History({ caseId }: { readonly caseId: string }) {
  const { t } = useI18n();
  const api = useDispatchApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 12 }}>
      <EmPagedList<DispatchEvent>
        fetchPage={api.historyPage(caseId)}
        getKey={(e) => e.eventId}
        queryKey={`dsp-history|${caseId}`}
        renderItem={(e) => <ListRow title={dispatchEventLabel(t, e.eventType)} subtitle={t('em.dispatch.history.row', { time: exact(e.occurredAt), ref: emRef(e.resourceId) })} icon="history" testID={`dispatch-event-${e.eventId}`} />}
        emptyTitle={t('em.dispatch.history.emptyTitle')}
        emptyBody={t('em.dispatch.history.emptyBody')}
        testID="dispatch-history"
      />
      <Caption>{t('em.dispatch.history.minimized')}</Caption>
    </View>
  );
}
