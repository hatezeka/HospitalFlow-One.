/**
 * Nutrition home, request list and request creation (P16.08-F).
 *
 *  - The request list is the server's cursor pages (newest first as
 *    returned, at most 99 rows each), filtered only by the published
 *    `departmentId` / `encounterId` query.
 *  - Creation reads the department's day catalog and shows each offer with
 *    the server's declared capacity and available portions (nothing is
 *    subtracted on the client). For the chosen offer it reads and shows the
 *    server's eligibility for this patient BEFORE anything is sent; the
 *    eligibility describes the declared data for this exact offer only.
 *  - Nothing is pre-selected, suggested, substituted or recommended: offer,
 *    portions and source are explicit choices; the server decides.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { canOpenNutritionHome, nutritionPerspectives, nutritionScreens } from '../nutrition-access';
import { useNutritionApi, type NutritionAction } from '../nutrition-api';
import { SOURCES, type ActorSource, type CatalogEntry, type RequestRow } from '../nutrition-contracts';
import {
  countError,
  countOf,
  dateError,
  dateOf,
  eligibilityText,
  NuNotFound,
  NuRunner,
  NuScreen,
  nuRef,
  PatientRefFields,
  patientRefOf,
  requestStatusText,
  Rules,
  sourceText,
  trimmedUuid,
  uuidError,
  type NutritionNav,
} from './NuShared';

type Props = { readonly nav: NutritionNav };
type Choice = CommandChoice<NutritionAction>;

export function NuHomeScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  const perspectives = nutritionPerspectives(p);
  return (
    <NuScreen nav={nav} allowed={canOpenNutritionHome(p)} title={t('nu.home.title')} subtitle={t('nu.home.subtitle')} testID="screen-nu-home">
      {perspectives.length > 0 ? <Caption testID="nu-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`nu.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="nu-links">
        {s.create ? <ListRow title={t('nu.create.title')} subtitle={t('nu.create.subtitle')} icon="add" onPress={nav.create} testID="nu-link-create" /> : null}
        {s.context ? <ListRow title={t('nu.context.title')} subtitle={t('nu.context.subtitle')} icon="person" onPress={nav.context} testID="nu-link-context" /> : null}
        {s.catalog ? <ListRow title={t('nu.catalog.title')} subtitle={t('nu.catalog.subtitle')} icon="filter" onPress={nav.catalog} testID="nu-link-catalog" /> : null}
        {s.menu ? <ListRow title={t('nu.menu.title')} subtitle={t('nu.menu.subtitle')} icon="pending" onPress={nav.menu} testID="nu-link-menu" /> : null}
        {s.catalogAdmin ? <ListRow title={t('nu.admin.title')} subtitle={t('nu.admin.subtitle')} icon="filter" onPress={nav.catalogAdmin} testID="nu-link-catalog-admin" /> : null}
      </View>
      <Caption testID="nu-home-boundaries">{t('nu.home.boundaries')}</Caption>
      <Caption testID="nu-boundary-receipt-only">{t('nu.boundary.receiptOnly')}</Caption>
      {s.requests ? <RequestList nav={nav} /> : null}
      <Caption>{t('ops.presentationOnly')}</Caption>
    </NuScreen>
  );
}

export function RequestRowView({ r, onPress }: { readonly r: RequestRow; readonly onPress?: () => void }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('nu.request.rowTitle', { ref: nuRef(r.requestId), period: r.periodCode })}
      subtitle={t('nu.request.rowSubtitle', { date: r.serviceDate, source: sourceText(t, r.requesterSource), version: String(r.version) })}
      status={requestStatusText(t, r.requestStatus)}
      icon="check"
      onPress={onPress}
      testID={`nu-request-${r.requestId}`}
    />
  );
}

function RequestList({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useNutritionApi();
  const [department, setDepartment] = useState('');
  const [encounter, setEncounter] = useState('');
  const filters = { departmentId: trimmedUuid(department), encounterId: trimmedUuid(encounter) };
  const s = nutritionScreens(p);
  return (
    <View style={{ gap: 12 }} testID="nu-requests">
      <SectionHeader title={t('nu.requests.title')} description={t('nu.requests.scope')} />
      <TextField label={t('nu.requests.filterDepartment')} value={department} onChangeText={setDepartment} optional maxLength={36} errorText={uuidError(t, department)} testID="nu-requests-department" />
      <TextField label={t('nu.requests.filterEncounter')} value={encounter} onChangeText={setEncounter} optional maxLength={36} errorText={uuidError(t, encounter)} testID="nu-requests-encounter" />
      <EmPagedList<RequestRow>
        fetchPage={api.requestsPage(filters)}
        getKey={(r) => r.requestId}
        queryKey={`nu-requests|${filters.departmentId ?? ''}|${filters.encounterId ?? ''}`}
        renderItem={(r) => <RequestRowView r={r} onPress={s.request ? () => nav.request(r.requestId) : undefined} />}
        emptyTitle={t('nu.requests.emptyTitle')}
        emptyBody={t('nu.requests.emptyBody')}
        testID="nu-requests-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- creation

/** One offer of the day's catalog with the server's capacity facts (never computed here). */
export function offerLabel(t: (k: TranslationKey, v?: Record<string, string>) => string, c: CatalogEntry): string {
  return t('nu.offer.option', { meal: c.displayName, period: c.periodCode, available: String(c.availablePortions), capacity: String(c.declaredCapacity) });
}

export function NuCreateScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  return (
    <NuScreen nav={nav} allowed={s.create} title={t('nu.create.title')} subtitle={t('nu.create.scope')} testID="screen-nu-create">
      {s.create ? <CreateForm nav={nav} /> : null}
    </NuScreen>
  );
}

