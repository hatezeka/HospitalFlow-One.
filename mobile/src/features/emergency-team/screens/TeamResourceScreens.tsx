/**
 * Receiving resources of one incoming case (P16.07-D): team assignment and
 * replacement with individual acknowledgement, room reservation (explicit
 * replacement only) and its history, preparation assignment and evidence,
 * and specialist requests.
 *
 *  - A room reservation never creates Care occupancy and is not an
 *    availability declaration; no room is substituted implicitly: replacing
 *    the current reservation is an explicit, confirmed act that also needs
 *    `emergency.team.assign` (published).
 *  - A team replacement is explicit and confirmed; the app re-reads the case
 *    and refuses when the current assignment is not the one the user saw.
 *  - Preparation evidence results and specialist responses are human
 *    choices: nothing is pre-selected or suggested.
 *  - Specialist assignment, cancellation and response carry the REQUEST
 *    version (re-read before assignment and cancellation).
 * See docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import type { FetchCursorPage } from '@/services/pagination/cursor-pagination';
import { useAllPages, type AllPagesView } from '@/services/pagination/use-all-pages';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText, usePageFailureText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { canRecordPreparation, canReplaceRoom } from '../team-access';
import { useTeamApi, type TeamAction } from '../team-api';
import { PREPARATION_RESULTS, type IncomingCase, type PreparationResult, type ResourceOf, type RoomReservation, type TeamAssignment, type TeamMember } from '../team-contracts';
import { ackAssignmentOffered, preparationResult, roomReserveOffered, specialistCommands, specialistStatus, teamAssignOffered } from '../team-presentation';
import { confirmOf, IncomingFrame, IncomingHeader, TeamRunner, useIncomingCase, type TeamNav } from './TeamShared';

type Choice = CommandChoice<TeamAction>;
type Props = { readonly nav: TeamNav; readonly incomingId: string | undefined };

/** The case of a resource screen (loading / not found / error), re-read with `token`. */
function CaseOf({ incomingId, token, testID, children }: { readonly incomingId: string; readonly token: number; readonly testID: string; readonly children: (c: IncomingCase) => ReactNode }) {
  const { t } = useI18n();
  const view = useIncomingCase(incomingId, token);
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.team.case.notFound')} testID={`${testID}-not-found`} />}>
      {children}
    </ResourceStates>
  );
}

/** A complete bounded selector traversal with its states (rows in memory only). */
function AllRows<T>({ view, retry, testID, children }: { readonly view: AllPagesView<T>; readonly retry: () => void; readonly testID: string; readonly children: (rows: readonly T[]) => ReactNode }) {
  const { t } = useI18n();
  const failureText = usePageFailureText();
  if (view.status === 'idle') return null;
  if (view.status === 'loading') return <LoadingState testID={`${testID}-loading`} />;
  if (view.status === 'error') return <ErrorState message={failureText(view.error).message} onRetry={retry} testID={`${testID}-error`} />;
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {children(view.items)}
      {view.truncated ? <InlineMessage tone="warning" message={t('em.team.list.truncated')} testID={`${testID}-truncated`} /> : null}
    </View>
  );
}

function useRows<T>(fetchPage: FetchCursorPage<T>, getKey: (x: T) => string, queryKey: string | null) {
  return useAllPages<T>({ fetchPage, getKey, queryKey });
}

// ---------------------------------------------------------------- team

