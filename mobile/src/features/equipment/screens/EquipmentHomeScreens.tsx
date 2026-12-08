/**
 * Equipment and Maintenance home, the registry list, registration, the
 * category catalog with versioned checklists, and the maintenance work list
 * (P16.08-B).
 *
 *  - The home offers only the screens whose operations the caller may use;
 *    perspectives are derived from operation codes, never from a role name.
 *  - Lists are cursor-paginated (opaque cursors, explicit "load more"): no
 *    list is ever truncated at a page size.
 *  - The registry shows lifecycle, technical condition and usability as
 *    three separate texts; a restricted, unknown or inactive asset is never
 *    shown as usable.
 *  - Registration sends exactly the published body: a registered asset is
 *    ACTIVE / UNKNOWN and NOT serviceable until a separate authorized release.
 *  - A new checklist revision is immutable and makes earlier releases stop
 *    qualifying (the screen says so before publishing).
 * See docs/p16-08/EQUIPMENT_LIFECYCLE.md.
 */
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { Button } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { canOpenEquipmentHome, equipmentPerspectives, equipmentScreens } from '../equipment-access';
import { useEquipmentApi, type EquipmentAction, type RegisterDraft } from '../equipment-api';
import {
  ASSET_CODE_PATTERN,
  CATEGORY_CODES,
  CATEGORY_NAME_MAX,
  CHECKLIST_CODE_PATTERN,
  CHECKLIST_ITEMS_MAX,
  CHECKLIST_LABEL_MAX,
  DISPLAY_NAME_MAX,
  IDENTITY_TEXT_MAX,
  type AssetRow,
  type Category,
  type CategoryCode,
  type ChecklistItem,
  type MaintenanceRequest,
} from '../equipment-contracts';
import { conditionStatus, eqRef, lifecycleText, taskStatus, usabilityStatus } from '../equipment-presentation';
import { confirmOf, EquipmentRunner, EquipmentScreen, Rules, type EquipmentNav } from './EquipmentShared';

type Props = { readonly nav: EquipmentNav };
type Choice = CommandChoice<EquipmentAction>;
export const uuidError = (t: (k: TranslationKey) => string, v: string) => (v.trim() === '' || isBackendUuid(v.trim()) ? undefined : t('eq.form.uuidInvalid'));
const trimmed = (v: string) => (v.trim() === '' ? null : v.trim());

export function EquipmentHomeScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = equipmentScreens(p);
  const perspectives = equipmentPerspectives(p);
  const reporterOnly = canOp(p, 'reportEquipmentDefect') && !s.asset;
  return (
    <EquipmentScreen nav={nav} allowed={canOpenEquipmentHome(p)} title={t('eq.home.title')} subtitle={t('eq.home.subtitle')} testID="screen-eq-home">
      {perspectives.length > 0 ? <Caption testID="eq-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`eq.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="eq-links">
        {s.assets ? <ListRow title={t('eq.assets.title')} subtitle={t('eq.assets.subtitle')} icon="check" onPress={nav.assets} testID="eq-link-assets" /> : null}
        {s.register ? <ListRow title={t('eq.register.title')} subtitle={t('eq.register.subtitle')} icon="add" onPress={nav.register} testID="eq-link-register" /> : null}
        {s.catalog ? <ListRow title={t('eq.catalog.title')} subtitle={t('eq.catalog.subtitle')} icon="filter" onPress={nav.catalog} testID="eq-link-catalog" /> : null}
        {s.maintenance ? <ListRow title={t('eq.maintenance.title')} subtitle={t('eq.maintenance.subtitle')} icon="history" onPress={nav.maintenance} testID="eq-link-maintenance" /> : null}
      </View>
      {reporterOnly ? <InlineMessage tone="info" message={t('eq.home.reporterOnly')} testID="eq-home-reporter-only" /> : null}
      <Caption testID="eq-home-boundaries">{t('eq.home.boundaries')}</Caption>
      <Caption>{t('ops.presentationOnly')}</Caption>
    </EquipmentScreen>
  );
}

// ---------------------------------------------------------------- registry

