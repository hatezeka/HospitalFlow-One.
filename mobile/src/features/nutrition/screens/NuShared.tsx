/**
 * Shared Nutrition building blocks (P16.08-F): navigation targets, the screen
 * frame, the identified frame (identifiers and the screen's own reads checked
 * BEFORE any request), the request reader and header, the runner, the patient
 * reference fields and the input checks.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the identifier. An answer for a previously shown
 * request is never shown (`useApiResource` derives the view from its key).
 *
 * The client never decides the lifecycle: statuses, eligibility, capacity and
 * custody are shown exactly as returned; an unknown value is shown as
 * returned ("unrecognised"), never mapped to a known one.
 * See docs/p16-08/NUTRITION_LIFECYCLE.md.
 */
import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmScreen, useEmReady } from '../../emergency/EmergencyShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { nutritionScreens, type NutritionScreenKey } from '../nutrition-access';
import { sameNutritionAction, useNutritionApi, type NutritionAction, type NutritionActionKind, type NutritionActionResult, type PatientRef } from '../nutrition-api';
import { INSTANT_INPUT, isLocalDate, KNOWN_REQUEST_STATUSES, KNOWN_TASK_STATUSES, PORTIONS_MAX, REFERENCE_PATTERN, SOURCES, type NutritionRequest } from '../nutrition-contracts';
import { eligibilityShown, portionShown, type Shown, type Tone } from '../nutrition-presentation';

export type NutritionNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly create: () => void;
  readonly context: () => void;
  readonly catalog: () => void;
  readonly catalogAdmin: () => void;
  readonly menu: () => void;
  readonly meal: (mealRevisionId: string) => void;
  readonly request: (requestId: string) => void;
  readonly work: (requestId: string) => void;
  readonly history: (requestId: string) => void;
};

type T = (k: TranslationKey, v?: Record<string, string>) => string;
export type PresentedStatus = { readonly label: string; readonly tone: Tone };

/** A short display reference of an identifier (never a name). */
export const nuRef = (id: string): string => id.slice(-8).toUpperCase();

/** A `Shown` value as text: a known key, or "unrecognised" with the returned value. */
export const shownText = (t: T, s: Shown): PresentedStatus => (s.raw !== undefined ? { label: t('nu.status.unrecognised', { value: s.raw }), tone: s.tone } : { label: t(s.key as TranslationKey), tone: s.tone });
export const eligibilityText = (t: T, e: string): PresentedStatus => shownText(t, eligibilityShown(e));
export const portionText = (t: T, s: string | null): PresentedStatus => shownText(t, portionShown(s));

function labelled(t: T, values: readonly string[], prefix: string, tones: Readonly<Record<string, Tone>>, v: string): PresentedStatus {
  return values.includes(v) ? { label: t(`${prefix}.${v}` as TranslationKey), tone: tones[v] ?? 'neutral' } : { label: t('nu.status.unrecognised', { value: v }), tone: 'warning' };
}
export const requestStatusText = (t: T, s: string) => labelled(t, KNOWN_REQUEST_STATUSES, 'nu.requestStatus', { OPEN: 'info', COMPLETED: 'success', CANCELLED: 'neutral' }, s);
export const taskStatusText = (t: T, s: string) =>
  labelled(t, KNOWN_TASK_STATUSES, 'nu.task', { PENDING: 'neutral', ASSIGNED: 'info', ACCEPTED: 'info', IN_PROGRESS: 'warning', PENDING_VERIFICATION: 'warning', VERIFIED: 'info', COMPLETED: 'success', CANCELLED: 'neutral' }, s);
/** The actor source (PATIENT / CARE) as text; an unknown value is shown as returned. */
export const sourceText = (t: T, s: string): string => ((SOURCES as readonly string[]).includes(s) ? t(`nu.source.${s}` as TranslationKey) : t('nu.status.unrecognised', { value: s }));
/** A three-state server fact (`true` / `false` / not yet) as text. */
export const decisionText = (t: T, v: boolean | null, yes: TranslationKey, no: TranslationKey): string => (v === null ? t('nu.notYet') : v ? t(yes) : t(no));

