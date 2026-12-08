/**
 * Laboratory home, order list, department catalog and order creation
 * (P16.08-C).
 *
 *  - The order list is the server's cursor pages (newest first as returned),
 *    filtered only by the published `departmentId` / `encounterId` query.
 *  - The catalog is read per laboratory department; the contract has no
 *    department discovery, so the department identifier is entered
 *    (LABORATORY_LIFECYCLE.md § Open questions).
 *  - Creation sends the published body; nothing is pre-selected (patient,
 *    encounter, departments and tests are explicit choices).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { Checkbox } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOpenLaboratoryHome, laboratoryPerspectives, laboratoryScreens } from '../laboratory-access';
import { useLaboratoryApi, type LaboratoryAction } from '../laboratory-api';
import { ITEMS_MAX, type CatalogEntry, type Order } from '../laboratory-contracts';
import { labRef, orderStatus } from '../laboratory-presentation';
import { LabRunner, LabScreen, trimmedUuid, uuidError, type LaboratoryNav } from './LabShared';

type Props = { readonly nav: LaboratoryNav };

export function LabHomeScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = laboratoryScreens(p);
  const perspectives = laboratoryPerspectives(p);
  return (
    <LabScreen nav={nav} allowed={canOpenLaboratoryHome(p)} title={t('lab.home.title')} subtitle={t('lab.home.subtitle')} testID="screen-lab-home">
      {perspectives.length > 0 ? <Caption testID="lab-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`lab.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="lab-links">
        {s.create ? <ListRow title={t('lab.create.title')} subtitle={t('lab.create.subtitle')} icon="add" onPress={nav.create} testID="lab-link-create" /> : null}
        {s.catalog ? <ListRow title={t('lab.catalog.title')} subtitle={t('lab.catalog.subtitle')} icon="filter" onPress={nav.catalog} testID="lab-link-catalog" /> : null}
      </View>
      <Caption testID="lab-home-boundaries">{t('lab.home.boundaries')}</Caption>
      {s.orders ? <OrderList nav={nav} /> : null}
      <Caption>{t('ops.presentationOnly')}</Caption>
    </LabScreen>
  );
}

export function OrderRowView({ o, onPress }: { readonly o: Order; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('lab.order.rowTitle', { ref: labRef(o.orderId), resolved: String(o.resolvedItems), total: String(o.totalItems) })}
      subtitle={t('lab.order.rowSubtitle', { encounter: labRef(o.encounterId), laboratory: labRef(o.departmentId), at: exact(o.orderedAt) })}
      status={orderStatus(t, o.status)}
      icon="filter"
      onPress={onPress}
      testID={`lab-order-${o.orderId}`}
    />
  );
}

function OrderList({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useLaboratoryApi();
  const [department, setDepartment] = useState('');
  const [encounter, setEncounter] = useState('');
  const filters = { departmentId: trimmedUuid(department), encounterId: trimmedUuid(encounter) };
  const s = laboratoryScreens(p);
  return (
    <View style={{ gap: 12 }} testID="lab-orders">
      <SectionHeader title={t('lab.orders.title')} description={t('lab.orders.scope')} />
      <TextField label={t('lab.orders.filterDepartment')} value={department} onChangeText={setDepartment} optional maxLength={36} errorText={uuidError(t, department)} testID="lab-orders-department" />
      <TextField label={t('lab.orders.filterEncounter')} value={encounter} onChangeText={setEncounter} optional maxLength={36} errorText={uuidError(t, encounter)} testID="lab-orders-encounter" />
      <EmPagedList<Order>
        fetchPage={api.ordersPage(filters)}
        getKey={(o) => o.orderId}
        queryKey={`lab-orders|${filters.departmentId ?? ''}|${filters.encounterId ?? ''}`}
        renderItem={(o) => <OrderRowView o={o} onPress={s.order ? () => nav.order(o.orderId) : undefined} />}
        emptyTitle={t('lab.orders.emptyTitle')}
        emptyBody={t('lab.orders.emptyBody')}
        testID="lab-orders-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- catalog

/** Equipment requirement of a test, as returned (category + capability, or none). */
export const equipmentText = (t: (k: TranslationKey, v?: Record<string, string>) => string, c: CatalogEntry): string =>
  c.equipmentCategory === null ? t('lab.catalog.manual') : t('lab.catalog.equipment', { category: c.equipmentCategory, capability: c.equipmentCapability ?? t('em.none') });

export function CatalogRowView({ c }: { readonly c: CatalogEntry }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('lab.catalog.rowTitle', { code: c.code, label: c.label })}
      subtitle={t('lab.catalog.rowSubtitle', { revision: String(c.revision), specimen: c.specimenLabel, equipment: equipmentText(t, c) })}
      icon="filter"
      testID={`lab-catalog-${c.testId}`}
    />
  );
}

