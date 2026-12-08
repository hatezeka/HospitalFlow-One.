/**
 * Pharmacy presentation (P16.08-E): labels and the commands a server-returned
 * state may OFFER. Nothing here changes or derives a pharmacy fact on the
 * client; the backend decides every command.
 *
 * Boundaries (each tested in pharmacy-*.test.ts):
 *  - exact quantities: every quantity is the server's decimal text, shown
 *    with the locale separator and trailing zeros trimmed; nothing is summed,
 *    subtracted, rounded or converted here;
 *  - server FEFO: the lots of a reservation are the server's allocation, in
 *    the server's order; the client never picks, orders or ranks lots;
 *  - quarantine and recall: only an ELIGIBLE row is ever shown with a usable
 *    or available quantity; every other classification (recalled,
 *    quarantined, expired, unknown expiry, restricted, count pending,
 *    location unavailable, or an unrecognised value) is shown as NOT usable;
 *  - independent verification: the server refuses the preparer; the UI does
 *    not offer verification of a preparation recorded in this session;
 *  - issue ≠ receipt ≠ administration: the issue and the receipt are two
 *    separate server facts; a receipt is custody evidence only and never
 *    implies administration, which is not part of this contract;
 *  - immutable ledger: entries are read-only; corrections are new movements;
 *  - no clinical content: no prescription, substitution, dose or dosing
 *    calculation, treatment recommendation or clinical interpretation;
 *  - published free strings (status, classification, kind, reason): known
 *    values get a label, anything else is shown as "unrecognised" with its
 *    raw text and offers NO command (fail closed).
 * See docs/p16-08/PHARMACY_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { Locale } from '@/localization/locales';
import type { TranslationKey, Translator } from '@/localization/translator';

import { displayQuantity, sameQuantity } from '../hospital-services/decimal';
import { canOp, type Perms } from '../ops/ops-access';
import {
  CLASSIFICATIONS,
  COUNT_DISPOSITIONS,
  KNOWN_ALLOCATION_STATUSES,
  KNOWN_CUSTODY_STATUSES,
  KNOWN_RECEIPT_STATUSES,
  KNOWN_REQUEST_STATUSES,
  KNOWN_RESERVATION_STATUSES,
  KNOWN_TASK_STATUSES,
  MOVEMENT_KINDS,
  type Allocation,
  type Count,
  type Handover,
  type HandoverLine,
  type PharmacyRequest,
  type Preparation,
  type RequestItem,
  type Restriction,
  type StockRow,
} from './pharmacy-contracts';

type T = Translator['t'];
type Tone = PresentedStatus['tone'];

/** Short reference of a synthetic identifier (last 8 characters, upper case). */
export const phRef = (id: string): string => id.slice(-8).toUpperCase();

const known = (values: readonly string[], v: string) => values.includes(v);
/** A labelled value of a published free string, or "unrecognised" with the raw text (never hidden). */
function labelled(t: T, values: readonly string[], prefix: string, tones: Readonly<Record<string, Tone>>, v: string): PresentedStatus {
  return known(values, v) ? { label: t(`${prefix}.${v}` as TranslationKey), tone: tones[v] ?? 'neutral' } : { label: t('ph.status.unrecognised', { value: v }), tone: 'warning' };
}

export const requestStatus = (t: T, s: string) => labelled(t, KNOWN_REQUEST_STATUSES, 'ph.requestStatus', { OPEN: 'info', COMPLETED: 'success', CANCELLED: 'neutral' }, s);
export const taskStatus = (t: T, s: string) =>
  labelled(t, KNOWN_TASK_STATUSES, 'ph.task', { PENDING: 'neutral', ASSIGNED: 'info', ACCEPTED: 'info', IN_PROGRESS: 'warning', PENDING_VERIFICATION: 'warning', VERIFIED: 'info', COMPLETED: 'success', CANCELLED: 'neutral' }, s);
export const allocationStatus = (t: T, s: string) =>
  labelled(t, KNOWN_ALLOCATION_STATUSES, 'ph.allocation', { UNALLOCATED: 'neutral', PARTIAL: 'warning', RESERVED: 'info', ATTENTION_REQUIRED: 'error', RELEASED: 'neutral', ISSUED: 'success' }, s);
export const reservationStatus = (t: T, s: string) => labelled(t, KNOWN_RESERVATION_STATUSES, 'ph.reservation', { ACTIVE: 'info', ENDED: 'neutral', REVIEW_REQUIRED: 'error' }, s);
export const custodyStatus = (t: T, s: string | null): PresentedStatus =>
  s === null ? { label: t('ph.custody.none'), tone: 'neutral' } : labelled(t, KNOWN_CUSTODY_STATUSES, 'ph.custody', { PENDING_RECEIPT: 'warning', RECEIVED: 'success', DISCREPANCY: 'error' }, s);