/** Frame of every Nutrition route (workspace entry re-checked; denied = no request). */
export function NuScreen(props: { readonly nav: NutritionNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="nutrition" />;
}

/** Frame of an identified route: every identifier valid and the screen's own reads granted, checked first. */
export function NuFrame({
  nav,
  ids,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: NutritionNav;
  readonly ids: readonly (string | undefined)[];
  readonly screen: NutritionScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (ids: readonly string[]) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = ids.every((x) => isBackendUuid(x)) && nutritionScreens(p)[screen];
  return (
    <NuScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(ids as readonly string[]) : null}
    </NuScreen>
  );
}

/** The published 404 of a read (or a resource outside the caller's context): an explicit "not found", never an empty view. */
export function NuNotFound({ testID, messageKey = 'nu.notFound.generic' }: { readonly testID: string; readonly messageKey?: TranslationKey }) {
  const { t } = useI18n();
  return <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t(messageKey)} testID={testID} />;
}

/** A reload keeps command state mounted until the authoritative version changes. */
export function WithRequest({ requestId, testID, children }: { readonly requestId: string; readonly testID: string; readonly children: (r: NutritionRequest, refresh: () => void, token: number) => ReactNode }) {
  const api = useNutritionApi();
  const view = useApiResource<NutritionRequest>(`nu-request|${requestId}`, () => api.request(requestId));
  return (
    <ResourceStates view={view} testID={testID} notFound={<NuNotFound testID={`${testID}-not-found`} messageKey="nu.request.notFound" />}>
      {(r) => <Fragment key={`${r.requestId}|${r.version}`}>{children(r, view.reload, r.version)}</Fragment>}
    </ResourceStates>
  );
}

/** Request header: statuses, eligibility and custody facts exactly as returned, and the version. No consumption. */
export function RequestHeader({ r, testID }: { readonly r: NutritionRequest; readonly testID: string }) {
  const { t } = useI18n();
  const e = eligibilityText(t, r.eligibility);
  return (
    <InfoCard title={t('nu.request.cardTitle', { ref: nuRef(r.requestId), meal: r.displayName })} status={requestStatusText(t, r.requestStatus)} icon="check" testID={testID}>
      <DetailList
        items={[
          { label: t('nu.request.status'), value: requestStatusText(t, r.requestStatus).label },
          { label: t('nu.request.task'), value: taskStatusText(t, r.taskStatus).label },
          { label: t('nu.request.eligibility'), value: e.label },
          { label: t('nu.request.meal'), value: r.displayName },
          { label: t('nu.request.mealRevision'), value: nuRef(r.mealRevisionId) },
          { label: t('nu.request.selection'), value: t('nu.request.selectionValue', { ref: nuRef(r.selectionId), revision: String(r.selectionRevision) }) },
          { label: t('nu.request.portions'), value: String(r.portions) },
          { label: t('nu.request.review'), value: decisionText(t, r.reviewApproved, 'nu.request.reviewApproved', 'nu.request.reviewRefused') },
          { label: t('nu.request.portionStatus'), value: portionText(t, r.portionStatus).label },
          { label: t('nu.request.preparation'), value: r.preparationId ? t('nu.request.preparationValue', { ref: nuRef(r.preparationId), state: decisionText(t, r.preparationApproved, 'nu.preparation.approved', 'nu.preparation.rejected') }) : t('em.none') },
          { label: t('nu.request.verificationCurrent'), value: r.verificationCurrent ? t('nu.request.verificationCurrentYes') : t('nu.request.verificationCurrentNo') },
          { label: t('nu.request.issue'), value: r.issueId ? nuRef(r.issueId) : t('em.none') },
          { label: t('nu.request.delivery'), value: r.deliveryId ? nuRef(r.deliveryId) : t('em.none') },
          { label: t('nu.request.receipt'), value: decisionText(t, r.receiptAccepted, 'nu.receipt.accepted', 'nu.receipt.discrepancy') },
          { label: t('nu.request.room'), value: r.roomId ? nuRef(r.roomId) : t('em.none') },
          { label: t('nu.request.openException'), value: r.openExceptionId ? nuRef(r.openExceptionId) : t('em.none') },
          { label: t('em.version'), value: String(r.version) },
        ]}
      />
    </InfoCard>
  );
}