function CreateForm({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useNutritionApi();
  const exact = useExactTimeText();
  const [ref, setRef] = useState({ patient: '', encounter: '' });
  const [department, setDepartment] = useState('');
  const [date, setDate] = useState('');
  const [offerId, setOfferId] = useState<string | null>(null);
  const [portions, setPortions] = useState('');
  const [source, setSource] = useState<ActorSource | null>(null);
  const [preference, setPreference] = useState('');
  const [created, setCreated] = useState<string | null>(null);
  const patient = patientRefOf(ref);
  const departmentId = trimmedUuid(department);
  const serviceDate = dateOf(date);
  const catalog = useApiResource<readonly CatalogEntry[]>(departmentId && serviceDate ? `nu-create-catalog|${departmentId}|${serviceDate}` : null, () => api.catalog(departmentId!, serviceDate!));
  const offers = catalog.status === 'ready' ? catalog.data : [];
  const offer = offers.find((o) => o.offerId === offerId) ?? null;
  // The loader never reads a property of a value that may be null: the React Compiler of the release build
  // turns such reads into memo dependencies evaluated on EVERY render (P16.08 browser check W58b: an
  // `offer!.offerId` here crashed the screen before any offer was chosen).
  const eligibilityOfferId = patient && offer ? offer.offerId : null;
  const eligibility = useApiResource(patient && eligibilityOfferId ? `nu-create-eligibility|${patient.patientId}|${patient.encounterId}|${eligibilityOfferId}` : null, () => api.eligibility(patient!, eligibilityOfferId!));
  const n = countOf(portions);
  const preferenceId = preference.trim() === '' ? null : trimmedUuid(preference);
  const preferenceOk = preference.trim() === '' || preferenceId !== null;
  const choices: Choice[] = [];
  // The server's eligibility for this exact offer is read and shown before anything can be sent.
  if (patient && offer && eligibility.status === 'ready' && n !== null && source && preferenceOk)
    choices.push({
      action: { kind: 'createRequest', ...patient, offerId: offer.offerId, portions: n, preferenceId, source },
      labelKey: 'nu.cmd.createRequest',
      primary: true,
      confirm: null,
      testID: 'nu-cmd-create',
    });
  return (
    <View style={{ gap: 16 }} testID="nu-create-form">
      <PatientRefFields value={ref} onChange={setRef} testID="nu-create-patient" />
      <TextField label={t('nu.form.departmentId')} value={department} onChangeText={setDepartment} maxLength={36} errorText={uuidError(t, department)} testID="nu-create-department" />
      <TextField label={t('nu.form.serviceDate')} value={date} onChangeText={setDate} maxLength={10} errorText={dateError(t, date)} helperText={t('nu.form.serviceDateHint')} testID="nu-create-date" />
      {departmentId && serviceDate ? (
        <ResourceStates view={catalog} testID="nu-create-catalog" notFound={<NuNotFound testID="nu-create-catalog-not-found" />}>
          {(list) =>
            list.length === 0 ? (
              <Caption testID="nu-create-catalog-empty">{t('nu.catalog.emptyBody')}</Caption>
            ) : (
              <View style={{ gap: 8 }}>
                <RadioGroup<string> label={t('nu.form.offer')} options={list.map((c) => ({ value: c.offerId, label: offerLabel(t, c) }))} value={offerId} onChange={setOfferId} testID="nu-create-offer" />
                {offer ? <Caption testID="nu-create-offer-window">{t('nu.offer.window', { opens: exact(offer.opensAt), closes: exact(offer.closesAt) })}</Caption> : null}
              </View>
            )
          }
        </ResourceStates>
      ) : null}
      {patient && offer ? (
        <ResourceStates view={eligibility} testID="nu-create-eligibility" notFound={<NuNotFound testID="nu-create-eligibility-not-found" />}>
          {(e) => {
            const shown = eligibilityText(t, e.eligibility);
            return <InlineMessage tone={shown.tone === 'success' ? 'success' : shown.tone === 'error' ? 'error' : shown.tone === 'warning' ? 'warning' : 'info'} message={t('nu.eligibility.shown', { value: shown.label })} testID={`nu-create-eligibility-${e.eligibility}`} />;
          }}
        </ResourceStates>
      ) : null}
      <TextField label={t('nu.form.portions')} value={portions} onChangeText={setPortions} keyboardType="number-pad" maxLength={10} errorText={countError(t, portions)} testID="nu-create-portions" />
      <RadioGroup<ActorSource> label={t('nu.form.source')} layout="chips" options={SOURCES.map((x) => ({ value: x, label: t(`nu.source.${x}` as TranslationKey) }))} value={source} onChange={setSource} testID="nu-create-source" />
      <TextField label={t('nu.form.preferenceId')} value={preference} onChangeText={setPreference} optional maxLength={36} errorText={uuidError(t, preference)} testID="nu-create-preference" />
      <Rules keys={['nu.rule.eligibilityServer', 'nu.rule.capacityServer', 'nu.rule.sourceMatches', 'nu.rule.noPreselection']} testID="nu-create-rules" />
      {created ? <InlineMessage tone="success" message={t('nu.create.created', { ref: nuRef(created) })} testID="nu-create-created" /> : null}
      {created && nutritionScreens(p).request ? <ListRow title={t('nu.request.open')} subtitle={nuRef(created)} icon="check" onPress={() => nav.request(created)} testID="nu-create-open" /> : null}
      {choices.length === 0 ? <Caption testID="nu-create-incomplete">{t('nu.create.incomplete')}</Caption> : null}
      <NuRunner
        choices={choices}
        onChanged={() => undefined}
        onConfirmed={(_a, r) => setCreated(r.id)}
        testID="nu-create-actions"
      />
    </View>
  );
}
