/**
 * Presentation authorization and perspectives of the Pharmacy workspace
 * (P16.08-E).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`; every pharmacy
 *    operation publishes ONE `ALL` code, except `readPharmacyLocations`
 *    (ANY of `pharmacy.inventory.read` / `pharmacy.stock.location.manage`)
 *    and `correctItemPharmacy` (ALL of `pharmacy.request.create` and
 *    `pharmacy.request.cancel`));
 *  - server-returned context where the audience depends on it (the Care
 *    team of the encounter, the pharmacy department, the named receiver, the
 *    preparer of a preparation, the recorder of a count or restriction): the
 *    UI states the rule and the backend decides.
 *
 * Every perspective is a NAME derived from codes; no role label (DOCTOR,
 * NURSE, PHARMACIST, …) is ever read. This decides VISIBILITY only and fails
 * closed; the backend authorizes every request
 * (docs/p16-08/PHARMACY_LIFECYCLE.md § 5).
 */
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { canOp, type Perms } from '../ops/ops-access';

/**
 * Perspectives, each from the operation it needs:
 *  - catalogReader       reads units, the catalog, revisions and conversions
 *  - catalogManager      configures units and products, publishes revisions
 *  - locationManager     configures stock locations
 *  - inventoryReader     reads availability, ledger, reconciliation, counts, restrictions
 *  - batchRegistrar      registers lots
 *  - stockReceiver       records receipts
 *  - stockTransferrer    records transfers
 *  - disposer            records disposals
 *  - restrictor          restricts a lot (quarantine, recall, …)
 *  - restrictionClearer  clears another actor's restriction
 *  - counter             records counts
 *  - adjuster            approves another actor's count
 *  - requestReader       reads requests and items
 *  - orderer             creates requests and corrects items
 *  - canceller           cancels items
 *  - reviewer            reviews items and adds dependencies
 *  - coordinator         assigns items
 *  - assignee            answers an assignment
 *  - reserver            asks the server to reserve stock (server FEFO)
 *  - releaser            releases reservations
 *  - preparer            records preparations
 *  - verifier            verifies ANOTHER actor's preparation
 *  - issuer              issues a verified preparation
 *  - handoverReceiver    confirms the receipt of a handover addressed to them
 *  - returnRecorder      records returns to quarantine
 *  - closer              closes requests
 *  - historyReader       request history, preparations and handovers
 */
export const PHARMACY_PERSPECTIVES = [
  'catalogReader',
  'catalogManager',
  'locationManager',
  'inventoryReader',
  'batchRegistrar',
  'stockReceiver',
  'stockTransferrer',
  'disposer',
  'restrictor',
  'restrictionClearer',
  'counter',
  'adjuster',
  'requestReader',
  'orderer',
  'canceller',
  'reviewer',
  'coordinator',
  'assignee',
  'reserver',
  'releaser',
  'preparer',
  'verifier',
  'issuer',
  'handoverReceiver',
  'returnRecorder',
  'closer',
  'historyReader',
] as const;
export type PharmacyPerspective = (typeof PHARMACY_PERSPECTIVES)[number];

const PERSPECTIVE_OPERATION: Readonly<Record<PharmacyPerspective, OperationId>> = {
  catalogReader: 'readPharmacyCatalog',
  catalogManager: 'configureProductPharmacy',
  locationManager: 'configureLocationPharmacy',
  inventoryReader: 'readPharmacyAvailability',
  batchRegistrar: 'registerBatchPharmacy',
  stockReceiver: 'receiveStockPharmacy',
  stockTransferrer: 'transferStockPharmacy',
  disposer: 'recordDisposalPharmacy',
  restrictor: 'restrictBatchPharmacy',
  restrictionClearer: 'clearRestrictionPharmacy',
  counter: 'recordCountPharmacy',
  adjuster: 'approveCountPharmacy',
  requestReader: 'readPharmacyRequests',
  orderer: 'createRequestPharmacy',
  canceller: 'cancelItemPharmacy',
  reviewer: 'reviewItemPharmacy',
  coordinator: 'assignItemPharmacy',
  assignee: 'respondAssignmentPharmacy',
  reserver: 'reserveStockPharmacy',
  releaser: 'releaseStockPharmacy',
  preparer: 'prepareItemPharmacy',
  verifier: 'verifyPreparationPharmacy',
  issuer: 'issueItemPharmacy',
  handoverReceiver: 'confirmHandoverPharmacy',
  returnRecorder: 'recordReturnPharmacy',
  closer: 'closeRequestPharmacy',
  historyReader: 'readPharmacyHistory',
};

export const canPharmacyPerspective = (p: Perms, x: PharmacyPerspective): boolean => canOp(p, PERSPECTIVE_OPERATION[x]);
export const pharmacyPerspectives = (p: Perms): PharmacyPerspective[] => PHARMACY_PERSPECTIVES.filter((x) => canPharmacyPerspective(p, x));

/** Screens of the workspace, each governed by the operation(s) it needs first. */
export const pharmacyScreens = (p: Perms) => ({
  /** The request list (paged, filterable). */
  requests: canOp(p, 'readPharmacyRequests'),
  /** One request: its facts and items, and the request-level commands. */
  request: canOp(p, 'readPharmacyRequest') && canOp(p, 'readPharmacyItems'),
  /** Creation chooses products from the catalog and units of the chosen revision. */
  create: canOp(p, 'createRequestPharmacy') && canOp(p, 'readPharmacyCatalog') && canOp(p, 'readPharmacyConversions') && canOp(p, 'readPharmacyUnits'),
  /** One item: review, correction, cancellation, dependency, assignment, reservation (server FEFO) and its allocations. */
  item: canOp(p, 'readPharmacyRequest') && canOp(p, 'readPharmacyItems') && canOp(p, 'readPharmacyAllocations'),
  /** Preparations of an item (prepare, verify, issue). */
  preparation: canOp(p, 'readPharmacyRequest') && canOp(p, 'readPharmacyItems') && canOp(p, 'readPharmacyAllocations') && canOp(p, 'readPharmacyPreparations'),
  /** One handover: the issue, the receipt and the issued lines (returns). */
  handover: canOp(p, 'readPharmacyRequest') && canOp(p, 'readPharmacyHandover') && canOp(p, 'readPharmacyHandoverLines'),
  /** Request history. */
  history: canOp(p, 'readPharmacyHistory'),
  /** The catalog and the units. */
  catalog: canOp(p, 'readPharmacyCatalog') && canOp(p, 'readPharmacyUnits'),
  /** Catalog management (units, products, revisions) needs the units to choose from. */
  catalogAdmin: canOp(p, 'readPharmacyUnits') && (canOp(p, 'configureUnitPharmacy') || canOp(p, 'configureProductPharmacy') || canOp(p, 'publishProductPharmacy')),
  /** One revision and its conversions. */
  revision: canOp(p, 'readPharmacyRevision') && canOp(p, 'readPharmacyConversions'),
  /** Stock locations of one pharmacy department (and lot registration). */
  stock: canOp(p, 'readPharmacyLocations'),
  /** One location: availability, ledger, reconciliation and counts. */
  location: canOp(p, 'readPharmacyAvailability'),
  /** One lot at one location: its row, restrictions, counts and ledger. */
  lot: canOp(p, 'readPharmacyAvailability') && canOp(p, 'readPharmacyRestrictions'),
});
export type PharmacyScreenKey = keyof ReturnType<typeof pharmacyScreens>;

/** Entering the workspace home: at least one screen. */
export const canOpenPharmacyHome = (p: Perms): boolean => Object.values(pharmacyScreens(p)).some(Boolean);
