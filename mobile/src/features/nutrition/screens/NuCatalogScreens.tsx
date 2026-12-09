/**
 * Nutrition catalog, meal revision, menu (service periods and offers with
 * server-held capacity) and catalog management (P16.08-F).
 *
 *  - The day catalog and a meal revision are shown exactly as returned:
 *    exact ingredient revisions and allergen declarations, composition and
 *    declaration completeness. An allergen that is not declared is "not
 *    declared", never "absent"; nothing is interpreted clinically.
 *  - Capacity, committed portions and their consistency are the server's
 *    integers and statement; the client never subtracts or adds.
 *  - Catalog commands carry the row version as last known (0 for a new row,
 *    MOCK assumptions 9, 10); a duplicate or stale row is the server's 409.
 *  - Nothing suggests, substitutes or recommends a diet or a meal.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { nutritionScreens } from '../nutrition-access';
import { useNutritionApi, type DeclarationDraft, type NutritionAction } from '../nutrition-api';
import { CODE_PATTERN, DECLARATIONS, LABEL_MAX, type CatalogEntry, type Declaration, type MealRevision } from '../nutrition-contracts';
import {
  countError,
  countOf,
  dateError,
  dateOf,
  instantError,
  instantOf,
  NuFrame,
  NuNotFound,
  NuRunner,
  NuScreen,
  nuRef,
  referenceError,
  referenceOf,
  Rules,
  trimmedUuid,
  uuidError,
  type NutritionNav,
} from './NuShared';

type Props = { readonly nav: NutritionNav };
type Choice = CommandChoice<NutritionAction>;
type T = (k: TranslationKey, v?: Record<string, string>) => string;

const codeOf = (v: string): string | null => (CODE_PATTERN.test(v.trim()) ? v.trim() : null);
const codeError = (t: T, v: string) => (v.trim() === '' || codeOf(v) !== null ? undefined : t('nu.form.codeInvalid'));
const labelOf = (v: string): string | null => (v.trim().length >= 1 && v.trim().length <= LABEL_MAX ? v.trim() : null);
const versionOf = (v: string): number | null => countOf(v, 0);
const declarationText = (t: T, d: string): string => ((DECLARATIONS as readonly string[]).includes(d) ? t(`nu.declaration.${d}` as TranslationKey) : t('nu.status.unrecognised', { value: d }));

// ---------------------------------------------------------------- day catalog

export function NuCatalogScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  return (
    <NuScreen nav={nav} allowed={s.catalog} title={t('nu.catalog.title')} subtitle={t('nu.catalog.scope')} testID="screen-nu-catalog">
      {s.catalog ? <CatalogBody nav={nav} /> : null}
    </NuScreen>
  );
}

export function CatalogRowView({ c, onPress }: { readonly c: CatalogEntry; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('nu.catalog.rowTitle', { meal: c.displayName, code: c.mealCode, period: c.periodCode })}
      subtitle={t('nu.catalog.rowSubtitle', { available: String(c.availablePortions), capacity: String(c.declaredCapacity), opens: exact(c.opensAt), closes: exact(c.closesAt) })}
      icon="filter"
      onPress={onPress}
      testID={`nu-catalog-${c.offerId}`}
    />
  );
}

function CatalogBody({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useNutritionApi();
  const [department, setDepartment] = useState('');
  const [date, setDate] = useState('');
  const departmentId = trimmedUuid(department);
  const serviceDate = dateOf(date);
  const view = useApiResource<readonly CatalogEntry[]>(departmentId && serviceDate ? `nu-catalog|${departmentId}|${serviceDate}` : null, () => api.catalog(departmentId!, serviceDate!));
  const s = nutritionScreens(p);
  return (
    <View style={{ gap: 12 }}>
      <Caption testID="nu-catalog-boundary">{t('nu.catalog.boundary')}</Caption>
      <TextField label={t('nu.form.departmentId')} value={department} onChangeText={setDepartment} maxLength={36} errorText={uuidError(t, department)} testID="nu-catalog-department" />
      <TextField label={t('nu.form.serviceDate')} value={date} onChangeText={setDate} maxLength={10} errorText={dateError(t, date)} helperText={t('nu.form.serviceDateHint')} testID="nu-catalog-date" />
      {departmentId && serviceDate ? (
        <ResourceStates view={view} testID="nu-catalog" notFound={<NuNotFound testID="nu-catalog-not-found" />}>
          {(list) =>
            list.length === 0 ? (
              <Caption testID="nu-catalog-empty">{t('nu.catalog.emptyBody')}</Caption>
            ) : (
              <View style={{ gap: 8 }} accessibilityRole="list" testID="nu-catalog-list">
                {list.map((c) => (
                  <CatalogRowView key={c.offerId} c={c} onPress={s.meal ? () => nav.meal(c.mealRevisionId) : undefined} />
                ))}
              </View>
            )
          }
        </ResourceStates>
      ) : (
        <Caption testID="nu-catalog-choose">{t('nu.catalog.choose')}</Caption>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- meal revision

export function NuMealScreen({ nav, mealRevisionId }: Props & { readonly mealRevisionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <NuFrame nav={nav} ids={[mealRevisionId]} screen="meal" title={t('nu.meal.title')} subtitle={t('nu.meal.scope')} testID="screen-nu-meal">
      {([id]) => <MealBody mealRevisionId={id} />}
    </NuFrame>
  );
}

function MealBody({ mealRevisionId }: { readonly mealRevisionId: string }) {
  const api = useNutritionApi();
  const view = useApiResource<MealRevision>(`nu-meal|${mealRevisionId}`, () => api.meal(mealRevisionId));
  return (
    <ResourceStates view={view} testID="nu-meal" notFound={<NuNotFound testID="nu-meal-not-found" />}>
      {(m) => <MealCard m={m} />}
    </ResourceStates>
  );
}

export function MealCard({ m }: { readonly m: MealRevision }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 12 }} testID="nu-meal-card">
      <InfoCard
        title={t('nu.meal.cardTitle', { meal: m.displayName, revision: String(m.revision) })}
        status={m.compositionComplete && m.declarationsComplete ? { label: t('nu.meal.complete'), tone: 'success' } : { label: t('nu.meal.incomplete'), tone: 'warning' }}
        icon="filter"
        testID="nu-meal-header"
      >
        <DetailList
          items={[
            { label: t('nu.meal.category'), value: m.categoryCode },
            { label: t('nu.meal.texture'), value: m.textureCode },
            { label: t('nu.meal.composition'), value: m.compositionComplete ? t('nu.meal.yes') : t('nu.meal.no') },
            { label: t('nu.meal.declarations'), value: m.declarationsComplete ? t('nu.meal.yes') : t('nu.meal.no') },
            { label: t('nu.meal.meal'), value: nuRef(m.mealId) },
          ]}
        />
      </InfoCard>
      <SectionHeader title={t('nu.meal.allergens')} description={t('nu.meal.allergensHint')} />
      {m.allergens.length === 0 ? <Caption testID="nu-meal-allergens-none">{t('nu.meal.allergensNone')}</Caption> : null}
      {m.allergens.map((a) => (
        <ListRow key={a.allergenId} title={nuRef(a.allergenId)} subtitle={declarationText(t, a.declaration)} icon="info" testID={`nu-meal-allergen-${a.allergenId}`} />
      ))}
      <SectionHeader title={t('nu.meal.ingredients')} />
      {m.ingredients.map((i) => (
        <ListRow
          key={i.id}
          title={i.label}
          subtitle={t('nu.meal.ingredientRow', { ref: nuRef(i.id), complete: i.declarationsComplete ? t('nu.meal.yes') : t('nu.meal.no'), declared: i.allergens.map((a) => `${nuRef(a.allergenId)}: ${declarationText(t, a.declaration)}`).join(', ') || t('nu.meal.allergensNone') })}
          icon="filter"
          testID={`nu-meal-ingredient-${i.id}`}
        />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- menu: periods, offers, capacity

export function NuMenuScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  return (
    <NuScreen nav={nav} allowed={s.menu} title={t('nu.menu.title')} subtitle={t('nu.menu.scope')} testID="screen-nu-menu">
      {s.menu ? <MenuBody /> : null}
    </NuScreen>
  );
}

function MenuBody() {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  return (
    <View style={{ gap: 20 }}>
      <Caption testID="nu-menu-capacity-boundary">{t('nu.menu.capacityBoundary')}</Caption>
      <ServiceLookup />
      <CapacityLookup />
      {canOp(p, 'configurePeriodNutrition') ? <PeriodForm /> : null}
      {canOp(p, 'configureOfferNutrition') ? <OfferForm /> : null}
    </View>
  );
}

function ServiceLookup() {
  const { t } = useI18n();
  const api = useNutritionApi();
  const exact = useExactTimeText();
  const [text, setText] = useState('');
  const id = trimmedUuid(text);
  const view = useApiResource(id ? `nu-service|${id}` : null, () => api.service(id!));
  return (
    <View style={{ gap: 8 }} testID="nu-service">
      <SectionHeader title={t('nu.menu.service')} description={t('nu.menu.serviceHint')} />
      <TextField label={t('nu.form.serviceId')} value={text} onChangeText={setText} maxLength={36} errorText={uuidError(t, text)} testID="nu-service-id" />
      {id ? (
        <ResourceStates view={view} testID="nu-service-view" notFound={<NuNotFound testID="nu-service-not-found" />}>
          {(s) => (
            <InfoCard title={t('nu.menu.serviceCard', { period: s.periodCode, date: s.serviceDate })} icon="pending" testID="nu-service-card">
              <DetailList
                items={[
                  { label: t('nu.menu.starts'), value: exact(s.startsAt) },
                  { label: t('nu.menu.ends'), value: exact(s.endsAt) },
                  { label: t('nu.menu.timeZone'), value: s.timeZone },
                  { label: t('em.version'), value: String(s.version) },
                ]}
              />
            </InfoCard>
          )}
        </ResourceStates>
      ) : null}
    </View>
  );
}

function CapacityLookup() {
  const { t } = useI18n();
  const api = useNutritionApi();
  const [text, setText] = useState('');
  const id = trimmedUuid(text);
  const view = useApiResource(id ? `nu-capacity|${id}` : null, () => api.capacity(id!));
  return (
    <View style={{ gap: 8 }} testID="nu-capacity">
      <SectionHeader title={t('nu.menu.capacity')} description={t('nu.menu.capacityHint')} />
      <TextField label={t('nu.form.offerId')} value={text} onChangeText={setText} maxLength={36} errorText={uuidError(t, text)} testID="nu-capacity-id" />
      {id ? (
        <ResourceStates view={view} testID="nu-capacity-view" notFound={<NuNotFound testID="nu-capacity-not-found" />}>
          {(c) => (
            <InfoCard
              title={t('nu.menu.capacityCard', { ref: nuRef(c.offerId) })}
              status={c.consistent ? { label: t('nu.menu.consistent'), tone: 'success' } : { label: t('nu.menu.inconsistent'), tone: 'error' }}
              icon="info"
              testID="nu-capacity-card"
            >
              <DetailList
                items={[
                  { label: t('nu.menu.declared'), value: String(c.capacity) },
                  { label: t('nu.menu.committed'), value: String(c.committed) },
                  { label: t('nu.menu.historical'), value: c.historicalCommitments },
                  { label: t('em.version'), value: String(c.version) },
                ]}
              />
            </InfoCard>
          )}
        </ResourceStates>
      ) : null}
    </View>
  );
}

function PeriodForm() {
  const { t } = useI18n();
  const [department, setDepartment] = useState('');
  const [date, setDate] = useState('');
  const [code, setCode] = useState('');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [active, setActive] = useState(false);
  const [version, setVersion] = useState('');
  const departmentId = trimmedUuid(department);
  const serviceDate = dateOf(date);
  const periodCode = codeOf(code);
  const startsAt = instantOf(starts);
  const endsAt = instantOf(ends);
  const v = versionOf(version);
  const choices: Choice[] = [];
  if (departmentId && serviceDate && periodCode && startsAt && endsAt && v !== null)
    choices.push({ action: { kind: 'configurePeriod', departmentId, serviceDate, periodCode, startsAt, endsAt, active, version: v }, labelKey: 'nu.cmd.configurePeriod', primary: true, confirm: null, testID: 'nu-cmd-period' });
  return (
    <View style={{ gap: 8 }} testID="nu-period-form">
      <SectionHeader title={t('nu.menu.periodForm')} description={t('nu.menu.periodFormHint')} />
      <TextField label={t('nu.form.departmentId')} value={department} onChangeText={setDepartment} maxLength={36} errorText={uuidError(t, department)} testID="nu-period-department" />
      <TextField label={t('nu.form.serviceDate')} value={date} onChangeText={setDate} maxLength={10} errorText={dateError(t, date)} helperText={t('nu.form.serviceDateHint')} testID="nu-period-date" />
      <TextField label={t('nu.form.periodCode')} value={code} onChangeText={setCode} maxLength={24} errorText={codeError(t, code)} testID="nu-period-code" />
      <TextField label={t('nu.form.startsAt')} value={starts} onChangeText={setStarts} maxLength={35} errorText={instantError(t, starts)} helperText={t('nu.form.instantHint')} testID="nu-period-starts" />
      <TextField label={t('nu.form.endsAt')} value={ends} onChangeText={setEnds} maxLength={35} errorText={instantError(t, ends)} helperText={t('nu.form.instantHint')} testID="nu-period-ends" />
      <Checkbox label={t('nu.form.active')} checked={active} onChange={setActive} testID="nu-period-active" />
      <TextField label={t('nu.form.version')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={10} errorText={countError(t, version, 0)} helperText={t('nu.form.versionHint')} testID="nu-period-version" />
      <NuRunner choices={choices} onChanged={() => undefined} testID="nu-period-actions" />
    </View>
  );
}

function OfferForm() {
  const { t } = useI18n();
  const [service, setService] = useState('');
  const [meal, setMeal] = useState('');
  const [capacity, setCapacity] = useState('');
  const [active, setActive] = useState(false);
  const [version, setVersion] = useState('');
  const serviceId = trimmedUuid(service);
  const mealRevisionId = trimmedUuid(meal);
  const c = countOf(capacity, 0);
  const v = versionOf(version);
  const choices: Choice[] = [];
  if (serviceId && mealRevisionId && c !== null && v !== null)
    choices.push({ action: { kind: 'configureOffer', serviceId, mealRevisionId, capacity: c, active, version: v }, labelKey: 'nu.cmd.configureOffer', primary: true, confirm: null, testID: 'nu-cmd-offer' });
  return (
    <View style={{ gap: 8 }} testID="nu-offer-form">
      <SectionHeader title={t('nu.menu.offerForm')} description={t('nu.menu.offerFormHint')} />
      <TextField label={t('nu.form.serviceId')} value={service} onChangeText={setService} maxLength={36} errorText={uuidError(t, service)} testID="nu-offer-service" />
      <TextField label={t('nu.form.mealRevisionId')} value={meal} onChangeText={setMeal} maxLength={36} errorText={uuidError(t, meal)} testID="nu-offer-meal" />
      <TextField label={t('nu.form.capacity')} value={capacity} onChangeText={setCapacity} keyboardType="number-pad" maxLength={10} errorText={countError(t, capacity, 0)} testID="nu-offer-capacity" />
      <Checkbox label={t('nu.form.active')} checked={active} onChange={setActive} testID="nu-offer-active" />
      <TextField label={t('nu.form.version')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={10} errorText={countError(t, version, 0)} helperText={t('nu.form.versionHint')} testID="nu-offer-version" />
      <Rules keys={['nu.rule.capacityServer']} testID="nu-offer-rules" />
      <NuRunner choices={choices} onChanged={() => undefined} testID="nu-offer-actions" />
    </View>
  );
}

// ---------------------------------------------------------------- catalog management

export function NuCatalogAdminScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = nutritionScreens(p);
  return (
    <NuScreen nav={nav} allowed={s.catalogAdmin} title={t('nu.admin.title')} subtitle={t('nu.admin.scope')} testID="screen-nu-catalog-admin">
      {s.catalogAdmin ? <AdminBody /> : null}
    </NuScreen>
  );
}

function AdminBody() {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  return (
    <View style={{ gap: 24 }}>
      <Caption testID="nu-admin-boundary">{t('nu.admin.boundary')}</Caption>
      {canOp(p, 'configurePolicyNutrition') ? <PolicyForm /> : null}
      {canOp(p, 'configureAllergenNutrition') ? <CodeLabelForm kind="configureAllergen" testID="nu-allergen" /> : null}
      {canOp(p, 'configureDietNutrition') ? <CodeLabelForm kind="configureDiet" testID="nu-diet" /> : null}
      {canOp(p, 'configureIngredientNutrition') ? <IngredientForm /> : null}
      {canOp(p, 'publishIngredientNutrition') ? <PublishIngredientForm /> : null}
      {canOp(p, 'configureMealNutrition') ? <MealForm /> : null}
      {canOp(p, 'publishMealNutrition') ? <PublishMealForm /> : null}
    </View>
  );
}

function PolicyForm() {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const id = trimmedUuid(text);
  const choices: Choice[] = id ? [{ action: { kind: 'configurePolicy', specializationId: id }, labelKey: 'nu.cmd.configurePolicy', primary: true, confirm: null, testID: 'nu-cmd-policy' }] : [];
  return (
    <View style={{ gap: 8 }} testID="nu-policy-form">
      <SectionHeader title={t('nu.admin.policy')} description={t('nu.admin.policyHint')} />
      <TextField label={t('nu.form.specializationId')} value={text} onChangeText={setText} maxLength={36} errorText={uuidError(t, text)} testID="nu-policy-specialization" />
      <NuRunner choices={choices} onChanged={() => undefined} testID="nu-policy-actions" />
    </View>
  );
}

/** Allergen and diet definitions: a code, a label and the source reference. */
function CodeLabelForm({ kind, testID }: { readonly kind: 'configureAllergen' | 'configureDiet'; readonly testID: string }) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [reference, setReference] = useState('');
  const c = codeOf(code);
  const l = labelOf(label);
  const r = referenceOf(reference);
  const choices: Choice[] = c && l && r ? [{ action: { kind, code: c, label: l, sourceReference: r }, labelKey: `nu.cmd.${kind}` as TranslationKey, primary: true, confirm: null, testID: `${testID}-cmd` }] : [];
  return (
    <View style={{ gap: 8 }} testID={`${testID}-form`}>
      <SectionHeader title={t(`nu.admin.${kind}` as TranslationKey)} />
      <TextField label={t('nu.form.code')} value={code} onChangeText={setCode} maxLength={24} errorText={codeError(t, code)} testID={`${testID}-code`} />
      <TextField label={t('nu.form.label')} value={label} onChangeText={setLabel} maxLength={LABEL_MAX} testID={`${testID}-label`} />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID={`${testID}-reference`} />
      <NuRunner choices={choices} onChanged={() => undefined} testID={`${testID}-actions`} />
    </View>
  );
}

