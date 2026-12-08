/**
 * Pharmacy stock (P16.08-E): the locations of a pharmacy department, lot
 * registration, one location (availability, immutable ledger,
 * reconciliation, counts, receipts) and one lot at one location (transfer,
 * disposal, count and its independent approval, restriction and its
 * independent clearance).
 *
 *  - Availability rows are the server's, in the server's order. Only an
 *    ELIGIBLE row shows an available quantity; every other classification
 *    (recalled, quarantined, expired, …) is shown as NOT usable.
 *  - The ledger is read-only: no entry is ever edited; a correction is a
 *    published operation that creates NEW movements (count approval,
 *    transfer, disposal, return).
 *  - Every quantity is exact decimal text; nothing is summed or subtracted.
 *  - The lot screen locates its row with a BOUNDED scan of the location's
 *    availability pages; a scan stopped at its limit is shown as such, never
 *    as "not found".
 *  - The contract has no department discovery: the pharmacy department is
 *    entered.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Button } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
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
import { pharmacyScreens } from '../pharmacy-access';
import { usePharmacyApi, type PharmacyAction } from '../pharmacy-api';
import {
  CODE_PATTERN,
  COUNT_REASONS,
  isLocalDate,
  LABEL_MAX,
  LOCATION_KINDS,
  LOT_CODE_PATTERN,
  RESTRICTION_REASONS,
  type Count,
  type CountReason,
  type LedgerEntry,
  type Location,
  type LocationKind,
  type Reconciliation,
  type Restriction,
  type RestrictionReason,
  type StockRow,
} from '../pharmacy-contracts';
import {
  approveOffered,
  availableText,
  classification,
  clearOffered,
  countDisposition,
  eligibleText,
  expiryText,
  isUsable,
  lotCommands,
  movementKind,
  phRef,
  quantityText,
  quantityWithUnit,
} from '../pharmacy-presentation';
import { confirmOf, PhNotFound, PhFrame, PhRunner, PhScreen, QuantityField, referenceError, referenceOf, Rules, trimmedUuid, UnitChoice, unitLabel, useUnits, uuidError, type PharmacyNav } from './PhShared';

type Props = { readonly nav: PharmacyNav };
type Choice = CommandChoice<PharmacyAction>;

// ---------------------------------------------------------------- stock home (locations of a department)

export function PhStockScreen({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = pharmacyScreens(p);
  return (
    <PhScreen nav={nav} allowed={s.stock} title={t('ph.stock.title')} subtitle={t('ph.stock.scope')} testID="screen-ph-stock">
      {s.stock ? <StockBody nav={nav} /> : null}
    </PhScreen>
  );
}

function StockBody({ nav }: Props) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const [department, setDepartment] = useState('');
  const [token, setToken] = useState(0);
  const departmentId = trimmedUuid(department);
  return (
    <View style={{ gap: 16 }}>
      <TextField label={t('ph.form.pharmacyDepartmentId')} value={department} onChangeText={setDepartment} maxLength={36} errorText={uuidError(t, department)} testID="ph-stock-department" />
      <Caption testID="ph-stock-no-discovery">{t('ph.stock.noDiscovery')}</Caption>
      {departmentId ? <LocationList nav={nav} departmentId={departmentId} token={token} onChanged={() => setToken((x) => x + 1)} /> : null}
      {departmentId && canOp(p, 'configureLocationPharmacy') ? <LocationForm key={`new|${departmentId}`} departmentId={departmentId} location={null} onChanged={() => setToken((x) => x + 1)} testID="ph-location-new" /> : null}
      {departmentId && canOp(p, 'registerBatchPharmacy') ? <RegisterBatchForm departmentId={departmentId} /> : null}
    </View>
  );
}

function LocationList({ nav, departmentId, token, onChanged }: { readonly nav: PharmacyNav; readonly departmentId: string; readonly token: number; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const [editing, setEditing] = useState<string | null>(null);
  const view = useApiResource<readonly Location[]>(`ph-locations|${departmentId}|${token}`, () => api.locations(departmentId));
  const s = pharmacyScreens(p);
  return (
    <ResourceStates view={view} testID="ph-locations" notFound={<PhNotFound testID="ph-locations-not-found" />}>
      {(list) => (
        <View style={{ gap: 8 }} testID="ph-locations-list">
          <SectionHeader title={t('ph.locations.title')} description={t('ph.locations.scope')} />
          {list.length === 0 ? <Caption testID="ph-locations-empty">{t('ph.locations.empty')}</Caption> : null}
          {list.map((l) => (
            <View key={l.locationId} style={{ gap: 6 }}>
              <ListRow
                title={t('ph.locations.rowTitle', { code: l.code, label: l.label })}
                subtitle={t('ph.locations.rowSubtitle', { kind: locationKindText(t, l.kind), version: String(l.version) })}
                status={l.active ? { label: t('ph.locations.active'), tone: 'success' } : { label: t('ph.locations.inactive'), tone: 'neutral' }}
                icon="check"
                onPress={s.location ? () => nav.location(l.locationId) : undefined}
                testID={`ph-location-${l.locationId}`}
              />
              {canOp(p, 'configureLocationPharmacy') ? (
                editing === l.locationId ? (
                  <LocationForm key={`${l.locationId}|${l.version}`} departmentId={departmentId} location={l} onChanged={onChanged} testID={`ph-location-edit-${l.locationId}`} />
                ) : (
                  <Button label={t('ph.locations.edit')} variant="secondary" onPress={() => setEditing(l.locationId)} testID={`ph-location-edit-open-${l.locationId}`} />
                )
              ) : null}
            </View>
          ))}
        </View>
      )}
    </ResourceStates>
  );
}

export const locationKindText = (t: (k: TranslationKey, v?: Record<string, string>) => string, kind: string): string =>
  (LOCATION_KINDS as readonly string[]).includes(kind) ? t(`ph.locationKind.${kind}` as TranslationKey) : t('ph.status.unrecognised', { value: kind });

/** Create (`location` null, version 0) or update a location with its version as last read. */
function LocationForm({ departmentId, location, onChanged, testID }: { readonly departmentId: string; readonly location: Location | null; readonly onChanged: () => void; readonly testID: string }) {
  const { t } = useI18n();
  const [code, setCode] = useState(location?.code ?? '');
  const [label, setLabel] = useState(location?.label ?? '');
  const [kind, setKind] = useState<LocationKind | null>(location && (LOCATION_KINDS as readonly string[]).includes(location.kind) ? (location.kind as LocationKind) : null);
  const [active, setActive] = useState(location?.active ?? true);
  const [room, setRoom] = useState('');
  const roomId = trimmedUuid(room);
  const ok = CODE_PATTERN.test(code.trim()) && label.trim() !== '' && [...label.trim()].length <= LABEL_MAX && kind !== null && (room.trim() === '' || roomId !== null);
  const choices: Choice[] = ok
    ? [
        {
          action: { kind: 'configureLocation', departmentId, locationId: location?.locationId ?? null, roomId, code: code.trim(), label: label.trim(), locationKind: kind!, active, version: location?.version ?? 0 },
          labelKey: location ? 'ph.cmd.updateLocation' : 'ph.cmd.createLocation',
          primary: true,
          confirm: confirmOf('configureLocation'),
          testID: `${testID}-cmd`,
        },
      ]
    : [];
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <SectionHeader title={location ? t('ph.locations.updateTitle', { code: location.code }) : t('ph.locations.createTitle')} description={t('ph.locations.formHint')} />
      {location ? null : <TextField label={t('ph.form.code')} value={code} onChangeText={setCode} maxLength={24} errorText={code.trim() !== '' && !CODE_PATTERN.test(code.trim()) ? t('ph.form.codeInvalid') : undefined} testID={`${testID}-code`} />}
      <TextField label={t('ph.form.label')} value={label} onChangeText={setLabel} maxLength={LABEL_MAX} testID={`${testID}-label`} />
      <RadioGroup<LocationKind> label={t('ph.form.locationKind')} layout="chips" options={LOCATION_KINDS.map((x) => ({ value: x, label: t(`ph.locationKind.${x}` as TranslationKey) }))} value={kind} onChange={setKind} testID={`${testID}-kind`} />
      <Checkbox label={t('ph.form.active')} checked={active} onChange={setActive} testID={`${testID}-active`} />
      <TextField label={t('ph.form.roomId')} value={room} onChangeText={setRoom} optional maxLength={36} errorText={uuidError(t, room)} testID={`${testID}-room`} />
      <Rules keys={['ph.rule.locationKindWithStock']} testID={`${testID}-rules`} />
      {choices.length > 0 ? <PhRunner runnerKey={`${location?.version ?? 0}|${code}|${label}|${kind ?? ''}|${active}|${room}`} choices={choices} onChanged={onChanged} testID={`${testID}-actions`} /> : null}
    </View>
  );
}

