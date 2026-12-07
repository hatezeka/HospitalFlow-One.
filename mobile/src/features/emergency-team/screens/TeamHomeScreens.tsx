/**
 * Emergency Team home, incoming queue, "my handovers", personnel and
 * availability, and unit configuration (P16.07-D).
 *
 *  - The home offers only the screens whose operations the caller may use;
 *    perspectives are derived from operation codes, never from a role name.
 *  - The queue lists the current offers as returned (minimal: identifiers,
 *    status, times; no patient data).
 *  - Availability is a SHORT-LIVED declaration by the professional with an
 *    explicit expiry (shown in hospital time and UTC); it reserves nothing.
 *  - Configuration is write-only in the published contract (no operation
 *    reads the unit, the rosters or the definitions back): each form sends
 *    exactly the published body and shows the server's answer.
 * See docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { teamPerspectives, teamScreens } from '../team-access';
import { useTeamApi, type RosterChange, type TeamAction } from '../team-api';
import { isTeamCode, PREPARATION_KINDS, ROOM_TYPES, TEAM_DUTIES, type IncomingCaseRow, type PreparationKind, type ReceivingPersonnel, type RoomType, type TeamDuty } from '../team-contracts';
import { incomingStatus } from '../team-presentation';
import { confirmOf, TeamRunner, TeamScreen, type TeamNav } from './TeamShared';

type Choice = CommandChoice<TeamAction>;
type YesNo = 'yes' | 'no';
const yesNo = (v: YesNo | null): boolean | null => (v === null ? null : v === 'yes');

export function TeamHomeScreen({ nav }: { readonly nav: TeamNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = teamScreens(p);
  const perspectives = teamPerspectives(p);
  const allowed = s.cases || s.handovers || s.personnel || s.configuration;
  return (
    <TeamScreen nav={nav} allowed={allowed} title={t('em.team.home.title')} subtitle={t('em.team.home.subtitle')} testID="screen-team-home">
      {perspectives.length > 0 ? <Caption testID="team-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`em.team.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="team-links">
        {s.cases ? <ListRow title={t('em.team.cases.title')} subtitle={t('em.team.cases.subtitle')} icon="pending" onPress={nav.cases} testID="team-link-cases" /> : null}
        {s.handovers ? <ListRow title={t('em.team.handovers.title')} subtitle={t('em.team.handovers.subtitle')} icon="verified" onPress={nav.handovers} testID="team-link-handovers" /> : null}
        {s.personnel ? <ListRow title={t('em.team.personnel.title')} subtitle={t('em.team.personnel.subtitle')} icon="person" onPress={nav.personnel} testID="team-link-personnel" /> : null}
        {s.configuration ? <ListRow title={t('em.team.config.title')} subtitle={t('em.team.config.subtitle')} icon="team" onPress={nav.configuration} testID="team-link-configuration" /> : null}
      </View>
      {!s.cases && !s.handovers ? <Caption testID="team-home-no-cases">{t('em.team.home.noCases')}</Caption> : null}
      <Caption testID="team-home-boundaries">{t('em.team.home.boundaries')}</Caption>
      <Caption>{t('ops.presentationOnly')}</Caption>
    </TeamScreen>
  );
}

// ---------------------------------------------------------------- incoming queue

export function TeamCasesScreen({ nav }: { readonly nav: TeamNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTeamApi();
  const exact = useExactTimeText();
  const allowed = teamScreens(p).cases;
  return (
    <TeamScreen nav={nav} allowed={allowed} title={t('em.team.cases.title')} subtitle={t('em.team.cases.scope')} testID="screen-team-cases">
      {allowed ? (
        <EmPagedList<IncomingCaseRow>
          fetchPage={api.casesPage}
          getKey={(r) => r.incomingId}
          queryKey="team-cases"
          renderItem={(r) => (
            <ListRow
              title={t('em.team.case.cardTitle', { ref: emRef(r.incomingId) })}
              subtitle={t('em.team.cases.row', { offered: exact(r.createdAt), department: emRef(r.departmentId) })}
              status={incomingStatus(t, r.status)}
              icon="bed"
              onPress={teamScreens(p).case ? () => nav.incoming(r.incomingId) : undefined}
              testID={`team-case-${r.incomingId}`}
            />
          )}
          emptyTitle={t('em.team.cases.emptyTitle')}
          emptyBody={t('em.team.cases.emptyBody')}
          testID="team-cases"
        />
      ) : null}
    </TeamScreen>
  );
}

// ---------------------------------------------------------------- my handovers

export function TeamHandoversScreen({ nav }: { readonly nav: TeamNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useTeamApi();
  const exact = useExactTimeText();
  const allowed = teamScreens(p).handovers;
  return (
    <TeamScreen nav={nav} allowed={allowed} title={t('em.team.handovers.title')} subtitle={t('em.team.handovers.scope')} testID="screen-team-handovers">
      {allowed ? (
        <EmPagedList
          fetchPage={api.handoversPage}
          getKey={(h) => h.incomingId}
          queryKey="team-handovers"
          renderItem={(h) => (
            <ListRow
              title={t('em.team.handover.rowTitle', { ref: emRef(h.handoverId), version: h.handoverVersion })}
              subtitle={t('em.team.handover.rowSubtitle', { submitted: exact(h.submittedAt), sender: emRef(h.senderHospitalId) })}
              status={h.clarificationRequired ? { label: t('em.team.handover.clarificationPending'), tone: 'warning' } : undefined}
              icon="verified"
              onPress={() => nav.handover(h.incomingId)}
              testID={`team-handover-${h.incomingId}`}
            />
          )}
          emptyTitle={t('em.team.handovers.emptyTitle')}
          emptyBody={t('em.team.handovers.emptyBody')}
          testID="team-handovers"
        />
      ) : null}
    </TeamScreen>
  );
}

// ---------------------------------------------------------------- personnel and availability

/** Short-lived declaration choices (hours ahead). The server bounds and evaluates them. */
export const AVAILABILITY_HOURS = [1, 2, 4, 8] as const;

