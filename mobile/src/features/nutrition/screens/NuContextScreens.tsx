/**
 * The patient's dietary context (P16.08-F): diet authorizations,
 * restrictions and allergy / intolerance evidence with provenance, the
 * clinical decisions on them, the patient's own reports and preferences.
 *
 *  - Allergy provenance: every evidence row is shown with its source,
 *    evidence status, current status, revision, prior evidence and instant;
 *    nothing is summarised away. A repeated report never weakens an active
 *    decision (the server keeps the decision).
 *  - No inferred absence: an empty list is "nothing recorded", NEVER "no
 *    known allergies"; an evidence row without an identified allergen needs
 *    review.
 *  - Exact revisions: diet authorizations and restrictions are revisions
 *    (prior, superseded / revoked). Every clinical command carries the
 *    patient CONTEXT version as last read and re-reads it first; a moved
 *    context is a version conflict, never an automatic resend.
 *  - Clinical authority (diet, restriction, sensitivity decision) belongs to
 *    the Care team doctor with the hospital's nutrition specialization; the
 *    UI offers by codes and the server decides (403 otherwise).
 *  - Nothing suggests, substitutes or recommends a diet or a meal.
 */
import { Fragment, useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { ApiResult } from '@/services/api/client/api-client';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { nutritionScreens } from '../nutrition-access';
import { useNutritionApi, type NutritionAction, type PatientRef } from '../nutrition-api';
import {
  PREFERENCE_CHOICES,
  RESTRICTION_KINDS,
  SENSITIVITY_DECISIONS,
  SENSITIVITY_KINDS,
  SOURCES,
  type ActorSource,
  type DietaryRestriction,
  type DietAuthorization,
  type PreferenceChoice,
  type RestrictionKind,
  type Sensitivity,
  type SensitivityDecision,
  type SensitivityKind,
} from '../nutrition-contracts';
import { allergySection, provenanceOf } from '../nutrition-presentation';
import { confirmOf, instantError, instantOf, NuNotFound, NuRunner, NuScreen, nuRef, PatientRefFields, patientRefOf, referenceError, referenceOf, Rules, sourceText, trimmedUuid, uuidError, type NutritionNav } from './NuShared';

type Props = { readonly nav: NutritionNav };
type Choice = CommandChoice<NutritionAction>;
type T = (k: TranslationKey, v?: Record<string, string>) => string;

type ContextData = {
  readonly contextVersion: number;
  readonly diets: readonly DietAuthorization[];
  readonly restrictions: readonly DietaryRestriction[];
  readonly sensitivities: readonly Sensitivity[];
};

const known = (t: T, values: readonly string[], prefix: string, v: string): string => (values.includes(v) ? t(`${prefix}.${v}` as TranslationKey) : t('nu.status.unrecognised', { value: v }));

export function NuContextScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  const [ref, setRef] = useState({ patient: '', encounter: '' });
  const patient = patientRefOf(ref);
  return (
    <NuScreen nav={nav} allowed={s.context} title={t('nu.context.title')} subtitle={t('nu.context.scope')} testID="screen-nu-context">
      {s.context ? (
        <View style={{ gap: 16 }}>
          <PatientRefFields value={ref} onChange={setRef} testID="nu-context-patient" />
          {patient ? <ContextBody key={`${patient.patientId}|${patient.encounterId}`} patient={patient} /> : <Caption testID="nu-context-choose">{t('nu.context.choose')}</Caption>}
        </View>
      ) : null}
    </NuScreen>
  );
}

