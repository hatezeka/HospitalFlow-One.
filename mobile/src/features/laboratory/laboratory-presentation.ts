/**
 * Laboratory presentation (P16.08-C): labels and the commands a
 * server-returned state may OFFER. Nothing here changes or derives a
 * laboratory fact on the client; the backend decides every command.
 *
 * Boundaries (each tested in laboratory-*.test.ts):
 *  - no autonomous clinical interpretation: values are shown exactly as
 *    returned (exact decimal text, the configured unit, the coded choice);
 *    there is no reference range, flag, "abnormal" / "critical" label, trend
 *    or recommendation anywhere;
 *  - the acknowledgement policy is shown as returned: `true` = required,
 *    `false` = not required, `null` / absent = NOT SPECIFIED (never shown as
 *    "not required"); `pendingRequiredAcknowledgements` absent = "not
 *    returned" (never zero);
 *  - an acknowledgement belongs to the EXACT effective release: it is offered
 *    only on an effective release, never on a superseded one, and a
 *    correction's new release starts unacknowledged (server value);
 *  - reservation ≠ availability ≠ use: the canonical reservation of a run is
 *    shown by its identifier as returned; whether the analyzer is usable is
 *    Equipment's decision (INTERRUPTION_REQUIRED is the server's projection);
 *  - order and task status are published free strings: known Workflow values
 *    get a label, anything else is shown as "unrecognised" with its raw text
 *    and offers NO command (fail closed).
 * See docs/p16-08/LABORATORY_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { Locale } from '@/localization/locales';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canonicalDecimalInput, displayDecimal } from '../hospital-services/decimal';
import { canOp, type Perms } from '../ops/ops-access';
import type { ValuesDraft } from './laboratory-api';
import {
  KNOWN_ORDER_STATUSES,
  KNOWN_TASK_STATUSES,
  VALUE_TEXT_MAX,
  type ComponentValue,
  type CustodyKind,
  type Order,
  type OrderItem,
  type ProcessingRun,
  type ProcessingStatus,
  type ResultComponent,
  type ResultRelease,
  type ResultVersion,
  type Specimen,
  type Stage,
} from './laboratory-contracts';

type T = Translator['t'];
type Tone = PresentedStatus['tone'];

/** Short reference of a synthetic identifier (last 8 characters, upper case). */
export const labRef = (id: string): string => id.slice(-8).toUpperCase();

const known = (values: readonly string[], v: string) => values.includes(v);

const ORDER_TONE: Readonly<Record<(typeof KNOWN_ORDER_STATUSES)[number], Tone>> = { OPEN: 'info', COMPLETED: 'success', CANCELLED: 'neutral' };
/** Order status as returned: a known Workflow value as text, anything else as "unrecognised" (never hidden). */
export function orderStatus(t: T, s: string): PresentedStatus {
  return known(KNOWN_ORDER_STATUSES, s)
    ? { label: t(`lab.orderStatus.${s}` as TranslationKey), tone: ORDER_TONE[s as keyof typeof ORDER_TONE] }
    : { label: t('lab.status.unrecognised', { value: s }), tone: 'warning' };
}
const TASK_TONE: Readonly<Record<(typeof KNOWN_TASK_STATUSES)[number], Tone>> = {
  PENDING: 'neutral',
  ASSIGNED: 'info',
  ACCEPTED: 'info',
  IN_PROGRESS: 'warning',
  PENDING_VERIFICATION: 'warning',
  VERIFIED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};
export function taskStatus(t: T, s: string): PresentedStatus {
  return known(KNOWN_TASK_STATUSES, s)
    ? { label: t(`lab.task.${s}` as TranslationKey), tone: TASK_TONE[s as keyof typeof TASK_TONE] }
    : { label: t('lab.status.unrecognised', { value: s }), tone: 'warning' };
}

const STAGE_TONE: Readonly<Record<Stage, Tone>> = { REGISTERED: 'neutral', COLLECTED: 'info', HANDED_OVER: 'info', IN_TRANSIT: 'info', RECEIVED: 'info', ACCEPTED: 'success', REJECTED: 'error' };
export const stageStatus = (t: T, s: Stage): PresentedStatus => ({ label: t(`lab.stage.${s}` as TranslationKey), tone: STAGE_TONE[s] });
export const custodyKindText = (t: T, k: CustodyKind): string => t(`lab.custody.${k}` as TranslationKey);

const RUN_TONE: Readonly<Record<ProcessingStatus, Tone>> = { PREPARED: 'info', RUNNING: 'warning', COMPLETED: 'success', INTERRUPTED: 'error', CANCELLED: 'neutral', INTERRUPTION_REQUIRED: 'error' };
export const processingStatus = (t: T, s: ProcessingStatus): PresentedStatus => ({ label: t(`lab.run.${s}` as TranslationKey), tone: RUN_TONE[s] });