function IngredientForm() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const c = codeOf(code);
  const choices: Choice[] = c ? [{ action: { kind: 'configureIngredient', code: c }, labelKey: 'nu.cmd.configureIngredient', primary: true, confirm: null, testID: 'nu-ingredient-cmd' }] : [];
  return (
    <View style={{ gap: 8 }} testID="nu-ingredient-form">
      <SectionHeader title={t('nu.admin.configureIngredient')} />
      <TextField label={t('nu.form.code')} value={code} onChangeText={setCode} maxLength={24} errorText={codeError(t, code)} testID="nu-ingredient-code" />
      <NuRunner choices={choices} onChanged={() => undefined} testID="nu-ingredient-actions" />
    </View>
  );
}

/** A list of declarations, each an explicit choice (allergen, declaration, source); nothing is pre-filled. */
function DeclarationsEditor({ value, onChange, testID }: { readonly value: readonly DeclarationDraft[]; readonly onChange: (v: DeclarationDraft[]) => void; readonly testID: string }) {
  const { t } = useI18n();
  const [allergen, setAllergen] = useState('');
  const [declaration, setDeclaration] = useState<Declaration | null>(null);
  const [reference, setReference] = useState('');
  const allergenId = trimmedUuid(allergen);
  const r = referenceOf(reference);
  const add = allergenId && declaration && r && !value.some((d) => d.allergenId === allergenId);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <SectionHeader title={t('nu.form.declarations')} description={t('nu.form.declarationsHint')} />
      {value.map((d, i) => (
        <ListRow
          key={d.allergenId}
          title={nuRef(d.allergenId)}
          subtitle={t('nu.form.declarationRow', { declaration: declarationText(t, d.declaration), reference: d.sourceReference })}
          icon="info"
          onPress={() => onChange(value.filter((_, j) => j !== i))}
          testID={`${testID}-row-${i}`}
        />
      ))}
      <TextField label={t('nu.form.allergenId')} value={allergen} onChangeText={setAllergen} maxLength={36} errorText={uuidError(t, allergen)} testID={`${testID}-allergen`} />
      <RadioGroup<Declaration> label={t('nu.form.declaration')} layout="chips" options={DECLARATIONS.map((x) => ({ value: x, label: t(`nu.declaration.${x}` as TranslationKey) }))} value={declaration} onChange={setDeclaration} testID={`${testID}-declaration`} />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID={`${testID}-reference`} />
      <Button
        label={t('nu.form.addDeclaration')}
        variant="secondary"
        disabled={!add}
        onPress={() => {
          if (!add) return;
          onChange([...value, { allergenId: allergenId!, declaration: declaration!, sourceReference: r! }]);
          setAllergen('');
          setDeclaration(null);
          setReference('');
        }}
        testID={`${testID}-add`}
      />
      <Caption testID={`${testID}-remove-hint`}>{t('nu.form.declarationRemoveHint')}</Caption>
    </View>
  );
}

