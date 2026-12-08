/**
 * Presentation authorization and perspectives of the Radiology workspace
 * (P16.08-D).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`; the radiology
 *    operations publish `ALL` of one or two codes, and the report versions
 *    read publishes `ANY(radiology.report.record, radiology.report.verify)`);
 *  - server-returned context where the audience depends on it (the Care
 *    team of the encounter, the order's radiology department, the accepted
 *    operator, the assigned report author, the specialization of the
 *    revision): the UI states the rule and the backend decides.
 *
 * Orderer / Care preparer / reviewer / operator / scheduler / clearance /
 * reporter / verifier / releaser / acknowledger are NAMES OF PERSPECTIVES
 * derived from codes; no role label (DOCTOR, NURSE, RADIOLOGY_STAFF) is ever
 * read. This decides VISIBILITY only and fails closed; the backend
 * authorizes every request (docs/p16-08/RADIOLOGY_LIFECYCLE.md § 5).
 */
import { canOp, type Perms } from '../ops/ops-access';

/**
 * Perspectives, each from the operation it needs:
 *  - orderReader          reads orders and items (`radiology.request.read`)
 *  - catalogReader        reads the department catalog and revisions (`radiology.catalog.read`)
 *  - catalogManager       configures types and publishes revisions (`radiology.catalog.manage`)
 *  - orderer              creates orders (`radiology.request.create`)
 *  - canceller            cancels an unstarted item (`radiology.request.cancel`)
 *  - reviewer             reviews ordered items (`radiology.request.review`)
 *  - operatorCoordinator  offers the operator assignment (`radiology.examination.assign`)
 *  - operator             responds to the offer (`radiology.examination.accept`)
 *  - scheduler            schedules on a canonical reservation (`radiology.schedule.create` + `radiology.equipment.reserve`)
 *  - rescheduler          reschedules, cancels or records a missed schedule (`radiology.schedule.reschedule`)
 *  - preparer             records preparation evidence (`radiology.preparation.record`)
 *  - clearance            records the human clearance (`radiology.examination.authorize`)
 *  - arrivalConfirmer     confirms the arrival (`radiology.arrival.confirm`)
 *  - transportCoordinator links the transport plans (`radiology.transport.coordinate`)
 *  - executor             starts the examination (`radiology.examination.execute`)
 *  - completer            completes or records the interruption (`radiology.examination.complete`)
 *  - studyRegistrar       registers study metadata (`radiology.study.register`)
 *  - reporterCoordinator  assigns the report author (`radiology.report.assign`)
 *  - reporter             records and submits report versions (`radiology.report.record`)
 *  - verifier             verifies another author's version (`radiology.report.verify`)
 *  - releaser             releases a verified version (`radiology.report.release`)
 *  - corrector            corrects an effective release (`radiology.report.correct`)
 *  - reportReader         reads released reports (`radiology.report.read.released`)
 *  - acknowledger         acknowledges an effective release (`radiology.report.acknowledge`)
 *  - closer               closes resolved orders (`radiology.request.complete`)
 *  - historyReader        order history, schedules and transport links (`radiology.history.read`)
 */
export const RADIOLOGY_PERSPECTIVES = [
  'orderReader',
  'catalogReader',
  'catalogManager',
  'orderer',
  'canceller',
  'reviewer',
  'operatorCoordinator',
  'operator',
  'scheduler',
  'rescheduler',
  'preparer',
  'clearance',
  'arrivalConfirmer',
  'transportCoordinator',
  'executor',
  'completer',
  'studyRegistrar',
  'reporterCoordinator',
  'reporter',
  'verifier',
  'releaser',
  'corrector',
  'reportReader',
  'acknowledger',
  'closer',
  'historyReader',
] as const;
export type RadiologyPerspective = (typeof RADIOLOGY_PERSPECTIVES)[number];

