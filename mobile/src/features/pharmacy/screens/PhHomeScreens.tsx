/**
 * Pharmacy home, request list, catalog, revision, catalog management and
 * request creation (P16.08-E).
 *
 *  - The request list is the server's cursor pages (newest first as
 *    returned), filtered only by the published `departmentId` /
 *    `encounterId` query.
 *  - The catalog shows the server's revision of each product exactly as
 *    returned (display name, form and strength labels): no clinical
 *    interpretation, no substitution, no dose.
 *  - Creation sends the published body: products, units and exact quantities
 *    are explicit choices; nothing is pre-selected and nothing is computed
 *    (the base quantity is the server's conversion).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canonicalQuantityInput } from '../../hospital-services/decimal';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { canOpenPharmacyHome, pharmacyPerspectives, pharmacyScreens } from '../pharmacy-access';
import { usePharmacyApi, type ConversionDraft, type PharmacyAction, type RequestLine } from '../pharmacy-api';
import { CODE_PATTERN, CONVERSION_KINDS, CONVERSIONS_MAX, DECIMAL_PLACES_MAX, ITEMS_MAX, LABEL_MAX, PRIORITIES, type CatalogEntry, type ConversionKind, type PharmacyRequest, type Priority, type Revision } from '../pharmacy-contracts';
import { phRef, quantityText, requestStatus } from '../pharmacy-presentation';
import { confirmOf, PhNotFound, PhFrame, PhRunner, PhScreen, priorityText, QuantityField, Rules, trimmedUuid, UnitChoice, unitLabel, useUnits, uuidError, type PharmacyNav } from './PhShared';

type Props = { readonly nav: PharmacyNav };
type Choice = CommandChoice<PharmacyAction>;

export function PhHomeScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  const perspectives = pharmacyPerspectives(p);
  return (
    <PhScreen nav={nav} allowed={canOpenPharmacyHome(p)} title={t('ph.home.title')} subtitle={t('ph.home.subtitle')} testID="screen-ph-home">
      {perspectives.length > 0 ? <Caption testID="ph-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`ph.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="ph-links">
        {s.create ? <ListRow title={t('ph.create.title')} subtitle={t('ph.create.subtitle')} icon="add" onPress={nav.create} testID="ph-link-create" /> : null}
        {s.catalog ? <ListRow title={t('ph.catalog.title')} subtitle={t('ph.catalog.subtitle')} icon="filter" onPress={nav.catalog} testID="ph-link-catalog" /> : null}
        {s.catalogAdmin ? <ListRow title={t('ph.admin.title')} subtitle={t('ph.admin.subtitle')} icon="filter" onPress={nav.catalogAdmin} testID="ph-link-catalog-admin" /> : null}
        {s.stock ? <ListRow title={t('ph.stock.title')} subtitle={t('ph.stock.subtitle')} icon="check" onPress={nav.stock} testID="ph-link-stock" /> : null}
      </View>
      <Caption testID="ph-home-boundaries">{t('ph.home.boundaries')}</Caption>
      <Caption testID="ph-boundary-administration">{t('ph.boundary.administration')}</Caption>
      {s.requests ? <RequestList nav={nav} /> : null}
      <Caption>{t('ops.presentationOnly')}</Caption>
    </PhScreen>
  );
}

export function RequestRowView({ r, onPress }: { readonly r: PharmacyRequest; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('ph.request.rowTitle', { ref: phRef(r.requestId), priority: priorityText(t, r.priority) })}
      subtitle={t('ph.request.rowSubtitle', { encounter: phRef(r.encounterId), pharmacy: phRef(r.departmentId), at: exact(r.orderedAt) })}
      status={requestStatus(t, r.status)}
      icon="filter"
      onPress={onPress}
      testID={`ph-request-${r.requestId}`}
    />
  );
}

function RequestList({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const [department, setDepartment] = useState('');
  const [encounter, setEncounter] = useState('');
  const filters = { departmentId: trimmedUuid(department), encounterId: trimmedUuid(encounter) };
  const s = pharmacyScreens(p);
  return (
    <View style={{ gap: 12 }} testID="ph-requests">
      <SectionHeader title={t('ph.requests.title')} description={t('ph.requests.scope')} />
      <TextField label={t('ph.requests.filterDepartment')} value={department} onChangeText={setDepartment} optional maxLength={36} errorText={uuidError(t, department)} testID="ph-requests-department" />
      <TextField label={t('ph.requests.filterEncounter')} value={encounter} onChangeText={setEncounter} optional maxLength={36} errorText={uuidError(t, encounter)} testID="ph-requests-encounter" />
      <EmPagedList<PharmacyRequest>
        fetchPage={api.requestsPage(filters)}
        getKey={(r) => r.requestId}
        queryKey={`ph-requests|${filters.departmentId ?? ''}|${filters.encounterId ?? ''}`}
        renderItem={(r) => <RequestRowView r={r} onPress={s.request ? () => nav.request(r.requestId) : undefined} />}
        emptyTitle={t('ph.requests.emptyTitle')}
        emptyBody={t('ph.requests.emptyBody')}
        testID="ph-requests-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- catalog

export function CatalogRowView({ c, onPress, testID }: { readonly c: CatalogEntry; readonly onPress?: () => void; readonly testID?: string }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('ph.catalog.rowTitle', { code: c.code, name: c.displayName })}
      subtitle={t('ph.catalog.rowSubtitle', { revision: String(c.revision), form: c.formCode, strength: c.strengthLabel })}
      icon="filter"
      onPress={onPress}
      testID={testID ?? `ph-catalog-${c.productId}`}
    />
  );
}

export function PhCatalogScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  return (
    <PhScreen nav={nav} allowed={s.catalog} title={t('ph.catalog.title')} subtitle={t('ph.catalog.scope')} testID="screen-ph-catalog">
      {s.catalog ? <CatalogBody nav={nav} /> : null}
    </PhScreen>
  );
}

function CatalogBody({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const units = useUnits();
  const s = pharmacyScreens(p);
  return (
    <View style={{ gap: 12 }}>
      <Caption testID="ph-catalog-boundary">{t('ph.catalog.boundary')}</Caption>
      <EmPagedList<CatalogEntry>
        fetchPage={api.catalogPage}
        getKey={(c) => c.productId}
        queryKey="ph-catalog"
        renderItem={(c) => <CatalogRowView c={c} onPress={s.revision ? () => nav.revision(c.revisionId) : undefined} />}
        emptyTitle={t('ph.catalog.emptyTitle')}
        emptyBody={t('ph.catalog.emptyBody')}
        testID="ph-catalog-list"
      />
      <SectionHeader title={t('ph.units.title')} description={t('ph.units.scope')} />
      {units === null ? <Caption testID="ph-units-loading">{t('ph.form.unitsLoading')}</Caption> : null}
      {units !== null ? (
        <DetailList items={units.map((u) => ({ label: u.code, value: t('ph.units.row', { label: u.label, places: String(u.decimalPlaces) }) }))} />
      ) : null}
    </View>
  );
}

export function PhRevisionScreen({ nav, revisionId }: Props & { readonly revisionId: string | undefined }) {
  const { t } = useI18n();
  return (
    <PhFrame nav={nav} ids={[revisionId]} screen="revision" title={t('ph.revision.title')} subtitle={t('ph.revision.scope')} testID="screen-ph-revision">
      {([rid]) => <RevisionBody revisionId={rid} />}
    </PhFrame>
  );
}

type RevisionView = { readonly revision: Revision; readonly conversions: readonly { conversionId: string; inputUnitId: string; kind: string; factor: string }[] };

function RevisionBody({ revisionId }: { readonly revisionId: string }) {
  const { t, locale } = useI18n();
  const api = usePharmacyApi();
  const units = useUnits();
  const [token, setToken] = useState(0);
  const view = useApiResource<RevisionView>(`ph-revision|${revisionId}|${token}`, async () => {
    const r = await api.revision(revisionId);
    if (!r.ok) return r;
    const c = await api.conversions(revisionId);
    return c.ok ? { ...c, data: { revision: r.data, conversions: c.data } } : c;
  });
  return (
    <ResourceStates view={view} testID="ph-revision" notFound={<PhNotFound testID="ph-revision-not-found" />}>
      {(v) => (
        <View style={{ gap: 16 }}>
          <InfoCard
            title={t('ph.revision.cardTitle', { name: v.revision.displayName, revision: String(v.revision.revision) })}
            status={v.revision.active ? { label: t('ph.revision.active'), tone: 'success' } : { label: t('ph.revision.inactive'), tone: 'neutral' }}
            icon="filter"
            testID="ph-revision-card"
          >
            <DetailList
              items={[
                { label: t('ph.revision.form'), value: v.revision.formCode },
                { label: t('ph.revision.strength'), value: v.revision.strengthLabel },
                { label: t('ph.revision.baseUnit'), value: unitLabel(units, v.revision.baseUnitId) },
                { label: t('ph.revision.product'), value: phRef(v.revision.productId) },
                { label: t('ph.revision.productVersion'), value: String(v.revision.productVersion) },
              ]}
            />
          </InfoCard>
          <SectionHeader title={t('ph.revision.conversions')} description={t('ph.revision.conversionsHint')} />
          {v.conversions.length === 0 ? <Caption testID="ph-revision-no-conversions">{t('ph.revision.noConversions')}</Caption> : null}
          <DetailList
            items={v.conversions.map((c) => ({
              label: t('ph.conversion.row', { unit: unitLabel(units, c.inputUnitId), kind: CONVERSION_KINDS.includes(c.kind as ConversionKind) ? t(`ph.conversionKind.${c.kind}` as TranslationKey) : t('ph.status.unrecognised', { value: c.kind }) }),
              value: t('ph.conversion.factor', { factor: quantityText(t, locale, c.factor), base: unitLabel(units, v.revision.baseUnitId) }),
            }))}
          />
          <PublishForm productId={v.revision.productId} version={v.revision.productVersion} revisionId={v.revision.revisionId} onChanged={() => setToken((x) => x + 1)} testID="ph-revision-publish" />
        </View>
      )}
    </ResourceStates>
  );
}

// ---------------------------------------------------------------- catalog management

export function PhCatalogAdminScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  return (
    <PhScreen nav={nav} allowed={s.catalogAdmin} title={t('ph.admin.title')} subtitle={t('ph.admin.scope')} testID="screen-ph-catalog-admin">
      {s.catalogAdmin ? <AdminBody nav={nav} /> : null}
    </PhScreen>
  );
}

function AdminBody({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [product, setProduct] = useState('');
  const [version, setVersion] = useState('');
  const productId = trimmedUuid(product);
  const productVersion = /^(0|[1-9][0-9]{0,8})$/.test(version.trim()) ? Number.parseInt(version.trim(), 10) : null;
  return (
    <View style={{ gap: 20 }}>
      <Caption testID="ph-admin-boundary">{t('ph.catalog.boundary')}</Caption>
      {canOp(p, 'configureUnitPharmacy') ? <UnitForm /> : null}
      {canOp(p, 'configureProductPharmacy') ? <ProductForm /> : null}
      {canOp(p, 'publishProductPharmacy') ? (
        <View style={{ gap: 8 }} testID="ph-admin-publish">
          <SectionHeader title={t('ph.admin.publishTitle')} description={t('ph.admin.publishHint')} />
          <TextField label={t('ph.form.productId')} value={product} onChangeText={setProduct} maxLength={36} errorText={uuidError(t, product)} testID="ph-admin-publish-product" />
          <TextField label={t('ph.form.productVersion')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={9} testID="ph-admin-publish-version" />
          {productId && productVersion !== null ? <PublishForm productId={productId} version={productVersion} revisionId={null} onChanged={() => undefined} onPublished={nav.revision} testID="ph-admin-publish-form" /> : null}
        </View>
      ) : null}
    </View>
  );
}

function UnitForm() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [places, setPlaces] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const ok = CODE_PATTERN.test(code.trim()) && label.trim() !== '' && [...label.trim()].length <= LABEL_MAX && places !== null;
  const choices: Choice[] = ok ? [{ action: { kind: 'configureUnit', code: code.trim(), label: label.trim(), decimalPlaces: Number.parseInt(places!, 10) }, labelKey: 'ph.cmd.configureUnit', primary: true, confirm: null, testID: 'ph-cmd-unit' }] : [];
  return (
    <View style={{ gap: 8 }} testID="ph-admin-unit">
      <SectionHeader title={t('ph.admin.unitTitle')} description={t('ph.admin.unitHint')} />
      <TextField label={t('ph.form.code')} value={code} onChangeText={setCode} maxLength={24} errorText={code.trim() !== '' && !CODE_PATTERN.test(code.trim()) ? t('ph.form.codeInvalid') : undefined} testID="ph-unit-code" />
      <TextField label={t('ph.form.label')} value={label} onChangeText={setLabel} maxLength={LABEL_MAX} testID="ph-unit-label" />
      <RadioGroup<string>
        label={t('ph.form.decimalPlaces')}
        layout="chips"
        options={Array.from({ length: DECIMAL_PLACES_MAX + 1 }, (_, n) => ({ value: String(n), label: String(n) }))}
        value={places}
        onChange={setPlaces}
        testID="ph-unit-places"
      />
      {created ? <InlineMessage tone="success" message={t('ph.admin.unitCreated', { ref: phRef(created) })} testID="ph-unit-created" /> : null}
      <PhRunner choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => setCreated(r.id)} testID="ph-unit-actions" />
    </View>
  );
}

function ProductForm() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  const [active, setActive] = useState(true);
  const [version, setVersion] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const v = /^(0|[1-9][0-9]{0,8})$/.test(version.trim()) ? Number.parseInt(version.trim(), 10) : null;
  const choices: Choice[] =
    CODE_PATTERN.test(code.trim()) && unit && v !== null
      ? [{ action: { kind: 'configureProduct', code: code.trim(), baseUnitId: unit, active, version: v, revisionId: null }, labelKey: 'ph.cmd.configureProduct', primary: true, confirm: confirmOf('configureProduct'), testID: 'ph-cmd-product' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="ph-admin-product">
      <SectionHeader title={t('ph.admin.productTitle')} description={t('ph.admin.productHint')} />
      <TextField label={t('ph.form.code')} value={code} onChangeText={setCode} maxLength={24} errorText={code.trim() !== '' && !CODE_PATTERN.test(code.trim()) ? t('ph.form.codeInvalid') : undefined} testID="ph-product-code" />
      <UnitChoice value={unit} onChange={setUnit} testID="ph-product-unit" />
      <Checkbox label={t('ph.form.active')} checked={active} onChange={setActive} testID="ph-product-active" />
      <TextField label={t('ph.form.productVersion')} value={version} onChangeText={setVersion} keyboardType="number-pad" maxLength={9} helperText={t('ph.admin.productVersionHint')} testID="ph-product-version" />
      <Rules keys={['ph.rule.productVersion', 'ph.rule.baseUnitFixed']} testID="ph-product-rules" />
      {done ? <InlineMessage tone="success" message={t('ph.admin.productSaved', { ref: phRef(done) })} testID="ph-product-saved" /> : null}
      <PhRunner choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => setDone(r.id)} testID="ph-product-actions" />
    </View>
  );
}

type ConversionEntry = { readonly unitId: string | null; readonly kind: ConversionKind | null; readonly factor: string };

/** Publishing a new immutable revision (the product version as last read; conversions are exact factors). */
function PublishForm({
  productId,
  version,
  revisionId,
  onChanged,
  onPublished,
  testID,
}: {
  readonly productId: string;
  readonly version: number;
  readonly revisionId: string | null;
  readonly onChanged: () => void;
  readonly onPublished?: (revisionId: string) => void;
  readonly testID: string;
}) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [f, setF] = useState({ displayName: '', formCode: '', strengthLabel: '', sourceCode: '', specializationId: '' });
  const [conversions, setConversions] = useState<readonly ConversionEntry[]>([]);
  if (!canOp(p, 'publishProductPharmacy')) return null;
  const label = (x: string) => x.trim() !== '' && [...x.trim()].length <= LABEL_MAX;
  const drafts: ConversionDraft[] = [];
  let conversionsOk = true;
  for (const c of conversions) {
    const factor = canonicalQuantityInput(c.factor);
    if (c.unitId && c.kind && factor !== null) drafts.push({ unitId: c.unitId, kind: c.kind, factor });
    else conversionsOk = false;
  }
  const specializationId = trimmedUuid(f.specializationId);
  const ready = label(f.displayName) && label(f.formCode) && label(f.strengthLabel) && label(f.sourceCode) && specializationId !== null && conversionsOk;
  const choices: Choice[] = ready
    ? [
        {
          action: {
            kind: 'publishProduct',
            productId,
            version,
            revisionId,
            draft: {
              displayName: f.displayName.trim(),
              formCode: f.formCode.trim(),
              strengthLabel: f.strengthLabel.trim(),
              ingredientReference: null,
              sourceCode: f.sourceCode.trim(),
              sourceReference: null,
              specializationId: specializationId!,
              conversions: drafts,
            },
          },
          labelKey: 'ph.cmd.publishProduct',
          primary: true,
          confirm: confirmOf('publishProduct'),
          testID: `${testID}-cmd`,
        },
      ]
    : [];
  const field = (k: keyof typeof f, key: TranslationKey, max = LABEL_MAX) => <TextField label={t(key)} value={f[k]} onChangeText={(x) => setF({ ...f, [k]: x })} maxLength={max} testID={`${testID}-${k}`} />;
  const update = (n: number, patch: Partial<ConversionEntry>) => setConversions((cur) => cur.map((c, k) => (k === n ? { ...c, ...patch } : c)));
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <SectionHeader title={t('ph.admin.revisionTitle')} description={t('ph.admin.revisionHint', { version: String(version) })} />
      {field('displayName', 'ph.form.displayName')}
      {field('formCode', 'ph.form.formCode')}
      {field('strengthLabel', 'ph.form.strengthLabel')}
      {field('sourceCode', 'ph.form.sourceCode')}
      <TextField label={t('ph.form.specializationId')} value={f.specializationId} onChangeText={(x) => setF({ ...f, specializationId: x })} maxLength={36} errorText={uuidError(t, f.specializationId)} testID={`${testID}-specializationId`} />
      <Caption testID={`${testID}-source-record`}>{t('ph.admin.sourceRecord')}</Caption>
      {conversions.map((c, n) => (
        <View key={n} style={{ gap: 6 }} testID={`${testID}-conversion-${n}`}>
          <UnitChoice value={c.unitId} onChange={(x) => update(n, { unitId: x })} testID={`${testID}-conversion-${n}-unit`} />
          <RadioGroup<ConversionKind>
            label={t('ph.form.conversionKind')}
            layout="chips"
            options={CONVERSION_KINDS.map((k) => ({ value: k, label: t(`ph.conversionKind.${k}` as TranslationKey) }))}
            value={c.kind}
            onChange={(x) => update(n, { kind: x })}
            testID={`${testID}-conversion-${n}-kind`}
          />
          <QuantityField label={t('ph.form.factor')} value={c.factor} onChange={(x) => update(n, { factor: x })} testID={`${testID}-conversion-${n}-factor`} />
          <Button label={t('ph.form.removeConversion')} variant="secondary" onPress={() => setConversions((cur) => cur.filter((_, k) => k !== n))} testID={`${testID}-conversion-${n}-remove`} />
        </View>
      ))}
      {conversions.length < CONVERSIONS_MAX ? (
        <Button label={t('ph.form.addConversion')} variant="secondary" onPress={() => setConversions((cur) => [...cur, { unitId: null, kind: null, factor: '' }])} testID={`${testID}-add-conversion`} />
      ) : null}
      <Rules keys={['ph.rule.revisionImmutable', 'ph.rule.exactFactor']} testID={`${testID}-rules`} />
      <PhRunner
        choices={choices}
        onChanged={onChanged}
        onConfirmed={(_a, r) => (onPublished ? onPublished(r.id) : onChanged())}
        testID={`${testID}-actions`}
      />
    </View>
  );
}

