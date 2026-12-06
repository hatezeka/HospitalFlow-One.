/**
 * Patient assistance request (P16.04, MOB-PAT-09/10/13/16).
 *
 * Uses only `POST /patients/me/requests` (createOwnPatientAssistance): the
 * patient is resolved by the server; the client sends the current encounter
 * and an optional description, with ONE Idempotency-Key per logical request
 * (see `useAssistanceSubmission`). One current encounter is chosen
 * automatically; with several the patient picks one (no silent default).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { NotificationBanner, OperationFeedback } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { EmptyState } from '@/design-system/components/StateViews';
import { MultilineField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import { failureFeedback } from '@/navigation/api-feedback';

import { usePatientApi } from '../patient-api';
import { DESCRIPTION_MAX, descriptionLength, isValidDescription, type PatientEncounter } from '../patient-contracts';
import { encounterType, shortRef, usePatientTime } from '../patient-presentation';
import { useApiResource, useAssistanceSubmission } from '../patient-state';
import { PatientScreen, ResourceStates, type PatientNav } from './PatientShared';

export function PatientAssistanceScreen({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  return (
    <PatientScreen nav={nav} requires="createAssistance" title={t('patient.assistance.title')} subtitle={t('patient.assistance.subtitle')} testID="screen-patient-assistance">
      <AssistanceEncounters nav={nav} />
      <SecondaryButton label={t('patient.nav.back')} onPress={nav.home} testID="patient-assistance-home" />
    </PatientScreen>
  );
}

/** Rendered only inside the authorized frame, so a denied screen makes no request. */
function AssistanceEncounters({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const encounters = useApiResource('encounters', () => api.currentEncounters(100));
  const none = <EmptyState title={t('patient.assistance.noEncounterTitle')} body={t('patient.assistance.noEncounterBody')} testID="patient-assistance-no-encounter" />;
  return (
    <ResourceStates view={encounters} testID="patient-assistance-encounters" notFound={none}>
      {({ items }) => (items.length === 0 ? none : <AssistanceForm encounters={items} nav={nav} />)}
    </ResourceStates>
  );
}

function AssistanceForm({ encounters, nav }: { readonly encounters: readonly PatientEncounter[]; readonly nav: PatientNav }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const time = usePatientTime();
  const { state, submit, resendSame, startNew } = useAssistanceSubmission(api);
  const [encounterId, setEncounterId] = useState<string | null>(encounters.length === 1 ? encounters[0].encounterId : null);
  const [description, setDescription] = useState('');
  const [attempted, setAttempted] = useState(false);

  const trimmed = description.trim();
  const descriptionError = trimmed !== '' && !isValidDescription(description) ? t('patient.assistance.descriptionInvalid') : undefined;
  const busy = state.status === 'submitting';
  // While a submission is unresolved the payload is locked to its key.
  const locked = busy || state.status === 'outcomeUnknown' || state.status === 'confirmed';

  const onSubmit = () => {
    setAttempted(true);
    if (!encounterId || descriptionError) return;
    // An all-whitespace description is not sent (the contract requires non-blank text).
    submit({ encounterId, description: trimmed === '' ? null : description });
  };

  if (state.status === 'confirmed' && state.requestId) {
    const requestId = state.requestId;
    return (
      <View style={{ gap: 12 }} testID="patient-assistance-confirmed">
        <OperationFeedback status="confirmed" detail={t('patient.assistance.confirmed')} testID="patient-assistance-feedback" />
        <AppText tone="secondary">{t('patient.assistance.notYetAccepted')}</AppText>
        <PrimaryButton label={t('patient.assistance.viewProgress')} onPress={() => nav.request(requestId)} testID="patient-assistance-progress" />
        <SecondaryButton
          label={t('patient.assistance.another')}
          onPress={() => {
            startNew();
            setDescription('');
            setAttempted(false);
          }}
          testID="patient-assistance-another"
        />
      </View>
    );
  }

  const feedback = state.failure ? failureFeedback(state.failure) : null;
  return (
    <View style={{ gap: 12 }} testID="patient-assistance-form">
      {encounters.length > 1 ? (
        <RadioGroup
          label={t('patient.assistance.encounter')}
          options={encounters.map((e) => ({
            value: e.encounterId,
            label: encounterType(t, e.type),
            description: t('patient.assistance.encounterOption', { ref: shortRef(e.encounterId), time: time(e.openedAt) }),
          }))}
          value={encounterId}
          onChange={setEncounterId}
          requirement="required"
          errorText={attempted && !encounterId ? t('patient.assistance.encounterRequired') : undefined}
          disabled={locked}
          testID="patient-assistance-encounter"
        />
      ) : null}
      <MultilineField
        label={t('patient.assistance.description')}
        value={description}
        onChangeText={setDescription}
        helperText={t('patient.assistance.descriptionHelp', { count: descriptionLength(description), max: DESCRIPTION_MAX })}
        errorText={descriptionError}
        optional
        // No maxLength: the field's own counter counts UTF-16 units, while the
        // contract limit is 500 Unicode code points (shown in the helper text).
        disabled={locked}
        testID="patient-assistance-description"
      />
      <AppText variant="caption" tone="secondary">
        {t('patient.assistance.notTriage')}
      </AppText>

      {state.status === 'outcomeUnknown' ? (
        <NotificationBanner tone="warning" title={t('patient.assistance.unknownTitle')} message={t('patient.assistance.unknownBody')} testID="patient-assistance-unknown" />
      ) : null}
      {state.status === 'conflict' ? (
        <NotificationBanner tone="warning" title={t('apiError.idempotencyConflict')} testID="patient-assistance-conflict" />
      ) : null}
      <OperationFeedback
        // Conflict and unknown outcome have their own specific banner above.
        status={state.status === 'conflict' || state.status === 'outcomeUnknown' ? 'idle' : state.status}
        detail={state.status === 'failed' && feedback ? t(feedback.messageKey) : undefined}
        testID="patient-assistance-feedback"
      />

      {state.status === 'outcomeUnknown' ? (
        <>
          <PrimaryButton label={t('patient.assistance.resendSame')} icon="refresh" onPress={() => {
            resendSame();
          }} testID="patient-assistance-resend" />
          <SecondaryButton label={t('patient.assistance.checkRequests')} onPress={nav.requests} testID="patient-assistance-check" />
        </>
      ) : state.status === 'conflict' ? (
        <SecondaryButton label={t('patient.assistance.startOver')} onPress={startNew} testID="patient-assistance-start-over" />
      ) : (
        <PrimaryButton label={t('patient.assistance.send')} icon="add" size="comfortable" onPress={onSubmit} loading={busy} disabled={busy} testID="patient-assistance-send" />
      )}
    </View>
  );
}