export function TeamAssignmentScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="team" title={t('em.team.assignment.title')} subtitle={t('em.team.assignment.scope')} testID="screen-team-assignment">
      {(id) => <TeamView key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function TeamView({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  return (
    <CaseOf incomingId={incomingId} token={token} testID="team-assignment-case">
      {(c) => (
        <View style={{ gap: 16 }}>
          <IncomingHeader c={c} testID="team-assignment-header" />
          {c.teamAssignmentId ? <Members incomingId={incomingId} assignmentId={c.teamAssignmentId} token={token} /> : <Caption testID="team-assignment-none">{t('em.team.assignment.none')}</Caption>}
          <TeamCommands c={c} onChanged={refresh} />
          <SectionHeader title={t('em.team.assignment.history')} />
          <EmPagedList<TeamAssignment>
            fetchPage={api.assignmentsPage(incomingId)}
            getKey={(a) => a.assignmentId}
            queryKey={`team-assignments|${incomingId}|${token}`}
            renderItem={(a) => (
              <ListRow
                title={t('em.team.assignment.row', { ref: emRef(a.assignmentId), team: emRef(a.teamId) })}
                subtitle={t('em.team.assignment.rowSubtitle', { at: exact(a.createdAt), by: emRef(a.assignedByStaffId), released: a.releasedAt ? exact(a.releasedAt) : t('em.team.current') })}
                icon="team"
                testID={`team-assignment-${a.assignmentId}`}
              />
            )}
            emptyTitle={t('em.team.assignment.emptyTitle')}
            emptyBody={t('em.team.assignment.emptyBody')}
            testID="team-assignments"
          />
        </View>
      )}
    </CaseOf>
  );
}

function Members({ incomingId, assignmentId, token }: { readonly incomingId: string; readonly assignmentId: string; readonly token: number }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="team-members">
      <SectionHeader title={t('em.team.members.title')} description={t('em.team.members.hint')} />
      <EmPagedList<TeamMember>
        fetchPage={api.membersPage(incomingId, assignmentId)}
        getKey={(m) => m.memberId}
        queryKey={`team-members|${incomingId}|${assignmentId}|${token}`}
        renderItem={(m) => (
          <ListRow
            title={t('em.team.staff', { ref: emRef(m.staffId) })}
            subtitle={t('em.team.members.row', { duty: t(`em.team.duty.${m.duty}` as TranslationKey), required: m.required ? t('em.team.members.required') : t('em.team.members.optional') })}
            status={m.releasedAt ? { label: t('em.team.members.released'), tone: 'neutral' } : m.acknowledgedAt ? { label: t('em.team.members.acknowledgedAt', { at: exact(m.acknowledgedAt) }), tone: 'success' } : { label: t('em.team.members.notAcknowledged'), tone: 'warning' }}
            icon="person"
            testID={`team-member-${m.memberId}`}
          />
        )}
        emptyTitle={t('em.team.members.emptyTitle')}
        emptyBody={t('em.team.members.emptyBody')}
        testID="team-members-list"
      />
    </View>
  );
}

function TeamCommands({ c, onChanged }: { readonly c: IncomingCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const [teamId, setTeamId] = useState<string | null>(null);
  const assign = teamAssignOffered(p, c);
  const teams = useRows(api.resourcesPage(c.incomingId, 'TEAM'), (x) => x.resourceId, assign && canOp(p, 'listEmergencyReceivingResources') ? `team-teams|${c.incomingId}|${c.version}` : null);
  const v = { incomingId: c.incomingId, version: c.version };
  const choices: Choice[] = [];
  if (ackAssignmentOffered(p, c)) choices.push({ action: { kind: 'acknowledgeAssignment', ...v }, labelKey: 'em.team.cmd.acknowledgeAssignment', primary: true, confirm: null, testID: 'team-assignment-cmd-acknowledge' });
  if (assign && teamId)
    choices.push({
      action: { kind: 'assignTeam', ...v, teamId, replacing: c.teamAssignmentId },
      labelKey: c.teamAssignmentId ? 'em.team.cmd.replaceTeam' : 'em.team.cmd.assignTeam',
      primary: false,
      confirm: c.teamAssignmentId ? confirmOf('replaceTeam') : null,
      testID: 'team-assignment-cmd-assign',
    });
  return (
    <View style={{ gap: 12 }} testID="team-assignment-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.team.assignment.commandsHint')} />
      {ackAssignmentOffered(p, c) ? <Caption testID="team-assignment-ack-rule">{t('em.team.assignment.ackRule')}</Caption> : null}
      {assign ? (
        <AllRows view={teams} retry={teams.retry} testID="team-assignment-teams">
          {(rows) => (
            <SelectField
              label={c.teamAssignmentId ? t('em.team.assignment.replaceWith') : t('em.team.assignment.team')}
              options={rows.map((x) => ({ value: x.resourceId, label: x.code, description: x.reserved ? t('em.team.reserved') : t('em.team.notReserved') }))}
              value={teamId}
              onChange={setTeamId}
              testID="team-assignment-team"
            />
          )}
        </AllRows>
      ) : null}
      {assign ? <Caption testID="team-assignment-eligibility">{t('em.team.assignment.eligibility')}</Caption> : null}
      {choices.length === 0 ? <Caption testID="team-assignment-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <TeamRunner runnerKey={`${c.version}|${teamId ?? ''}`} choices={choices} onChanged={onChanged} testID="team-assignment-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- room

export function TeamRoomScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="room" title={t('em.team.room.title')} subtitle={t('em.team.room.scope')} testID="screen-team-room">
      {(id) => <RoomView key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function RoomView({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  const [token, setToken] = useState(0);
  return (
    <CaseOf incomingId={incomingId} token={token} testID="team-room-case">
      {(c) => (
        <View style={{ gap: 16 }}>
          <IncomingHeader c={c} testID="team-room-header" />
          <Caption testID="team-room-not-occupancy">{t('em.team.room.notOccupancy')}</Caption>
          <RoomCommands c={c} onChanged={() => setToken((x) => x + 1)} />
          <SectionHeader title={t('em.team.room.history')} />
          <EmPagedList<RoomReservation>
            fetchPage={api.reservationsPage(incomingId)}
            getKey={(r) => r.reservationId}
            queryKey={`team-reservations|${incomingId}|${token}`}
            renderItem={(r) => (
              <ListRow
                title={t('em.team.room.row', { ref: emRef(r.reservationId), room: emRef(r.roomId) })}
                subtitle={t('em.team.room.rowSubtitle', { at: exact(r.createdAt), by: emRef(r.reservedByStaffId), released: r.releasedAt ? exact(r.releasedAt) : t('em.team.current') })}
                icon="bed"
                testID={`team-reservation-${r.reservationId}`}
              />
            )}
            emptyTitle={t('em.team.room.emptyTitle')}
            emptyBody={t('em.team.room.emptyBody')}
            testID="team-reservations"
          />
        </View>
      )}
    </CaseOf>
  );
}

function RoomCommands({ c, onChanged }: { readonly c: IncomingCase; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const [roomId, setRoomId] = useState<string | null>(null);
  const offered = roomReserveOffered(p, c);
  const replacing = c.roomReservationId;
  // An existing reservation is only ever REPLACED explicitly (never a silent second room).
  const allowed = offered && (!replacing || canReplaceRoom(p));
  const canList = canOp(p, 'listEmergencyReceivingResources');
  const rooms = useRows(api.resourcesPage(c.incomingId, 'ROOM'), (x) => x.resourceId, allowed && canList ? `team-rooms|${c.incomingId}|${c.version}` : null);
  const choices: Choice[] =
    allowed && roomId
      ? [
          {
            action: { kind: 'reserveRoom', incomingId: c.incomingId, version: c.version, roomId, replacing },
            labelKey: replacing ? 'em.team.cmd.replaceRoom' : 'em.team.cmd.reserveRoom',
            primary: true,
            confirm: confirmOf(replacing ? 'replaceRoom' : 'reserveRoom'),
            testID: 'team-room-cmd',
          },
        ]
      : [];
  return (
    <View style={{ gap: 12 }} testID="team-room-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('em.team.room.commandsHint')} />
      {offered && replacing && !canReplaceRoom(p) ? <Caption testID="team-room-replace-needs-code">{t('em.team.room.replaceNeedsCode')}</Caption> : null}
      {allowed && !canList ? <Caption testID="team-room-no-list">{t('em.team.room.noList')}</Caption> : null}
      {allowed && canList ? (
        <AllRows view={rooms} retry={rooms.retry} testID="team-room-rooms">
          {(rows) => {
            // Only unoccupied, unreserved eligible rooms can be chosen; the others are listed as returned.
            const free = rows.filter((r) => !r.occupied && !r.reserved);
            return (
              <View style={{ gap: 8 }}>
                <SelectField
                  label={replacing ? t('em.team.room.replaceWith') : t('em.team.room.room')}
                  options={free.map((r) => ({ value: r.resourceId, label: r.code }))}
                  value={roomId}
                  onChange={setRoomId}
                  helperText={free.length === 0 ? t('em.team.room.noneFree') : undefined}
                  testID="team-room-room"
                />
                {rows
                  .filter((r) => r.occupied || r.reserved)
                  .map((r) => (
                    <Caption key={r.resourceId} testID={`team-room-unavailable-${r.resourceId}`}>
                      {t('em.team.room.unavailable', { code: r.code, state: r.occupied ? t('em.team.room.occupied') : t('em.team.reserved') })}
                    </Caption>
                  ))}
              </View>
            );
          }}
        </AllRows>
      ) : null}
      {choices.length === 0 ? <Caption testID="team-room-no-commands">{t('ops.actions.none')}</Caption> : null}
      {choices.length > 0 ? <TeamRunner runnerKey={`${c.version}|${roomId ?? ''}`} choices={choices} onChanged={onChanged} testID="team-room-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- preparations

export function TeamPreparationsScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="preparations" title={t('em.team.prep.title')} subtitle={t('em.team.prep.scope')} testID="screen-team-preparations">
      {(id) => <PreparationsView key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function PreparationsView({ incomingId }: { readonly incomingId: string }) {
  const api = useTeamApi();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  return (
    <CaseOf incomingId={incomingId} token={token} testID="team-prep-case">
      {(c) => <PreparationList c={c} token={token} onChanged={refresh} api={api} />}
    </CaseOf>
  );
}

function PreparationList({ c, token, onChanged, api }: { readonly c: IncomingCase; readonly token: number; readonly onChanged: () => void; readonly api: ReturnType<typeof useTeamApi> }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const defs = useRows(api.resourcesPage(c.incomingId, 'PREPARATION'), (x) => x.resourceId, `team-preps|${c.incomingId}|${c.version}|${token}`);
  return (
    <View style={{ gap: 16 }}>
      <IncomingHeader c={c} testID="team-prep-header" />
      <Caption testID="team-prep-rule">{t('em.team.prep.rule')}</Caption>
      <AllRows view={defs} retry={defs.retry} testID="team-prep-list">
        {(rows) =>
          rows.length === 0 ? (
            <Caption testID="team-prep-empty">{t('em.team.prep.empty')}</Caption>
          ) : (
            rows.map((d) => (
              <View key={d.resourceId} style={{ gap: 8 }} testID={`team-prep-${d.code}`}>
                <ListRow
                  title={t('em.team.prep.row', { code: d.code, kind: t(`em.team.prep.kind.${d.preparationKind}` as TranslationKey) })}
                  subtitle={
                    d.evidence
                      ? t('em.team.prep.evidence', { staff: emRef(d.evidence.assignedStaffId), at: d.evidence.recordedAt ? exact(d.evidence.recordedAt) : t('em.team.prep.notRecorded') })
                      : t('em.team.prep.unassigned')
                  }
                  meta={d.mandatory ? t('em.team.prep.mandatory') : t('em.team.prep.optional')}
                  status={preparationResult(t, d.evidence?.result ?? null)}
                  icon="check"
                  testID={`team-prep-row-${d.code}`}
                />
                <PreparationCommands c={c} d={d} onChanged={onChanged} />
              </View>
            ))
          )
        }
      </AllRows>
    </View>
  );
}

function PreparationCommands({ c, d, onChanged }: { readonly c: IncomingCase; readonly d: ResourceOf<'PREPARATION'>; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const [staffId, setStaffId] = useState<string | null>(null);
  // No evidence result is pre-selected: the assigned person states what they checked.
  const [result, setResult] = useState<PreparationResult | null>(null);
  const acknowledged = c.status === 'ACKNOWLEDGED';
  const canAssign = acknowledged && !!c.teamAssignmentId && canOp(p, 'assignEmergencyReceivingPreparation');
  const members = useRows(api.membersPage(c.incomingId, c.teamAssignmentId ?? ''), (m) => m.memberId, canAssign ? `team-prep-members|${c.incomingId}|${c.teamAssignmentId}|${c.version}` : null);
  const canRecord = acknowledged && !!d.evidence && d.evidence.result === null && canRecordPreparation(p, d.preparationKind);
  const v = { incomingId: c.incomingId, version: c.version };
  const choices: Choice[] = [];
  if (canAssign && staffId) choices.push({ action: { kind: 'assignPreparation', ...v, definitionId: d.resourceId, staffId }, labelKey: 'em.team.cmd.assignPreparation', primary: false, confirm: null, testID: `team-prep-cmd-assign-${d.code}` });
  if (canRecord && result) choices.push({ action: { kind: 'recordPreparation', ...v, preparationId: d.evidence!.preparationId, result }, labelKey: 'em.team.cmd.recordPreparation', primary: true, confirm: confirmOf('recordPreparation'), testID: `team-prep-cmd-record-${d.code}` });
  if (!canAssign && !canRecord) return null;
  return (
    <View style={{ gap: 8 }}>
      {canAssign ? (
        <AllRows view={members} retry={members.retry} testID={`team-prep-members-${d.code}`}>
          {(rows) => (
            <SelectField
              label={t('em.team.prep.assignTo')}
              options={rows.filter((m) => !m.releasedAt).map((m) => ({ value: m.staffId, label: t('em.team.staff', { ref: emRef(m.staffId) }), description: t(`em.team.duty.${m.duty}` as TranslationKey) }))}
              value={staffId}
              onChange={setStaffId}
              testID={`team-prep-staff-${d.code}`}
            />
          )}
        </AllRows>
      ) : null}
      {canRecord ? (
        <>
          <RadioGroup<PreparationResult> label={t('em.team.prep.result')} layout="chips" options={PREPARATION_RESULTS.map((r) => ({ value: r, label: t(`em.team.prep.result.${r}` as TranslationKey) }))} value={result} onChange={setResult} testID={`team-prep-result-${d.code}`} />
          <Caption>{t('em.team.prep.recordRule')}</Caption>
        </>
      ) : null}
      {choices.length > 0 ? <TeamRunner runnerKey={`${c.version}|${d.resourceId}|${staffId ?? ''}|${result ?? ''}`} choices={choices} onChanged={onChanged} testID={`team-prep-actions-${d.code}`} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- specialists

export function TeamSpecialistsScreen({ nav, incomingId }: Props) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="specialists" title={t('em.team.specialists.title')} subtitle={t('em.team.specialists.scope')} testID="screen-team-specialists">
      {(id) => <SpecialistsView key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function SpecialistsView({ incomingId }: { readonly incomingId: string }) {
  const [token, setToken] = useState(0);
  return (
    <CaseOf incomingId={incomingId} token={token} testID="team-specialists-case">
      {(c) => <Specialists c={c} token={token} onChanged={() => setToken((x) => x + 1)} />}
    </CaseOf>
  );
}

function Specialists({ c, token, onChanged }: { readonly c: IncomingCase; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const [specializationId, setSpecializationId] = useState<string | null>(null);
  const specs = useRows(api.resourcesPage(c.incomingId, 'SPECIALIZATION'), (x) => x.resourceId, `team-specs|${c.incomingId}|${token}`);
  const requests = useRows(api.resourcesPage(c.incomingId, 'SPECIALIST_REQUEST'), (x) => x.resourceId, `team-spec-requests|${c.incomingId}|${c.version}|${token}`);
  const codeOf = (id: string) => (specs.status === 'ready' ? (specs.items.find((s) => s.resourceId === id)?.code ?? emRef(id)) : emRef(id));
  const canRequest = c.status === 'ACKNOWLEDGED' && canOp(p, 'requestEmergencyReceivingSpecialist');
  return (
    <View style={{ gap: 16 }}>
      <IncomingHeader c={c} testID="team-specialists-header" />
      <SectionHeader title={t('em.team.specialists.requests')} description={t('em.team.specialists.requestsHint')} />
      <AllRows view={requests} retry={requests.retry} testID="team-specialist-requests">
        {(rows) =>
          rows.length === 0 ? (
            <Caption testID="team-specialist-requests-empty">{t('em.team.specialists.none')}</Caption>
          ) : (
            rows.map((r) => <SpecialistRequest key={r.resourceId} c={c} r={r} code={codeOf(r.specializationId)} onChanged={onChanged} />)
          )
        }
      </AllRows>
      {canRequest ? (
        <View style={{ gap: 8 }} testID="team-specialist-request-form">
          <AllRows view={specs} retry={specs.retry} testID="team-specializations">
            {(rows) => (
              <SelectField label={t('em.team.specialists.specialization')} options={rows.map((s) => ({ value: s.resourceId, label: s.code }))} value={specializationId} onChange={setSpecializationId} testID="team-specialization" />
            )}
          </AllRows>
          {specializationId ? (
            <TeamRunner
              runnerKey={`${c.version}|${specializationId}`}
              choices={[{ action: { kind: 'requestSpecialist', incomingId: c.incomingId, version: c.version, specializationId }, labelKey: 'em.team.cmd.requestSpecialist', primary: true, confirm: null, testID: 'team-specialist-cmd-request' }]}
              onChanged={onChanged}
              testID="team-specialist-request-actions"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function SpecialistRequest({ c, r, code, onChanged }: { readonly c: IncomingCase; readonly r: ResourceOf<'SPECIALIST_REQUEST'>; readonly code: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [staffId, setStaffId] = useState('');
  const cmds = specialistCommands(p, r.status);
  const at = { incomingId: c.incomingId, requestId: r.resourceId, version: r.version };
  const choices: Choice[] = [];
  if (cmds.includes('assign') && isBackendUuid(staffId.trim())) choices.push({ action: { kind: 'assignSpecialist', ...at, staffId: staffId.trim() }, labelKey: 'em.team.cmd.assignSpecialist', primary: true, confirm: null, testID: `team-specialist-cmd-assign-${r.resourceId}` });
  if (cmds.includes('accept')) choices.push({ action: { kind: 'respondSpecialist', ...at, status: 'ACCEPTED' }, labelKey: 'em.team.cmd.acceptSpecialist', primary: true, confirm: null, testID: `team-specialist-cmd-accept-${r.resourceId}` });
  if (cmds.includes('resolve')) choices.push({ action: { kind: 'respondSpecialist', ...at, status: 'RESOLVED' }, labelKey: 'em.team.cmd.resolveSpecialist', primary: false, confirm: null, testID: `team-specialist-cmd-resolve-${r.resourceId}` });
  if (cmds.includes('cancel')) choices.push({ action: { kind: 'cancelSpecialist', ...at }, labelKey: 'em.team.cmd.cancelSpecialist', primary: false, confirm: confirmOf('cancelSpecialist'), testID: `team-specialist-cmd-cancel-${r.resourceId}` });
  return (
    <View style={{ gap: 8 }} testID={`team-specialist-${r.resourceId}`}>
      <ListRow
        title={t('em.team.specialists.row', { code })}
        subtitle={t('em.team.specialists.rowSubtitle', { staff: r.assignedStaffId ? emRef(r.assignedStaffId) : t('em.none'), version: r.version })}
        status={specialistStatus(t, r.status)}
        icon="person"
        testID={`team-specialist-row-${r.resourceId}`}
      />
      {cmds.includes('assign') ? (
        <TextField label={t('em.team.specialists.staffId')} value={staffId} onChangeText={setStaffId} maxLength={36} helperText={t('em.team.specialists.staffIdHint')} errorText={staffId && !isBackendUuid(staffId.trim()) ? t('em.team.config.idInvalid') : undefined} testID={`team-specialist-staff-${r.resourceId}`} />
      ) : null}
      {cmds.includes('accept') || cmds.includes('resolve') ? <Caption>{t('em.team.specialists.personalRule')}</Caption> : null}
      {choices.length > 0 ? <TeamRunner runnerKey={`${r.version}|${staffId}`} choices={choices} onChanged={onChanged} testID={`team-specialist-actions-${r.resourceId}`} /> : null}
    </View>
  );
}
