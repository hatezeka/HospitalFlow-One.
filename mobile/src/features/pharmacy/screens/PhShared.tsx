/**
 * Shared Pharmacy building blocks (P16.08-E): navigation targets, the screen
 * frame, the request frame (identifiers and the screen's own reads checked
 * BEFORE any request), the request header, the runner, and the exact
 * quantity and unit inputs.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the identifier. An answer for a previously shown
 * request is never shown (`useApiResource` derives the view from its key).
 */
import { Fragment, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { ApiResult } from '@/services/api/client/api-client';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmActionRunner, EmScreen, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canonicalQuantityInput } from '../../hospital-services/decimal';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { pharmacyScreens, type PharmacyScreenKey } from '../pharmacy-access';
import { samePharmacyAction, usePharmacyApi, type PharmacyAction, type PharmacyActionKind, type PharmacyActionResult } from '../pharmacy-api';
import { REFERENCE_PATTERN, type PharmacyRequest, type RequestItem, type Unit } from '../pharmacy-contracts';
import { phRef, requestStatus } from '../pharmacy-presentation';

export type PharmacyNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly catalog: () => void;
  readonly catalogAdmin: () => void;
  readonly create: () => void;
  readonly stock: () => void;
  readonly revision: (revisionId: string) => void;
  readonly location: (locationId: string) => void;
  readonly lot: (locationId: string, batchId: string) => void;
  readonly request: (requestId: string) => void;
  readonly history: (requestId: string) => void;
  readonly item: (requestId: string, itemId: string) => void;
  readonly preparation: (requestId: string, itemId: string) => void;
  readonly handover: (requestId: string, handoverId: string) => void;
};

/** Frame of every Pharmacy route (workspace entry re-checked; denied = no request). */
export function PhScreen(props: { readonly nav: PharmacyNav; readonly allowed: boolean; readonly title: string; readonly subtitle?: string; readonly testID: string; readonly children: ReactNode }) {
  return <EmScreen {...props} workspace="pharmacy" />;
}

/** Frame of an identified route: every identifier valid and the screen's own reads granted, checked first. */
export function PhFrame({
  nav,
  ids,
  screen,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: PharmacyNav;
  readonly ids: readonly (string | undefined)[];
  readonly screen: PharmacyScreenKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: (ids: readonly string[]) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = ids.every((x) => isBackendUuid(x)) && pharmacyScreens(p)[screen];
  return (
    <PhScreen nav={nav} allowed={allowed} title={title} subtitle={subtitle} testID={testID}>
      {allowed ? children(ids as readonly string[]) : null}
    </PhScreen>
  );
}

/** The published 404 of a read (or a resource outside the caller's context): an explicit "not found", never an empty view. */
export function PhNotFound({ testID }: { readonly testID: string }) {
  const { t } = useI18n();
  return <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ph.notFound.generic')} testID={testID} />;
}

export type RequestView = { readonly request: PharmacyRequest; readonly items: readonly RequestItem[] };

/** The authoritative request and its items (the items are read after the request). */
export function WithRequest({ requestId, testID, children }: { readonly requestId: string; readonly testID: string; readonly children: (v: RequestView, refresh: () => void) => ReactNode }) {
  const { t } = useI18n();
  const api = usePharmacyApi();
  const view = useApiResource<RequestView>(`ph-request|${requestId}`, async (): Promise<ApiResult<RequestView>> => {
    const r = await api.request(requestId);
    if (!r.ok) return r;
    const i = await api.items(requestId);
    return i.ok ? { ...i, data: { request: r.data, items: i.data } } : i;
  });
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ph.request.notFound')} testID={`${testID}-not-found`} />}>
      {(v) => <Fragment key={`${v.request.requestId}|${v.request.version}`}>{children(v, view.reload)}</Fragment>}
    </ResourceStates>
  );
}

/** Request header: status and priority as text, the parties and the version exactly as returned. */
export function RequestHeader({ r, testID }: { readonly r: PharmacyRequest; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <InfoCard title={t('ph.request.cardTitle', { ref: phRef(r.requestId) })} status={requestStatus(t, r.status)} icon="filter" testID={testID}>
      <DetailList
        items={[
          { label: t('ph.request.status'), value: requestStatus(t, r.status).label },
          { label: t('ph.request.priority'), value: priorityText(t, r.priority) },
          { label: t('ph.request.patient'), value: phRef(r.patientId) },
          { label: t('ph.request.encounter'), value: phRef(r.encounterId) },
          { label: t('ph.request.orderedBy'), value: phRef(r.orderedByStaffId) },
          { label: t('ph.request.source'), value: phRef(r.sourceDepartmentId) },
          { label: t('ph.request.pharmacy'), value: phRef(r.departmentId) },
          { label: t('ph.request.ordered'), value: exact(r.orderedAt) },
          { label: t('em.version'), value: String(r.version) },
        ]}
      />
    </InfoCard>
  );
}

const PRIORITY_KEYS = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
export const priorityText = (t: (k: TranslationKey, v?: Record<string, string>) => string, v: string): string =>
  PRIORITY_KEYS.includes(v) ? t(`ph.priority.${v}` as TranslationKey) : t('ph.status.unrecognised', { value: v });