function ContextBody({ patient }: { readonly patient: PatientRef }) {
  const api = useNutritionApi();
  const view = useApiResource<ContextData>(`nu-context|${patient.patientId}|${patient.encounterId}`, async (): Promise<ApiResult<ContextData>> => {
    const c = await api.context(patient);
    if (!c.ok) return c;
    const d = await api.diets(patient);
    if (!d.ok) return d;
    const r = await api.restrictions(patient);
    if (!r.ok) return r;
    const s = await api.sensitivities(patient);
    return s.ok ? { ...s, data: { contextVersion: c.data.contextVersion, diets: d.data, restrictions: r.data, sensitivities: s.data } } : s;
  });
  return (
    <ResourceStates view={view} testID="nu-context" notFound={<NuNotFound testID="nu-context-not-found" messageKey="nu.context.notFound" />}>
      {(v) => <Fragment key={v.contextVersion}><ContextView patient={patient} v={v} onChanged={view.reload} /></Fragment>}
    </ResourceStates>
  );
}

function ContextView({ patient, v, onChanged }: { readonly patient: PatientRef; readonly v: ContextData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  return (
    <View style={{ gap: 20 }} testID="nu-context-view">
      <InfoCard title={t('nu.context.cardTitle', { patient: nuRef(patient.patientId), encounter: nuRef(patient.encounterId) })} icon="person" testID="nu-context-card">
        <DetailList items={[{ label: t('nu.context.version'), value: String(v.contextVersion) }]} />
      </InfoCard>
      <Caption testID="nu-context-authority">{t('nu.context.authority')}</Caption>
      <Diets v={v} />
      {canOp(p, 'authorizeDietNutrition') ? <AuthorizeDietForm patient={patient} v={v} onChanged={onChanged} /> : null}
      <Restrictions patient={patient} v={v} onChanged={onChanged} />
      {canOp(p, 'recordRestrictionNutrition') ? <RecordRestrictionForm patient={patient} v={v} onChanged={onChanged} /> : null}
      <Sensitivities patient={patient} v={v} onChanged={onChanged} />
      {canOp(p, 'reportSensitivityNutrition') ? <ReportSensitivityForm patient={patient} onChanged={onChanged} /> : null}
      {canOp(p, 'recordPreferenceNutrition') ? <PreferenceForm patient={patient} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- diet authorizations

function Diets({ v }: { readonly v: ContextData }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="nu-diets">
      <SectionHeader title={t('nu.diets.title')} description={t('nu.diets.hint')} />
      {v.diets.length === 0 ? <Caption testID="nu-diets-none">{t('nu.diets.none')}</Caption> : null}
      {v.diets.map((d) => (
        <ListRow
          key={d.authorizationId}
          title={t('nu.diets.row', { diet: nuRef(d.dietId), revision: String(d.revision) })}
          subtitle={t('nu.diets.rowSubtitle', {
            from: exact(d.validFrom),
            until: d.validUntil ? exact(d.validUntil) : t('nu.diets.open'),
            state: d.supersededAt ? t('nu.revision.superseded', { at: exact(d.supersededAt) }) : t('nu.revision.current'),
            prior: d.priorId ? nuRef(d.priorId) : t('em.none'),
          })}
          status={d.supersededAt ? { label: t('nu.revision.supersededShort'), tone: 'neutral' } : { label: t('nu.revision.currentShort'), tone: 'info' }}
          icon="verified"
          testID={`nu-diet-${d.authorizationId}`}
        />
      ))}
    </View>
  );
}

function AuthorizeDietForm({ patient, v, onChanged }: { readonly patient: PatientRef; readonly v: ContextData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [diet, setDiet] = useState('');
  const [until, setUntil] = useState('');
  const [reference, setReference] = useState('');
  const dietId = trimmedUuid(diet);
  const validUntil = until.trim() === '' ? null : instantOf(until);
  const untilOk = until.trim() === '' || validUntil !== null;
  const r = referenceOf(reference);
  const choices: Choice[] =
    dietId && untilOk && r
      ? [{ action: { kind: 'authorizeDiet', ...patient, dietId, validUntil, sourceReference: r, version: v.contextVersion }, labelKey: 'nu.cmd.authorizeDiet', primary: true, confirm: confirmOf('authorizeDiet'), testID: 'nu-cmd-authorize-diet' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="nu-authorize-diet-form">
      <SectionHeader title={t('nu.diets.authorize')} description={t('nu.diets.authorizeHint')} />
      <TextField label={t('nu.form.dietId')} value={diet} onChangeText={setDiet} maxLength={36} errorText={uuidError(t, diet)} testID="nu-authorize-diet-id" />
      <TextField label={t('nu.form.validUntil')} value={until} onChangeText={setUntil} optional maxLength={35} errorText={instantError(t, until)} helperText={t('nu.form.instantHint')} testID="nu-authorize-diet-until" />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID="nu-authorize-diet-reference" />
      <Rules keys={['nu.rule.clinicalAuthority', 'nu.rule.contextVersion']} testID="nu-authorize-diet-rules" />
      <NuRunner revision={String(v.contextVersion)} choices={choices} onChanged={onChanged} testID="nu-authorize-diet-actions" />
    </View>
  );
}

// ---------------------------------------------------------------- restrictions

function Restrictions({ patient, v, onChanged }: { readonly patient: PatientRef; readonly v: ContextData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const [selected, setSelected] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const r = referenceOf(reference);
  const canRevoke = canOp(p, 'revokeRestrictionNutrition');
  const active = v.restrictions.filter((x) => x.revokedAt === null);
  const choices: Choice[] =
    canRevoke && selected && r && active.some((x) => x.restrictionId === selected)
      ? [{ action: { kind: 'revokeRestriction', ...patient, restrictionId: selected, sourceReference: r, contextVersion: v.contextVersion }, labelKey: 'nu.cmd.revokeRestriction', primary: false, confirm: confirmOf('revokeRestriction'), testID: 'nu-cmd-revoke-restriction' }]
      : [];
  const target = (x: DietaryRestriction) => (x.ingredientId ? t('nu.restriction.ingredient', { ref: nuRef(x.ingredientId) }) : x.allergenId ? t('nu.restriction.allergen', { ref: nuRef(x.allergenId) }) : x.policyCode ? t('nu.restriction.policy', { code: x.policyCode }) : t('em.none'));
  return (
    <View style={{ gap: 8 }} testID="nu-restrictions">
      <SectionHeader title={t('nu.restrictions.title')} description={t('nu.restrictions.hint')} />
      {v.restrictions.length === 0 ? <Caption testID="nu-restrictions-none">{t('nu.restrictions.none')}</Caption> : null}
      {v.restrictions.map((x) => (
        <ListRow
          key={x.restrictionId}
          title={t('nu.restrictions.row', { kind: known(t, RESTRICTION_KINDS, 'nu.restrictionKind', x.kind), target: target(x) })}
          subtitle={t('nu.restrictions.rowSubtitle', {
            from: exact(x.validFrom),
            until: x.validUntil ? exact(x.validUntil) : t('nu.diets.open'),
            state: x.revokedAt ? t('nu.revision.revoked', { at: exact(x.revokedAt) }) : t('nu.revision.current'),
            prior: x.priorId ? nuRef(x.priorId) : t('em.none'),
          })}
          status={x.revokedAt ? { label: t('nu.revision.revokedShort'), tone: 'neutral' } : { label: t('nu.revision.currentShort'), tone: 'warning' }}
          icon="filter"
          testID={`nu-restriction-${x.restrictionId}`}
        />
      ))}
      {canRevoke && active.length > 0 ? (
        <View style={{ gap: 8 }} testID="nu-revoke-form">
          <RadioGroup<string>
            label={t('nu.form.restrictionToRevoke')}
            options={active.map((x) => ({ value: x.restrictionId, label: t('nu.restrictions.row', { kind: known(t, RESTRICTION_KINDS, 'nu.restrictionKind', x.kind), target: target(x) }) }))}
            value={selected}
            onChange={setSelected}
            testID="nu-revoke-restriction"
          />
          <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID="nu-revoke-reference" />
          <NuRunner revision={String(v.contextVersion)} choices={choices} onChanged={onChanged} testID="nu-revoke-actions" />
        </View>
      ) : null}
    </View>
  );
}

function RecordRestrictionForm({ patient, v, onChanged }: { readonly patient: PatientRef; readonly v: ContextData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<RestrictionKind | null>(null);
  const [ingredient, setIngredient] = useState('');
  const [allergen, setAllergen] = useState('');
  const [policy, setPolicy] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [replaces, setReplaces] = useState('');
  const [reference, setReference] = useState('');
  const opt = (s: string, f: (x: string) => string | null) => (s.trim() === '' ? { ok: true, v: null } : { ok: f(s) !== null, v: f(s) });
  const ing = opt(ingredient, trimmedUuid);
  const all = opt(allergen, trimmedUuid);
  const pol = opt(policy, (x) => (/^[A-Z][A-Z0-9_]{0,23}$/.test(x.trim()) ? x.trim() : null));
  const vf = opt(from, instantOf);
  const vu = opt(until, instantOf);
  const rep = opt(replaces, trimmedUuid);
  const r = referenceOf(reference);
  const choices: Choice[] =
    kind && ing.ok && all.ok && pol.ok && vf.ok && vu.ok && rep.ok && r
      ? [
          {
            action: { kind: 'recordRestriction', ...patient, restrictionKind: kind, ingredientId: ing.v, allergenId: all.v, policyCode: pol.v, validFrom: vf.v, validUntil: vu.v, replacesId: rep.v, sourceReference: r, contextVersion: v.contextVersion },
            labelKey: 'nu.cmd.recordRestriction',
            primary: true,
            confirm: confirmOf('recordRestriction'),
            testID: 'nu-cmd-record-restriction',
          },
        ]
      : [];
  return (
    <View style={{ gap: 8 }} testID="nu-record-restriction-form">
      <SectionHeader title={t('nu.restrictions.record')} description={t('nu.restrictions.recordHint')} />
      <RadioGroup<RestrictionKind> label={t('nu.form.restrictionKind')} layout="chips" options={RESTRICTION_KINDS.map((x) => ({ value: x, label: t(`nu.restrictionKind.${x}` as TranslationKey) }))} value={kind} onChange={setKind} testID="nu-restriction-kind" />
      <TextField label={t('nu.form.ingredientId')} value={ingredient} onChangeText={setIngredient} optional maxLength={36} errorText={uuidError(t, ingredient)} testID="nu-restriction-ingredient" />
      <TextField label={t('nu.form.allergenId')} value={allergen} onChangeText={setAllergen} optional maxLength={36} errorText={uuidError(t, allergen)} testID="nu-restriction-allergen" />
      <TextField label={t('nu.form.policyCode')} value={policy} onChangeText={setPolicy} optional maxLength={24} errorText={pol.ok ? undefined : t('nu.form.codeInvalid')} testID="nu-restriction-policy" />
      <TextField label={t('nu.form.validFrom')} value={from} onChangeText={setFrom} optional maxLength={35} errorText={instantError(t, from)} helperText={t('nu.form.instantHint')} testID="nu-restriction-from" />
      <TextField label={t('nu.form.validUntil')} value={until} onChangeText={setUntil} optional maxLength={35} errorText={instantError(t, until)} helperText={t('nu.form.instantHint')} testID="nu-restriction-until" />
      <TextField label={t('nu.form.replacesId')} value={replaces} onChangeText={setReplaces} optional maxLength={36} errorText={uuidError(t, replaces)} testID="nu-restriction-replaces" />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID="nu-restriction-reference" />
      <Rules keys={['nu.rule.clinicalAuthority', 'nu.rule.contextVersion', 'nu.rule.restrictionTarget']} testID="nu-record-restriction-rules" />
      <NuRunner revision={String(v.contextVersion)} choices={choices} onChanged={onChanged} testID="nu-record-restriction-actions" />
    </View>
  );
}

// ---------------------------------------------------------------- allergy and intolerance evidence

function Sensitivities({ patient, v, onChanged }: { readonly patient: PatientRef; readonly v: ContextData; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const exact = useExactTimeText();
  const section = allergySection(v.sensitivities);
  const canDecide = canOp(p, 'decideSensitivityNutrition');
  return (
    <View style={{ gap: 8 }} testID="nu-sensitivities">
      <SectionHeader title={t('nu.sensitivities.title')} description={t('nu.sensitivities.hint')} />
      {section.state === 'nothingRecorded' ? (
        // Never "no known allergies": no contract field states the absence of allergies.
        <InlineMessage tone="info" message={t('nu.sensitivities.nothingRecorded')} testID="nu-sensitivities-nothing-recorded" />
      ) : (
        <View style={{ gap: 4 }} testID="nu-sensitivities-summary">
          {section.unidentified > 0 ? <InlineMessage tone="warning" message={t('nu.sensitivities.unidentified', { n: String(section.unidentified) })} testID="nu-sensitivities-unidentified" /> : null}
          {section.disputed > 0 ? <InlineMessage tone="warning" message={t('nu.sensitivities.disputed', { n: String(section.disputed) })} testID="nu-sensitivities-disputed" /> : null}
        </View>
      )}
      {v.sensitivities.map((x) => {
        const pv = provenanceOf(x);
        return (
          <View key={x.evidenceId} style={{ gap: 4 }} testID={`nu-sensitivity-${x.sensitivityId}`}>
            <ListRow
              title={t('nu.sensitivities.row', { kind: known(t, SENSITIVITY_KINDS, 'nu.sensitivityKind', x.kind), allergen: x.allergenId ? nuRef(x.allergenId) : t('nu.sensitivities.allergenUnidentified') })}
              subtitle={t('nu.sensitivities.provenance', {
                source: sourceText(t, pv.source),
                evidence: known(t, SENSITIVITY_DECISIONS, 'nu.sensitivityStatus', pv.evidenceStatus),
                current: known(t, SENSITIVITY_DECISIONS, 'nu.sensitivityStatus', pv.currentStatus),
                revision: String(pv.revision),
                prior: pv.priorId ? nuRef(pv.priorId) : t('em.none'),
                at: exact(pv.recordedAt),
              })}
              icon="info"
              testID={`nu-sensitivity-row-${x.evidenceId}`}
            />
            {canDecide ? <DecideSensitivity patient={patient} x={x} contextVersion={v.contextVersion} onChanged={onChanged} /> : null}
          </View>
        );
      })}
    </View>
  );
}

function DecideSensitivity({ patient, x, contextVersion, onChanged }: { readonly patient: PatientRef; readonly x: Sensitivity; readonly contextVersion: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [decision, setDecision] = useState<SensitivityDecision | null>(null);
  const [reference, setReference] = useState('');
  const r = referenceOf(reference);
  const choices: Choice[] =
    decision && r
      ? [{ action: { kind: 'decideSensitivity', ...patient, sensitivityId: x.sensitivityId, decision, sourceReference: r, version: contextVersion }, labelKey: 'nu.cmd.decideSensitivity', primary: true, confirm: confirmOf('decideSensitivity'), testID: `nu-cmd-decide-${x.sensitivityId}` }]
      : [];
  return (
    <View style={{ gap: 8 }} testID={`nu-decide-${x.sensitivityId}`}>
      <RadioGroup<SensitivityDecision>
        label={t('nu.form.sensitivityDecision')}
        layout="chips"
        options={SENSITIVITY_DECISIONS.map((d) => ({ value: d, label: t(`nu.sensitivityStatus.${d}` as TranslationKey) }))}
        value={decision}
        onChange={setDecision}
        testID={`nu-decide-${x.sensitivityId}-decision`}
      />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID={`nu-decide-${x.sensitivityId}-reference`} />
      <NuRunner revision={String(contextVersion)} choices={choices} onChanged={onChanged} testID={`nu-decide-${x.sensitivityId}-actions`} />
    </View>
  );
}

function ReportSensitivityForm({ patient, onChanged }: { readonly patient: PatientRef; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [allergen, setAllergen] = useState('');
  const [kind, setKind] = useState<SensitivityKind | null>(null);
  const [source, setSource] = useState<ActorSource | null>(null);
  const [reference, setReference] = useState('');
  const allergenId = allergen.trim() === '' ? null : trimmedUuid(allergen);
  const allergenOk = allergen.trim() === '' || allergenId !== null;
  const sourceReference = reference.trim() === '' ? null : referenceOf(reference);
  const referenceOk = reference.trim() === '' || sourceReference !== null;
  const choices: Choice[] =
    kind && source && allergenOk && referenceOk
      ? [{ action: { kind: 'reportSensitivity', ...patient, allergenId, sensitivityKind: kind, source, sourceReference }, labelKey: 'nu.cmd.reportSensitivity', primary: true, confirm: null, testID: 'nu-cmd-report-sensitivity' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="nu-report-sensitivity-form">
      <SectionHeader title={t('nu.sensitivities.report')} description={t('nu.sensitivities.reportHint')} />
      <RadioGroup<SensitivityKind> label={t('nu.form.sensitivityKind')} layout="chips" options={SENSITIVITY_KINDS.map((x) => ({ value: x, label: t(`nu.sensitivityKind.${x}` as TranslationKey) }))} value={kind} onChange={setKind} testID="nu-report-kind" />
      <TextField label={t('nu.form.allergenId')} value={allergen} onChangeText={setAllergen} optional maxLength={36} errorText={uuidError(t, allergen)} helperText={t('nu.form.allergenUnknownHint')} testID="nu-report-allergen" />
      <RadioGroup<ActorSource> label={t('nu.form.source')} layout="chips" options={SOURCES.map((x) => ({ value: x, label: t(`nu.source.${x}` as TranslationKey) }))} value={source} onChange={setSource} testID="nu-report-source" />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} optional maxLength={80} errorText={referenceError(t, reference)} testID="nu-report-reference" />
      <Rules keys={['nu.rule.reportNeverWeakens', 'nu.rule.sourceMatches']} testID="nu-report-rules" />
      <NuRunner choices={choices} onChanged={onChanged} testID="nu-report-actions" />
    </View>
  );
}

// ---------------------------------------------------------------- preferences (patient only; nothing clinical)

function PreferenceForm({ patient }: { readonly patient: PatientRef }) {
  const { t } = useI18n();
  const [meal, setMeal] = useState('');
  const [choice, setChoice] = useState<PreferenceChoice | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const mealId = trimmedUuid(meal);
  const choices: Choice[] = mealId && choice ? [{ action: { kind: 'recordPreference', ...patient, mealId, choice }, labelKey: 'nu.cmd.recordPreference', primary: true, confirm: null, testID: 'nu-cmd-preference' }] : [];
  return (
    <View style={{ gap: 8 }} testID="nu-preference-form">
      <SectionHeader title={t('nu.preference.title')} description={t('nu.preference.hint')} />
      <TextField label={t('nu.form.mealId')} value={meal} onChangeText={setMeal} maxLength={36} errorText={uuidError(t, meal)} testID="nu-preference-meal" />
      <RadioGroup<PreferenceChoice> label={t('nu.form.preferenceChoice')} layout="chips" options={PREFERENCE_CHOICES.map((x) => ({ value: x, label: t(`nu.preference.${x}` as TranslationKey) }))} value={choice} onChange={setChoice} testID="nu-preference-choice" />
      {saved ? <InlineMessage tone="success" message={t('nu.preference.saved', { ref: nuRef(saved) })} testID="nu-preference-saved" /> : null}
      <NuRunner choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => setSaved(r.id)} testID="nu-preference-actions" />
    </View>
  );
}
