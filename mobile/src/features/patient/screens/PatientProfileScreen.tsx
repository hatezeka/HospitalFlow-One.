/**
 * Patient profile and contact information (P16.04, MOB-PAT-04/05).
 *
 * Four identities are kept apart on screen:
 *  - sign-in account (authentication provider e-mail, read-only here);
 *  - application profile (display name, read-only here);
 *  - verified patient record (record code, VERIFIED status from the server);
 *  - contact details the patient declared (telephone, e-mail): the ONLY
 *    editable part, and explicitly NOT verified by the hospital.
 * Legal identity (legal name, birth date, official identifiers) is not part
 * of any published patient operation and is never editable here.
 *
 * Updates send only changed fields with `expectedVersion`; an omitted field is
 * preserved by the server and `null` clears it. Conflicts and unknown
 * outcomes require a fresh read before the next save.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { NotificationBanner, OperationFeedback } from '@/design-system/components/feedback/Feedback';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import { failureFeedback } from '@/navigation/api-feedback';
import type { ApiFailure } from '@/services/api/client/api-client';
import type { OperationStatus } from '@/services/operations/operation-status';

import { usePatientApi, type ContactUpdate } from '../patient-api';
import { isValidEmail, isValidTelephone, type PatientContact } from '../patient-contracts';
import { useApiResource } from '../patient-state';
import { PatientScreen, ResourceStates, SectionTitle, usePatientAccess, type PatientNav } from './PatientShared';

export function PatientProfileScreen({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  return (
    <PatientScreen nav={nav} requires="profile" title={t('patient.profile.title')} subtitle={t('patient.profile.subtitle')} testID="screen-patient-profile">
      <ProfileContent />
      <SecondaryButton label={t('patient.nav.back')} onPress={nav.home} testID="patient-profile-home" />
    </PatientScreen>
  );
}

/** Rendered only inside the authorized frame, so a denied screen makes no request. */
function ProfileContent() {
  const { t } = useI18n();
  const api = usePatientApi();
  const access = usePatientAccess();
  const profile = useApiResource('profile', api.profile);
  const ready = access.ready;
  return (
    <>
      <SectionTitle title={t('patient.profile.accountSection')} />
      <DetailList
        testID="patient-account-identity"
        items={[
          { label: t('patient.profile.signInEmail'), value: ready?.identity.email ?? t('patient.value.notProvided') },
          { label: t('patient.profile.displayName'), value: ready?.identity.profile.displayName },
        ]}
      />

      <SectionTitle title={t('patient.profile.recordSection')} />
      <ResourceStates
        view={profile}
        testID="patient-record"
        notFound={<NotificationBanner tone="warning" title={t('patient.relationship.missingTitle')} message={t('patient.relationship.missingBody')} testID="patient-relationship-missing" />}>
        {(p) => (
          <InfoCard title={t('patient.profile.recordCode', { code: p.recordCode })} icon="verified" status={{ label: t('patient.profile.verified'), tone: 'success' }} testID="patient-record-card">
            <AppText tone="secondary">{t('patient.profile.legalIdentity')}</AppText>
          </InfoCard>
        )}
      </ResourceStates>

      {access.can('contactRead') ? <ContactSection /> : null}
    </>
  );
}

type Draft = { readonly telephone: string; readonly email: string };

function draftOf(contact: PatientContact): Draft {
  return { telephone: contact.telephone ?? '', email: contact.email ?? '' };
}

/** Field-level change: `undefined` = unchanged (omitted), `null` = clear, string = new value. */
export function contactChanges(current: PatientContact, draft: Draft): Omit<ContactUpdate, 'expectedVersion'> {
  const change = (before: string | null, after: string) => {
    const value = after.trim();
    if (value === (before ?? '')) return undefined;
    return value === '' ? null : value;
  };
  const telephone = change(current.telephone, draft.telephone);
  const email = change(current.email, draft.email);
  return { ...(telephone !== undefined ? { telephone } : {}), ...(email !== undefined ? { email } : {}) };
}