export type VersionState = 'draft' | 'submitted' | 'approved' | 'rejected' | 'released';
/** The version's state from its returned flags, in that order of precedence. */
export function versionState(v: ResultVersion): VersionState {
  if (v.releaseId !== null) return 'released';
  if (v.approved === true) return 'approved';
  if (v.approved === false) return 'rejected';
  return v.submitted ? 'submitted' : 'draft';
}
const VERSION_TONE: Readonly<Record<VersionState, Tone>> = { draft: 'neutral', submitted: 'warning', approved: 'info', rejected: 'error', released: 'success' };
export const versionStatus = (t: T, v: ResultVersion): PresentedStatus => ({ label: t(`lab.version.${versionState(v)}` as TranslationKey), tone: VERSION_TONE[versionState(v)] });
/** Effective vs superseded release, as returned. */
export const releaseStatus = (t: T, r: ResultRelease): PresentedStatus => (r.effective ? { label: t('lab.release.effective'), tone: 'success' } : { label: t('lab.release.superseded'), tone: 'neutral' });

/** Acknowledgement policy: true = required, false = not required, null = not specified (never read as false). */
export const ackPolicyText = (t: T, required: boolean | null): string => t(required === true ? 'lab.ack.policy.required' : required === false ? 'lab.ack.policy.notRequired' : 'lab.ack.policy.unspecified');
export const ackSatisfiedText = (t: T, satisfied: boolean | null): string => t(satisfied === true ? 'lab.ack.satisfied.yes' : satisfied === false ? 'lab.ack.satisfied.no' : 'lab.notReturned');
export const pendingAcksText = (t: T, o: Order): string => (o.pendingRequiredAcknowledgements === null ? t('lab.notReturned') : String(o.pendingRequiredAcknowledgements));

/** One returned value, exactly: the decimal text in the locale's separator with its unit; coded / text values verbatim. */
export function componentValueText(t: T, locale: Locale, v: ComponentValue): string {
  if (v.kind !== 'NUMERIC') return v.value;
  const shown = displayDecimal(v.value, locale);
  if (shown === null) return t('lab.value.unavailable');
  return v.unit ? t('lab.value.withUnit', { value: shown, unit: v.unit }) : shown;
}

// ---------------------------------------------------------------- offered commands (server state decides; the UI only offers)

const isOpen = (o: Order) => o.status === 'OPEN';
/** Released or cancelled (as returned). */
export const isResolved = (i: OrderItem) => i.taskStatus === 'CANCELLED' || i.effectiveReleaseId !== null;
const noEffectiveRun = (i: OrderItem) => i.processingStatus === null || i.processingStatus === 'CANCELLED';

export type OrderCommand = 'review' | 'complete';
export function orderCommands(p: Perms, o: Order): OrderCommand[] {
  const out: OrderCommand[] = [];
  if (isOpen(o) && o.reviewedAt === null && canOp(p, 'reviewOrderLaboratory')) out.push('review');
  if (isOpen(o) && o.reviewedAt !== null && canOp(p, 'completeOrderLaboratory')) out.push('complete');
  return out;
}
/** Items are added before the review ([LC] § Katalogu dhe porosia). */
export const addItemOffered = (p: Perms, o: Order): boolean => isOpen(o) && o.reviewedAt === null && canOp(p, 'addItemLaboratory') && canOp(p, 'readLaboratoryCatalog');
/** Specimens are registered on a reviewed order. */
export const registerOffered = (p: Perms, o: Order): boolean => isOpen(o) && o.reviewedAt !== null && canOp(p, 'registerSpecimenLaboratory');

export type ItemCommand = 'cancel' | 'assign' | 'respond' | 'dependency';
export function itemCommands(p: Perms, o: Order, i: OrderItem): ItemCommand[] {
  const out: ItemCommand[] = [];
  if (!isOpen(o) || isResolved(i) || !known(KNOWN_TASK_STATUSES, i.taskStatus)) return out;
  if (canOp(p, 'cancelItemLaboratory')) out.push('cancel');
  if (o.reviewedAt !== null && noEffectiveRun(i) && canOp(p, 'assignProcessingLaboratory')) out.push('assign');
  if (i.assignmentId !== null && i.taskStatus === 'ASSIGNED' && canOp(p, 'respondAssignmentLaboratory')) out.push('respond');
  if (i.processingId === null && canOp(p, 'addDependencyLaboratory')) out.push('dependency');
  return out;
}

export type SpecimenCommand = 'collect' | 'handover' | 'transfer' | 'receive' | 'evaluate' | 'replace';
const STAGE_COMMAND: Readonly<Partial<Record<Stage, readonly [SpecimenCommand, Parameters<typeof canOp>[1]]>>> = {
  REGISTERED: ['collect', 'collectSpecimenLaboratory'],
  COLLECTED: ['handover', 'handoverSpecimenLaboratory'],
  HANDED_OVER: ['transfer', 'transferSpecimenLaboratory'],
  IN_TRANSIT: ['receive', 'receiveSpecimenLaboratory'],
  RECEIVED: ['evaluate', 'evaluateSpecimenLaboratory'],
  REJECTED: ['replace', 'replaceSpecimenLaboratory'],
};
/** The ONE next custody step of the returned stage (each stage happens once), if the caller may be offered it. */
export function specimenCommand(p: Perms, o: Order, s: Specimen): SpecimenCommand | null {
  const next = STAGE_COMMAND[s.stage];
  return isOpen(o) && next && canOp(p, next[1]) ? next[0] : null;
}