function RegisterBatchForm({ departmentId }: { readonly departmentId: string }) {
  const { t } = useI18n();
  const [revision, setRevision] = useState('');
  const [lot, setLot] = useState('');
  const [expiry, setExpiry] = useState('');
  const [provenance, setProvenance] = useState('');
  const [created, setCreated] = useState<string | null>(null);
  const revisionId = trimmedUuid(revision);
  const expiryOk = expiry.trim() === '' || isLocalDate(expiry.trim());
  const provenanceOk = provenance.trim() === '' || referenceOf(provenance) !== null;
  const choices: Choice[] =
    revisionId && LOT_CODE_PATTERN.test(lot.trim()) && expiryOk && provenanceOk
      ? [
          {
            action: { kind: 'registerBatch', departmentId, revisionId, lotCode: lot.trim(), expiresOn: expiry.trim() === '' ? null : expiry.trim(), provenanceReference: provenance.trim() === '' ? null : referenceOf(provenance) },
            labelKey: 'ph.cmd.registerBatch',
            primary: true,
            confirm: null,
            testID: 'ph-cmd-register-batch',
          },
        ]
      : [];
  return (
    <View style={{ gap: 8 }} testID="ph-register-batch">
      <SectionHeader title={t('ph.batch.registerTitle')} description={t('ph.batch.registerHint')} />
      <TextField label={t('ph.form.revisionId')} value={revision} onChangeText={setRevision} maxLength={36} errorText={uuidError(t, revision)} testID="ph-batch-revision" />
      <TextField label={t('ph.form.lotCode')} value={lot} onChangeText={setLot} maxLength={48} errorText={lot.trim() !== '' && !LOT_CODE_PATTERN.test(lot.trim()) ? t('ph.form.lotCodeInvalid') : undefined} testID="ph-batch-lot" />
      <TextField label={t('ph.form.expiresOn')} value={expiry} onChangeText={setExpiry} optional maxLength={10} helperText={t('ph.form.expiresOnHint')} errorText={expiryOk ? undefined : t('ph.form.dateInvalid')} testID="ph-batch-expiry" />
      <TextField label={t('ph.form.provenanceReference')} value={provenance} onChangeText={setProvenance} optional maxLength={80} errorText={referenceError(t, provenance)} testID="ph-batch-provenance" />
      <Rules keys={['ph.rule.noExpiryQuarantine', 'ph.rule.syntheticLot']} testID="ph-batch-rules" />
      {created ? <InlineMessage tone="success" message={t('ph.batch.created', { ref: phRef(created), id: created })} testID="ph-batch-created" /> : null}
      {choices.length > 0 ? <PhRunner runnerKey={`${revision}|${lot}|${expiry}|${provenance}`} choices={choices} onChanged={() => undefined} onConfirmed={(_a, r) => setCreated(r.id)} testID="ph-batch-actions" /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- one location

export function PhLocationScreen({ nav, locationId }: Props & { readonly locationId: string | undefined }) {
  const { t } = useI18n();
  return (
    <PhFrame nav={nav} ids={[locationId]} screen="location" title={t('ph.location.title')} subtitle={t('ph.location.scope')} testID="screen-ph-location">
      {([lid]) => <LocationBody nav={nav} locationId={lid} />}
    </PhFrame>
  );
}

function LocationBody({ nav, locationId }: { readonly nav: PharmacyNav; readonly locationId: string }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const [token, setToken] = useState(0);
  const s = pharmacyScreens(p);
  return (
    <View style={{ gap: 16 }}>
      <Rules keys={['ph.rule.serverAvailability', 'ph.rule.notUsable', 'ph.rule.ledgerImmutable']} testID="ph-location-rules" />
      <SectionHeader title={t('ph.availability.title')} description={t('ph.availability.scope')} />
      <EmPagedList<StockRow>
        fetchPage={api.availabilityPage(locationId)}
        getKey={(r) => r.batchId}
        queryKey={`ph-availability|${locationId}|${token}`}
        renderItem={(r) => <StockRowView r={r} onPress={s.lot ? () => nav.lot(locationId, r.batchId) : undefined} />}
        emptyTitle={t('ph.availability.emptyTitle')}
        emptyBody={t('ph.availability.emptyBody')}
        testID="ph-availability-list"
      />
      {canOp(p, 'receiveStockPharmacy') ? <ReceiveForm locationId={locationId} onChanged={() => setToken((x) => x + 1)} /> : null}
      <LedgerList locationId={locationId} batchId={null} token={token} />
      {canOp(p, 'readPharmacyReconciliation') ? <ReconciliationList locationId={locationId} token={token} /> : null}
      {canOp(p, 'readPharmacyCounts') ? <CountList locationId={locationId} batchId={null} token={token} own={new Set()} onChanged={() => setToken((x) => x + 1)} lot={null} /> : null}
    </View>
  );
}

export function StockRowView({ r, onPress }: { readonly r: StockRow; readonly onPress?: () => void }) {
  const { t, locale } = useI18n();
  const units = useUnits();
  const unit = unitLabel(units, r.baseUnitId);
  return (
    <ListRow
      title={t('ph.availability.rowTitle', { lot: r.lotCode, expiry: expiryText(t, r.expiresOn) })}
      subtitle={
        isUsable(r)
          ? t('ph.availability.rowUsable', { available: quantityWithUnit(t, locale, r.availableQuantity, unit), physical: quantityWithUnit(t, locale, r.physicalQuantity, unit), reserved: quantityWithUnit(t, locale, r.reservedQuantity, unit) })
          : t('ph.availability.rowNotUsable', { physical: quantityWithUnit(t, locale, r.physicalQuantity, unit) })
      }
      status={classification(t, r.classification)}
      icon="check"
      onPress={onPress}
      testID={`ph-stock-${r.batchId}`}
    />
  );
}

function ReceiveForm({ locationId, onChanged }: { readonly locationId: string; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const [batch, setBatch] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [reference, setReference] = useState('');
  const batchId = trimmedUuid(batch);
  const q = canonicalQuantityInput(quantity);
  const refOk = reference.trim() === '' || referenceOf(reference) !== null;
  const choices: Choice[] =
    batchId && unit && q !== null && refOk
      ? [{ action: { kind: 'receiveStock', batchId, locationId, unitId: unit, quantity: q, reference: reference.trim() === '' ? null : referenceOf(reference) }, labelKey: 'ph.cmd.receiveStock', primary: true, confirm: null, testID: 'ph-cmd-receive' }]
      : [];
  return (
    <View style={{ gap: 8 }} testID="ph-receive">
      <SectionHeader title={t('ph.receive.title')} description={t('ph.receive.hint')} />
      <TextField label={t('ph.form.batchId')} value={batch} onChangeText={setBatch} maxLength={36} errorText={uuidError(t, batch)} testID="ph-receive-batch" />
      <UnitChoice value={unit} onChange={setUnit} testID="ph-receive-unit" />
      <QuantityField label={t('ph.form.quantity')} value={quantity} onChange={setQuantity} testID="ph-receive-quantity" />
      <TextField label={t('ph.form.reference')} value={reference} onChangeText={setReference} optional maxLength={80} errorText={referenceError(t, reference)} testID="ph-receive-reference" />
      <Rules keys={['ph.rule.unitConversion', 'ph.rule.noExpiryQuarantine']} testID="ph-receive-rules" />
      {choices.length > 0 ? <PhRunner runnerKey={`${batch}|${unit ?? ''}|${quantity}|${reference}`} choices={choices} onChanged={onChanged} testID="ph-receive-actions" /> : null}
    </View>
  );
}

function LedgerList({ locationId, batchId, token }: { readonly locationId: string; readonly batchId: string | null; readonly token: number }) {
  const { t, locale } = useI18n();
  const api = usePharmacyApi();
  const units = useUnits();
  const exact = useExactTimeText();
  return (
    <View style={{ gap: 8 }} testID="ph-ledger">
      <SectionHeader title={t('ph.ledger.title')} description={t('ph.ledger.scope')} />
      <EmPagedList<LedgerEntry>
        fetchPage={api.ledgerPage(locationId, batchId)}
        getKey={(e) => e.entryId}
        queryKey={`ph-ledger|${locationId}|${batchId ?? ''}|${token}`}
        renderItem={(e) => (
          <ListRow
            title={t('ph.ledger.rowTitle', { kind: movementKind(t, e.kind).label, signed: quantityWithUnit(t, locale, e.signedQuantity, unitLabel(units, e.baseUnitId), true) })}
            subtitle={t('ph.ledger.rowSubtitle', {
              input: quantityWithUnit(t, locale, e.inputQuantity, unitLabel(units, e.inputUnitId)),
              lot: phRef(e.batchId),
              transaction: phRef(e.transactionId),
              at: exact(e.recordedAt),
            })}
            status={movementKind(t, e.kind)}
            icon="clock"
            testID={`ph-ledger-${e.entryId}`}
          />
        )}
        emptyTitle={t('ph.ledger.emptyTitle')}
        emptyBody={t('ph.ledger.emptyBody')}
        testID="ph-ledger-list"
      />
    </View>
  );
}

function ReconciliationList({ locationId, token }: { readonly locationId: string; readonly token: number }) {
  const { t, locale } = useI18n();
  const api = usePharmacyApi();
  return (
    <View style={{ gap: 8 }} testID="ph-reconciliation">
      <SectionHeader title={t('ph.reconciliation.title')} description={t('ph.reconciliation.scope')} />
      <EmPagedList<Reconciliation>
        fetchPage={api.reconciliationPage(locationId)}
        getKey={(r) => r.batchId}
        queryKey={`ph-reconciliation|${locationId}|${token}`}
        renderItem={(r) => (
          <ListRow
            title={t('ph.reconciliation.rowTitle', { lot: phRef(r.batchId), recorded: quantityText(t, locale, r.recordedQuantity), ledger: quantityText(t, locale, r.ledgerQuantity, true) })}
            subtitle={t('ph.reconciliation.rowSubtitle', { reserved: quantityText(t, locale, r.recordedReservedQuantity), allocated: quantityText(t, locale, r.allocationQuantity) })}
            status={r.consistent ? { label: t('ph.reconciliation.consistent'), tone: 'success' } : { label: t('ph.reconciliation.inconsistent'), tone: 'error' }}
            icon="verified"
            testID={`ph-reconciliation-${r.batchId}`}
          />
        )}
        emptyTitle={t('ph.reconciliation.emptyTitle')}
        emptyBody={t('ph.reconciliation.emptyBody')}
        testID="ph-reconciliation-list"
      />
    </View>
  );
}

/** Counts of a location (or one lot). Approval is offered on an OPEN count not recorded in this session, with the lot's balance version as last read. */
function CountList({
  locationId,
  batchId,
  token,
  own,
  onChanged,
  lot,
}: {
  readonly locationId: string;
  readonly batchId: string | null;
  readonly token: number;
  readonly own: ReadonlySet<string>;
  readonly onChanged: () => void;
  readonly lot: StockRow | null;
}) {
  const { t, locale } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  return (
    <View style={{ gap: 8 }} testID="ph-counts">
      <SectionHeader title={t('ph.counts.title')} description={t('ph.counts.scope')} />
      <EmPagedList<Count>
        fetchPage={api.countsPage(locationId, batchId)}
        getKey={(c) => c.countId}
        queryKey={`ph-counts|${locationId}|${batchId ?? ''}|${token}`}
        renderItem={(c) => (
          <View style={{ gap: 6 }}>
            <ListRow
              title={t('ph.counts.rowTitle', { lot: phRef(c.batchId), counted: quantityText(t, locale, c.countedQuantity), recorded: quantityText(t, locale, c.recordedQuantity) })}
              subtitle={t('ph.counts.rowSubtitle', { reserved: quantityText(t, locale, c.reservedAtCount), prior: c.priorId ? phRef(c.priorId) : t('em.none'), transaction: c.transactionId ? phRef(c.transactionId) : t('em.none') })}
              status={countDisposition(t, c.disposition)}
              icon="verified"
              testID={`ph-count-${c.countId}`}
            />
            {lot && c.batchId === lot.batchId && approveOffered(p, c, own) ? (
              <PhRunner
                runnerKey={`${c.countId}|${lot.balanceVersion}`}
                choices={[{ action: { kind: 'approveCount', countId: c.countId, batchId: lot.batchId, locationId, balanceVersion: lot.balanceVersion }, labelKey: 'ph.cmd.approveCount', primary: true, confirm: confirmOf('approveCount'), testID: `ph-cmd-approve-${c.countId}` }]}
                onChanged={onChanged}
                testID={`ph-count-actions-${c.countId}`}
              />
            ) : null}
            {own.has(c.countId) && c.disposition === null ? <Caption testID={`ph-count-own-${c.countId}`}>{t('ph.rule.otherApprover')}</Caption> : null}
          </View>
        )}
        emptyTitle={t('ph.counts.emptyTitle')}
        emptyBody={t('ph.counts.emptyBody')}
        testID="ph-counts-list"
      />
    </View>
  );
}

// ---------------------------------------------------------------- one lot at one location

export function PhLotScreen({ nav, locationId, batchId }: Props & { readonly locationId: string | undefined; readonly batchId: string | undefined }) {
  const { t } = useI18n();
  // Counts and restrictions recorded in THIS session: never offered for this actor's own approval / clearance (the server refuses anyway).
  const [own, setOwn] = useState<ReadonlySet<string>>(new Set());
  const remember = (id: string) => setOwn((cur) => new Set([...cur, id]));
  return (
    <PhFrame nav={nav} ids={[locationId, batchId]} screen="lot" title={t('ph.lot.title')} subtitle={t('ph.lot.scope')} testID="screen-ph-lot">
      {([lid, bid]) => <LotBody locationId={lid} batchId={bid} own={own} remember={remember} />}
    </PhFrame>
  );
}

function WithLot({ locationId, batchId, token, children }: { readonly locationId: string; readonly batchId: string; readonly token: number; readonly children: (row: StockRow) => ReactNode }) {
  const { t } = useI18n();
  const api = usePharmacyApi();
  const view = useApiResource(`ph-lot|${locationId}|${batchId}|${token}`, () => api.lotLookup(locationId, batchId));
  return (
    <ResourceStates view={view} testID="ph-lot" notFound={<PhNotFound testID="ph-lot-not-found" />}>
      {(v) =>
        v.row ? (
          children(v.row)
        ) : v.scanLimitReached ? (
          <NotificationBanner tone="warning" title={t('ph.scan.limitTitle')} message={t('ph.scan.limitLot')} testID="ph-lot-scan-limit" />
        ) : (
          <NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('ph.lot.notFound')} testID="ph-lot-not-found" />
        )
      }
    </ResourceStates>
  );
}

function LotBody({ locationId, batchId, own, remember }: { readonly locationId: string; readonly batchId: string; readonly own: ReadonlySet<string>; readonly remember: (id: string) => void }) {
  const { permissions: p } = useEmReady();
  const [token, setToken] = useState(0);
  const refresh = () => setToken((x) => x + 1);
  return (
    <WithLot locationId={locationId} batchId={batchId} token={token}>
      {(row) => (
        <View style={{ gap: 16 }}>
          <LotCard row={row} />
          <LotCommands row={row} locationId={locationId} onChanged={refresh} remember={remember} />
          <RestrictionList row={row} locationId={locationId} token={token} own={own} onChanged={refresh} />
          {canOp(p, 'readPharmacyCounts') ? <CountList locationId={locationId} batchId={batchId} token={token} own={own} onChanged={refresh} lot={row} /> : null}
          {canOp(p, 'readPharmacyLedger') ? <LedgerList locationId={locationId} batchId={batchId} token={token} /> : null}
        </View>
      )}
    </WithLot>
  );
}

function LotCard({ row }: { readonly row: StockRow }) {
  const { t, locale } = useI18n();
  const units = useUnits();
  const unit = unitLabel(units, row.baseUnitId);
  return (
    <InfoCard title={t('ph.lot.cardTitle', { lot: row.lotCode })} status={classification(t, row.classification)} icon="check" testID="ph-lot-card">
      <DetailList
        items={[
          { label: t('ph.lot.classification'), value: classification(t, row.classification).label },
          { label: t('ph.lot.expiry'), value: expiryText(t, row.expiresOn) },
          { label: t('ph.lot.physical'), value: quantityWithUnit(t, locale, row.physicalQuantity, unit) },
          { label: t('ph.lot.eligible'), value: eligibleText(t, locale, row) },
          { label: t('ph.lot.reserved'), value: quantityWithUnit(t, locale, row.reservedQuantity, unit) },
          { label: t('ph.lot.available'), value: availableText(t, locale, row) },
          { label: t('ph.lot.balanceVersion'), value: String(row.balanceVersion) },
          { label: t('ph.lot.safetyGeneration'), value: String(row.safetyGeneration) },
          { label: t('ph.lot.product'), value: phRef(row.productId) },
        ]}
      />
      {!isUsable(row) ? <Caption testID="ph-lot-not-usable">{t('ph.rule.notUsable')}</Caption> : null}
    </InfoCard>
  );
}

function LotCommands({ row, locationId, onChanged, remember }: { readonly row: StockRow; readonly locationId: string; readonly onChanged: () => void; readonly remember: (id: string) => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const offered = lotCommands(p);
  const [unit, setUnit] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [destination, setDestination] = useState('');
  const [reference, setReference] = useState('');
  const [countReason, setCountReason] = useState<CountReason | null>(null);
  const [replaces, setReplaces] = useState('');
  const [restriction, setRestriction] = useState<RestrictionReason | null>(null);
  const q = canonicalQuantityInput(quantity);
  const destinationId = trimmedUuid(destination);
  const ref = referenceOf(reference);
  const replacesOk = replaces.trim() === '' || trimmedUuid(replaces) !== null;
  const lot = { batchId: row.batchId, locationId };
  const choices: Choice[] = [];
  if (offered.includes('transfer') && unit && q !== null && destinationId)
    choices.push({ action: { kind: 'transferStock', batchId: row.batchId, sourceLocationId: locationId, destinationLocationId: destinationId, unitId: unit, quantity: q, reference: ref }, labelKey: 'ph.cmd.transferStock', primary: false, confirm: confirmOf('transferStock'), testID: 'ph-cmd-transfer' });
  if (offered.includes('dispose') && unit && q !== null && ref)
    choices.push({ action: { kind: 'recordDisposal', ...lot, unitId: unit, quantity: q, reference: ref }, labelKey: 'ph.cmd.recordDisposal', primary: false, confirm: confirmOf('recordDisposal'), testID: 'ph-cmd-dispose' });
  if (offered.includes('count') && q !== null && countReason && replacesOk)
    choices.push({
      action: { kind: 'recordCount', ...lot, quantity: q, reason: countReason, replacesId: trimmedUuid(replaces), balanceVersion: row.balanceVersion },
      labelKey: 'ph.cmd.recordCount',
      primary: false,
      confirm: confirmOf('recordCount'),
      testID: 'ph-cmd-count',
    });
  if (offered.includes('restrict') && restriction && ref)
    choices.push({ action: { kind: 'restrictBatch', ...lot, reason: restriction, evidenceReference: ref, safetyGeneration: row.safetyGeneration }, labelKey: 'ph.cmd.restrictBatch', primary: false, confirm: confirmOf('restrictBatch'), testID: 'ph-cmd-restrict' });
  if (offered.length === 0) return <Caption testID="ph-lot-no-commands">{t('ops.actions.none')}</Caption>;
  return (
    <View style={{ gap: 10 }} testID="ph-lot-commands">
      <SectionHeader title={t('ops.actions.title')} description={t('ph.lot.commandsHint')} />
      {offered.includes('transfer') || offered.includes('dispose') ? <UnitChoice value={unit} onChange={setUnit} testID="ph-lot-unit" /> : null}
      <QuantityField label={t('ph.form.quantity')} value={quantity} onChange={setQuantity} testID="ph-lot-quantity" />
      {offered.includes('transfer') ? <TextField label={t('ph.form.destinationLocationId')} value={destination} onChangeText={setDestination} optional maxLength={36} errorText={uuidError(t, destination)} testID="ph-lot-destination" /> : null}
      <TextField label={t('ph.form.reference')} value={reference} onChangeText={setReference} optional maxLength={80} errorText={referenceError(t, reference)} helperText={t('ph.form.referenceHint')} testID="ph-lot-reference" />
      {offered.includes('count') ? (
        <View style={{ gap: 6 }}>
          <RadioGroup<CountReason> label={t('ph.form.countReason')} layout="chips" options={COUNT_REASONS.map((x) => ({ value: x, label: t(`ph.countReason.${x}` as TranslationKey) }))} value={countReason} onChange={setCountReason} testID="ph-lot-count-reason" />
          <TextField label={t('ph.form.replacesCountId')} value={replaces} onChangeText={setReplaces} optional maxLength={36} errorText={uuidError(t, replaces)} testID="ph-lot-count-replaces" />
        </View>
      ) : null}
      {offered.includes('restrict') ? (
        <RadioGroup<RestrictionReason>
          label={t('ph.form.restrictionReason')}
          layout="chips"
          options={RESTRICTION_REASONS.map((x) => ({ value: x, label: t(`ph.restrictionReason.${x}` as TranslationKey) }))}
          value={restriction}
          onChange={setRestriction}
          testID="ph-lot-restriction-reason"
        />
      ) : null}
      <Rules keys={['ph.rule.unreservedOnly', 'ph.rule.quarantineOneWay', 'ph.rule.countApproval', 'ph.rule.restrictionGeneration']} testID="ph-lot-rules" />
      {choices.length === 0 ? <Caption testID="ph-lot-incomplete">{t('ph.lot.incomplete')}</Caption> : null}
      {choices.length > 0 ? (
        <PhRunner
          runnerKey={`${row.balanceVersion}|${row.safetyGeneration}|${unit ?? ''}|${quantity}|${destination}|${reference}|${countReason ?? ''}|${replaces}|${restriction ?? ''}`}
          choices={choices}
          onChanged={onChanged}
          onConfirmed={(a, r) => {
            if (a.kind === 'recordCount' || a.kind === 'restrictBatch') remember(r.id);
            onChanged();
          }}
          testID="ph-lot-actions"
        />
      ) : null}
    </View>
  );
}

function RestrictionList({ row, locationId, token, own, onChanged }: { readonly row: StockRow; readonly locationId: string; readonly token: number; readonly own: ReadonlySet<string>; readonly onChanged: () => void }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = usePharmacyApi();
  const exact = useExactTimeText();
  const [clearance, setClearance] = useState('');
  const ref = referenceOf(clearance);
  return (
    <View style={{ gap: 8 }} testID="ph-restrictions">
      <SectionHeader title={t('ph.restrictions.title')} description={t('ph.restrictions.scope')} />
      {canOp(p, 'clearRestrictionPharmacy') ? (
        <TextField label={t('ph.form.clearanceReference')} value={clearance} onChangeText={setClearance} optional maxLength={80} errorText={referenceError(t, clearance)} testID="ph-restrictions-clearance" />
      ) : null}
      <EmPagedList<Restriction>
        fetchPage={api.restrictionsPage(row.batchId)}
        getKey={(x) => x.restrictionId}
        queryKey={`ph-restrictions|${row.batchId}|${token}`}
        renderItem={(x) => (
          <View style={{ gap: 6 }}>
            <ListRow
              title={t('ph.restrictions.rowTitle', { reason: (RESTRICTION_REASONS as readonly string[]).includes(x.reason) ? t(`ph.restrictionReason.${x.reason}` as TranslationKey) : t('ph.status.unrecognised', { value: x.reason }) })}
              subtitle={t('ph.restrictions.rowSubtitle', { at: exact(x.recordedAt), cleared: x.clearedAt ? exact(x.clearedAt) : t('ph.restrictions.active') })}
              status={x.clearedAt === null ? { label: t('ph.restrictions.active'), tone: 'error' } : { label: t('ph.restrictions.cleared'), tone: 'neutral' }}
              icon="filter"
              testID={`ph-restriction-${x.restrictionId}`}
            />
            {clearOffered(p, x, own) && ref ? (
              <PhRunner
                runnerKey={`${x.restrictionId}|${row.safetyGeneration}|${clearance}`}
                choices={[
                  {
                    action: { kind: 'clearRestriction', restrictionId: x.restrictionId, batchId: row.batchId, locationId, clearanceReference: ref, safetyGeneration: row.safetyGeneration },
                    labelKey: 'ph.cmd.clearRestriction',
                    primary: true,
                    confirm: confirmOf('clearRestriction'),
                    testID: `ph-cmd-clear-${x.restrictionId}`,
                  },
                ]}
                onChanged={onChanged}
                testID={`ph-restriction-actions-${x.restrictionId}`}
              />
            ) : null}
            {own.has(x.restrictionId) && x.clearedAt === null ? <Caption testID={`ph-restriction-own-${x.restrictionId}`}>{t('ph.rule.otherClearer')}</Caption> : null}
          </View>
        )}
        emptyTitle={t('ph.restrictions.emptyTitle')}
        emptyBody={t('ph.restrictions.emptyBody')}
        testID="ph-restrictions-list"
      />
    </View>
  );
}
