/**
 * Doctor review inbox, history, detail and response versions (P16.05,
 * MOB-CARE-11/12/13/14/15).
 *
 *  - Inbox (`listOwnDoctorReviewInbox`) and history (`listOwnDoctorReviewHistory`):
 *    the doctor's own review assignments, cursor-paginated.
 *  - Detail (`readOwnDoctorReview`): the review, the DOCTOR task version and
 *    status, the EFFECTIVE response version and the mandatory follow-up.
 *    Commands (accept, start, submit, request clarification, amend, complete)
 *    are offered only in the P08 lifecycle stage the authoritative detail
 *    shows and only with the published permissions; each sends the doctor
 *    task `version` and one Idempotency-Key per logical action through the
 *    shared runner. The backend decides; a refusal is a conflict, never success.
 *  - Response versions (`listOwnDoctorReviewResponses`): every version with
 *    its `effective` flag. Reading responses is never an acknowledgement:
 *    only the nurse acknowledges, through her own operation.
 *
 * The outcome of a response is chosen explicitly by the doctor (no default),
 * from the published structured values. No diagnosis, order, treatment,
 * free-text note or AI suggestion exists in the contract or in this screen.
 */
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { AuthorizedConversationEntry } from '@/features/communication/ThreadScreen';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useInstantText } from '../../care/use-instant-text';
import { responseOutcome, reviewStatus, taskStatus } from '../../nursing/nursing-presentation';
import { shortRef } from '../../patient/patient-presentation';
import { pageFailure, useApiResource } from '../../patient/patient-state';
import { ResourceStates, SectionTitle, useFailureText } from '../../patient/screens/PatientShared';
import { useDoctorApi, type DoctorAction } from '../doctor-api';
import { FINAL_OUTCOMES, type DoctorResponseVersion, type DoctorReviewDetail, type DoctorReviewItem, type FinalOutcome } from '../doctor-contracts';
import { doctorAssignmentStatus, doctorClarificationAnswer, doctorOffers, doctorStage, finalOutcomeLabel, type DoctorOffer, type DoctorStage } from '../doctor-presentation';
import { Caption, DoctorActionRunner, DoctorScreen, useDoctorAccess, type DoctorChoice, type DoctorNav } from './DoctorShared';

// ---------------------------------------------------------------- inbox and history

export function DoctorInboxScreen({ nav }: { readonly nav: DoctorNav }) {
  const { t } = useI18n();
  return (
    <DoctorScreen nav={nav} requires="inbox" title={t('doctor.inbox.title')} subtitle={t('doctor.inbox.subtitle')} testID="screen-doctor-inbox">
      <ReviewList nav={nav} history={false} />
      <SecondaryButton label={t('doctor.nav.home')} onPress={nav.home} testID="doctor-inbox-home" />
    </DoctorScreen>
  );
}

export function DoctorHistoryScreen({ nav }: { readonly nav: DoctorNav }) {
  const { t } = useI18n();
  return (
    <DoctorScreen nav={nav} requires="history" title={t('doctor.history.title')} subtitle={t('doctor.history.subtitle')} testID="screen-doctor-history">
      <ReviewList nav={nav} history />
      <SecondaryButton label={t('doctor.nav.home')} onPress={nav.home} testID="doctor-history-home" />
    </DoctorScreen>
  );
}