/** Preparation: the task is ACCEPTED, a specimen is linked and no run is effective (the technician and specimen stage are server checks). */
export const prepareOffered = (p: Perms, o: Order, i: OrderItem): boolean => isOpen(o) && i.taskStatus === 'ACCEPTED' && i.specimenId !== null && noEffectiveRun(i) && canOp(p, 'prepareProcessingLaboratory');

export type RunCommand = 'start' | 'cancelPreparation' | 'finish' | 'interrupt';
export function runCommands(p: Perms, o: Order, r: ProcessingRun): RunCommand[] {
  if (!isOpen(o)) return [];
  const out: RunCommand[] = [];
  if (r.status === 'PREPARED' && canOp(p, 'startProcessingLaboratory')) out.push('start');
  if (r.status === 'PREPARED' && canOp(p, 'cancelPreparationLaboratory')) out.push('cancelPreparation');
  if (r.status === 'RUNNING' && canOp(p, 'finishProcessingLaboratory')) out.push('finish');
  if (r.status === 'INTERRUPTION_REQUIRED' && canOp(p, 'recordInterruptionLaboratory')) out.push('interrupt');
  return out;
}

/** A version that is neither released nor rejected blocks a new one (record / correct). */
export const hasOpenVersion = (versions: readonly ResultVersion[]): boolean => versions.some((v) => v.releaseId === null && v.approved !== false);
export const recordOffered = (p: Perms, o: Order, i: OrderItem, versions: readonly ResultVersion[]): boolean =>
  isOpen(o) && i.processingStatus === 'COMPLETED' && i.effectiveReleaseId === null && !hasOpenVersion(versions) && canOp(p, 'recordResultLaboratory');
export const correctOffered = (p: Perms, o: Order, i: OrderItem, versions: readonly ResultVersion[]): boolean =>
  isOpen(o) && i.effectiveReleaseId !== null && !hasOpenVersion(versions) && canOp(p, 'correctResultLaboratory');

export type VersionCommand = 'submit' | 'verify' | 'release';
export function versionCommands(p: Perms, o: Order, v: ResultVersion): VersionCommand[] {
  if (!isOpen(o)) return [];
  const out: VersionCommand[] = [];
  if (!v.submitted && canOp(p, 'submitResultLaboratory')) out.push('submit');
  if (v.submitted && v.approved === null && canOp(p, 'verifyResultLaboratory')) out.push('verify');
  if (v.approved === true && v.releaseId === null && canOp(p, 'releaseResultLaboratory')) out.push('release');
  return out;
}

/** Acknowledgement: only the EXACT effective release, and only while the reader has not acknowledged it. */
export const acknowledgeOffered = (p: Perms, r: ResultRelease): boolean => r.effective && r.acknowledgedAt === null && canOp(p, 'acknowledgeResultLaboratory');

// ---------------------------------------------------------------- value entry

/** Typed text per component code. */
export type ValueEntries = Readonly<Record<string, string>>;
export type ValuesCheck = { readonly values: ValuesDraft; readonly invalid: readonly string[]; readonly missingRequired: readonly string[] };
/**
 * Builds the request values from typed text: empty entries are omitted;
 * NUMERIC must be an exact decimal (canonicalised, never rounded) and carries
 * the configured unit; CODED / QUALITATIVE must be a configured choice; TEXT
 * at most 240 characters without control characters. Anything else is listed
 * as invalid and nothing is sent.
 */
export function checkValues(components: readonly ResultComponent[], entries: ValueEntries): ValuesCheck {
  const values: Record<string, { value: string; unit?: string }> = {};
  const invalid: string[] = [];
  const missingRequired: string[] = [];
  for (const c of components) {
    const raw = entries[c.code] ?? '';
    if (raw.trim() === '') {
      if (c.required) missingRequired.push(c.code);
      continue;
    }
    if (c.kind === 'NUMERIC') {
      const canonical = canonicalDecimalInput(raw);
      if (canonical === null) invalid.push(c.code);
      else values[c.code] = c.unit ? { value: canonical, unit: c.unit } : { value: canonical };
    } else if (c.kind === 'TEXT') {
      if ([...raw].length > VALUE_TEXT_MAX || /\p{Cc}/u.test(raw)) invalid.push(c.code);
      else values[c.code] = { value: raw };
    } else if (c.choices?.includes(raw)) values[c.code] = { value: raw };
    else invalid.push(c.code);
  }
  return { values, invalid, missingRequired };
}