function ContactSection() {
  const { t } = useI18n();
  const api = usePatientApi();
  const access = usePatientAccess();
  const contact = useApiResource('contact', api.contact);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [status, setStatus] = useState<OperationStatus>('idle');
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const canEdit = access.can('contactUpdate');

  const current = contact.status === 'ready' ? contact.data : null;
  const changes = current && editing ? contactChanges(current, editing) : {};
  const phoneError = editing && editing.telephone.trim() !== '' && !isValidTelephone(editing.telephone.trim()) ? t('patient.contact.telephoneInvalid') : undefined;
  const emailError = editing && editing.email.trim() !== '' && !isValidEmail(editing.email.trim()) ? t('patient.contact.emailInvalid') : undefined;
  const nothingChanged = Object.keys(changes).length === 0;
  // After a conflict or an unknown outcome the stored version must be re-read first.
  const locked = status === 'submitting' || status === 'outcomeUnknown' || contact.status !== 'ready' || (contact.status === 'ready' && contact.refreshing);

  const save = async () => {
    setSubmitted(true);
    if (!current || !editing || phoneError || emailError || nothingChanged || locked) return;
    setStatus('submitting');
    setFailure(null);
    const r = await api.updateContact({ expectedVersion: current.version, ...changes });
    if (r.ok) {
      setStatus('confirmed');
      setEditing(null);
      setSubmitted(false);
      contact.reload();
      return;
    }
    if (r.kind === 'aborted' && !r.outcomeUnknown) return setStatus('idle');
    setFailure(r);
    if (r.outcomeUnknown) return setStatus('outcomeUnknown');
    if (r.error.code === 'EXPECTED_VERSION_CONFLICT') {
      setStatus('conflict');
      contact.reload(); // show what is stored now; the draft is kept for review
      return;
    }
    setStatus('failed');
  };

  const verify = () => {
    setStatus('idle');
    setFailure(null);
    contact.reload();
  };

  const feedback = failure ? failureFeedback(failure) : null;
  return (
    <View style={{ gap: 12 }} testID="patient-contact">
      <SectionTitle title={t('patient.contact.title')} description={t('patient.contact.unverified')} />
      <ResourceStates view={contact} testID="patient-contact" notFound={<AppText tone="secondary">{t('patient.contact.unavailable')}</AppText>}>
        {(c) =>
          editing ? (
            <View style={{ gap: 12 }} testID="patient-contact-form">
              <TextField
                label={t('patient.contact.telephone')}
                value={editing.telephone}
                onChangeText={(v) => setEditing({ ...editing, telephone: v })}
                helperText={t('patient.contact.telephoneHelp')}
                errorText={phoneError}
                optional
                keyboardType="phone-pad"
                autoComplete="tel"
                maxLength={16}
                disabled={status === 'submitting'}
                testID="patient-contact-telephone"
              />
              <TextField
                label={t('patient.contact.email')}
                value={editing.email}
                onChangeText={(v) => setEditing({ ...editing, email: v })}
                helperText={t('patient.contact.emailHelp')}
                errorText={emailError}
                optional
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                maxLength={254}
                disabled={status === 'submitting'}
                testID="patient-contact-email"
              />
              {submitted && nothingChanged && status === 'idle' ? <AppText tone="secondary" testID="patient-contact-nochange">{t('patient.contact.noChanges')}</AppText> : null}
              {status === 'conflict' ? (
                <NotificationBanner tone="warning" title={t('patient.contact.conflictTitle')} message={t('patient.contact.conflictBody')} testID="patient-contact-conflict" />
              ) : null}
              <OperationFeedback
                status={status === 'conflict' ? 'idle' : status}
                onVerify={verify}
                detail={feedback && status === 'failed' ? t(feedback.messageKey) : undefined}
                testID="patient-contact-feedback"
              />
              <PrimaryButton label={t('patient.contact.save')} onPress={save} loading={status === 'submitting'} disabled={locked} testID="patient-contact-save" />
              <SecondaryButton
                label={t('common.cancel')}
                onPress={() => {
                  setEditing(null);
                  setStatus('idle');
                  setFailure(null);
                  setSubmitted(false);
                }}
                disabled={status === 'submitting'}
                testID="patient-contact-cancel"
              />
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              <DetailList
                testID="patient-contact-values"
                items={[
                  { label: t('patient.contact.telephone'), value: c.telephone ?? t('patient.value.notProvided') },
                  { label: t('patient.contact.email'), value: c.email ?? t('patient.value.notProvided') },
                ]}
              />
              {status === 'confirmed' ? <OperationFeedback status="confirmed" detail={t('patient.contact.saved')} testID="patient-contact-saved" /> : null}
              {canEdit ? (
                <SecondaryButton
                  label={t('patient.contact.edit')}
                  icon="person"
                  onPress={() => {
                    setEditing(draftOf(c));
                    setStatus('idle');
                    setSubmitted(false);
                  }}
                  testID="patient-contact-edit"
                />
              ) : null}
            </View>
          )
        }
      </ResourceStates>
    </View>
  );
}
