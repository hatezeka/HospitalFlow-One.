/**
 * Doctor review as seen by the requesting nurse (P16.05, MOB-CARE-08/14/15).
 *
 * `readNursingDoctorReview` gives the review, the doctor's task status, the
 * EFFECTIVE response version (the backend publishes only that one) and the
 * mandatory follow-up task. Nurse actions are the published commands:
 *  - clarify (`clarifyNursingDoctorResponse`) when the effective version asks
 *    for information;
 *  - acknowledge (`acknowledgeNursingDoctorResponse`) the exact response id
 *    shown on screen; reading it is never an acknowledgement;
 *  - resolve (`resolveNursingDoctorReview`) only after the review, the
 *    acknowledgement and any follow-up are complete.
 * Every command carries the originating nursing task's version, as the
 * contract states. No diagnosis, treatment or AI recommendation is shown:
 * the contract carries a structured outcome only.
 */
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import { useInstantText } from '../../care/use-instant-text';
import { shortRef } from '../../patient/patient-presentation';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates, SectionTitle } from '../../patient/screens/PatientShared';
import { useNursingApi, type NursingAction } from '../nursing-api';
import { CLARIFICATION_ANSWERS, type ClarificationAnswer, type DoctorReview } from '../nursing-contracts';
import { clarificationAnswer, responseOutcome, reviewStage, reviewStatus, taskStatus, type ReviewStage } from '../nursing-presentation';
import { ActionRunner, Caption, NursingScreen, useNursingAccess, type ActionChoice, type NursingNav } from './NursingShared';

export function NursingReviewScreen({ nav, reviewId }: { readonly nav: NursingNav; readonly reviewId: unknown }) {
  const { t } = useI18n();
  return (
    <NursingScreen nav={nav} requires="review" title={t('nursing.review.title')} subtitle={t('nursing.review.subtitle')} testID="screen-nursing-review">
      {isBackendUuid(reviewId) ? <Review nav={nav} reviewId={reviewId} /> : <EmptyState title={t('nursing.notFound.title')} body={t('nursing.notFound.body')} testID="nursing-review-invalid" />}
      <SecondaryButton label={t('nursing.nav.home')} onPress={nav.home} testID="nursing-review-home" />
    </NursingScreen>
  );
}

function Review({ nav, reviewId }: { readonly nav: NursingNav; readonly reviewId: string }) {
  const { t } = useI18n();
  const api = useNursingApi();
  const view = useApiResource(`review:${reviewId}`, () => api.review(reviewId));
  return (
    <ResourceStates view={view} testID="nursing-review" notFound={<EmptyState title={t('nursing.notFound.title')} body={t('nursing.notFound.body')} testID="nursing-review-not-found" />}>
      {(r) => <ReviewView nav={nav} review={r} reload={view.reload} refreshing={view.status === 'ready' && view.refreshing} />}
    </ResourceStates>
  );
}

const STAGE_TEXT: Record<ReviewStage, { readonly key: TranslationKey; readonly tone: 'info' | 'warning' | 'success' | 'neutral' }> = {
  resolved: { key: 'nursing.stage.resolved', tone: 'success' },
  awaitingResponse: { key: 'nursing.stage.awaitingResponse', tone: 'info' },
  clarificationRequired: { key: 'nursing.stage.clarificationRequired', tone: 'warning' },
  awaitingAmendment: { key: 'nursing.stage.awaitingAmendment', tone: 'info' },
  acknowledgementRequired: { key: 'nursing.stage.acknowledgementRequired', tone: 'warning' },
  awaitingDoctorCompletion: { key: 'nursing.stage.awaitingDoctorCompletion', tone: 'info' },
  followUpPending: { key: 'nursing.stage.followUpPending', tone: 'warning' },
  readyToResolve: { key: 'nursing.stage.readyToResolve', tone: 'info' },
  unknown: { key: 'nursing.stage.unknown', tone: 'neutral' },
};