export function AssetRowView({ a, onPress }: { readonly a: AssetRow; readonly onPress?: () => void }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('eq.asset.rowTitle', { code: a.assetCode, name: a.displayName })}
      subtitle={t('eq.asset.rowSubtitle', { category: t(`eq.category.${a.category}` as TranslationKey), lifecycle: lifecycleText(t, a.lifecycle), condition: conditionStatus(t, a.technicalCondition).label })}
      meta={a.reserved ? t('eq.asset.reservedMeta') : undefined}
      status={usabilityStatus(t, a)}
      icon="check"
      onPress={onPress}
      testID={`eq-asset-${a.assetId}`}
    />
  );
}

export function EquipmentAssetsScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = equipmentScreens(p).assets;
  return (
    <EquipmentScreen nav={nav} allowed={allowed} title={t('eq.assets.title')} subtitle={t('eq.assets.scope')} testID="screen-eq-assets">
      {allowed ? <AssetList nav={nav} /> : null}
    </EquipmentScreen>
  );
}

function AssetList({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [category, setCategory] = useState<CategoryCode | null>(null);
  const [department, setDepartment] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const departmentId = isBackendUuid(department.trim()) ? department.trim() : null;
  const filters = { category, departmentId, onlyAvailable };
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup<CategoryCode>
        label={t('eq.assets.filterCategory')}
        layout="chips"
        options={CATEGORY_CODES.map((c) => ({ value: c, label: t(`eq.category.${c}` as TranslationKey) }))}
        value={category}
        onChange={(c) => setCategory(c === category ? null : c)}
        testID="eq-assets-category"
      />
      {category ? <Button label={t('eq.assets.clearCategory')} variant="secondary" onPress={() => setCategory(null)} testID="eq-assets-category-clear" /> : null}
      <TextField label={t('eq.assets.filterDepartment')} value={department} onChangeText={setDepartment} optional maxLength={36} errorText={uuidError(t, department)} testID="eq-assets-department" />
      <Checkbox label={t('eq.assets.onlyAvailable')} description={t('eq.assets.onlyAvailableHint')} checked={onlyAvailable} onChange={setOnlyAvailable} testID="eq-assets-only-available" />
      <Caption testID="eq-assets-usability-rule">{t('eq.assets.usabilityRule')}</Caption>
      <EmPagedList<AssetRow>
        fetchPage={api.assetsPage(filters)}
        getKey={(a) => a.assetId}
        queryKey={`eq-assets|${category ?? ''}|${departmentId ?? ''}|${onlyAvailable}`}
        renderItem={(a) => <AssetRowView a={a} onPress={equipmentScreens(p).asset ? () => nav.asset(a.assetId) : undefined} />}
        emptyTitle={t('eq.assets.emptyTitle')}
        emptyBody={t('eq.assets.emptyBody')}
        testID="eq-assets"
      />
    </View>
  );
}

// ---------------------------------------------------------------- registration

export function EquipmentRegisterScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const allowed = equipmentScreens(p).register;
  return (
    <EquipmentScreen nav={nav} allowed={allowed} title={t('eq.register.title')} subtitle={t('eq.register.scope')} testID="screen-eq-register">
      {allowed ? <CategoriesThen testID="eq-register-categories" load={api.categories}>{(categories) => <RegisterForm nav={nav} categories={categories} />}</CategoriesThen> : null}
    </EquipmentScreen>
  );
}

function CategoriesThen({ testID, load, children }: { readonly testID: string; readonly load: () => ReturnType<ReturnType<typeof useEquipmentApi>['categories']>; readonly children: (c: readonly Category[]) => ReactElement }) {
  const { t } = useI18n();
  const view = useApiResource(testID, load);
  return (
    <ResourceStates view={view} testID={testID} notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('eq.catalog.emptyBody')} />}>
      {children}
    </ResourceStates>
  );
}