function PublishIngredientForm() {
  const { t } = useI18n();
  const [ingredient, setIngredient] = useState('');
  const [label, setLabel] = useState('');
  const [complete, setComplete] = useState(false);
  const [reference, setReference] = useState('');
  const [declarations, setDeclarations] = useState<DeclarationDraft[]>([]);
  const [version, setVersion] = useState('');
  const ingredientId = trimmedUuid(ingredient);
  const l = labelOf(label);
  const r = referenceOf(reference);
  const v = versionOf(version);
  const choices: Choice[] =
    ingredientId && l && r && v !== null
      ? [{ action: { kind: 'publishIngredient', ingredientId, label: l, declarationsComplete: complete, sourceReference: r, declarations, version: v }, labelKey: 'nu.cmd.publishIngredient', primary: true, confirm: null, testID: 'nu-publish-ingredient-cmd' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="nu-publish-ingredient-form">
      <SectionHeader title={t('nu.admin.publishIngredient')} description={t('nu.admin.revisionHint')} />
      <TextField label={t('nu.form.ingredientId')} value={ingredient} onChangeText={setIngredient} maxLength={36} errorText={uuidError(t, ingredient)} testID="nu-publish-ingredient-id" />
      <TextField label={t('nu.form.label')} value={label} onChangeText={setLabel} maxLength={LABEL_MAX} testID="nu-publish-ingredient-label" />
      <Checkbox label={t('nu.form.declarationsComplete')} description={t('nu.form.declarationsCompleteHint')} checked={complete} onChange={setComplete} testID="nu-publish-ingredient-complete" />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID="nu-publish-ingredient-reference" />
      <DeclarationsEditor value={declarations} onChange={setDeclarations} testID="nu-publish-ingredient-declarations" />
      <TextField label={t('nu.form.version')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={10} errorText={countError(t, version, 0)} helperText={t('nu.form.versionHint')} testID="nu-publish-ingredient-version" />
      <NuRunner choices={choices} onChanged={() => undefined} testID="nu-publish-ingredient-actions" />
    </View>
  );
}

function MealForm() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [active, setActive] = useState(false);
  const [version, setVersion] = useState('');
  const c = codeOf(code);
  const v = versionOf(version);
  const choices: Choice[] = c && v !== null ? [{ action: { kind: 'configureMeal', code: c, active, version: v }, labelKey: 'nu.cmd.configureMeal', primary: true, confirm: null, testID: 'nu-meal-cmd' }] : [];
  return (
    <View style={{ gap: 8 }} testID="nu-meal-form">
      <SectionHeader title={t('nu.admin.configureMeal')} />
      <TextField label={t('nu.form.code')} value={code} onChangeText={setCode} maxLength={24} errorText={codeError(t, code)} testID="nu-meal-code" />
      <Checkbox label={t('nu.form.active')} checked={active} onChange={setActive} testID="nu-meal-active" />
      <TextField label={t('nu.form.version')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={10} errorText={countError(t, version, 0)} helperText={t('nu.form.versionHint')} testID="nu-meal-version" />
      <NuRunner choices={choices} onChanged={() => undefined} testID="nu-meal-actions" />
    </View>
  );
}

/** A list of identifiers added one at a time (exact revisions or diets); nothing is pre-filled. */
function IdList({ label, value, onChange, testID }: { readonly label: string; readonly value: readonly string[]; readonly onChange: (v: string[]) => void; readonly testID: string }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const id = trimmedUuid(text);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {value.map((x, i) => (
        <ListRow key={x} title={nuRef(x)} subtitle={x} icon="filter" onPress={() => onChange(value.filter((_, j) => j !== i))} testID={`${testID}-row-${i}`} />
      ))}
      <TextField label={label} value={text} onChangeText={setText} maxLength={36} errorText={uuidError(t, text)} testID={`${testID}-input`} />
      <Button
        label={t('nu.form.addId')}
        variant="secondary"
        disabled={!id || value.includes(id)}
        onPress={() => {
          if (!id || value.includes(id)) return;
          onChange([...value, id]);
          setText('');
        }}
        testID={`${testID}-add`}
      />
    </View>
  );
}

function PublishMealForm() {
  const { t } = useI18n();
  const [meal, setMeal] = useState('');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('');
  const [texture, setTexture] = useState('');
  const [composition, setComposition] = useState(false);
  const [complete, setComplete] = useState(false);
  const [reference, setReference] = useState('');
  const [ingredients, setIngredients] = useState<string[]>([]);
  const [diets, setDiets] = useState<string[]>([]);
  const [declarations, setDeclarations] = useState<DeclarationDraft[]>([]);
  const [version, setVersion] = useState('');
  const mealId = trimmedUuid(meal);
  const l = labelOf(label);
  const cat = codeOf(category);
  const tex = codeOf(texture);
  const r = referenceOf(reference);
  const v = versionOf(version);
  const choices: Choice[] =
    mealId && l && cat && tex && r && v !== null
      ? [
          {
            action: {
              kind: 'publishMeal',
              mealId,
              label: l,
              categoryCode: cat,
              textureCode: tex,
              compositionComplete: composition,
              declarationsComplete: complete,
              sourceReference: r,
              ingredientRevisionIds: ingredients,
              dietIds: diets,
              declarations,
              version: v,
            },
            labelKey: 'nu.cmd.publishMeal',
            primary: true,
            confirm: null,
            testID: 'nu-publish-meal-cmd',
          },
        ]
      : [];
  return (
    <View style={{ gap: 8 }} testID="nu-publish-meal-form">
      <SectionHeader title={t('nu.admin.publishMeal')} description={t('nu.admin.revisionHint')} />
      <TextField label={t('nu.form.mealId')} value={meal} onChangeText={setMeal} maxLength={36} errorText={uuidError(t, meal)} testID="nu-publish-meal-id" />
      <TextField label={t('nu.form.label')} value={label} onChangeText={setLabel} maxLength={LABEL_MAX} testID="nu-publish-meal-label" />
      <TextField label={t('nu.form.categoryCode')} value={category} onChangeText={setCategory} maxLength={24} errorText={codeError(t, category)} testID="nu-publish-meal-category" />
      <TextField label={t('nu.form.textureCode')} value={texture} onChangeText={setTexture} maxLength={24} errorText={codeError(t, texture)} testID="nu-publish-meal-texture" />
      <Checkbox label={t('nu.form.compositionComplete')} checked={composition} onChange={setComposition} testID="nu-publish-meal-composition" />
      <Checkbox label={t('nu.form.declarationsComplete')} description={t('nu.form.declarationsCompleteHint')} checked={complete} onChange={setComplete} testID="nu-publish-meal-complete" />
      <TextField label={t('nu.form.sourceReference')} value={reference} onChangeText={setReference} maxLength={80} errorText={referenceError(t, reference)} testID="nu-publish-meal-reference" />
      <SectionHeader title={t('nu.form.ingredientRevisions')} />
      <IdList label={t('nu.form.ingredientRevisionId')} value={ingredients} onChange={setIngredients} testID="nu-publish-meal-ingredients" />
      <SectionHeader title={t('nu.form.diets')} />
      <IdList label={t('nu.form.dietId')} value={diets} onChange={setDiets} testID="nu-publish-meal-diets" />
      <DeclarationsEditor value={declarations} onChange={setDeclarations} testID="nu-publish-meal-declarations" />
      <TextField label={t('nu.form.version')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={10} errorText={countError(t, version, 0)} helperText={t('nu.form.versionHint')} testID="nu-publish-meal-version" />
      <Rules keys={['nu.rule.noPreselection']} testID="nu-publish-meal-rules" />
      <NuRunner
        choices={choices}
        onChanged={() => undefined}
        testID="nu-publish-meal-actions"
      />
    </View>
  );
}