function ReviewView({ nav, review, reload, refreshing }: { readonly nav: NursingNav; readonly review: DoctorReview; readonly reload: () => void; readonly refreshing: boolean }) {
  const { t } = useI18n();
  const time = useInstantText();
  const access = useNursingAccess();
  const [answer, setAnswer] = useState<ClarificationAnswer | null>(null);
  const [last, setLast] = useState<NursingAction['kind'] | null>(null);
  const stage = reviewStage(review);
  const r = review.response;
  const version = review.nursingTaskVersion;

  const choices: ActionChoice[] = [];
  if (stage === 'clarificationRequired' && r && access.can('clarify')) {
    choices.push({
      action: { kind: 'clarify', responseId: r.responseId, version, answer: answer ?? 'INFORMATION_PROVIDED' },
      labelKey: 'nursing.action.clarify',
      primary: true,
      confirm: { titleKey: 'nursing.confirm.clarify.title', messageKey: 'nursing.confirm.clarify.message' },
      disabled: answer === null,
      testID: 'nursing-action-clarify',
    });
  }
  if (stage === 'acknowledgementRequired' && r && access.can('acknowledge')) {
    choices.push({
      action: { kind: 'acknowledge', responseId: r.responseId, version },
      labelKey: 'nursing.action.acknowledge',
      primary: true,
      confirm: { titleKey: 'nursing.confirm.acknowledge.title', messageKey: 'nursing.confirm.acknowledge.message' },
      testID: 'nursing-action-acknowledge',
    });
  }
  if (stage === 'readyToResolve' && access.can('resolve')) {
    choices.push({
      action: { kind: 'resolve', reviewId: review.reviewId, version },
      labelKey: 'nursing.action.resolve',
      primary: true,
      confirm: { titleKey: 'nursing.confirm.resolve.title', messageKey: 'nursing.confirm.resolve.message' },
      testID: 'nursing-action-resolve',
    });
  }

  const onConfirmed = useCallback(
    (action: NursingAction) => {
      setLast(action.kind);
      reload();
    },
    [reload],
  );
  const s = STAGE_TEXT[stage];

  return (
    <View style={{ gap: 16 }} testID="nursing-review-view">
      <InfoCard title={t('nursing.review.cardTitle', { ref: shortRef(review.reviewId) })} status={reviewStatus(t, review.reviewStatus)} icon="team" testID="nursing-review-card">
        <DetailList
          items={[
            { label: t('nursing.review.doctorTask'), value: taskStatus(t, review.doctorTaskStatus).label },
            { label: t('nursing.task.request'), value: t('patient.ref', { ref: shortRef(review.requestId) }) },
            { label: t('nursing.review.nursingVersion'), value: String(review.nursingTaskVersion) },
          ]}
        />
      </InfoCard>
      <NotificationBanner tone={s.tone} title={t(s.key)} testID={`nursing-stage-${stage}`} />
      {last ? <NotificationBanner tone="success" title={t(`nursing.done.${last}` as TranslationKey)} message={t('nursing.done.body')} testID="nursing-review-last" /> : null}

      <SectionTitle title={t('nursing.response.title')} description={t('nursing.response.effectiveOnly')} />
      {r ? (
        <InfoCard
          title={t('nursing.response.version', { ordinal: r.ordinal })}
          subtitle={t('nursing.response.id', { ref: shortRef(r.responseId) })}
          status={responseOutcome(t, r.outcome)}
          icon="verified"
          testID="nursing-response-card">
          <DetailList
            items={[
              { label: t('nursing.response.submittedAt'), value: time(r.submittedAt) },
              { label: t('nursing.response.acknowledged'), value: r.acknowledgedAt ? time(r.acknowledgedAt) : t('nursing.response.notAcknowledged') },
              ...(r.clarification
                ? [{ label: t('nursing.response.clarification'), value: t('nursing.response.clarificationValue', { answer: clarificationAnswer(t, r.clarification.answer), time: time(r.clarification.recordedAt) }) }]
                : []),
            ]}
          />
        </InfoCard>
      ) : (
        <AppText tone="secondary" testID="nursing-response-none">
          {t('nursing.response.none')}
        </AppText>
      )}
      <Caption>{t('nursing.response.noClinicalContent')}</Caption>

      {review.followUp ? (
        <ListRow
          title={t('nursing.followUp.title')}
          subtitle={t('nursing.followUp.subtitle', { ref: shortRef(review.followUp.taskId) })}
          status={taskStatus(t, review.followUp.status)}
          icon="check"
          onPress={access.can('task') ? () => nav.task(review.followUp!.taskId) : undefined}
          testID="nursing-follow-up"
        />
      ) : null}

      {stage === 'clarificationRequired' && access.can('clarify') ? (
        <RadioGroup
          label={t('nursing.clarify.label')}
          options={CLARIFICATION_ANSWERS.map((a) => ({ value: a, label: clarificationAnswer(t, a) }))}
          value={answer}
          onChange={setAnswer}
          requirement="required"
          testID="nursing-clarify-answer"
        />
      ) : null}

      {choices.length > 0 ? (
        // Keyed by the exact effective version and task version: a newer response needs a new, explicit action.
        <ActionRunner
          key={`${r?.responseId ?? 'none'}:${version}:${review.reviewStatus}:${r?.acknowledgedAt ?? ''}:${r?.clarification?.recordedAt ?? ''}`}
          choices={choices}
          onConfirmed={onConfirmed}
          onRefresh={reload}
          refreshing={refreshing}
          testID="nursing-review-actions"
        />
      ) : stage !== 'resolved' ? (
        <InlineMessage tone="info" message={t('nursing.review.nothingToDo')} testID="nursing-review-no-actions" />
      ) : null}
      <SecondaryButton label={t('nursing.refresh')} icon="refresh" onPress={reload} loading={refreshing} testID="nursing-review-refresh" />
      {access.can('task') ? <SecondaryButton label={t('nursing.review.openTask')} onPress={() => nav.task(review.nursingTaskId)} testID="nursing-review-task" /> : null}
    </View>
  );
}