function ReviewList({ nav, history }: { readonly nav: DoctorNav; readonly history: boolean }) {
  const { t } = useI18n();
  const api = useDoctorApi();
  const access = useDoctorAccess();
  const time = useInstantText();
  const failureText = useFailureText();
  const id = history ? 'doctor-history' : 'doctor-inbox';
  const list = useCursorPagination<DoctorReviewItem>({ fetchPage: history ? api.historyPage : api.inboxPage, getKey: (r) => r.assignmentId, queryKey: id, limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={(r) => r.assignmentId}
      renderItem={(r) => (
        <ListRow
          title={t('doctor.review.rowTitle', { ref: shortRef(r.requestId) })}
          subtitle={t('doctor.review.rowSubtitle', {
            task: taskStatus(t, r.taskStatus).label,
            review: reviewStatus(t, r.reviewStatus).label,
            time: time(r.endedAt ?? r.assignedAt),
          })}
          status={doctorAssignmentStatus(t, r.assignmentStatus)}
          icon="pending"
          onPress={access.can('review') ? () => nav.review(r.reviewId) : undefined}
          accessibilityHint={access.can('review') ? t('doctor.review.openHint') : undefined}
          testID={`${id}-${r.assignmentId}`}
        />
      )}
      isInitialLoading={list.isInitialLoading}
      error={list.error}
      errorMessage={f.message}
      errorRequestId={f.requestId}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      loadMoreError={list.loadMoreError}
      refreshing={list.refreshing}
      refreshError={list.refreshError}
      onLoadMore={list.loadMore}
      onRefresh={list.refresh}
      onRetry={list.retry}
      emptyTitle={t(history ? 'doctor.history.emptyTitle' : 'doctor.inbox.emptyTitle')}
      emptyBody={t(history ? 'doctor.history.emptyBody' : 'doctor.inbox.emptyBody')}
      testID={id}
    />
  );
}

// ---------------------------------------------------------------- detail

export function DoctorReviewScreen({ nav, reviewId }: { readonly nav: DoctorNav; readonly reviewId: unknown }) {
  const { t } = useI18n();
  return (
    <DoctorScreen nav={nav} requires="review" title={t('doctor.review.title')} subtitle={t('doctor.review.subtitle')} testID="screen-doctor-review">
      {isBackendUuid(reviewId) ? <Review nav={nav} reviewId={reviewId} /> : <EmptyState title={t('doctor.notFound.title')} body={t('doctor.notFound.body')} testID="doctor-review-invalid" />}
      <SecondaryButton label={t('doctor.inbox.title')} onPress={nav.inbox} testID="doctor-review-inbox" />
    </DoctorScreen>
  );
}

function Review({ nav, reviewId }: { readonly nav: DoctorNav; readonly reviewId: string }) {
  const { t } = useI18n();
  const api = useDoctorApi();
  const view = useApiResource(`doctor-review:${reviewId}`, () => api.review(reviewId));
  return (
    <ResourceStates view={view} testID="doctor-review" notFound={<EmptyState title={t('doctor.notFound.title')} body={t('doctor.notFound.body')} testID="doctor-review-not-found" />}>
      {(r) => <ReviewView nav={nav} review={r} reload={view.reload} refreshing={view.status === 'ready' && view.refreshing} />}
    </ResourceStates>
  );
}

const STAGE_TEXT: Record<DoctorStage, { readonly key: TranslationKey; readonly tone: 'info' | 'warning' | 'success' | 'neutral' }> = {
  resolved: { key: 'doctor.stage.resolved', tone: 'success' },
  offered: { key: 'doctor.stage.offered', tone: 'warning' },
  accepted: { key: 'doctor.stage.accepted', tone: 'info' },
  respond: { key: 'doctor.stage.respond', tone: 'warning' },
  awaitingClarification: { key: 'doctor.stage.awaitingClarification', tone: 'info' },
  clarificationAnswered: { key: 'doctor.stage.clarificationAnswered', tone: 'warning' },
  awaitingAcknowledgement: { key: 'doctor.stage.awaitingAcknowledgement', tone: 'info' },
  readyToComplete: { key: 'doctor.stage.readyToComplete', tone: 'warning' },
  completed: { key: 'doctor.stage.completed', tone: 'success' },
  unknown: { key: 'doctor.stage.unknown', tone: 'neutral' },
};

const CONFIRM: Record<DoctorOffer['kind'], DoctorChoice['confirm']> = {
  accept: null,
  start: null,
  submit: { titleKey: 'doctor.confirm.submit.title', messageKey: 'doctor.confirm.submit.message' },
  amend: { titleKey: 'doctor.confirm.amend.title', messageKey: 'doctor.confirm.amend.message' },
  clarify: { titleKey: 'doctor.confirm.clarify.title', messageKey: 'doctor.confirm.clarify.message' },
  complete: { titleKey: 'doctor.confirm.complete.title', messageKey: 'doctor.confirm.complete.message' },
};

/** Builds the concrete command of an offer from the authoritative detail and the doctor's explicit choice. */
function choiceOf(offer: DoctorOffer, review: DoctorReviewDetail, outcome: FinalOutcome | null): DoctorChoice | null {
  const base = { reviewId: review.reviewId, version: review.taskVersion };
  const r = review.response;
  let action: DoctorAction;
  switch (offer.kind) {
    case 'accept':
    case 'start':
    case 'complete':
      action = { kind: offer.kind, ...base };
      break;
    case 'submit':
      action = { kind: 'submit', ...base, outcome: outcome ?? 'REVIEW_COMPLETED' };
      break;
    case 'amend':
      if (!r) return null;
      // The effective version the doctor is looking at: the backend refuses a stale one.
      action = { kind: 'amend', ...base, responseId: r.responseId, outcome: outcome ?? 'REVIEW_COMPLETED' };
      break;
    case 'clarify':
      action = { kind: 'clarify', ...base, effectiveResponseId: r ? r.responseId : null };
      break;
  }
  const needsOutcome = offer.kind === 'submit' || offer.kind === 'amend';
  return {
    action,
    labelKey: `doctor.action.${offer.kind}` as TranslationKey,
    primary: offer.primary,
    confirm: CONFIRM[offer.kind],
    // No default outcome: the doctor must choose one explicitly.
    disabled: needsOutcome && outcome === null,
    testID: `doctor-action-${offer.kind}`,
  };
}

function ReviewView({ nav, review, reload, refreshing }: { readonly nav: DoctorNav; readonly review: DoctorReviewDetail; readonly reload: () => void; readonly refreshing: boolean }) {
  const { t } = useI18n();
  const time = useInstantText();
  const access = useDoctorAccess();
  const [outcome, setOutcome] = useState<FinalOutcome | null>(null);
  const [last, setLast] = useState<DoctorAction['kind'] | null>(null);
  const stage = doctorStage(review);
  const r = review.response;
  const offers = doctorOffers(review, access.permissions);
  const choices = offers.map((o) => choiceOf(o, review, outcome)).filter((c): c is DoctorChoice => c !== null);
  const choosesOutcome = offers.some((o) => o.kind === 'submit' || o.kind === 'amend');

  const onConfirmed = useCallback(
    (action: DoctorAction) => {
      setLast(action.kind);
      setOutcome(null);
      reload();
    },
    [reload],
  );
  const s = STAGE_TEXT[stage];

  return (
    <View style={{ gap: 16 }} testID="doctor-review-view">
      <InfoCard title={t('doctor.review.cardTitle', { ref: shortRef(review.reviewId) })} status={reviewStatus(t, review.reviewStatus)} icon="team" testID="doctor-review-card">
        <DetailList
          items={[
            { label: t('doctor.review.task'), value: taskStatus(t, review.taskStatus).label },
            { label: t('doctor.review.assignment'), value: doctorAssignmentStatus(t, review.assignmentStatus).label },
            { label: t('doctor.review.request'), value: t('patient.ref', { ref: shortRef(review.requestId) }) },
            { label: t('doctor.review.encounter'), value: t('patient.ref', { ref: shortRef(review.encounterId) }) },
            { label: t('doctor.review.version'), value: String(review.taskVersion) },
          ]}
        />
      </InfoCard>
      <AuthorizedConversationEntry requestId={review.requestId} />
      <NotificationBanner tone={s.tone} title={t(s.key)} testID={`doctor-stage-${stage}`} />
      {last ? <NotificationBanner tone="success" title={t(`doctor.done.${last}` as TranslationKey)} message={t('doctor.done.body')} testID="doctor-review-last" /> : null}

      <SectionTitle title={t('doctor.response.title')} description={t('doctor.response.effectiveOnly')} />
      {r ? (
        <InfoCard
          title={t('doctor.response.version', { ordinal: r.ordinal })}
          subtitle={t('doctor.response.id', { ref: shortRef(r.responseId) })}
          status={responseOutcome(t, r.outcome)}
          icon="verified"
          testID="doctor-response-card">
          <DetailList
            items={[
              { label: t('doctor.response.submittedAt'), value: time(r.submittedAt) },
              { label: t('doctor.response.acknowledged'), value: r.acknowledgedAt ? time(r.acknowledgedAt) : t('doctor.response.notAcknowledged') },
              ...(r.clarification
                ? [
                    {
                      label: t('doctor.response.clarification'),
                      value: t('doctor.response.clarificationValue', { answer: doctorClarificationAnswer(t, r.clarification.answer), time: time(r.clarification.recordedAt) }),
                    },
                  ]
                : []),
            ]}
          />
        </InfoCard>
      ) : (
        <AppText tone="secondary" testID="doctor-response-none">
          {t('doctor.response.none')}
        </AppText>
      )}
      <Caption>{t('doctor.response.noClinicalContent')}</Caption>

      {review.followUp ? (
        <ListRow
          title={t('doctor.followUp.title')}
          subtitle={t('doctor.followUp.subtitle', { ref: shortRef(review.followUp.taskId) })}
          status={taskStatus(t, review.followUp.status)}
          icon="check"
          testID="doctor-follow-up"
        />
      ) : null}

      {choosesOutcome ? (
        <RadioGroup
          label={t('doctor.outcome.label')}
          options={FINAL_OUTCOMES.map((o) => ({ value: o, label: finalOutcomeLabel(t, o) }))}
          value={outcome}
          onChange={setOutcome}
          requirement="required"
          testID="doctor-outcome"
        />
      ) : null}

      {choices.length > 0 ? (
        // Keyed by the authoritative state: a newer version needs a new, explicit action.
        <DoctorActionRunner
          key={`${review.taskVersion}:${review.taskStatus}:${review.assignmentStatus}:${r?.responseId ?? 'none'}:${r?.acknowledgedAt ?? ''}:${r?.clarification?.recordedAt ?? ''}:${review.followUp?.status ?? ''}`}
          choices={choices}
          onConfirmed={onConfirmed}
          onRefresh={reload}
          refreshing={refreshing}
          testID="doctor-review-actions"
        />
      ) : stage !== 'resolved' && stage !== 'completed' ? (
        <InlineMessage tone="info" message={t('doctor.review.nothingToDo')} testID="doctor-review-no-actions" />
      ) : null}
      <SecondaryButton label={t('doctor.refresh')} icon="refresh" onPress={reload} loading={refreshing} testID="doctor-review-refresh" />
      {access.can('responses') ? (
        <SecondaryButton label={t('doctor.responses.title')} onPress={() => nav.responses(review.reviewId)} testID="doctor-review-responses" />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- response versions

export function DoctorResponsesScreen({ nav, reviewId }: { readonly nav: DoctorNav; readonly reviewId: unknown }) {
  const { t } = useI18n();
  return (
    <DoctorScreen nav={nav} requires="responses" title={t('doctor.responses.title')} subtitle={t('doctor.responses.subtitle')} testID="screen-doctor-responses">
      {isBackendUuid(reviewId) ? (
        <ResponseList reviewId={reviewId} />
      ) : (
        <EmptyState title={t('doctor.notFound.title')} body={t('doctor.notFound.body')} testID="doctor-responses-invalid" />
      )}
      <Caption>{t('doctor.responses.notAcknowledgement')}</Caption>
      {isBackendUuid(reviewId) ? <SecondaryButton label={t('doctor.review.title')} onPress={() => nav.review(reviewId)} testID="doctor-responses-review" /> : null}
    </DoctorScreen>
  );
}

function ResponseList({ reviewId }: { readonly reviewId: string }) {
  const { t } = useI18n();
  const api = useDoctorApi();
  const time = useInstantText();
  const failureText = useFailureText();
  const list = useCursorPagination<DoctorResponseVersion>({ fetchPage: api.responsesPage(reviewId), getKey: (r) => r.responseId, queryKey: `doctor-responses:${reviewId}`, limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <CollectionList
      virtualized={false}
      items={list.items}
      keyExtractor={(r) => r.responseId}
      renderItem={(r) => (
        <ListRow
          title={t(r.effective ? 'doctor.responses.rowEffective' : 'doctor.responses.row', { ordinal: r.ordinal })}
          subtitle={t('doctor.responses.rowSubtitle', {
            time: time(r.submittedAt),
            ack: r.acknowledgedAt ? t('doctor.responses.acknowledgedAt', { time: time(r.acknowledgedAt) }) : t('doctor.response.notAcknowledged'),
          })}
          status={responseOutcome(t, r.outcome)}
          icon={r.effective ? 'verified' : 'history'}
          testID={`doctor-response-${r.responseId}`}
        />
      )}
      isInitialLoading={list.isInitialLoading}
      error={list.error}
      errorMessage={f.message}
      errorRequestId={f.requestId}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      loadMoreError={list.loadMoreError}
      refreshing={list.refreshing}
      refreshError={list.refreshError}
      onLoadMore={list.loadMore}
      onRefresh={list.refresh}
      onRetry={list.retry}
      emptyTitle={t('doctor.responses.emptyTitle')}
      emptyBody={t('doctor.responses.emptyBody')}
      testID="doctor-responses"
    />
  );
}
