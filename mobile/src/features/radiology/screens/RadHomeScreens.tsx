/**
 * Radiology home, order list, department catalog and order creation
 * (P16.08-D).
 *
 *  - The order list is the server's cursor pages (in the order returned),
 *    filtered only by the published `departmentId` / `encounterId` query.
 *  - The catalog is read per radiology department; the contract has no
 *    department discovery, so the department identifier is entered
 *    (RADIOLOGY_LIFECYCLE.md § Open questions).
 *  - Creation sends the published body; nothing is pre-selected (patient,
 *    encounter, departments, examination types and the priority are
 *    explicit choices).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { Checkbox, RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { TextField } from '@/design-system/components/TextField';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';

import type { CommandChoice } from '../../care/CommandRunner';
import { Caption, EmPagedList, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { canOpenRadiologyHome, radiologyPerspectives, radiologyScreens } from '../radiology-access';
import { useRadiologyApi, type RadiologyAction } from '../radiology-api';
import { ITEMS_MAX, PRIORITIES, type CatalogEntry, type Order, type Priority } from '../radiology-contracts';
import { orderStatus, radRef } from '../radiology-presentation';
import { RadRunner, RadScreen, trimmedUuid, uuidError, type RadiologyNav } from './RadShared';

type Props = { readonly nav: RadiologyNav };

export function RadHomeScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = radiologyScreens(p);
  const perspectives = radiologyPerspectives(p);
  return (
    <RadScreen nav={nav} allowed={canOpenRadiologyHome(p)} title={t('rad.home.title')} subtitle={t('rad.home.subtitle')} testID="screen-rad-home">
      {perspectives.length > 0 ? <Caption testID="rad-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`rad.perspective.${x}` as TranslationKey)).join(', ') })}</Caption> : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="rad-links">
        {s.create ? <ListRow title={t('rad.create.title')} subtitle={t('rad.create.subtitle')} icon="add" onPress={nav.create} testID="rad-link-create" /> : null}
        {s.catalog ? <ListRow title={t('rad.catalog.title')} subtitle={t('rad.catalog.subtitle')} icon="filter" onPress={nav.catalog} testID="rad-link-catalog" /> : null}
        {s.catalogAdmin ? <ListRow title={t('rad.admin.title')} subtitle={t('rad.admin.subtitle')} icon="sort" onPress={nav.catalogAdmin} testID="rad-link-admin" /> : null}
      </View>
      <Caption testID="rad-home-boundaries">{t('rad.home.boundaries')}</Caption>
      {s.orders ? <OrderList nav={nav} /> : null}
      <Caption>{t('ops.presentationOnly')}</Caption>
    </RadScreen>
  );
}

export function OrderRowView({ o, onPress }: { readonly o: Order; readonly onPress?: () => void }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  return (
    <ListRow
      title={t('rad.order.rowTitle', { ref: radRef(o.orderId), resolved: String(o.resolvedItems), total: String(o.totalItems) })}
      subtitle={t('rad.order.rowSubtitle', { encounter: radRef(o.encounterId), priority: t(`rad.priority.${o.priority}` as TranslationKey), at: exact(o.orderedAt) })}
      status={orderStatus(t, o.status)}
      icon="search"
      onPress={onPress}
      testID={`rad-order-${o.orderId}`}
    />
  );
}

function OrderList({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const [department, setDepartment] = useState('');
  const [encounter, setEncounter] = useState('');
  const filters = { departmentId: trimmedUuid(department), encounterId: trimmedUuid(encounter) };
  const s = radiologyScreens(p);
  return (
    <View style={{ gap: 12 }} testID="rad-orders">
      <SectionHeader title={t('rad.orders.title')} description={t('rad.orders.scope')} />
      <TextField label={t('rad.orders.filterDepartment')} value={department} onChangeText={setDepartment} optional maxLength={36} errorText={uuidError(t, department)} testID="rad-orders-department" />
      <TextField label={t('rad.orders.filterEncounter')} value={encounter} onChangeText={setEncounter} optional maxLength={36} errorText={uuidError(t, encounter)} testID="rad-orders-encounter" />
      <EmPagedList<Order>
        fetchPage={api.ordersPage(filters)}
        getKey={(o) => o.orderId}
        queryKey={`rad-orders|${filters.departmentId ?? ''}|${filters.encounterId ?? ''}`}
        renderItem={(o) => <OrderRowView o={o} onPress={s.order ? () => nav.order(o.orderId) : undefined} />}
        emptyTitle={t('rad.orders.emptyTitle')}
        emptyBody={t('rad.orders.emptyBody')}
        testID="rad-orders-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- catalog

export function CatalogRowView({ c, onPress }: { readonly c: CatalogEntry; readonly onPress?: () => void }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('rad.catalog.rowTitle', { code: c.code, label: c.label })}
      subtitle={t('rad.catalog.rowSubtitle', {
        modality: t(`rad.modality.${c.modality}` as TranslationKey),
        revision: String(c.revision),
        minutes: t('rad.duration.seconds', { seconds: String(c.durationSeconds) }),
        study: t(c.requiresStudy ? 'rad.catalog.studyRequired' : 'rad.catalog.studyNotRequired'),
      })}
      icon="filter"
      onPress={onPress}
      testID={`rad-catalog-${c.typeId}`}
    />
  );
}

export function RadCatalogScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = radiologyScreens(p).catalog;
  return (
    <RadScreen nav={nav} allowed={allowed} title={t('rad.catalog.title')} subtitle={t('rad.catalog.scope')} testID="screen-rad-catalog">
      {allowed ? <CatalogBody nav={nav} /> : null}
    </RadScreen>
  );
}

function CatalogBody({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useRadiologyApi();
  const [department, setDepartment] = useState('');
  const departmentId = trimmedUuid(department);
  const revision = radiologyScreens(p).revision;
  return (
    <View style={{ gap: 12 }}>
      <TextField label={t('rad.form.radiologyDepartmentId')} value={department} onChangeText={setDepartment} maxLength={36} errorText={uuidError(t, department)} testID="rad-catalog-department" />
      <Caption testID="rad-catalog-no-discovery">{t('rad.catalog.noDiscovery')}</Caption>
      {departmentId ? (
        <EmPagedList<CatalogEntry>
          fetchPage={api.catalogPage(departmentId)}
          getKey={(c) => c.typeId}
          queryKey={`rad-catalog|${departmentId}`}
          renderItem={(c) => <CatalogRowView c={c} onPress={revision ? () => nav.revision(c.revisionId) : undefined} />}
          emptyTitle={t('rad.catalog.emptyTitle')}
          emptyBody={t('rad.catalog.emptyBody')}
          testID="rad-catalog-list"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- creation

export function RadCreateOrderScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = radiologyScreens(p).create;
  return (
    <RadScreen nav={nav} allowed={allowed} title={t('rad.create.title')} subtitle={t('rad.create.scope')} testID="screen-rad-create">
      {allowed ? <CreateBody nav={nav} /> : null}
    </RadScreen>
  );
}

function CreateBody({ nav }: Props) {
  const { t } = useI18n();
  const api = useRadiologyApi();
  const [f, setF] = useState({ patientId: '', encounterId: '', sourceDepartmentId: '', departmentId: '' });
  const [types, setTypes] = useState<readonly string[]>([]);
  const [priority, setPriority] = useState<Priority | null>(null);
  const ids = { patientId: trimmedUuid(f.patientId), encounterId: trimmedUuid(f.encounterId), sourceDepartmentId: trimmedUuid(f.sourceDepartmentId), departmentId: trimmedUuid(f.departmentId) };
  const toggle = (typeId: string, on: boolean) => setTypes((cur) => (on ? (cur.includes(typeId) ? cur : [...cur, typeId]) : cur.filter((x) => x !== typeId)));
  const choices: CommandChoice<RadiologyAction>[] = [];
  if (ids.patientId && ids.encounterId && ids.sourceDepartmentId && ids.departmentId && priority && types.length > 0 && types.length <= ITEMS_MAX)
    choices.push({
      action: { kind: 'createOrder', draft: { patientId: ids.patientId, encounterId: ids.encounterId, sourceDepartmentId: ids.sourceDepartmentId, departmentId: ids.departmentId, typeIds: types, priority } },
      labelKey: 'rad.cmd.createOrder',
      primary: true,
      confirm: null,
      testID: 'rad-cmd-create-order',
    });
  const field = (k: keyof typeof f, label: TranslationKey) => (
    <TextField
      label={t(label)}
      value={f[k]}
      onChangeText={(x) => {
        setF({ ...f, [k]: x });
        if (k === 'departmentId') setTypes([]);
      }}
      maxLength={36}
      errorText={uuidError(t, f[k])}
      testID={`rad-create-${k}`}
    />
  );
  return (
    <View style={{ gap: 12 }} testID="rad-create-form">
      {field('patientId', 'rad.form.patientId')}
      {field('encounterId', 'rad.form.encounterId')}
      {field('sourceDepartmentId', 'rad.form.sourceDepartmentId')}
      {field('departmentId', 'rad.form.radiologyDepartmentId')}
      <RadioGroup<Priority>
        label={t('rad.form.priority')}
        layout="chips"
        options={PRIORITIES.map((x) => ({ value: x, label: t(`rad.priority.${x}` as TranslationKey) }))}
        value={priority}
        onChange={setPriority}
        requirement="required"
        testID="rad-create-priority"
      />
      <Caption testID="rad-create-rule-context">{t('rad.rule.orderContext')}</Caption>
      {ids.departmentId ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('rad.create.typesTitle')} description={t('rad.create.typesHint')} />
          <EmPagedList<CatalogEntry>
            fetchPage={api.catalogPage(ids.departmentId)}
            getKey={(c) => c.typeId}
            queryKey={`rad-create-catalog|${ids.departmentId}`}
            renderItem={(c) => (
              <Checkbox
                label={t('rad.catalog.rowTitle', { code: c.code, label: c.label })}
                description={t(`rad.modality.${c.modality}` as TranslationKey)}
                checked={types.includes(c.typeId)}
                onChange={(on) => toggle(c.typeId, on)}
                testID={`rad-create-type-${c.typeId}`}
              />
            )}
            emptyTitle={t('rad.catalog.emptyTitle')}
            emptyBody={t('rad.catalog.emptyBody')}
            testID="rad-create-catalog"
          />
        </View>
      ) : null}
      {types.length > ITEMS_MAX ? <InlineMessage tone="warning" message={t('rad.create.tooMany', { max: String(ITEMS_MAX) })} testID="rad-create-too-many" /> : null}
      {choices.length === 0 ? <Caption testID="rad-create-incomplete">{t('rad.create.incomplete')}</Caption> : null}
      {choices.length > 0 ? <RadRunner runnerKey={JSON.stringify([ids, types, priority])} choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => nav.order(r.id)} testID="rad-create-actions" /> : null}
    </View>
  );
}