export function canRadiologyPerspective(p: Perms, x: RadiologyPerspective): boolean {
  switch (x) {
    case 'orderReader':
      return canOp(p, 'readRadiologyOrders');
    case 'catalogReader':
      return canOp(p, 'readRadiologyCatalog');
    case 'catalogManager':
      return canOp(p, 'configureExaminationRadiology');
    case 'orderer':
      return canOp(p, 'createOrderRadiology');
    case 'canceller':
      return canOp(p, 'cancelItemRadiology');
    case 'reviewer':
      return canOp(p, 'reviewItemRadiology');
    case 'operatorCoordinator':
      return canOp(p, 'assignOperatorRadiology');
    case 'operator':
      return canOp(p, 'respondAssignmentRadiology');
    case 'scheduler':
      return canOp(p, 'scheduleExamRadiology');
    case 'rescheduler':
      return canOp(p, 'cancelScheduleRadiology');
    case 'preparer':
      return canOp(p, 'recordPreparationRadiology');
    case 'clearance':
      return canOp(p, 'recordClearanceRadiology');
    case 'arrivalConfirmer':
      return canOp(p, 'confirmArrivalRadiology');
    case 'transportCoordinator':
      return canOp(p, 'linkTransportRadiology');
    case 'executor':
      return canOp(p, 'startExamRadiology');
    case 'completer':
      return canOp(p, 'endExamRadiology');
    case 'studyRegistrar':
      return canOp(p, 'registerStudyRadiology');
    case 'reporterCoordinator':
      return canOp(p, 'assignReporterRadiology');
    case 'reporter':
      return canOp(p, 'recordReportRadiology');
    case 'verifier':
      return canOp(p, 'verifyReportRadiology');
    case 'releaser':
      return canOp(p, 'releaseReportRadiology');
    case 'corrector':
      return canOp(p, 'correctReportRadiology');
    case 'reportReader':
      return canOp(p, 'readRadiologyReleases');
    case 'acknowledger':
      return canOp(p, 'acknowledgeReportRadiology');
    case 'closer':
      return canOp(p, 'closeOrderRadiology');
    case 'historyReader':
      return canOp(p, 'readRadiologyHistory');
  }
}

export const radiologyPerspectives = (p: Perms): RadiologyPerspective[] => RADIOLOGY_PERSPECTIVES.filter((x) => canRadiologyPerspective(p, x));

const orderView = (p: Perms) => canOp(p, 'readRadiologyOrder') && canOp(p, 'readRadiologyItems');

/** Screens of the workspace, each governed by the operation(s) it needs first. */
export const radiologyScreens = (p: Perms) => ({
  /** The order list (paged, filterable). */
  orders: canOp(p, 'readRadiologyOrders'),
  /** One order: its facts, items and the order-level commands. */
  order: orderView(p),
  /** Creation needs the department catalog to choose examination types. */
  create: canOp(p, 'createOrderRadiology') && canOp(p, 'readRadiologyCatalog'),
  /** The active catalog of one radiology department. */
  catalog: canOp(p, 'readRadiologyCatalog'),
  /** Catalog administration: configure a type or publish a revision (both read the catalog for the type version). */
  catalogAdmin: (canOp(p, 'configureExaminationRadiology') || canOp(p, 'publishExaminationRadiology')) && canOp(p, 'readRadiologyCatalog'),
  /** One immutable revision and its preparation requirements. */
  revision: canOp(p, 'readRadiologyRevision'),
  /** One item: review, cancellation, responsibility, its schedules. */
  item: orderView(p),
  /** Scheduling / rescheduling: the equipment candidates of the interval and the reservation commands. */
  scheduleForm: orderView(p) && canOp(p, 'readRadiologyCandidates') && (canOp(p, 'scheduleExamRadiology') || canOp(p, 'rescheduleExamRadiology')),
  /** One schedule: located in the item's schedules (bounded scan); preparation, arrival, transport, execution. */
  schedule: orderView(p) && canOp(p, 'readRadiologySchedules'),
  /** Report versions of an item (author or verifier perspective). */
  report: orderView(p) && canOp(p, 'readRadiologyVersions'),
  /** Released reports of an order (and the acknowledgement). */
  releases: canOp(p, 'readRadiologyOrder') && canOp(p, 'readRadiologyReleases'),
  /** Order history. */
  history: canOp(p, 'readRadiologyHistory'),
});
export type RadiologyScreenKey = keyof ReturnType<typeof radiologyScreens>;

/** Entering the workspace home: at least one screen. */
export const canOpenRadiologyHome = (p: Perms): boolean => Object.values(radiologyScreens(p)).some(Boolean);