function RegisterForm({ nav, categories }: { readonly nav: EquipmentNav; readonly categories: readonly Category[] }) {
  const { t } = useI18n();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serial, setSerial] = useState('');
  const [steward, setSteward] = useState('');
  const usable = categories.filter((c) => c.active);
  const codeOk = ASSET_CODE_PATTERN.test(code.trim());
  const textOk = (v: string, max: number) => v.trim() === '' || [...v.trim()].length <= max;
  const complete =
    categoryId !== null && codeOk && name.trim() !== '' && textOk(name, DISPLAY_NAME_MAX) && textOk(manufacturer, IDENTITY_TEXT_MAX) && textOk(model, IDENTITY_TEXT_MAX) && textOk(serial, IDENTITY_TEXT_MAX) && (steward.trim() === '' || isBackendUuid(steward.trim()));
  const draft: RegisterDraft | null = complete
    ? { categoryId: categoryId!, assetCode: code.trim(), displayName: name.trim(), manufacturer: trimmed(manufacturer), model: trimmed(model), serialNumber: trimmed(serial), stewardDepartmentId: trimmed(steward) }
    : null;
  const choices: Choice[] = draft ? [{ action: { kind: 'register', draft }, labelKey: 'eq.cmd.register', primary: true, confirm: null, testID: 'eq-register-submit' }] : [];
  return (
    <View style={{ gap: 12 }} testID="eq-register-form">
      {usable.length > 0 ? (
        <RadioGroup<string>
          label={t('eq.form.category')}
          layout="chips"
          options={usable.map((c) => ({ value: c.categoryId, label: t(`eq.category.${c.code}` as TranslationKey) }))}
          value={categoryId}
          onChange={setCategoryId}
          requirement="required"
          testID="eq-register-category"
        />
      ) : (
        <NotificationBanner tone="warning" title={t('eq.catalog.emptyTitle')} message={t('eq.register.noCategories')} testID="eq-register-no-categories" />
      )}
      <TextField label={t('eq.form.assetCode')} value={code} onChangeText={setCode} required maxLength={96} errorText={code.trim() !== '' && !codeOk ? t('eq.form.assetCodeInvalid') : undefined} testID="eq-register-code" />
      <TextField label={t('eq.form.displayName')} value={name} onChangeText={setName} required maxLength={DISPLAY_NAME_MAX} testID="eq-register-name" />
      <TextField label={t('eq.form.manufacturer')} value={manufacturer} onChangeText={setManufacturer} optional maxLength={IDENTITY_TEXT_MAX} testID="eq-register-manufacturer" />
      <TextField label={t('eq.form.model')} value={model} onChangeText={setModel} optional maxLength={IDENTITY_TEXT_MAX} testID="eq-register-model" />
      <TextField label={t('eq.form.serialNumber')} value={serial} onChangeText={setSerial} optional maxLength={IDENTITY_TEXT_MAX} testID="eq-register-serial" />
      <TextField label={t('eq.form.stewardDepartmentId')} value={steward} onChangeText={setSteward} optional maxLength={36} errorText={uuidError(t, steward)} testID="eq-register-steward" />
      <Rules keys={['eq.rule.registeredNotServiceable', 'eq.rule.uniqueIdentity', 'eq.rule.registerScope']} testID="eq-register-rules" />
      {draft ? null : <Caption testID="eq-register-incomplete">{t('eq.form.incomplete')}</Caption>}
      {choices.length > 0 ? <EquipmentRunner runnerKey={JSON.stringify(draft)} choices={choices} onChanged={nav.assets} onConfirmed={(_, r) => nav.asset(r.id)} testID="eq-register-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- category catalog and checklists

export function EquipmentCatalogScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = equipmentScreens(p).catalog;
  return (
    <EquipmentScreen nav={nav} allowed={allowed} title={t('eq.catalog.title')} subtitle={t('eq.catalog.scope')} testID="screen-eq-catalog">
      {allowed ? <Catalog /> : null}
    </EquipmentScreen>
  );
}

function Catalog() {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const [token, setToken] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const view = useApiResource(`eq-catalog|${token}`, api.categories);
  const refresh = () => setToken((x) => x + 1);
  return (
    <ResourceStates view={view} testID="eq-catalog" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('eq.catalog.emptyBody')} />}>
      {(categories) => (
        <View style={{ gap: 12 }}>
          {categories.length === 0 ? <NotificationBanner tone="info" title={t('eq.catalog.emptyTitle')} message={t('eq.catalog.emptyBody')} testID="eq-catalog-empty" /> : null}
          <View style={{ gap: 8 }} accessibilityRole="list" testID="eq-catalog-list">
            {categories.map((c) => (
              <ListRow
                key={c.categoryId}
                title={t(`eq.category.${c.code}` as TranslationKey)}
                subtitle={t('eq.catalog.rowSubtitle', { label: c.label, revision: c.revisionId ? eqRef(c.revisionId) : t('eq.catalog.noChecklist'), version: c.version })}
                status={c.active ? { label: t('eq.category.active'), tone: 'success' } : { label: t('eq.category.inactive'), tone: 'neutral' }}
                icon="filter"
                onPress={canOp(p, 'getEquipmentChecklist') ? () => setSelected(c.categoryId === selected ? null : c.categoryId) : undefined}
                testID={`eq-category-${c.categoryId}`}
              />
            ))}
          </View>
          {selected && categories.some((c) => c.categoryId === selected) ? <ChecklistCard category={categories.find((c) => c.categoryId === selected)!} token={token} onChanged={refresh} /> : null}
          {canOp(p, 'configureEquipmentCategory') ? <ConfigureCategory categories={categories} onChanged={refresh} /> : null}
        </View>
      )}
    </ResourceStates>
  );
}