export function TeamPersonnelScreen({ nav }: { readonly nav: TeamNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = teamScreens(p).personnel;
  return (
    <TeamScreen nav={nav} allowed={allowed} title={t('em.team.personnel.title')} subtitle={t('em.team.personnel.scope')} testID="screen-team-personnel">
      {allowed ? (
        <View style={{ gap: 16 }}>
          {canOp(p, 'declareEmergencyReceivingAvailability') ? <AvailabilityForm /> : null}
          {canOp(p, 'listEmergencyReceivingPersonnel') ? <PersonnelList /> : <Caption testID="team-personnel-no-list">{t('em.team.personnel.noList')}</Caption>}
        </View>
      ) : null}
    </TeamScreen>
  );
}

function AvailabilityForm() {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const [choice, setChoice] = useState<{ readonly value: string; readonly until: string | null } | null>(null);
  const [token, setToken] = useState(0);
  const choices: Choice[] = choice ? [{ action: { kind: 'declareAvailability', availableUntil: choice.until }, labelKey: choice.until ? 'em.team.cmd.declare' : 'em.team.cmd.endAvailability', primary: true, confirm: null, testID: 'team-availability-cmd' }] : [];
  return (
    <View style={{ gap: 8 }} testID="team-availability">
      <SectionHeader title={t('em.team.availability.title')} description={t('em.team.availability.description')} />
      <RadioGroup<string>
        label={t('em.team.availability.until')}
        layout="chips"
        options={[...AVAILABILITY_HOURS.map((h) => ({ value: `${h}`, label: t('em.team.availability.hours', { hours: h }) })), { value: 'end', label: t('em.team.availability.end') }]}
        value={choice?.value ?? null}
        // The expiry is fixed when chosen, so one logical declaration keeps one payload (and one key).
        onChange={(v) => setChoice({ value: v, until: v === 'end' ? null : new Date(Date.now() + Number(v) * 3_600_000).toISOString() })}
        testID="team-availability-choice"
      />
      {choice?.until ? <Caption testID="team-availability-expiry">{t('em.team.availability.expiry', { at: exact(choice.until as Instant) })}</Caption> : null}
      <Caption testID="team-availability-rule">{t('em.team.availability.rule')}</Caption>
      {choices.length > 0 ? <TeamRunner runnerKey={`${token}|${JSON.stringify(choice)}`} choices={choices} onChanged={() => setToken((x) => x + 1)} testID="team-availability-actions" /> : null}
    </View>
  );
}

function PersonnelList() {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="team-personnel">
      <SectionHeader title={t('em.team.personnel.listTitle')} description={t('em.team.personnel.listHint')} />
      <EmPagedList<ReceivingPersonnel>
        fetchPage={api.personnelPage}
        getKey={(x) => x.staffId}
        queryKey="team-personnel"
        renderItem={(x) => (
          <ListRow
            title={t('em.team.staff', { ref: emRef(x.staffId) })}
            subtitle={t('em.team.personnel.row', {
              until: exact(x.availableUntil),
              qualification: [x.emergencyDoctor ? t('em.team.personnel.doctor') : null, x.emergencyNurse ? t('em.team.personnel.nurse') : null].filter(Boolean).join(', ') || t('em.none'),
            })}
            status={x.assigned ? { label: t('em.team.personnel.assigned'), tone: 'info' } : { label: t('em.team.personnel.free'), tone: 'neutral' }}
            icon="person"
            testID={`team-personnel-${x.staffId}`}
          />
        )}
        emptyTitle={t('em.team.personnel.emptyTitle')}
        emptyBody={t('em.team.personnel.emptyBody')}
        testID="team-personnel-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- configuration (unit administrator)

export function TeamConfigurationScreen({ nav }: { readonly nav: TeamNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = teamScreens(p).configuration;
  return (
    <TeamScreen nav={nav} allowed={allowed} title={t('em.team.config.title')} subtitle={t('em.team.config.scope')} testID="screen-team-configuration">
      {allowed ? (
        <View style={{ gap: 24 }}>
          <Caption testID="team-config-write-only">{t('em.team.config.writeOnly')}</Caption>
          {canOp(p, 'configureEmergencyReceivingUnit') ? <UnitForm /> : null}
          {canOp(p, 'configureEmergencyReceivingTeam') ? <TeamForm /> : null}
          {canOp(p, 'configureEmergencyReceivingTeamMember') ? <MemberForm /> : null}
          {canOp(p, 'configureEmergencyReceivingPreparation') ? <PreparationForm /> : null}
        </View>
      ) : null}
    </TeamScreen>
  );
}

function ConfigRunner({ action, labelKey, testID }: { readonly action: TeamAction | null; readonly labelKey: TranslationKey; readonly testID: string }) {
  const [token, setToken] = useState(0);
  if (!action) return null;
  return <TeamRunner runnerKey={`${token}|${JSON.stringify(action)}`} choices={[{ action, labelKey, primary: true, confirm: confirmOf('configure'), testID: `${testID}-cmd` }]} onChanged={() => setToken((x) => x + 1)} testID={testID} />;
}

function UnitForm() {
  const { t } = useI18n();
  const [departmentId, setDepartmentId] = useState('');
  const [roomType, setRoomType] = useState<RoomType | 'ANY' | null>(null);
  const [specialist, setSpecialist] = useState<YesNo | null>(null);
  const required = yesNo(specialist);
  const action: TeamAction | null =
    isBackendUuid(departmentId.trim()) && roomType !== null && required !== null ? { kind: 'configureUnit', departmentId: departmentId.trim(), roomType: roomType === 'ANY' ? null : roomType, specialistRequired: required } : null;
  return (
    <View style={{ gap: 8 }} testID="team-config-unit">
      <SectionHeader title={t('em.team.config.unit')} description={t('em.team.config.unitHint')} />
      <TextField label={t('em.team.config.department')} value={departmentId} onChangeText={setDepartmentId} maxLength={36} required errorText={departmentId && !isBackendUuid(departmentId.trim()) ? t('em.team.config.idInvalid') : undefined} testID="team-config-unit-department" />
      <RadioGroup<RoomType | 'ANY'>
        label={t('em.team.config.roomType')}
        layout="chips"
        options={[{ value: 'ANY', label: t('em.team.config.anyRoomType') }, ...ROOM_TYPES.map((r) => ({ value: r, label: t(`em.team.roomType.${r}` as TranslationKey) }))]}
        value={roomType}
        onChange={setRoomType}
        testID="team-config-unit-room-type"
      />
      <YesNoField label={t('em.team.config.specialistRequired')} value={specialist} onChange={setSpecialist} testID="team-config-unit-specialist" />
      <ConfigRunner action={action} labelKey="em.team.cmd.configureUnit" testID="team-config-unit-actions" />
    </View>
  );
}

function TeamForm() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const action: TeamAction | null = isTeamCode(code) ? { kind: 'configureTeam', code } : null;
  return (
    <View style={{ gap: 8 }} testID="team-config-team">
      <SectionHeader title={t('em.team.config.team')} description={t('em.team.config.teamHint')} />
      <TextField label={t('em.team.config.code')} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={32} required errorText={code && !isTeamCode(code) ? t('em.form.codeInvalid') : undefined} testID="team-config-team-code" />
      <ConfigRunner action={action} labelKey="em.team.cmd.configureTeam" testID="team-config-team-actions" />
    </View>
  );
}

function MemberForm() {
  const { t } = useI18n();
  const [teamId, setTeamId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [mode, setMode] = useState<'ADD' | 'REMOVE' | null>(null);
  const [duty, setDuty] = useState<TeamDuty | null>(null);
  const [req, setReq] = useState<YesNo | null>(null);
  const required = yesNo(req);
  const ids = isBackendUuid(teamId.trim()) && isBackendUuid(staffId.trim());
  let change: RosterChange | null = null;
  if (ids && mode === 'REMOVE') change = { action: 'REMOVE', staffId: staffId.trim() };
  if (ids && mode === 'ADD' && duty && required !== null) change = { action: 'ADD', staffId: staffId.trim(), duty, required };
  const action: TeamAction | null = change ? { kind: 'configureMember', teamId: teamId.trim(), change } : null;
  return (
    <View style={{ gap: 8 }} testID="team-config-member">
      <SectionHeader title={t('em.team.config.member')} description={t('em.team.config.memberHint')} />
      <TextField label={t('em.team.config.teamId')} value={teamId} onChangeText={setTeamId} maxLength={36} required errorText={teamId && !isBackendUuid(teamId.trim()) ? t('em.team.config.idInvalid') : undefined} testID="team-config-member-team" />
      <TextField label={t('em.team.config.staffId')} value={staffId} onChangeText={setStaffId} maxLength={36} required errorText={staffId && !isBackendUuid(staffId.trim()) ? t('em.team.config.idInvalid') : undefined} testID="team-config-member-staff" />
      <RadioGroup<'ADD' | 'REMOVE'>
        label={t('em.team.config.memberAction')}
        layout="chips"
        options={[
          { value: 'ADD', label: t('em.team.config.add') },
          { value: 'REMOVE', label: t('em.team.config.remove') },
        ]}
        value={mode}
        onChange={setMode}
        testID="team-config-member-action"
      />
      {mode === 'ADD' ? (
        <>
          <RadioGroup<TeamDuty> label={t('em.team.duty.label')} layout="chips" options={TEAM_DUTIES.map((d) => ({ value: d, label: t(`em.team.duty.${d}` as TranslationKey) }))} value={duty} onChange={setDuty} testID="team-config-member-duty" />
          <YesNoField label={t('em.team.config.requiredMember')} value={req} onChange={setReq} testID="team-config-member-required" />
        </>
      ) : null}
      <ConfigRunner action={action} labelKey="em.team.cmd.configureMember" testID="team-config-member-actions" />
    </View>
  );
}

function PreparationForm() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [kind, setKind] = useState<PreparationKind | null>(null);
  const [mandatory, setMandatory] = useState<YesNo | null>(null);
  const m = yesNo(mandatory);
  const action: TeamAction | null = isTeamCode(code) && kind && m !== null ? { kind: 'configurePreparation', code, preparationKind: kind, mandatory: m } : null;
  return (
    <View style={{ gap: 8 }} testID="team-config-preparation">
      <SectionHeader title={t('em.team.config.preparation')} description={t('em.team.config.preparationHint')} />
      <TextField label={t('em.team.config.code')} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={32} required errorText={code && !isTeamCode(code) ? t('em.form.codeInvalid') : undefined} testID="team-config-preparation-code" />
      <RadioGroup<PreparationKind> label={t('em.team.prep.kind')} layout="chips" options={PREPARATION_KINDS.map((k) => ({ value: k, label: t(`em.team.prep.kind.${k}` as TranslationKey) }))} value={kind} onChange={setKind} testID="team-config-preparation-kind" />
      <YesNoField label={t('em.team.config.mandatory')} value={mandatory} onChange={setMandatory} testID="team-config-preparation-mandatory" />
      <ConfigRunner action={action} labelKey="em.team.cmd.configurePreparation" testID="team-config-preparation-actions" />
    </View>
  );
}

/** A required yes / no choice with nothing pre-selected. */
function YesNoField({ label, value, onChange, testID }: { readonly label: string; readonly value: YesNo | null; readonly onChange: (v: YesNo) => void; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <RadioGroup<YesNo>
      label={label}
      layout="chips"
      options={[
        { value: 'yes', label: t('em.yes') },
        { value: 'no', label: t('em.no') },
      ]}
      value={value}
      onChange={onChange}
      testID={testID}
    />
  );
}