/** Runner of the Pharmacy commands (one submission model; keyed by the authoritative version). */
export function PhRunner({
  choices,
  onChanged,
  onConfirmed,
  revision,
  testID,
}: {
  readonly choices: CommandChoice<PharmacyAction>[];
  readonly onChanged: () => void;
  readonly onConfirmed?: (a: PharmacyAction, r: PharmacyActionResult) => void;
  readonly revision?: string;
  readonly testID: string;
}) {
  const api = usePharmacyApi();
  return (
    <EmActionRunner<PharmacyAction, PharmacyActionResult>
      key={revision}
      allowNextDraft={revision === undefined}
      run={api.run}
      same={samePharmacyAction}
      choices={choices}
      onConfirmed={onConfirmed ?? onChanged}
      onRefresh={onChanged}
      refreshing={false}
      testID={testID}
    />
  );
}

/** Confirmation texts of a consequential command. */
export const confirmOf = (kind: PharmacyActionKind | 'approve' | 'reject' | 'accept' | 'discrepancy' | 'decline') => ({
  titleKey: `ph.cmd.${kind}.title` as TranslationKey,
  messageKey: `ph.cmd.${kind}.body` as TranslationKey,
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

export const uuidError = (t: (k: TranslationKey) => string, v: string) => (v.trim() === '' || isBackendUuid(v.trim()) ? undefined : t('ph.form.uuidInvalid'));
export const trimmedUuid = (v: string): string | null => (isBackendUuid(v.trim()) ? v.trim() : null);
/** A published reference (`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$`), or null. */
export const referenceOf = (v: string): string | null => (REFERENCE_PATTERN.test(v.trim()) ? v.trim() : null);
export const referenceError = (t: (k: TranslationKey) => string, v: string) => (v.trim() === '' || referenceOf(v) !== null ? undefined : t('ph.form.referenceInvalid'));

/** An exact quantity input: canonical decimal text or an inline error; never rounded. */
export function QuantityField({ label, value, onChange, testID }: { readonly label: string; readonly value: string; readonly onChange: (v: string) => void; readonly testID: string }) {
  const { t } = useI18n();
  const invalid = value.trim() !== '' && canonicalQuantityInput(value) === null;
  return <TextField label={label} value={value} onChangeText={onChange} keyboardType="decimal-pad" maxLength={26} errorText={invalid ? t('ph.form.quantityInvalid') : undefined} helperText={t('ph.form.quantityHint')} testID={testID} />;
}

/**
 * The input unit: the hospital's units as returned (code and label), or a
 * typed unit identifier when the units are not readable. `restrictTo`
 * limits the choice to the units of a revision (base unit and published
 * conversions); the server still decides whether a unit applies.
 */
export function UnitChoice({ value, onChange, restrictTo, testID }: { readonly value: string | null; readonly onChange: (v: string | null) => void; readonly restrictTo?: readonly string[]; readonly testID: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const readable = canOp(p, 'readPharmacyUnits');
  return readable ? <UnitChips value={value} onChange={onChange} restrictTo={restrictTo} testID={testID} /> : <TypedUnit value={value} onChange={onChange} label={t('ph.form.unitId')} testID={testID} />;
}

function TypedUnit({ value, onChange, label, testID }: { readonly value: string | null; readonly onChange: (v: string | null) => void; readonly label: string; readonly testID: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(value ?? '');
  return (
    <TextField
      label={label}
      value={text}
      onChangeText={(x) => {
        setText(x);
        onChange(trimmedUuid(x));
      }}
      maxLength={36}
      errorText={uuidError(t, text)}
      testID={`${testID}-typed`}
    />
  );
}

/** A unit's display label from the returned units, or its reference. */
export const unitLabel = (units: readonly Unit[] | null, unitId: string): string => {
  const u = units?.find((x) => x.unitId === unitId);
  return u ? `${u.code}` : phRef(unitId);
};

export function useUnits(): readonly Unit[] | null {
  const api = usePharmacyApi();
  const { permissions: p } = useEmReady();
  const readable = canOp(p, 'readPharmacyUnits');
  const view = useApiResource<readonly Unit[]>(`ph-units|${readable}`, async () => (readable ? api.units() : { ok: true, status: 200, data: [], requestId: null }));
  return view.status === 'ready' ? view.data : null;
}

function UnitChips({ value, onChange, restrictTo, testID }: { readonly value: string | null; readonly onChange: (v: string | null) => void; readonly restrictTo?: readonly string[]; readonly testID: string }) {
  const { t } = useI18n();
  const units = useUnits();
  if (units === null) return <Caption testID={`${testID}-loading`}>{t('ph.form.unitsLoading')}</Caption>;
  const shown = restrictTo ? units.filter((u) => restrictTo.includes(u.unitId)) : units;
  return (
    <RadioGroup<string>
      label={t('ph.form.unit')}
      layout="chips"
      options={shown.map((u) => ({ value: u.unitId, label: t('ph.unit.option', { code: u.code, label: u.label }) }))}
      value={value}
      onChange={onChange}
      testID={testID}
    />
  );
}
