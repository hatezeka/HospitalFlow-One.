/**
 * Presentation authorization and perspectives of the Laboratory workspace
 * (P16.08-C).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`; every
 *    laboratory operation publishes ONE `ALL` code);
 *  - server-returned context where the audience depends on it (the Care
 *    team of the encounter, the order's laboratory department, the assigned
 *    technician, the author of a result version): the UI states the rule and
 *    the backend decides.
 *
 * Orderer / Care specimen handler / laboratory reviewer / technician /
 * verifier / releaser / acknowledger are NAMES OF PERSPECTIVES derived from
 * codes; no role label (DOCTOR, NURSE, LABORATORY_STAFF) is ever read. This
 * decides VISIBILITY only and fails closed; the backend authorizes every
 * request (docs/p16-08/LABORATORY_LIFECYCLE.md § 5).
 */
import { canOp, type Perms } from '../ops/ops-access';

/**
 * Perspectives, each from the code of the operation it needs:
 *  - orderReader      reads orders, items, specimens and processing (`laboratory.order.read`)
 *  - catalogReader    reads the department catalog and components (`laboratory.catalog.read`)
 *  - orderer          creates orders and adds items (`laboratory.order.create`)
 *  - canceller        cancels an item (`laboratory.order.cancel`)
 *  - specimenHandler  registers and collects specimens (`laboratory.specimen.register`)
 *  - courier          hands over and transfers (`laboratory.specimen.handover`)
 *  - receiver         receives specimens (`laboratory.specimen.receive`)
 *  - evaluator        accepts or rejects specimens (`laboratory.specimen.evaluate`)
 *  - reviewer         reviews orders and adds dependencies (`laboratory.order.review`)
 *  - coordinator      assigns processing (`laboratory.processing.assign`)
 *  - technician       executes processing (`laboratory.processing.execute`)
 *  - recorder         records and submits results (`laboratory.result.record`)
 *  - verifier         verifies another author's result (`laboratory.result.verify`)
 *  - releaser         releases a verified result (`laboratory.result.release`)
 *  - corrector        corrects an effective release (`laboratory.result.correct`)
 *  - resultReader     reads released results (`laboratory.result.read.released`)
 *  - acknowledger     acknowledges an effective release (`laboratory.result.acknowledge`)
 *  - closer           completes orders (`laboratory.order.complete`)
 *  - historyReader    order history and chain of custody (`laboratory.history.read`)
 */
export const LABORATORY_PERSPECTIVES = [
  'orderReader',
  'catalogReader',
  'orderer',
  'canceller',
  'specimenHandler',
  'courier',
  'receiver',
  'evaluator',
  'reviewer',
  'coordinator',
  'technician',
  'recorder',
  'verifier',
  'releaser',
  'corrector',
  'resultReader',
  'acknowledger',
  'closer',
  'historyReader',
] as const;
export type LaboratoryPerspective = (typeof LABORATORY_PERSPECTIVES)[number];

export function canLaboratoryPerspective(p: Perms, x: LaboratoryPerspective): boolean {
  switch (x) {
    case 'orderReader':
      return canOp(p, 'readLaboratoryOrders');
    case 'catalogReader':
      return canOp(p, 'readLaboratoryCatalog');
    case 'orderer':
      return canOp(p, 'createOrderLaboratory');
    case 'canceller':
      return canOp(p, 'cancelItemLaboratory');
    case 'specimenHandler':
      return canOp(p, 'registerSpecimenLaboratory');
    case 'courier':
      return canOp(p, 'handoverSpecimenLaboratory');
    case 'receiver':
      return canOp(p, 'receiveSpecimenLaboratory');
    case 'evaluator':
      return canOp(p, 'evaluateSpecimenLaboratory');
    case 'reviewer':
      return canOp(p, 'reviewOrderLaboratory');
    case 'coordinator':
      return canOp(p, 'assignProcessingLaboratory');
    case 'technician':
      return canOp(p, 'prepareProcessingLaboratory');
    case 'recorder':
      return canOp(p, 'recordResultLaboratory');
    case 'verifier':
      return canOp(p, 'verifyResultLaboratory');
    case 'releaser':
      return canOp(p, 'releaseResultLaboratory');
    case 'corrector':
      return canOp(p, 'correctResultLaboratory');
    case 'resultReader':
      return canOp(p, 'readLaboratoryReleases');
    case 'acknowledger':
      return canOp(p, 'acknowledgeResultLaboratory');
    case 'closer':
      return canOp(p, 'completeOrderLaboratory');
    case 'historyReader':
      return canOp(p, 'readLaboratoryHistory');
  }
}

export const laboratoryPerspectives = (p: Perms): LaboratoryPerspective[] => LABORATORY_PERSPECTIVES.filter((x) => canLaboratoryPerspective(p, x));

/** Screens of the workspace, each governed by the operation(s) it needs first. */
export const laboratoryScreens = (p: Perms) => ({
  /** The order list (paged, filterable). */
  orders: canOp(p, 'readLaboratoryOrders'),
  /** One order: its facts, items and specimens, and the order-level commands. */
  order: canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratoryItems'),
  /** Creation needs the department catalog to choose tests. */
  create: canOp(p, 'createOrderLaboratory') && canOp(p, 'readLaboratoryCatalog'),
  /** The catalog of one laboratory department. */
  catalog: canOp(p, 'readLaboratoryCatalog'),
  /** One item: task, assignment, dependencies, cancellation. */
  item: canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratoryItems'),
  /** Processing runs of an item (and the run commands). */
  processing: canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratoryItems') && canOp(p, 'readLaboratoryProcessing'),
  /** Result versions of an item (entry needs the components of the test revision). */
  results: canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratoryItems') && canOp(p, 'readLaboratoryVersions') && canOp(p, 'readLaboratoryComponents'),
  /** Specimen registration needs the order (version, patient, encounter) and its items. */
  registerSpecimen: canOp(p, 'registerSpecimenLaboratory') && canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratoryItems'),
  /** One specimen: located in the order's specimens; its custody chain when readable. */
  specimen: canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratorySpecimens'),
  /** Released results of an order (and the acknowledgement). */
  releases: canOp(p, 'readLaboratoryOrder') && canOp(p, 'readLaboratoryReleases'),
  /** Order history. */
  history: canOp(p, 'readLaboratoryHistory'),
});
export type LaboratoryScreenKey = keyof ReturnType<typeof laboratoryScreens>;

/** Entering the workspace home: at least one screen. */
export const canOpenLaboratoryHome = (p: Perms): boolean => Object.values(laboratoryScreens(p)).some(Boolean);
