/**
 * Crews, crew memberships and eligible personnel (P16.07-A).
 *
 * Membership changes use exactly the published discriminators of
 * `changeAmbulanceCrewMembership`:
 *   ASSIGN + DRIVER    → `lead: false` (a driver can never be crew lead)
 *   ASSIGN + CLINICIAN → `lead: true | false`
 *   REMOVE             → staff id only
 * The server decides eligibility, the "outside active shifts" rule and
 * retirement; the UI only offers the published shapes and shows the answer.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { SelectField } from '@/design-system/components/forms/SearchAndSelect';
import { RadioGroup, SwitchField } from '@/design-system/components/forms/SelectionControls';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { ambulanceScreens } from '../ambulance-access';
import { sameAmbulanceAction, useAmbulanceApi, type AmbulanceAction, type AmbulanceActionResult } from '../ambulance-api';
import { CREW_DUTIES, MEMBERSHIP_STATES, RECORD_STATES, type AmbulanceCrew, type AmbulancePersonnel, type CrewDuty, type CrewMember, type MembershipState, type RecordState } from '../ambulance-contracts';
import { crewEligibility, validCodeLabel } from '../ambulance-presentation';
import { AmbulanceScreen, CrewRow, lookupCode, useCrewLookup, type AmbulanceNav } from './AmbulanceShared';
import { CodeLabelFields } from './FleetScreens';

// ---------------------------------------------------------------- crews

export function AmbulanceCrewsScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).crews;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.crews.title')} subtitle={t('em.crews.scope')} testID="screen-ambulance-crews">
      {allowed ? <Crews nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function Crews({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const [state, setState] = useState<RecordState>('ACTIVE');
  const [token, setToken] = useState(0);
  return (
    <View style={{ gap: 16 }}>
      <RadioGroup<RecordState> label={t('em.filter.record')} layout="chips" options={RECORD_STATES.map((s) => ({ value: s, label: t(`em.recordFilter.${s}` as TranslationKey) }))} value={state} onChange={setState} testID="ambulance-crews-state" />
      <Caption>{t('em.crews.eligibilityNote')}</Caption>
      <EmPagedList<AmbulanceCrew>
        fetchPage={api.crewsPage(state)}
        getKey={(c) => c.crewId}
        queryKey={`amb-crews|${state}|${token}`}
        renderItem={(c) => <CrewRow crew={c} onOpen={canOp(p, 'listAmbulanceCrewMembers') ? () => nav.crew(c.crewId) : undefined} testID={`ambulance-crew-${c.code}`} />}
        emptyTitle={t('em.crews.emptyTitle')}
        emptyBody={t('em.crews.emptyBody')}
        testID="ambulance-crews"
      />
      {canOp(p, 'registerAmbulanceCrew') ? <RegisterCrew onCreated={() => setToken((x) => x + 1)} /> : null}
    </View>
  );
}

function RegisterCrew({ onCreated }: { readonly onCreated: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const action: AmbulanceAction | null = validCodeLabel({ code, label }) ? { kind: 'registerCrew', code, label } : null;
  return (
    <View style={{ gap: 12 }} testID="ambulance-crew-form">
      <SectionHeader title={t('em.crews.new')} />
      <CodeLabelFields code={code} label={label} onCode={setCode} onLabel={setLabel} testID="ambulance-crew" />
      {action ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={JSON.stringify(action)}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[{ action, labelKey: 'em.cmd.registerCrew', primary: true, confirm: null, testID: 'ambulance-crew-create' }]}
          onConfirmed={onCreated}
          onRefresh={onCreated}
          refreshing={false}
          testID="ambulance-crew-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- crew detail

export function AmbulanceCrewScreen({ nav, crewId }: { readonly nav: AmbulanceNav; readonly crewId: string | undefined }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const valid = isBackendUuid(crewId) && ambulanceScreens(p).crew;
  return (
    <AmbulanceScreen nav={nav} allowed={valid} title={t('em.crew.title')} testID="screen-ambulance-crew">
      {valid ? <CrewDetail crewId={crewId as string} /> : null}
    </AmbulanceScreen>
  );
}

function CrewDetail({ crewId }: { readonly crewId: string }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const [token, setToken] = useState(0);
  const [state, setState] = useState<MembershipState>('CURRENT');
  const crews = useCrewLookup(p);
  const crew = crews.status === 'ready' ? (crews.items.find((c) => c.crewId === crewId) ?? null) : null;
  const current = useAllPages<CrewMember>({ fetchPage: api.crewMembersPage(crewId, 'CURRENT'), getKey: (m) => m.membershipId, queryKey: `amb-members-current|${crewId}|${token}` });
  const currentMembers = current.status === 'ready' ? current.items : [];
  const refresh = () => setToken((x) => x + 1);
  const manage = !!crew && !crew.retiredAt;
  return (
    <View style={{ gap: 16 }}>
      <InfoCard
        title={crew ? t('em.crew.rowTitle', { code: crew.code, label: crew.label }) : t('em.ref', { ref: emRef(crewId) })}
        status={crew ? crewEligibility(t, crew) : undefined}
        icon="team"
        testID="ambulance-crew-card">
        <DetailList
          items={[
            { label: t('em.crew.members'), value: current.status === 'ready' ? String(currentMembers.length) : t('em.loading') },
            { label: t('em.crew.lead'), value: current.status === 'ready' ? (currentMembers.find((m) => m.lead)?.staffCode ?? t('em.none')) : t('em.loading') },
            { label: t('em.vehicle.record'), value: crew?.retiredAt ? t('em.vehicle.retiredAt', { time: exact(crew.retiredAt) }) : crew ? t('em.record.active') : t('em.unknown') },
          ]}
        />
      </InfoCard>
      <RadioGroup<MembershipState> label={t('em.crew.membersFilter')} layout="chips" options={MEMBERSHIP_STATES.map((s) => ({ value: s, label: t(`em.membership.${s}` as TranslationKey) }))} value={state} onChange={setState} testID="ambulance-members-state" />
      <EmPagedList<CrewMember>
        fetchPage={api.crewMembersPage(crewId, state)}
        getKey={(m) => m.membershipId}
        queryKey={`amb-members|${crewId}|${state}|${token}`}
        renderItem={(m) => <MemberRow member={m} />}
        emptyTitle={t('em.crew.membersEmptyTitle')}
        emptyBody={t('em.crew.membersEmptyBody')}
        testID="ambulance-members"
      />
      {manage && canOp(p, 'changeAmbulanceCrewMembership') ? <MembershipForm key={`m|${token}`} crewId={crewId} members={currentMembers} onChanged={refresh} /> : null}
      {manage && canOp(p, 'retireAmbulanceCrew') ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('em.crew.retireTitle')} description={t('em.crew.retireHint')} />
          <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
            key={`retire|${crewId}|${token}`}
            run={api.run}
            same={sameAmbulanceAction}
            choices={[{ action: { kind: 'retireCrew', crewId }, labelKey: 'em.cmd.retireCrew', primary: false, confirm: { titleKey: 'em.cmd.retireCrew.title', messageKey: 'em.cmd.retireCrew.body' }, testID: 'ambulance-cmd-retireCrew' }]}
            onConfirmed={() => {
              crews.retry();
              refresh();
            }}
            onRefresh={() => {
              crews.retry();
              refresh();
            }}
            refreshing={false}
            testID="ambulance-crew-retire"
          />
        </View>
      ) : null}
    </View>
  );
}

function MemberRow({ member: m }: { readonly member: CrewMember }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const role = m.duty === 'DRIVER' ? t('em.role.driver') : m.lead ? t('em.role.lead') : t('em.role.clinician');
  return (
    <ListRow
      title={t('em.member.rowTitle', { code: m.staffCode, role })}
      subtitle={m.endedAt ? t('em.member.ended', { joined: exact(m.joinedAt), ended: exact(m.endedAt) }) : t('em.member.joined', { joined: exact(m.joinedAt) })}
      status={m.eligible ? { label: t('em.member.eligible'), tone: 'success' } : { label: t('em.member.notEligible'), tone: 'warning' }}
      icon="person"
      testID={`ambulance-member-${m.staffCode}${m.endedAt ? '-ended' : ''}`}
    />
  );
}

type Change = 'assign' | 'remove';

function MembershipForm({ crewId, members, onChanged }: { readonly crewId: string; readonly members: readonly CrewMember[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const [change, setChange] = useState<Change>('assign');
  const [duty, setDuty] = useState<CrewDuty>('CLINICIAN');
  const [staffId, setStaffId] = useState<string | null>(null);
  const [lead, setLead] = useState(false);
  const canList = canOp(p, 'listEligibleAmbulancePersonnel');
  const personnel = useAllPages<AmbulancePersonnel>({ fetchPage: api.personnelPage(duty), getKey: (x) => x.staffId, queryKey: change === 'assign' && canList ? `amb-personnel|${duty}` : null });
  const candidates = personnel.status === 'ready' ? personnel.items.filter((x) => (duty === 'DRIVER' ? x.eligibleDriver : x.eligibleClinician)) : [];
  let action: AmbulanceAction | null = null;
  if (staffId && change === 'remove') action = { kind: 'removeMember', crewId, staffId };
  if (staffId && change === 'assign') action = duty === 'DRIVER' ? { kind: 'assignDriver', crewId, staffId } : { kind: 'assignClinician', crewId, staffId, lead };
  const choice: CommandChoice<AmbulanceAction> | null = action
    ? {
        action,
        labelKey: change === 'remove' ? 'em.cmd.removeMember' : 'em.cmd.assignMember',
        primary: change === 'assign',
        confirm: change === 'remove' ? { titleKey: 'em.cmd.removeMember.title', messageKey: 'em.cmd.removeMember.body' } : null,
        testID: change === 'remove' ? 'ambulance-cmd-remove' : 'ambulance-cmd-assign',
      }
    : null;
  return (
    <View style={{ gap: 12 }} testID="ambulance-membership-form">
      <SectionHeader title={t('em.membership.title')} description={t('em.membership.description')} />
      <RadioGroup<Change>
        label={t('em.membership.change')}
        layout="chips"
        options={[
          { value: 'assign', label: t('em.membership.assign') },
          { value: 'remove', label: t('em.membership.remove') },
        ]}
        value={change}
        onChange={(v) => {
          setChange(v);
          setStaffId(null);
        }}
        testID="ambulance-membership-change"
      />
      {change === 'assign' ? (
        <>
          <RadioGroup<CrewDuty>
            label={t('em.membership.duty')}
            layout="chips"
            options={CREW_DUTIES.map((d) => ({ value: d, label: t(`em.duty.${d}` as TranslationKey) }))}
            value={duty}
            onChange={(d) => {
              setDuty(d);
              setStaffId(null);
              setLead(false);
            }}
            testID="ambulance-membership-duty"
          />
          {canList ? (
            <SelectField
              label={t('em.membership.staff')}
              requirement="required"
              options={candidates.map((x) => ({ value: x.staffId, label: x.staffCode, description: x.currentCrewId ? t('em.personnel.inCrew', { crew: emRef(x.currentCrewId) }) : t('em.personnel.free') }))}
              value={staffId}
              onChange={setStaffId}
              loading={personnel.status === 'loading'}
              helperText={personnel.status === 'ready' && candidates.length === 0 ? t('em.membership.noCandidates') : undefined}
              testID="ambulance-membership-staff"
            />
          ) : (
            <Caption>{t('em.membership.needsPersonnel')}</Caption>
          )}
          {duty === 'CLINICIAN' ? (
            <SwitchField label={t('em.membership.lead')} value={lead} onChange={setLead} description={t('em.membership.leadHint')} testID="ambulance-membership-lead" />
          ) : (
            <Caption testID="ambulance-membership-driver-no-lead">{t('em.membership.driverNoLead')}</Caption>
          )}
        </>
      ) : (
        <SelectField
          label={t('em.membership.member')}
          requirement="required"
          options={members.map((m) => ({ value: m.staffId, label: m.staffCode, description: t(`em.duty.${m.duty}` as TranslationKey) }))}
          value={staffId}
          onChange={setStaffId}
          helperText={members.length === 0 ? t('em.crew.membersEmptyBody') : undefined}
          testID="ambulance-membership-member"
        />
      )}
      {personnel.status === 'ready' && personnel.truncated ? <InlineMessage tone="warning" message={t('ops.list.truncated')} /> : null}
      <Caption>{t('em.membership.shiftRule')}</Caption>
      {choice ? (
        <EmActionRunner<AmbulanceAction, AmbulanceActionResult>
          key={JSON.stringify(choice.action)}
          run={api.run}
          same={sameAmbulanceAction}
          choices={[choice]}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-membership-actions"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- eligible personnel

export function AmbulancePersonnelScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).personnel;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.personnel.title')} subtitle={t('em.personnel.scope')} testID="screen-ambulance-personnel">
      {allowed ? <Personnel /> : null}
    </AmbulanceScreen>
  );
}

function Personnel() {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const { permissions: p } = useEmReady();
  const crews = useCrewLookup(p);
  const [duty, setDuty] = useState<CrewDuty | null>(null);
  return (
    <View style={{ gap: 12 }}>
      <SelectField<CrewDuty | 'ALL'>
        label={t('em.membership.duty')}
        options={[{ value: 'ALL', label: t('em.filter.all') }, ...CREW_DUTIES.map((d) => ({ value: d, label: t(`em.duty.${d}` as TranslationKey) }))]}
        value={duty ?? 'ALL'}
        onChange={(v) => setDuty(v === 'ALL' ? null : v)}
        testID="ambulance-personnel-duty"
      />
      <EmPagedList<AmbulancePersonnel>
        fetchPage={api.personnelPage(duty)}
        getKey={(x) => x.staffId}
        queryKey={`amb-personnel-list|${duty ?? 'ALL'}`}
        renderItem={(x) => (
          <ListRow
            title={x.staffCode}
            subtitle={[
              [x.eligibleDriver ? t('em.duty.DRIVER') : null, x.eligibleClinician ? t('em.duty.CLINICIAN') : null].filter(Boolean).join(', ') || t('em.me.noDuty'),
              x.currentCrewId ? t('em.personnel.inCrew', { crew: lookupCode(crews, (c) => c.crewId === x.currentCrewId, x.currentCrewId) }) : t('em.personnel.free'),
              x.currentShiftId ? t('em.personnel.onShift', { shift: emRef(x.currentShiftId) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            meta={x.operationalRoles.map((r) => t(`em.opRole.${r}` as TranslationKey)).join(', ') || undefined}
            icon="person"
            testID={`ambulance-personnel-${x.staffCode}`}
          />
        )}
        emptyTitle={t('em.personnel.emptyTitle')}
        emptyBody={t('em.personnel.emptyBody')}
        testID="ambulance-personnel"
      />
      <Caption>{t('em.me.rolesNote')}</Caption>
    </View>
  );
}