export function LabCatalogScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = laboratoryScreens(p).catalog;
  return (
    <LabScreen nav={nav} allowed={allowed} title={t('lab.catalog.title')} subtitle={t('lab.catalog.scope')} testID="screen-lab-catalog">
      {allowed ? <CatalogBody /> : null}
    </LabScreen>
  );
}

function CatalogBody() {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const [department, setDepartment] = useState('');
  const departmentId = trimmedUuid(department);
  return (
    <View style={{ gap: 12 }}>
      <TextField label={t('lab.form.laboratoryDepartmentId')} value={department} onChangeText={setDepartment} maxLength={36} errorText={uuidError(t, department)} testID="lab-catalog-department" />
      <Caption testID="lab-catalog-no-discovery">{t('lab.catalog.noDiscovery')}</Caption>
      {departmentId ? (
        <EmPagedList<CatalogEntry>
          fetchPage={api.catalogPage(departmentId)}
          getKey={(c) => c.testId}
          queryKey={`lab-catalog|${departmentId}`}
          renderItem={(c) => <CatalogRowView c={c} />}
          emptyTitle={t('lab.catalog.emptyTitle')}
          emptyBody={t('lab.catalog.emptyBody')}
          testID="lab-catalog-list"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- creation

export function LabCreateOrderScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = laboratoryScreens(p).create;
  return (
    <LabScreen nav={nav} allowed={allowed} title={t('lab.create.title')} subtitle={t('lab.create.scope')} testID="screen-lab-create">
      {allowed ? <CreateBody nav={nav} /> : null}
    </LabScreen>
  );
}

function CreateBody({ nav }: Props) {
  const { t } = useI18n();
  const api = useLaboratoryApi();
  const [f, setF] = useState({ patientId: '', encounterId: '', sourceDepartmentId: '', departmentId: '' });
  const [tests, setTests] = useState<readonly string[]>([]);
  const ids = { patientId: trimmedUuid(f.patientId), encounterId: trimmedUuid(f.encounterId), sourceDepartmentId: trimmedUuid(f.sourceDepartmentId), departmentId: trimmedUuid(f.departmentId) };
  const toggle = (testId: string, on: boolean) => setTests((cur) => (on ? (cur.includes(testId) ? cur : [...cur, testId]) : cur.filter((x) => x !== testId)));
  const choices: CommandChoice<LaboratoryAction>[] = [];
  if (ids.patientId && ids.encounterId && ids.sourceDepartmentId && ids.departmentId && tests.length > 0 && tests.length <= ITEMS_MAX)
    choices.push({
      action: { kind: 'createOrder', draft: { patientId: ids.patientId, encounterId: ids.encounterId, sourceDepartmentId: ids.sourceDepartmentId, departmentId: ids.departmentId, testIds: tests } },
      labelKey: 'lab.cmd.createOrder',
      primary: true,
      confirm: null,
      testID: 'lab-cmd-create-order',
    });
  const field = (k: keyof typeof f, label: TranslationKey) => (
    <TextField
      label={t(label)}
      value={f[k]}
      onChangeText={(x) => {
        setF({ ...f, [k]: x });
        if (k === 'departmentId') setTests([]);
      }}
      maxLength={36}
      errorText={uuidError(t, f[k])}
      testID={`lab-create-${k}`}
    />
  );
  return (
    <View style={{ gap: 12 }} testID="lab-create-form">
      {field('patientId', 'lab.form.patientId')}
      {field('encounterId', 'lab.form.encounterId')}
      {field('sourceDepartmentId', 'lab.form.sourceDepartmentId')}
      {field('departmentId', 'lab.form.laboratoryDepartmentId')}
      <Caption testID="lab-create-rule-context">{t('lab.rule.orderContext')}</Caption>
      {ids.departmentId ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('lab.create.testsTitle')} description={t('lab.create.testsHint')} />
          <EmPagedList<CatalogEntry>
            fetchPage={api.catalogPage(ids.departmentId)}
            getKey={(c) => c.testId}
            queryKey={`lab-create-catalog|${ids.departmentId}`}
            renderItem={(c) => (
              <Checkbox label={t('lab.catalog.rowTitle', { code: c.code, label: c.label })} description={equipmentText(t, c)} checked={tests.includes(c.testId)} onChange={(on) => toggle(c.testId, on)} testID={`lab-create-test-${c.testId}`} />
            )}
            emptyTitle={t('lab.catalog.emptyTitle')}
            emptyBody={t('lab.catalog.emptyBody')}
            testID="lab-create-catalog"
          />
        </View>
      ) : null}
      {tests.length > ITEMS_MAX ? <InlineMessage tone="warning" message={t('lab.create.tooMany', { max: String(ITEMS_MAX) })} testID="lab-create-too-many" /> : null}
      {choices.length === 0 ? <Caption testID="lab-create-incomplete">{t('lab.create.incomplete')}</Caption> : null}
      {choices.length > 0 ? <LabRunner runnerKey={JSON.stringify([ids, tests])} choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => nav.order(r.id)} testID="lab-create-actions" /> : null}
    </View>
  );
}