export const receiptStatus = (t: T, s: string) => labelled(t, KNOWN_RECEIPT_STATUSES, 'ph.receipt', { PENDING: 'warning', ACCEPTED: 'success', DISCREPANCY: 'error' }, s);
export const movementKind = (t: T, s: string) => labelled(t, MOVEMENT_KINDS, 'ph.movement', {}, s);
export const countDisposition = (t: T, s: string | null): PresentedStatus =>
  s === null ? { label: t('ph.count.open'), tone: 'warning' } : labelled(t, COUNT_DISPOSITIONS, 'ph.countDisposition', { CONFIRMED: 'success', ADJUSTED: 'info', SUPERSEDED: 'neutral' }, s);
/** Every classification except ELIGIBLE is NOT usable; an unknown value is unrecognised and not usable either. */
export const classification = (t: T, s: string): PresentedStatus => {
  if (!known(CLASSIFICATIONS, s)) return { label: t('ph.status.unrecognised', { value: s }), tone: 'warning' };
  return { label: t(`ph.classification.${s}` as TranslationKey), tone: s === 'ELIGIBLE' ? 'success' : s === 'RECALLED' || s === 'QUARANTINED' || s === 'EXPIRED' ? 'error' : 'warning' };
};
/** Only a returned ELIGIBLE classification is usable stock. */
export const isUsable = (row: StockRow): boolean => row.classification === 'ELIGIBLE';

/** A returned quantity as display text (exact; trailing zeros trimmed), or "unavailable" outside the grammar. */
export const quantityText = (t: T, locale: Locale, value: string, signed = false): string => displayQuantity(value, locale, signed) ?? t('ph.quantity.unavailable');
/** A returned quantity with its unit label (or the unit reference when the units are not readable). */
export const quantityWithUnit = (t: T, locale: Locale, value: string, unit: string, signed = false): string => t('ph.quantity.withUnit', { quantity: quantityText(t, locale, value, signed), unit });
/**
 * The available quantity of a lot row as SHOWN: the server's value for an
 * ELIGIBLE row; for any other classification the row is "not usable" and no
 * available quantity is shown (quarantined or recalled stock is never shown
 * as available).
 */
export const availableText = (t: T, locale: Locale, row: StockRow): string => (isUsable(row) ? quantityText(t, locale, row.availableQuantity) : t('ph.stock.notUsable'));
export const eligibleText = (t: T, locale: Locale, row: StockRow): string => (isUsable(row) ? quantityText(t, locale, row.eligibleQuantity) : t('ph.stock.notUsable'));
/** A hospital-local expiry date exactly as returned (never converted), or the explicit "unknown expiry". */
export const expiryText = (t: T, expiresOn: string | null): string => (expiresOn === null ? t('ph.stock.noExpiry') : t('ph.stock.expiresOn', { date: expiresOn }));

// ---------------------------------------------------------------- offers (the server decides every command)

const isOpen = (r: PharmacyRequest) => r.status === 'OPEN';
const knownItem = (i: RequestItem) => known(KNOWN_TASK_STATUSES, i.taskStatus) && known(KNOWN_ALLOCATION_STATUSES, i.allocationStatus);
const live = (i: RequestItem) => knownItem(i) && i.taskStatus !== 'CANCELLED';