// ---------------------------------------------------------------- creation

export function PhCreateRequestScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = pharmacyScreens(p).create;
  return (
    <PhScreen nav={nav} allowed={allowed} title={t('ph.create.title')} subtitle={t('ph.create.scope')} testID="screen-ph-create">
      {allowed ? <CreateBody nav={nav} /> : null}
    </PhScreen>
  );
}

type Line = RequestLine & { readonly label: string };

function CreateBody({ nav }: Props) {
  const { t, locale } = useI18n();
  const api = usePharmacyApi();
  const units = useUnits();
  const [f, setF] = useState({ patientId: '', encounterId: '', sourceDepartmentId: '', departmentId: '' });
  const [priority, setPriority] = useState<Priority | null>(null);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [product, setProduct] = useState<CatalogEntry | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const ids = { patientId: trimmedUuid(f.patientId), encounterId: trimmedUuid(f.encounterId), sourceDepartmentId: trimmedUuid(f.sourceDepartmentId), departmentId: trimmedUuid(f.departmentId) };
  // Closures below never read a property of a value that may be null: the React Compiler of the release
  // build turns such reads into memo dependencies evaluated on EVERY render (P16.08 browser check: a
  // `product!.revisionId` in the loader crashed this screen before any product was chosen).
  const revisionId = product === null ? null : product.revisionId;
  const conversions = useApiResource(revisionId ? `ph-create-conversions|${revisionId}` : null, () => api.conversions(revisionId!));
  const unitIds = product && conversions.status === 'ready' ? [product.baseUnitId, ...conversions.data.map((c) => c.inputUnitId)] : null;
  const canonical = canonicalQuantityInput(quantity);
  const pendingLine: Line | null =
    product !== null && unit !== null && unitIds !== null && unitIds.includes(unit) && canonical !== null && lines.length < ITEMS_MAX
      ? { productId: product.productId, unitId: unit, quantity: canonical, label: product.displayName }
      : null;
  const lineReady = pendingLine !== null;
  const addLine = () => {
    if (pendingLine === null) return;
    setLines((cur) => [...cur, pendingLine]);
    setProduct(null);
    setUnit(null);
    setQuantity('');
  };
  const choices: Choice[] = [];
  if (ids.patientId && ids.encounterId && ids.sourceDepartmentId && ids.departmentId && priority && lines.length > 0 && lines.length <= ITEMS_MAX)
    choices.push({
      action: {
        kind: 'createRequest',
        draft: {
          patientId: ids.patientId,
          encounterId: ids.encounterId,
          sourceDepartmentId: ids.sourceDepartmentId,
          departmentId: ids.departmentId,
          priority,
          items: lines.map((l) => ({ productId: l.productId, unitId: l.unitId, quantity: l.quantity })),
        },
      },
      labelKey: 'ph.cmd.createRequest',
      primary: true,
      confirm: null,
      testID: 'ph-cmd-create-request',
    });
  const field = (k: keyof typeof f, label: TranslationKey) => <TextField label={t(label)} value={f[k]} onChangeText={(x) => setF({ ...f, [k]: x })} maxLength={36} errorText={uuidError(t, f[k])} testID={`ph-create-${k}`} />;
  return (
    <View style={{ gap: 12 }} testID="ph-create-form">
      {field('patientId', 'ph.form.patientId')}
      {field('encounterId', 'ph.form.encounterId')}
      {field('sourceDepartmentId', 'ph.form.sourceDepartmentId')}
      {field('departmentId', 'ph.form.pharmacyDepartmentId')}
      <RadioGroup<Priority> label={t('ph.form.priority')} layout="chips" options={PRIORITIES.map((x) => ({ value: x, label: t(`ph.priority.${x}` as TranslationKey) }))} value={priority} onChange={setPriority} testID="ph-create-priority" />
      <Rules keys={['ph.rule.requestContext', 'ph.rule.noClinicalContent']} testID="ph-create-rules" />
      <SectionHeader title={t('ph.create.linesTitle')} description={t('ph.create.linesHint', { max: String(ITEMS_MAX) })} />
      {lines.map((l, n) => (
        <View key={`${l.productId}-${n}`} style={{ gap: 4 }} testID={`ph-create-line-${n}`}>
          <InfoCard title={t('ph.create.lineTitle', { n: String(n + 1), name: l.label })} icon="check">
            <DetailList items={[{ label: t('ph.form.quantity'), value: t('ph.quantity.withUnit', { quantity: quantityText(t, locale, l.quantity), unit: unitLabel(units, l.unitId) }) }]} />
          </InfoCard>
          <Button label={t('ph.create.removeLine')} variant="secondary" onPress={() => setLines((cur) => cur.filter((_, k) => k !== n))} testID={`ph-create-line-${n}-remove`} />
        </View>
      ))}
      {lines.length < ITEMS_MAX ? (
        <View style={{ gap: 8 }} testID="ph-create-line-editor">
          {product ? (
            <InlineMessage tone="info" message={t('ph.create.chosenProduct', { name: product.displayName, code: product.code })} testID="ph-create-chosen" />
          ) : (
            <EmPagedList<CatalogEntry>
              fetchPage={api.catalogPage}
              getKey={(c) => c.productId}
              queryKey="ph-create-catalog"
              renderItem={(c) => <CatalogRowView c={c} onPress={() => setProduct(c)} testID={`ph-create-product-${c.productId}`} />}
              emptyTitle={t('ph.catalog.emptyTitle')}
              emptyBody={t('ph.catalog.emptyBody')}
              testID="ph-create-catalog"
            />
          )}
          {product && unitIds ? <UnitChoice value={unit} onChange={setUnit} restrictTo={unitIds} testID="ph-create-unit" /> : null}
          {product ? <QuantityField label={t('ph.form.quantity')} value={quantity} onChange={setQuantity} testID="ph-create-quantity" /> : null}
          {product ? <Caption testID="ph-create-base-hint">{t('ph.create.baseQuantityHint')}</Caption> : null}
          {product ? <Button label={t('ph.create.changeProduct')} variant="secondary" onPress={() => setProduct(null)} testID="ph-create-change-product" /> : null}
          <Button label={t('ph.create.addLine')} variant="secondary" disabled={!lineReady} onPress={addLine} testID="ph-create-add-line" />
        </View>
      ) : (
        <InlineMessage tone="warning" message={t('ph.create.tooMany', { max: String(ITEMS_MAX) })} testID="ph-create-too-many" />
      )}
      {choices.length === 0 ? <Caption testID="ph-create-incomplete">{t('ph.create.incomplete')}</Caption> : null}
      <PhRunner choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => nav.request(r.id)} testID="ph-create-actions" />
    </View>
  );
}
