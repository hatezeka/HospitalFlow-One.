/**
 * Receiving handover (P16.07-D): minimal evidence of the CURRENT handover
 * version, reviews and sender revisions, the review (REVIEWED / clarification
 * / deferral of the EFFECTIVE version), the acceptance and the transfer
 * receipt.
 *
 *  - Review is not acceptance. Acceptance is offered only for the CURRENT
 *    handover version with an effective REVIEWED review of exactly that
 *    version and no pending clarification, to a caller holding BOTH
 *    `emergency.handover.accept` AND `emergency.responsibility.transfer`.
 *  - Immediately before the acceptance is sent the app re-reads the evidence
 *    and verifies the incoming version, the handover version, the effective
 *    review and the clarification state; a mismatch (or a server 409) is a
 *    version conflict: refresh and decide again, never an automatic resend.
 *  - The backend establishes responsibility, custody and the receiving
 *    encounter ATOMICALLY; the UI registers nothing in Care and only shows the
 *    returned receipt (identifiers and the instant).
 *  - No review action, reason or acceptance is pre-selected or suggested.
 * See docs/p16-07/HANDOVER_AND_RESPONSIBILITY.md.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { useTeamApi, type ReviewDecision, type TeamAction } from '../team-api';
import { REVIEW_ACTIONS, REVIEW_REASONS, type HandoverEvidence, type HandoverReview, type HandoverRevision, type IncomingCase, type ReviewAction, type ReviewReason, type TransferReceipt } from '../team-contracts';
import { acceptanceBlockers, reviewOffered, reviewStatus } from '../team-presentation';
import { confirmOf, IncomingFrame, TeamRunner, useIncomingCase, type TeamNav } from './TeamShared';

type Choice = CommandChoice<TeamAction>;

export function TeamHandoverScreen({ nav, incomingId }: { readonly nav: TeamNav; readonly incomingId: string | undefined }) {
  const { t } = useI18n();
  return (
    <IncomingFrame nav={nav} incomingId={incomingId} screen="handover" title={t('em.team.handover.title')} subtitle={t('em.team.handover.scope')} testID="screen-team-handover">
      {(id) => <Handover key={id} incomingId={id} />}
    </IncomingFrame>
  );
}

function Handover({ incomingId }: { readonly incomingId: string }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  const evidence = useApiResource(`team-evidence|${incomingId}|${token}`, () => api.evidence(incomingId));
  const c = useIncomingCase(incomingId, token);
  const receipt = useApiResource(canOp(p, 'getEmergencyReceivingTransfer') ? `team-transfer|${incomingId}|${token}` : null, () => api.transfer(incomingId));
  const transferred = receipt.status === 'ready' ? receipt.data : null;
  // P16.08 (EHT:47 "Marrja e evidencës aktive mbyllet me transferimin"): after the transfer the active
  // evidence read answers 404, so the receipt and the accepting doctor's history stand on their own.
  // (Nesting them in the evidence state hid the receipt behind "not submitted"; found by browser W50d.)
  if (transferred)
    return (
      <View style={{ gap: 16 }} testID="team-transferred">
        <ReceiptCard r={transferred} />
        <Caption testID="team-evidence-closed">{t('em.team.handover.evidenceClosed')}</Caption>
        <Reviews incomingId={incomingId} token={token} />
        <Revisions incomingId={incomingId} token={token} />
      </View>
    );
  return (
    <View style={{ gap: 16 }}>
      <ResourceStates view={evidence} testID="team-evidence" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.team.handover.notSubmitted')} testID="team-evidence-not-found" />}>
        {(e) => (
          <View style={{ gap: 16 }}>
            <EvidenceCard e={e} />
            {c.status === 'ready' ? <Decisions c={c.data} e={e} transferred={false} onChanged={refresh} /> : null}
            <Reviews incomingId={incomingId} token={token} />
            <Revisions incomingId={incomingId} token={token} />
          </View>
        )}
      </ResourceStates>
    </View>
  );
}

function EvidenceCard({ e }: { readonly e: HandoverEvidence }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="team-evidence-card">
      <InfoCard
        title={t('em.team.handover.cardTitle', { ref: emRef(e.handoverId), version: e.handoverVersion })}
        status={e.clarificationRequired ? { label: t('em.team.handover.clarificationPending'), tone: 'warning' } : e.effectiveReview ? reviewStatus(t, e.effectiveReview.action) : { label: t('em.team.handover.notReviewed'), tone: 'neutral' }}
        icon="verified"
        testID="team-evidence-state">
        <DetailList
          items={[
            { label: t('em.team.handover.version'), value: String(e.handoverVersion) },
            { label: t('em.team.handover.submitted'), value: exact(e.submittedAt) },
            { label: t('em.team.mission.sender'), value: emRef(e.senderHospitalId) },
            { label: t('em.team.mission.mission'), value: emRef(e.missionId) },
            {
              label: t('em.team.handover.effectiveReview'),
              value: e.effectiveReview
                ? t('em.team.review.summary', { action: reviewStatus(t, e.effectiveReview.action).label, version: e.effectiveReview.handoverVersion, staff: emRef(e.effectiveReview.reviewerStaffId), at: exact(e.effectiveReview.recordedAt) })
                : t('em.none'),
            },
            { label: t('em.team.ready.label'), value: e.ready ? t('em.team.ready.yes') : t('em.team.ready.no') },
            {
              label: t('em.team.arrival.latest'),
              value: e.latestArrival ? t('em.team.arrival.summary', { observation: t(`em.team.arrival.${e.latestArrival.observation}`), at: exact(e.latestArrival.observedAt), staff: emRef(e.latestArrival.staffId) }) : t('em.team.arrival.none'),
            },
            { label: t('em.version'), value: String(e.version) },
          ]}
        />
      </InfoCard>
      <SectionHeader title={t('em.team.handover.careEvidence')} description={t('em.team.handover.careEvidenceHint')} />
      {e.careEvidence.length === 0 ? <Caption testID="team-care-evidence-empty">{t('em.team.handover.careEvidenceNone')}</Caption> : null}
      {e.careEvidence.map((x, i) => (
        <ListRow key={`${x.kind}|${x.occurredAt}|${i}`} title={t(`em.team.careEvidence.${x.kind}` as TranslationKey)} subtitle={exact(x.occurredAt)} icon="history" testID={`team-care-evidence-${i}`} />
      ))}
    </View>
  );
}

function ReceiptCard({ r }: { readonly r: TransferReceipt }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="team-transfer-receipt">
      <InfoCard title={t('em.team.transfer.title')} status={{ label: t('em.team.transfer.done'), tone: 'success' }} icon="check" testID="team-transfer-card">
        <DetailList
          items={[
            { label: t('em.team.transfer.at'), value: exact(r.transferredAt) },
            { label: t('em.team.transfer.transfer'), value: emRef(r.transferId) },
            { label: t('em.team.transfer.patient'), value: emRef(r.patientId) },
            { label: t('em.team.transfer.encounter'), value: emRef(r.encounterId) },
          ]}
        />
      </InfoCard>
      <Caption testID="team-transfer-backend">{t('em.team.transfer.backend')}</Caption>
    </View>
  );
}

function Decisions({ c, e, transferred, onChanged }: { readonly c: IncomingCase; readonly e: HandoverEvidence; readonly transferred: boolean; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  // Nothing is pre-selected: the reviewer decides.
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [reason, setReason] = useState<ReviewReason | null>(null);
  const canReview = reviewOffered(p, c, e) && !transferred;
  const blockers = acceptanceBlockers(p, c, e);
  const acceptOffered = blockers.length === 0 && !transferred;
  const decision: ReviewDecision | null = action === 'REVIEWED' ? { action } : action && reason ? { action, reason } : null;
  const choices: Choice[] = [];
  if (canReview && decision)
    choices.push({ action: { kind: 'review', incomingId: c.incomingId, version: e.version, handoverVersion: e.handoverVersion, decision }, labelKey: 'em.team.cmd.review', primary: false, confirm: confirmOf('review'), testID: 'team-handover-cmd-review' });
  if (acceptOffered)
    choices.push({
      action: { kind: 'accept', incomingId: c.incomingId, version: e.version, handoverVersion: e.handoverVersion },
      labelKey: 'em.team.cmd.accept',
      primary: true,
      confirm: confirmOf('accept'),
      testID: 'team-handover-cmd-accept',
    });
  return (
    <View style={{ gap: 12 }} testID="team-handover-decisions">
      <SectionHeader title={t('ops.actions.title')} description={t('em.team.handover.decisionsHint', { version: e.handoverVersion })} />
      {canReview ? (
        <View style={{ gap: 8 }} testID="team-review-form">
          <RadioGroup<ReviewAction> label={t('em.team.review.action')} options={REVIEW_ACTIONS.map((a) => ({ value: a, label: t(`em.team.review.action.${a}` as TranslationKey) }))} value={action} onChange={setAction} testID="team-review-action" />
          {action && action !== 'REVIEWED' ? (
            <RadioGroup<ReviewReason> label={t('em.team.review.reason')} options={REVIEW_REASONS.map((r) => ({ value: r, label: t(`em.team.review.reason.${r}` as TranslationKey) }))} value={reason} onChange={setReason} testID="team-review-reason" />
          ) : null}
          <Caption testID="team-review-not-acceptance">{t('em.team.review.notAcceptance')}</Caption>
        </View>
      ) : null}
      {!transferred ? (
        <View style={{ gap: 8 }} testID="team-acceptance">
          <SectionHeader title={t('em.team.accept.title')} description={t('em.team.accept.description')} />
          {acceptOffered ? (
            <InlineMessage tone="info" message={t('em.team.accept.exactVersion', { version: e.handoverVersion })} testID="team-accept-exact-version" />
          ) : (
            <View style={{ gap: 4 }} testID="team-accept-blockers">
              {blockers.map((b) => (
                <Caption key={b} testID={`team-accept-blocker-${b}`}>
                  {t(`em.team.accept.blocker.${b}` as TranslationKey)}
                </Caption>
              ))}
            </View>
          )}
          {/* P16.08 (EHT:59, EHT:92): the server also requires the caller's OWN latest review and a confirmed
              assignment; there is no own-member read, so the rule is stated and the refusal re-reads the case. */}
          <InlineMessage tone="info" message={t('em.team.accept.ownReviewRule')} testID="team-accept-own-review-rule" />
          <Caption testID="team-accept-atomic">{t('em.team.accept.atomic')}</Caption>
        </View>
      ) : null}
      {choices.length > 0 ? (
        <TeamRunner runnerKey={`${e.version}|${e.handoverVersion}|${action ?? ''}|${reason ?? ''}`} choices={choices} onChanged={onChanged} rereadOnRefusal={['accept']} testID="team-handover-actions" />
      ) : null}
    </View>
  );
}

