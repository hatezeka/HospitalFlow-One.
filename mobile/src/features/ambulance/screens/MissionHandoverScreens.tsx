/**
 * Sender-side handover of one mission (P16.07-B).
 *
 *  - Prepare: after the human-confirmed arrival at the CURRENT destination;
 *    re-preparable until submitted (the server says which record is current).
 *  - Submit: the exact prepared record (`handoverId`) with the expected
 *    mission version as last read. Immediately before sending, the handover
 *    and transport are re-read; if anything differs the command is NOT sent
 *    and the screen asks for a refresh (never an automatic resubmission).
 *  - Clarify: only while the server says a clarification is required, with
 *    the exact receiving revision pair (handover version, incoming version).
 *  - Submission is not a transfer of clinical responsibility: only the
 *    receiving hospital's acceptance (P16.07-D) sets `transferredAt`.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import { Caption, EmActionRunner, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import type { CommandChoice } from '../../care/CommandRunner';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import type { CrewRole } from '../ambulance-access';
import { sameMissionAction, useMissionApi, type MissionAction, type MissionActionResult } from '../mission-api';
import { CLARIFICATION_ANSWERS, type AmbulanceTransport, type ClarificationAnswer, type HandoverRevision, type SenderHandover } from '../mission-contracts';
import { handoverCommands, handoverStage, type HandoverStage } from '../mission-presentation';
import type { AmbulanceNav } from './AmbulanceShared';
import { MissionFrame, ResponsibilitiesCard, useMissionCore } from './MissionShared';

export function AmbulanceMissionHandoverScreen({ nav, missionId }: { readonly nav: AmbulanceNav; readonly missionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <MissionFrame nav={nav} missionId={missionId} screen="handover" title={t('em.handover.title')} testID="screen-ambulance-mission-handover">
      {(id) => <HandoverBody key={id} missionId={id} />}
    </MissionFrame>
  );
}

const STAGE_TONE: Record<HandoverStage, 'neutral' | 'info' | 'warning' | 'success'> = {
  none: 'neutral',
  prepared: 'info',
  submitted: 'info',
  clarificationRequired: 'warning',
  transferred: 'success',
};

function HandoverBody({ missionId }: { readonly missionId: string }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const [token, setToken] = useState(0);
  const core = useMissionCore(missionId, token);
  const refresh = () => setToken((x) => x + 1);
  const handover = useApiResource(`amb-handover|${missionId}|${token}`, () => api.handover(missionId));
  return (
    <View style={{ gap: 16 }}>
      <ResourceStates view={handover} testID="ambulance-handover" notFound={<InlineMessage tone="info" message={t('em.handover.notFound')} />}>
        {(read) => (
          <View style={{ gap: 12 }}>
            <HandoverCard handover={read.handover} transport={core.transport.status === 'ready' ? core.transport.data : null} />
            {core.transport.status === 'ready' ? (
              <>
                <ResponsibilitiesCard transport={core.transport.data} testID="handover-responsibilities" />
                <HandoverCommands key={`${core.transport.data.version}|${JSON.stringify(read.handover)}`} transport={core.transport.data} handover={read.handover} role={core.crew.role} onChanged={refresh} />
              </>
            ) : null}
          </View>
        )}
      </ResourceStates>
      {canOp(core.p, 'listAmbulanceTransportHandoverRevisions') ? <Revisions missionId={missionId} token={token} /> : null}
    </View>
  );
}

function HandoverCard({ handover: h, transport: tr }: { readonly handover: SenderHandover | null; readonly transport: AmbulanceTransport | null }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const stage = handoverStage(h);
  const stale = !!h && !!tr && !h.submittedAt && tr.destination?.destinationSelectionId !== h.destinationSelectionId;
  return (
    <View style={{ gap: 8 }}>
      <InfoCard title={t('em.handover.cardTitle')} status={{ label: t(`em.handover.stage.${stage}` as TranslationKey), tone: STAGE_TONE[stage] }} icon="team" testID="ambulance-handover-card">
        {h ? (
          <DetailList
            items={[
              { label: t('em.handover.record'), value: t('em.ref', { ref: emRef(h.handoverId) }) },
              { label: t('em.destination.selection'), value: emRef(h.destinationSelectionId) },
              { label: t('em.handover.preparedAt'), value: exact(h.preparedAt) },
              { label: t('em.handover.submittedAt'), value: h.submittedAt ? exact(h.submittedAt) : t('em.handover.notSubmitted') },
              { label: t('em.handover.transferredAt'), value: h.transferredAt ? exact(h.transferredAt) : t('em.resp.notTransferred') },
              {
                label: t('em.handover.revision'),
                value: h.receivingRevision ? t('em.handover.revisionValue', { handover: h.receivingRevision.handoverVersion, incoming: h.receivingRevision.incomingVersion }) : t('em.none'),
              },
            ]}
          />
        ) : (
          <Caption testID="ambulance-handover-none">{t('em.handover.none')}</Caption>
        )}
      </InfoCard>
      {stale ? <InlineMessage tone="warning" message={t('em.handover.otherDestination')} testID="ambulance-handover-other-destination" /> : null}
      <Caption testID="ambulance-handover-boundary">{t('em.handover.boundary')}</Caption>
    </View>
  );
}

function HandoverCommands({
  transport: tr,
  handover: h,
  role,
  onChanged,
}: {
  readonly transport: AmbulanceTransport;
  readonly handover: SenderHandover | null;
  readonly role: CrewRole | null;
  readonly onChanged: () => void;
}) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useMissionApi();
  const commands = handoverCommands(p, tr, h, role);
  const [answer, setAnswer] = useState<ClarificationAnswer>(CLARIFICATION_ANSWERS[0]);
  // P16.08 (ATH:38–40): prepare, submit and clarify are the crew lead's acts; a non-lead member is told so.
  if (commands.length === 0 && role && handoverCommands(p, tr, h, { duty: 'CLINICIAN', lead: true }).length > 0)
    return <InlineMessage tone="info" message={t('em.handover.leadOnly')} testID="ambulance-handover-lead-only" />;
  if (commands.length === 0) return <Caption testID="ambulance-handover-no-actions">{t('em.handover.noActions')}</Caption>;
  const choices: CommandChoice<MissionAction>[] = [];
  if (commands.includes('prepare')) {
    choices.push({
      action: { kind: 'prepareHandover', missionId: tr.missionId, version: tr.version },
      labelKey: (h ? 'em.cmd.prepareHandover.again' : 'em.cmd.prepareHandover') as TranslationKey,
      primary: !commands.includes('submit'),
      confirm: null,
      testID: 'ambulance-handover-prepare',
    });
  }
  if (commands.includes('submit') && h) {
    choices.push({
      action: { kind: 'submitHandover', missionId: tr.missionId, version: tr.version, handoverId: h.handoverId },
      labelKey: 'em.cmd.submitHandover' as TranslationKey,
      primary: true,
      confirm: { titleKey: 'em.cmd.submitHandover.title', messageKey: 'em.cmd.submitHandover.body' },
      testID: 'ambulance-handover-submit',
    });
  }
  const rev = h?.receivingRevision ?? null;
  return (
    <View style={{ gap: 8 }} testID="ambulance-handover-actions-section">
      <SectionHeader title={t('em.handover.actionsTitle')} description={t('em.handover.revalidateNote')} />
      {choices.length > 0 ? (
        <EmActionRunner<MissionAction, MissionActionResult>
          key={`handover|${tr.version}|${h?.handoverId ?? 'none'}`}
          run={api.run}
          same={sameMissionAction}
          choices={choices}
          onConfirmed={onChanged}
          onRefresh={onChanged}
          refreshing={false}
          testID="ambulance-handover-actions"
        />
      ) : null}
      {commands.includes('clarify') && rev ? (
        <View style={{ gap: 8 }} testID="ambulance-handover-clarify">
          <InlineMessage tone="warning" message={t('em.handover.clarificationRequired')} testID="ambulance-handover-clarify-required" />
          <RadioGroup<ClarificationAnswer>
            label={t('em.handover.answer')}
            layout="list"
            options={CLARIFICATION_ANSWERS.map((a) => ({ value: a, label: t(`em.handover.answer.${a}` as TranslationKey) }))}
            value={answer}
            onChange={setAnswer}
            testID="ambulance-handover-answer"
          />
          <EmActionRunner<MissionAction, MissionActionResult>
            key={`clarify|${rev.handoverVersion}|${rev.incomingVersion}|${answer}`}
            run={api.run}
            same={sameMissionAction}
            choices={[
              {
                action: { kind: 'clarifyHandover', missionId: tr.missionId, handoverVersion: rev.handoverVersion, incomingVersion: rev.incomingVersion, answer },
                labelKey: 'em.cmd.clarifyHandover',
                primary: true,
                confirm: { titleKey: 'em.cmd.clarifyHandover.title', messageKey: 'em.cmd.clarifyHandover.body' },
                testID: 'ambulance-handover-clarify-submit',
              },
            ]}
            onConfirmed={onChanged}
            onRefresh={onChanged}
            refreshing={false}
            testID="ambulance-handover-clarify-actions"
          />
        </View>
      ) : null}
    </View>
  );
}

function Revisions({ missionId, token }: { readonly missionId: string; readonly token: number }) {
  const { t } = useI18n();
  const api = useMissionApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="ambulance-handover-revisions-section">
      <SectionHeader title={t('em.handover.revisionsTitle')} description={t('em.handover.revisionsDescription')} />
      <EmPagedList<HandoverRevision>
        fetchPage={api.handoverRevisionsPage(missionId)}
        getKey={(r) => `${r.handoverVersion}|${r.recordedAt}`}
        queryKey={`amb-handover-revisions|${missionId}|${token}`}
        renderItem={(r) => (
          <ListRow
            title={t('em.handover.revisionRow', { version: r.handoverVersion })}
            subtitle={t('em.handover.revisionRowSubtitle', { time: exact(r.recordedAt), answer: r.answer ? t(`em.handover.answer.${r.answer}` as TranslationKey) : t('em.handover.noAnswer') })}
            icon="history"
            testID={`ambulance-handover-revision-${r.handoverVersion}`}
          />
        )}
        emptyTitle={t('em.handover.revisionsEmptyTitle')}
        emptyBody={t('em.handover.revisionsEmptyBody')}
        testID="ambulance-handover-revisions"
      />
    </View>
  );
}