function ChecklistCard({ category, token, onChanged }: { readonly category: Category; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const view = useApiResource(`eq-checklist|${category.categoryId}|${token}`, () => api.checklist(category.categoryId));
  return (
    <ResourceStates view={view} testID="eq-checklist" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('eq.checklist.none')} />}>
      {(c) => (
        <View style={{ gap: 12 }}>
          {c.checklist ? (
            <InfoCard title={t('eq.checklist.title', { revision: c.checklist.revision })} icon="check" testID="eq-checklist-card">
              <DetailList items={c.checklist.items.map((x) => ({ label: x.code, value: t(x.mandatory ? 'eq.checklist.mandatoryValue' : 'eq.checklist.optionalValue', { label: x.label }) }))} />
            </InfoCard>
          ) : (
            <InlineMessage tone="info" message={t('eq.checklist.none')} testID="eq-checklist-none" />
          )}
          {canOp(p, 'publishEquipmentChecklist') ? <PublishChecklist category={category} onChanged={onChanged} /> : null}
        </View>
      )}
    </ResourceStates>
  );
}

function PublishChecklist({ category, onChanged }: { readonly category: Category; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [mandatory, setMandatory] = useState(false);
  const codeOk = CHECKLIST_CODE_PATTERN.test(code.trim()) && !items.some((x) => x.code === code.trim());
  const labelOk = label.trim() !== '' && [...label.trim()].length <= CHECKLIST_LABEL_MAX;
  const add = () => {
    setItems([...items, { code: code.trim(), label: label.trim(), mandatory }]);
    setCode('');
    setLabel('');
    setMandatory(false);
  };
  const choices: Choice[] =
    items.length > 0 && category.active
      ? [{ action: { kind: 'publishChecklist', categoryId: category.categoryId, version: category.version, items }, labelKey: 'eq.cmd.publishChecklist', primary: true, confirm: confirmOf('publishChecklist'), testID: 'eq-cmd-publish-checklist' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="eq-publish-checklist">
      <SectionHeader title={t('eq.checklist.publishTitle')} description={t('eq.checklist.publishHint')} />
      {!category.active ? <InlineMessage tone="warning" message={t('eq.checklist.inactiveCategory')} testID="eq-publish-inactive" /> : null}
      {items.map((x) => (
        <Caption key={x.code} testID={`eq-publish-item-${x.code}`}>
          {t(x.mandatory ? 'eq.checklist.draftMandatory' : 'eq.checklist.draftOptional', { code: x.code, label: x.label })}
        </Caption>
      ))}
      <TextField label={t('eq.form.itemCode')} value={code} onChangeText={setCode} maxLength={32} errorText={code.trim() !== '' && !codeOk ? t('eq.form.itemCodeInvalid') : undefined} testID="eq-publish-code" />
      <TextField label={t('eq.form.itemLabel')} value={label} onChangeText={setLabel} maxLength={CHECKLIST_LABEL_MAX} testID="eq-publish-label" />
      <Checkbox label={t('eq.form.itemMandatory')} checked={mandatory} onChange={setMandatory} testID="eq-publish-mandatory" />
      <Button label={t('eq.checklist.addItem')} variant="secondary" disabled={!codeOk || !labelOk || items.length >= CHECKLIST_ITEMS_MAX} onPress={add} testID="eq-publish-add" />
      <Rules keys={['eq.rule.revisionInvalidatesReleases']} testID="eq-publish-rules" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${category.version}|${JSON.stringify(items)}`} choices={choices} onChanged={onChanged} testID="eq-publish-actions" /> : null}
    </View>
  );
}

function ConfigureCategory({ categories, onChanged }: { readonly categories: readonly Category[]; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState<CategoryCode | null>(null);
  const [name, setName] = useState('');
  const [active, setActive] = useState<'true' | 'false' | null>(null);
  const existing = code ? categories.find((c) => c.code === code) ?? null : null;
  const ok = code !== null && name.trim() !== '' && [...name.trim()].length <= CATEGORY_NAME_MAX && active !== null;
  const choices: Choice[] = ok
    ? [{ action: { kind: 'configureCategory', version: existing?.version ?? 0, code: code!, name: name.trim(), active: active === 'true' }, labelKey: 'eq.cmd.configureCategory', primary: true, confirm: null, testID: 'eq-cmd-configure-category' }]
    : [];
  return (
    <View style={{ gap: 8 }} testID="eq-configure-category">
      <SectionHeader title={t('eq.catalog.configureTitle')} description={t('eq.catalog.configureHint')} />
      <RadioGroup<CategoryCode>
        label={t('eq.form.categoryCode')}
        layout="chips"
        options={CATEGORY_CODES.map((c) => ({ value: c, label: t(`eq.category.${c}` as TranslationKey) }))}
        value={code}
        onChange={setCode}
        requirement="required"
        testID="eq-configure-code"
      />
      {code ? <Caption testID="eq-configure-existing">{existing ? t('eq.catalog.updatesExisting', { version: existing.version }) : t('eq.catalog.createsNew')}</Caption> : null}
      <TextField label={t('eq.form.categoryName')} value={name} onChangeText={setName} required maxLength={CATEGORY_NAME_MAX} testID="eq-configure-name" />
      <RadioGroup<'true' | 'false'>
        label={t('eq.form.categoryActive')}
        layout="chips"
        options={[
          { value: 'true', label: t('eq.category.active') },
          { value: 'false', label: t('eq.category.inactive') },
        ]}
        value={active}
        onChange={setActive}
        requirement="required"
        testID="eq-configure-active"
      />
      <Rules keys={['eq.rule.inactiveCategoryNotUsable']} testID="eq-configure-rules" />
      {choices.length > 0 ? <EquipmentRunner runnerKey={`${existing?.version ?? 0}|${code}|${name}|${active}`} choices={choices} onChanged={onChanged} testID="eq-configure-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- maintenance work list

export function MaintenanceRowView({ m, onPress }: { readonly m: MaintenanceRequest; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('eq.request.rowTitle', { ref: eqRef(m.requestId), kind: t(`eq.kind.${m.kind}` as TranslationKey) })}
      subtitle={t('eq.request.rowSubtitle', { asset: eqRef(m.assetId), priority: t(`eq.priority.${m.priority}` as TranslationKey), status: t(`eq.requestStatus.${m.requestStatus}` as TranslationKey), at: exact(m.createdAt) })}
      meta={m.assignedToCaller ? t('eq.request.mine') : undefined}
      status={taskStatus(t, m.taskStatus)}
      icon="history"
      onPress={onPress}
      testID={`eq-request-${m.requestId}`}
    />
  );
}

export function EquipmentMaintenanceListScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useEquipmentApi();
  const allowed = equipmentScreens(p).maintenance;
  const [department, setDepartment] = useState('');
  const departmentId = isBackendUuid(department.trim()) ? department.trim() : null;
  return (
    <EquipmentScreen nav={nav} allowed={allowed} title={t('eq.maintenance.title')} subtitle={t('eq.maintenance.scope')} testID="screen-eq-maintenance">
      {allowed ? (
        <View style={{ gap: 12 }}>
          <TextField label={t('eq.assets.filterDepartment')} value={department} onChangeText={setDepartment} optional maxLength={36} errorText={uuidError(t, department)} testID="eq-maintenance-department" />
          <EmPagedList<MaintenanceRequest>
            fetchPage={api.maintenancePage({ assetId: null, departmentId })}
            getKey={(m) => m.requestId}
            queryKey={`eq-maintenance|${departmentId ?? ''}`}
            renderItem={(m) => <MaintenanceRowView m={m} onPress={equipmentScreens(p).maintenanceRequest ? () => nav.request(m.requestId) : undefined} />}
            emptyTitle={t('eq.maintenance.emptyTitle')}
            emptyBody={t('eq.maintenance.emptyBody')}
            testID="eq-maintenance"
          />
        </View>
      ) : null}
    </EquipmentScreen>
  );
}