function Reviews({ incomingId, token }: { readonly incomingId: string; readonly token: number }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="team-reviews">
      <SectionHeader title={t('em.team.review.history')} />
      <EmPagedList<HandoverReview>
        fetchPage={api.reviewsPage(incomingId)}
        getKey={(r) => r.reviewId}
        queryKey={`team-reviews|${incomingId}|${token}`}
        renderItem={(r) => (
          <ListRow
            title={t('em.team.review.row', { action: reviewStatus(t, r.action).label, version: r.handoverVersion })}
            subtitle={t('em.team.review.rowSubtitle', { staff: emRef(r.reviewerStaffId), at: exact(r.recordedAt), reason: r.reason ? t(`em.team.review.reason.${r.reason}` as TranslationKey) : t('em.none') })}
            status={reviewStatus(t, r.action)}
            icon="verified"
            testID={`team-review-${r.reviewId}`}
          />
        )}
        emptyTitle={t('em.team.review.emptyTitle')}
        emptyBody={t('em.team.review.emptyBody')}
        testID="team-reviews-list"
      />
    </View>
  );
}

function Revisions({ incomingId, token }: { readonly incomingId: string; readonly token: number }) {
  const { t } = useI18n();
  const api = useTeamApi();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="team-revisions">
      <SectionHeader title={t('em.team.revision.history')} description={t('em.team.revision.hint')} />
      <EmPagedList<HandoverRevision>
        fetchPage={api.revisionsPage(incomingId)}
        getKey={(r) => r.revisionId}
        queryKey={`team-revisions|${incomingId}|${token}`}
        renderItem={(r) => (
          <ListRow
            title={t('em.team.revision.row', { version: r.handoverVersion })}
            subtitle={t('em.team.revision.rowSubtitle', { answer: r.answer ? t(`em.team.revision.answer.${r.answer}` as TranslationKey) : t('em.team.revision.submission'), staff: emRef(r.senderStaffId), at: exact(r.recordedAt) })}
            icon="history"
            testID={`team-revision-${r.revisionId}`}
          />
        )}
        emptyTitle={t('em.team.revision.emptyTitle')}
        emptyBody={t('em.team.revision.emptyBody')}
        testID="team-revisions-list"
      />
    </View>
  );
}