export type ItemCommand = 'review' | 'correct' | 'cancel' | 'dependency' | 'assign' | 'respond' | 'reserve' | 'release';
/** Item commands a returned state may offer (presentation only; see PHARMACY_LIFECYCLE.md § 3). */
export function itemCommands(p: Perms, r: PharmacyRequest, i: RequestItem): ItemCommand[] {
  if (!isOpen(r) || !live(i)) return [];
  const out: ItemCommand[] = [];
  const issued = i.handoverId !== null;
  if (canOp(p, 'reviewItemPharmacy') && i.reviewDecision === null) out.push('review');
  if (canOp(p, 'correctItemPharmacy') && (i.reviewDecision === null || i.reviewDecision === 'CLARIFICATION') && i.allocationStatus === 'UNALLOCATED' && i.preparationId === null) out.push('correct');
  if (canOp(p, 'cancelItemPharmacy') && !issued) out.push('cancel');
  if (canOp(p, 'addDependencyPharmacy')) out.push('dependency');
  if (canOp(p, 'assignItemPharmacy') && i.reviewDecision === 'APPROVED' && ['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(i.taskStatus)) out.push('assign');
  if (canOp(p, 'respondAssignmentPharmacy') && i.taskStatus === 'ASSIGNED') out.push('respond');
  if (canOp(p, 'reserveStockPharmacy') && i.reviewDecision === 'APPROVED' && ['ACCEPTED', 'IN_PROGRESS'].includes(i.taskStatus) && !issued && ['UNALLOCATED', 'PARTIAL', 'RELEASED'].includes(i.allocationStatus))
    out.push('reserve');
  if (canOp(p, 'releaseStockPharmacy') && !issued && i.taskStatus !== 'PENDING_VERIFICATION' && ['RESERVED', 'PARTIAL', 'ATTENTION_REQUIRED'].includes(i.allocationStatus)) out.push('release');
  return out;
}

/** Preparation of the full reserved quantity: offered on a fully reserved item in progress. */
export const prepareOffered = (p: Perms, r: PharmacyRequest, i: RequestItem): boolean =>
  isOpen(r) && live(i) && canOp(p, 'prepareItemPharmacy') && i.taskStatus === 'IN_PROGRESS' && i.allocationStatus === 'RESERVED' && i.handoverId === null;
/**
 * The reservations a preparation names: every returned allocation with the
 * server status ACTIVE, or `null` (fail closed) when any allocation needs
 * review or has an unrecognised status — the preparation is then not offered.
 */
export function reservationsToPrepare(allocations: readonly Allocation[]): readonly string[] | null {
  if (allocations.some((a) => !known(KNOWN_RESERVATION_STATUSES, a.status) || a.status === 'REVIEW_REQUIRED')) return null;
  const active = allocations.filter((a) => a.status === 'ACTIVE').map((a) => a.reservationId);
  return active.length > 0 ? active : null;
}
/** Independent verification: never offered for a preparation recorded in this session (`own`); the server refuses the preparer anyway. */
export const verifyOffered = (p: Perms, r: PharmacyRequest, x: Preparation, own: ReadonlySet<string>): boolean => isOpen(r) && canOp(p, 'verifyPreparationPharmacy') && x.approved === null && !own.has(x.preparationId);
/** Issue of the item's current, approved preparation that has not been issued. */
export const issueOffered = (p: Perms, r: PharmacyRequest, i: RequestItem, x: Preparation): boolean =>
  isOpen(r) && live(i) && canOp(p, 'issueItemPharmacy') && x.approved === true && i.handoverId === null && i.preparationId === x.preparationId;
/** Receipt of a handover not yet received (the server accepts only the named receiver). */
export const confirmOffered = (p: Perms, r: PharmacyRequest, h: Handover): boolean => isOpen(r) && canOp(p, 'confirmHandoverPharmacy') && h.accepted === null;
/** A return against a line that is not fully returned (exact text equality; nothing is subtracted). */
export const returnOffered = (p: Perms, line: HandoverLine): boolean => canOp(p, 'recordReturnPharmacy') && !sameQuantity(line.issuedQuantity, line.returnedQuantity);
/** Closure when every item is cancelled or issued with a recorded receipt (accepted or discrepancy). */
export const closeOffered = (p: Perms, r: PharmacyRequest, items: readonly RequestItem[]): boolean =>
  isOpen(r) &&
  canOp(p, 'closeRequestPharmacy') &&
  items.length > 0 &&
  items.every((i) => knownItem(i) && (i.taskStatus === 'CANCELLED' || (i.handoverId !== null && (i.custodyStatus === 'RECEIVED' || i.custodyStatus === 'DISCREPANCY'))));

export type LotCommand = 'transfer' | 'dispose' | 'count' | 'restrict';
/** Lot commands by code (the server decides quantities, classification and versions). */
export function lotCommands(p: Perms): LotCommand[] {
  const out: LotCommand[] = [];
  if (canOp(p, 'transferStockPharmacy')) out.push('transfer');
  if (canOp(p, 'recordDisposalPharmacy')) out.push('dispose');
  if (canOp(p, 'recordCountPharmacy')) out.push('count');
  if (canOp(p, 'restrictBatchPharmacy')) out.push('restrict');
  return out;
}
/** Approval of an OPEN count recorded by someone else (not offered for a count recorded in this session). */
export const approveOffered = (p: Perms, c: Count, own: ReadonlySet<string>): boolean => canOp(p, 'approveCountPharmacy') && c.disposition === null && !own.has(c.countId);
/** Clearance of an ACTIVE restriction recorded by someone else (not offered for one recorded in this session). */
export const clearOffered = (p: Perms, x: Restriction, own: ReadonlySet<string>): boolean => canOp(p, 'clearRestrictionPharmacy') && x.clearedAt === null && !own.has(x.restrictionId);