/** Runner of the Nutrition commands (one submission model; keyed by the authoritative version). */
export function NuRunner({
  choices,
  onChanged,
  onConfirmed,
  revision,
  testID,
}: {
  readonly choices: CommandChoice<NutritionAction>[];
  readonly onChanged: () => void;
  readonly onConfirmed?: (a: NutritionAction, r: NutritionActionResult) => void;
  readonly revision?: string;
  readonly testID: string;
}) {
  const api = useNutritionApi();
  return (
    <EmActionRunner<NutritionAction, NutritionActionResult>
      key={revision}
      allowNextDraft={revision === undefined}
      run={api.run}
      same={sameNutritionAction}
      choices={choices}
      onConfirmed={onConfirmed ?? onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: NutritionActionKind | 'approve' | 'refuse' | 'reject' | 'decline' | 'discrepancy') => ({
  titleKey: `nu.cmd.${kind}.title` as TranslationKey,
  messageKey: `nu.cmd.${kind}.body` as TranslationKey,
});

/** A list of rule captions (each a server rule the UI states but never decides). */
export function Rules({ keys, testID }: { readonly keys: readonly TranslationKey[]; readonly testID: string }) {
  const { t } = useI18n();
  if (keys.length === 0) return null;
  return (
    <View style={{ gap: 4 }} testID={testID}>
      {keys.map((k) => (
        <Caption key={k} testID={`${testID}-${k.split('.').pop()}`}>
          {t(k)}
        </Caption>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- inputs (validated; nothing is guessed)

export const trimmedUuid = (v: string): string | null => (isBackendUuid(v.trim()) ? v.trim() : null);
export const uuidError = (t: T, v: string) => (v.trim() === '' || isBackendUuid(v.trim()) ? undefined : t('nu.form.uuidInvalid'));
/** A published reference (`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$`), or null. */
export const referenceOf = (v: string): string | null => (REFERENCE_PATTERN.test(v.trim()) ? v.trim() : null);
export const referenceError = (t: T, v: string) => (v.trim() === '' || referenceOf(v) !== null ? undefined : t('nu.form.referenceInvalid'));
/** A service date `YYYY-MM-DD` (a valid calendar date), or null. */
export const dateOf = (v: string): string | null => (isLocalDate(v.trim()) ? v.trim() : null);
export const dateError = (t: T, v: string) => (v.trim() === '' || dateOf(v) !== null ? undefined : t('nu.form.dateInvalid'));
/** An exact instant with an explicit offset (ISO 8601), or null. Nothing is converted or assumed. */
export const instantOf = (v: string): string | null => (INSTANT_INPUT.test(v.trim()) && !Number.isNaN(Date.parse(v.trim())) ? v.trim() : null);
export const instantError = (t: T, v: string) => (v.trim() === '' || instantOf(v) !== null ? undefined : t('nu.form.instantInvalid'));
/** A whole number of portions (1 … 2147483647) written in digits only; never rounded. */
export function countOf(v: string, min = 1): number | null {
  const s = v.trim();
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= min && n <= PORTIONS_MAX ? n : null;
}
export const countError = (t: T, v: string, min = 1) => (v.trim() === '' || countOf(v, min) !== null ? undefined : t('nu.form.countInvalid'));

/**
 * The patient reference (patient and encounter identifiers). No Nutrition read returns the caller's own patient
 * reference or the request's patient (INT-81), so both are entered; the server decides whether the caller is the
 * linked patient or a member of the Care team.
 */
export function PatientRefFields({ value, onChange, testID }: { readonly value: { patient: string; encounter: string }; readonly onChange: (v: { patient: string; encounter: string }) => void; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <TextField label={t('nu.form.patientId')} value={value.patient} onChangeText={(patient) => onChange({ ...value, patient })} maxLength={36} errorText={uuidError(t, value.patient)} testID={`${testID}-patient`} />
      <TextField label={t('nu.form.encounterId')} value={value.encounter} onChangeText={(encounter) => onChange({ ...value, encounter })} maxLength={36} errorText={uuidError(t, value.encounter)} testID={`${testID}-encounter`} />
      <Caption testID={`${testID}-hint`}>{t('nu.form.patientRefHint')}</Caption>
    </View>
  );
}
export const patientRefOf = (v: { patient: string; encounter: string }): PatientRef | null => {
  const patientId = trimmedUuid(v.patient);
  const encounterId = trimmedUuid(v.encounter);
  return patientId && encounterId ? { patientId, encounterId } : null;
};
