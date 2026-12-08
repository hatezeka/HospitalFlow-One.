/**
 * Labelled MOCK: the Nutrition module (P16.08-F) of the shared services
 * backend — the 45 operations under `/api/v1/hospitals/nutrition` of the
 * pinned P15 contract.
 *
 * Rules come from the narrative documents of the verified P15 extraction,
 * cited as [NS] = nutrition-services.md and [NAPI] =
 * nutrition-management-api.md. Every rule the narrative does not state is
 * marked `MOCK assumption N` here and listed in
 * docs/p16-08/NUTRITION_LIFECYCLE.md § 6.
 *
 * SERVER-SIDE HERE, never in the client: eligibility ([NS] § Vlerësimi, six
 * outcomes), capacity and committed portions ([NS] § Periudhat, `HELD` /
 * `RELEASED` / `ISSUED` / `RETAINED`), the patient context version and the
 * currency of preparation evidence, destination checks.
 *
 * It is NOT PostgreSQL: no real concurrency, authorization, RLS or clinical
 * validation is proven. Synthetic identifiers (`5e760000-`) and synthetic
 * catalog entries only ("SYN-MEAL-A", "SYN_ALLERGEN_A"): no real food,
 * allergen, diet, person, patient or place. Nothing here recommends,
 * substitutes or prescribes a diet; nothing records consumption.
 */
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { fixedId, type Ctx, type Handler, type Reply, type ServicesCore, type StaffRow } from './core';
import { IT } from './transport';

const N = (n: string) => fixedId('nutrition', n);

export const NU_PREFIX = '/api/v1/hospitals/nutrition';

/** The synthetic world of the Nutrition scenarios (identifiers only). Hospitals are shared with the other areas. */
export const NU = {
  h1: IT.h1,
  h2: IT.h2,
  nutDept: N('d01'),
  nutDept2: N('d02'),
  wardA: N('d11'),
  nutDeptH2: N('d91'),
  wardH2: N('d92'),
  // staff
  doctorA: N('a0d01'),
  doctorOff: N('a0d02'),
  nurseA: N('a0e01'),
  cookA: N('c0f01'),
  cookB: N('c0f02'),
  cookOther: N('c0f21'),
  admin: N('ad001'),
  deptAdmin: N('ad002'),
  doctorH2: N('a0d91'),
  cookH2: N('c0f91'),
  // Care (synthetic patients, encounters, rooms, placements)
  patient1: N('fa001'),
  encounter1: N('fe001'),
  patient2: N('fa002'),
  encounter2: N('fe002'),
  patientH2: N('fa091'),
  encounterH2: N('fe091'),
  room1: N('f1001'),
  room2: N('f1002'),
  roomH2: N('f1091'),
  placement1: N('f2001'),
  placement2: N('f2002'),
  placementH2: N('f2091'),
  specDiet: N('5a001'),
  specDietH2: N('5a091'),
  // catalog
  allergenA: N('e0a01'),
  allergenB: N('e0a02'),
  allergenH2: N('e0a91'),
  ingredientA: N('e1a01'),
  ingredientB: N('e1a02'),
  ingredientRevA: N('e2a01'),
  ingredientRevB: N('e2a02'),
  dietStandard: N('e3a01'),
  dietSoft: N('e3a02'),
  dietH2: N('e3a91'),
  mealA: N('e4a01'),
  mealB: N('e4a02'),
  mealC: N('e4a03'),
  mealH2: N('e4a91'),
  mealRevA: N('e5a01'),
  mealRevB: N('e5a02'),
  mealRevC: N('e5a03'),
  mealRevH2: N('e5a91'),
  // service periods and offers (service date 2027-05-10, hospital time Europe/Berlin)
  lunch: N('b1001'),
  dinner: N('b1002'),
  lunchH2: N('b1091'),
  offerA: N('b2001'),
  offerB: N('b2002'),
  offerC: N('b2003'),
  offerDinnerA: N('b2004'),
  offerH2: N('b2091'),
  // seeded patient context
  diet1: N('7a001'),
  serviceDate: '2027-05-10',
} as const;

const nu = (x: string) => `nutrition.${x}`;
/** The narrative role matrix ([NS] § Lejet e shtuara), as permission codes. */
export const NU_CODES = {
  hospitalAdmin: ['catalog.read', 'catalog.manage', 'ingredient.manage', 'allergen.manage', 'policy.manage', 'menu.manage', 'capacity.manage', 'capacity.read'].map(nu),
  departmentAdmin: ['catalog.read', 'menu.manage', 'capacity.manage', 'capacity.read'].map(nu),
  patient: ['catalog.read', 'context.read', 'allergy.report', 'preference.manage', 'request.create.self', 'request.read', 'request.modify', 'request.cancel', 'delivery.confirm', 'exception.report', 'history.read'].map(nu),
  doctor: ['catalog.read', 'context.read', 'allergy.report', 'request.create.assisted', 'request.read', 'request.modify', 'request.cancel', 'exception.report', 'history.read', 'diet.authorize', 'restriction.manage', 'allergy.verify'].map(nu),
  nurse: ['catalog.read', 'context.read', 'allergy.report', 'request.create.assisted', 'request.read', 'request.modify', 'request.cancel', 'delivery.confirm', 'exception.report', 'history.read'].map(nu),
  staff: [
    'catalog.read',
    'capacity.read',
    'request.read',
    'request.review',
    'allocation.reserve',
    'allocation.release',
    'task.assign',
    'task.accept',
    'preparation.record',
    'preparation.verify',
    'delivery.issue',
    'delivery.record',
    'exception.report',
    'exception.resolve',
    'request.complete',
    'history.read',
  ].map(nu),
} as const;

const at = (codes: readonly string[]) => ({ [NU.h1]: codes });
/** Synthetic actors (codes + staff identity; a patient actor has no staff identity and is linked by name — MOCK assumption 1). */
export const NU_ACTORS = {
  doctorA: { name: 'nu-doctor-a', codes: at(NU_CODES.doctor), staffId: NU.doctorA },
  /** A doctor of the same hospital outside the Care team of the synthetic encounters. */
  doctorOff: { name: 'nu-doctor-off', codes: at(NU_CODES.doctor), staffId: NU.doctorOff },
  nurseA: { name: 'nu-nurse-a', codes: at(NU_CODES.nurse), staffId: NU.nurseA },
  cookA: { name: 'nu-cook-a', codes: at(NU_CODES.staff), staffId: NU.cookA },
  cookB: { name: 'nu-cook-b', codes: at(NU_CODES.staff), staffId: NU.cookB },
  /** Nutrition staff of ANOTHER nutrition department of h1. */
  cookOther: { name: 'nu-cook-other', codes: at(NU_CODES.staff), staffId: NU.cookOther },
  admin: { name: 'nu-admin', codes: at(NU_CODES.hospitalAdmin), staffId: NU.admin },
  departmentAdmin: { name: 'nu-department-admin', codes: at(NU_CODES.departmentAdmin), staffId: NU.deptAdmin },
  /** The verified, linked patient of encounter 1 (no staff identity). */
  patient1: { name: 'nu-patient-1', codes: at(NU_CODES.patient) },
  /** The linked patient of encounter 2. */
  patient2: { name: 'nu-patient-2', codes: at(NU_CODES.patient) },
  doctorH2: { name: 'nu-doctor-h2', codes: { [NU.h2]: NU_CODES.doctor }, staffId: NU.doctorH2 },
  cookH2: { name: 'nu-cook-h2', codes: { [NU.h2]: NU_CODES.staff }, staffId: NU.cookH2 },
  /** A member of h1 without any nutrition code. */
  none: { name: 'nu-none', codes: at([]), staffId: NU.doctorA },
} as const;

// ---------------------------------------------------------------- state rows

type Decl = 'PRESENT' | 'ABSENT' | 'POSSIBLE' | 'CROSS_CONTACT' | 'UNKNOWN';
const EXPOSURE: readonly Decl[] = ['PRESENT', 'POSSIBLE', 'CROSS_CONTACT'];
type CodeRow = { id: string; hospitalId: string; code: string; label: string };
type IngredientRow = { ingredientId: string; hospitalId: string; code: string; version: number; revisions: string[] };
type IngredientRevRow = { revisionId: string; ingredientId: string; revision: number; label: string; declarationsComplete: boolean; allergens: Map<string, Decl> };
type MealRow = { mealId: string; hospitalId: string; code: string; active: boolean; version: number; revisions: string[] };
type MealRevRow = {
  revisionId: string;
  mealId: string;
  revision: number;
  label: string;
  categoryCode: string;
  textureCode: string;
  compositionComplete: boolean;
  declarationsComplete: boolean;
  ingredientRevisionIds: string[];
  dietIds: string[];
  allergens: Map<string, Decl>;
};
type PeriodRow = { serviceId: string; hospitalId: string; departmentId: string; serviceDate: string; periodCode: string; startsAt: string; endsAt: string; active: boolean; version: number };
type OfferRow = { offerId: string; serviceId: string; mealRevisionId: string; capacity: number; committed: number; historical: number; active: boolean; version: number };
type DietAuthRow = { authorizationId: string; hospitalId: string; patientId: string; encounterId: string; dietId: string; revision: number; validFrom: string; validUntil: string | null; supersededAt: string | null; priorId: string | null };
type RestrictionRow = {
  restrictionId: string;
  hospitalId: string;
  patientId: string;
  encounterId: string;
  kind: string;
  ingredientId: string | null;
  allergenId: string | null;
  policyCode: string | null;
  validFrom: string;
  validUntil: string | null;
  revokedAt: string | null;
  priorId: string | null;
};
type EvidenceRow = { evidenceId: string; status: string; source: string; revision: number; priorId: string | null; recordedAt: string };
type SensitivityRow = { sensitivityId: string; hospitalId: string; patientId: string; encounterId: string; allergenId: string | null; kind: string; currentStatus: string; evidence: EvidenceRow[] };
type PreparationRow = {
  preparationId: string;
  selectionId: string;
  reservationId: string;
  revision: number;
  portions: number;
  contextVersion: number;
  preparedByStaffId: string;
  preparedAt: string;
  approved: boolean | null;
  rejectionReason: string | null;
  verifiedByStaffId: string | null;
  verifiedAt: string | null;
};
type ReservationRow = { reservationId: string; offerId: string; portions: number; state: 'HELD' | 'RELEASED' | 'ISSUED' | 'RETAINED' };
type IssueRow = { issueId: string; preparationId: string; roomId: string; issuedByStaffId: string; issuedAt: string; portions: number };
type DeliveryRow = { deliveryId: string; issueId: string; deliveredByStaffId: string; deliveredAt: string; accepted: boolean | null; reportedPortions: number | null; receivedAt: string | null; receivedByStaffId: string | null; receiptSource: string | null };
type ExceptionRow = { exceptionId: string; reason: string; reportedBy: string; open: boolean };
type RequestRow = {
  requestId: string;
  hospitalId: string;
  patientId: string;
  encounterId: string;
  serviceId: string;
  departmentId: string;
  requesterSource: 'PATIENT' | 'CARE';
  version: number;
  requestStatus: string;
  taskStatus: string;
  slotReleased: boolean;
  selectionId: string;
  selectionRevision: number;
  offerId: string;
  portions: number;
  preferenceId: string | null;
  reviewApproved: boolean | null;
  assignment: { assignmentId: string; staffId: string; accepted: boolean | null } | null;
  reservation: ReservationRow | null;
  preparations: PreparationRow[];
  issue: IssueRow | null;
  delivery: DeliveryRow | null;
  exceptions: ExceptionRow[];
  history: { eventType: string; resourceId: string; recordedAt: string }[];
  createdSeq: number;
};

export function installNutrition(core: ServicesCore) {
  const { shared } = core;
  const { id, tick, now, resource, error, invalid, notFound, conflict, stale, page, actorStaff, actor } = core.kit;
  const forbidden = () => error(403, 'PERMISSION_DENIED');
  const result = (field: string, value: string): Reply => resource({ [field]: value });
  const SEEDED_AT = '2027-05-01T06:00:00.000Z';

  // ---------------------------------------------------------------- seed
  shared.zones[NU.h1] ??= 'Europe/Berlin';
  shared.zones[NU.h2] ??= 'Asia/Tokyo';
  const nutritionDepartments = new Map<string, string>([
    [NU.nutDept, NU.h1],
    [NU.nutDept2, NU.h1],
    [NU.nutDeptH2, NU.h2],
  ]);
  const staffRow = (hospitalId: string, staffId: string, staffCode: string, departmentId: string): StaffRow => ({ hospitalId, staffId, staffCode, departmentId, active: true, transportWorker: false });
  /** Nutrition staff of their department (identifier flag only; never a role grant on the client). */
  const cooks = new Set<string>([NU.cookA, NU.cookB, NU.cookOther, NU.cookH2]);
  /** Hospital-wide catalog administrators and department administrators (MOCK assumption 3). */
  const hospitalAdmins = new Set<string>([NU.admin]);
  const departmentAdmins = new Set<string>([NU.deptAdmin]);
  /** Professionals holding the clinical specialization a hospital's policy names ([NS] § Autoriteti dietik). */
  const specializations = new Map<string, string>([
    [NU.doctorA, NU.specDiet],
    [NU.doctorOff, NU.specDiet],
    [NU.doctorH2, NU.specDietH2],
  ]);
  const policies = new Map<string, string>([
    [NU.h1, NU.specDiet],
    [NU.h2, NU.specDietH2],
  ]);
  for (const s of [
    staffRow(NU.h1, NU.doctorA, 'NDR-A1', NU.wardA),
    staffRow(NU.h1, NU.doctorOff, 'NDR-A2', NU.wardA),
    staffRow(NU.h1, NU.nurseA, 'NNR-A1', NU.wardA),
    staffRow(NU.h1, NU.cookA, 'NCK-A1', NU.nutDept),
    staffRow(NU.h1, NU.cookB, 'NCK-A2', NU.nutDept),
    staffRow(NU.h1, NU.cookOther, 'NCK-B1', NU.nutDept2),
    staffRow(NU.h1, NU.admin, 'NAD-A1', NU.nutDept),
    staffRow(NU.h1, NU.deptAdmin, 'NAD-A2', NU.nutDept),
    staffRow(NU.h2, NU.doctorH2, 'NDR-H2', NU.wardH2),
    staffRow(NU.h2, NU.cookH2, 'NCK-H2', NU.nutDeptH2),
  ])
    shared.staff.set(s.staffId, s);
  /** MOCK assumption 1: a patient actor is linked to exactly one patient record by its synthetic name. */
  const patientLinks = new Map<string, string>([
    [NU_ACTORS.patient1.name, NU.patient1],
    [NU_ACTORS.patient2.name, NU.patient2],
  ]);
  for (const [encounterId, patientId, hospitalId, reference, team] of [
    [NU.encounter1, NU.patient1, NU.h1, 'SYN-NU-001', [NU.doctorA, NU.nurseA]],
    [NU.encounter2, NU.patient2, NU.h1, 'SYN-NU-002', [NU.doctorA, NU.nurseA]],
    [NU.encounterH2, NU.patientH2, NU.h2, 'SYN-NU-H2', [NU.doctorH2]],
  ] as const) {
    shared.encounters.set(encounterId, { hospitalId, encounterId, patientId, active: true, patientReference: reference });
    shared.careTeams.set(encounterId, new Set(team));
  }
  for (const [roomId, hospitalId, departmentId] of [
    [NU.room1, NU.h1, NU.wardA],
    [NU.room2, NU.h1, NU.wardA],
    [NU.roomH2, NU.h2, NU.wardH2],
  ] as const)
    shared.rooms.set(roomId, { hospitalId, roomId, departmentId, active: true });
  for (const [locationId, hospitalId, patientId, encounterId, departmentId, roomId] of [
    [NU.placement1, NU.h1, NU.patient1, NU.encounter1, NU.wardA, NU.room1],
    [NU.placement2, NU.h1, NU.patient2, NU.encounter2, NU.wardA, NU.room2],
    [NU.placementH2, NU.h2, NU.patientH2, NU.encounterH2, NU.wardH2, NU.roomH2],
  ] as const)
    shared.placements.set(locationId, { hospitalId, locationId, patientId, encounterId, departmentId, roomId, bedId: null, active: true });

  const allergens = new Map<string, CodeRow>();
  const diets = new Map<string, CodeRow>();
  for (const [m, rows] of [
    [
      allergens,
      [
        [NU.allergenA, NU.h1, 'SYN_ALLERGEN_A', 'Synthetic allergen A'],
        [NU.allergenB, NU.h1, 'SYN_ALLERGEN_B', 'Synthetic allergen B'],
        [NU.allergenH2, NU.h2, 'SYN_ALLERGEN_A', 'Synthetic allergen A'],
      ],
    ],
    [
      diets,
      [
        [NU.dietStandard, NU.h1, 'SYN_DIET_STANDARD', 'Synthetic standard diet'],
        [NU.dietSoft, NU.h1, 'SYN_DIET_SOFT', 'Synthetic soft diet'],
        [NU.dietH2, NU.h2, 'SYN_DIET_STANDARD', 'Synthetic standard diet'],
      ],
    ],
  ] as const)
    for (const [rowId, hospitalId, code, label] of rows) m.set(rowId, { id: rowId, hospitalId, code, label });

  const ingredients = new Map<string, IngredientRow>();
  const ingredientRevisions = new Map<string, IngredientRevRow>();
  const seedIngredient = (ingredientId: string, hospitalId: string, code: string, revisionId: string, label: string, allergenDecl: [string, Decl][]) => {
    ingredients.set(ingredientId, { ingredientId, hospitalId, code, version: 1, revisions: [revisionId] });
    ingredientRevisions.set(revisionId, { revisionId, ingredientId, revision: 1, label, declarationsComplete: true, allergens: new Map(allergenDecl) });
  };
  seedIngredient(NU.ingredientA, NU.h1, 'SYN_INGREDIENT_A', NU.ingredientRevA, 'SYN-INGREDIENT-A', [
    [NU.allergenA, 'ABSENT'],
    [NU.allergenB, 'ABSENT'],
  ]);
  seedIngredient(NU.ingredientB, NU.h1, 'SYN_INGREDIENT_B', NU.ingredientRevB, 'SYN-INGREDIENT-B', [
    [NU.allergenA, 'PRESENT'],
    [NU.allergenB, 'ABSENT'],
  ]);

  const meals = new Map<string, MealRow>();
  const mealRevisions = new Map<string, MealRevRow>();
  const seedMeal = (mealId: string, hospitalId: string, code: string, revisionId: string, label: string, over: Partial<MealRevRow>) => {
    meals.set(mealId, { mealId, hospitalId, code, active: true, version: 1, revisions: [revisionId] });
    mealRevisions.set(revisionId, {
      revisionId,
      mealId,
      revision: 1,
      label,
      categoryCode: 'SYN_CATEGORY_MAIN',
      textureCode: 'SYN_TEXTURE_REGULAR',
      compositionComplete: true,
      declarationsComplete: true,
      ingredientRevisionIds: [],
      dietIds: [],
      allergens: new Map(),
      ...over,
    });
  };
  // A: fully declared, allergen A and B explicitly ABSENT (meal and ingredient).
  seedMeal(NU.mealA, NU.h1, 'SYN_MEAL_A', NU.mealRevA, 'SYN-MEAL-A', {
    ingredientRevisionIds: [NU.ingredientRevA],
    dietIds: [NU.dietStandard, NU.dietSoft],
    allergens: new Map<string, Decl>([
      [NU.allergenA, 'ABSENT'],
      [NU.allergenB, 'ABSENT'],
    ]),
  });
  // B: ingredient B declares allergen A PRESENT.
  seedMeal(NU.mealB, NU.h1, 'SYN_MEAL_B', NU.mealRevB, 'SYN-MEAL-B', {
    ingredientRevisionIds: [NU.ingredientRevB],
    dietIds: [NU.dietStandard],
    allergens: new Map<string, Decl>([
      [NU.allergenA, 'PRESENT'],
      [NU.allergenB, 'ABSENT'],
    ]),
  });
  // C: declarations not complete (allergen A UNKNOWN on the meal).
  seedMeal(NU.mealC, NU.h1, 'SYN_MEAL_C', NU.mealRevC, 'SYN-MEAL-C', {
    declarationsComplete: false,
    ingredientRevisionIds: [NU.ingredientRevA],
    dietIds: [NU.dietStandard],
    allergens: new Map<string, Decl>([[NU.allergenA, 'UNKNOWN']]),
  });
  seedMeal(NU.mealH2, NU.h2, 'SYN_MEAL_A', NU.mealRevH2, 'SYN-MEAL-H2', { dietIds: [NU.dietH2] });

  const periods = new Map<string, PeriodRow>();
  for (const [serviceId, hospitalId, departmentId, periodCode, startsAt, endsAt] of [
    [NU.lunch, NU.h1, NU.nutDept, 'SYN_LUNCH', '2027-05-10T10:00:00.000Z', '2027-05-10T12:00:00.000Z'],
    [NU.dinner, NU.h1, NU.nutDept, 'SYN_DINNER', '2027-05-10T16:00:00.000Z', '2027-05-10T18:00:00.000Z'],
    [NU.lunchH2, NU.h2, NU.nutDeptH2, 'SYN_LUNCH', '2027-05-10T03:00:00.000Z', '2027-05-10T05:00:00.000Z'],
  ] as const)
    periods.set(serviceId, { serviceId, hospitalId, departmentId, serviceDate: NU.serviceDate, periodCode, startsAt, endsAt, active: true, version: 1 });
  const offers = new Map<string, OfferRow>();
  for (const [offerId, serviceId, mealRevisionId, capacity] of [
    [NU.offerA, NU.lunch, NU.mealRevA, 3],
    [NU.offerB, NU.lunch, NU.mealRevB, 5],
    [NU.offerC, NU.lunch, NU.mealRevC, 5],
    [NU.offerDinnerA, NU.dinner, NU.mealRevA, 2],
    [NU.offerH2, NU.lunchH2, NU.mealRevH2, 5],
  ] as const)
    offers.set(offerId, { offerId, serviceId, mealRevisionId, capacity, committed: 0, historical: 0, active: true, version: 1 });

  /** Patient context versions ([NS] § Vlerësimi: per patient of the hospital). */
  const contextVersions = new Map<string, number>([
    [NU.patient1, 1],
    [NU.patient2, 0],
    [NU.patientH2, 0],
  ]);
  const dietAuths = new Map<string, DietAuthRow>();
  // Patient 1 holds a standard-diet authorization; patient 2 holds none (AUTHORIZATION_EXPIRED until a doctor authorizes).
  dietAuths.set(NU.diet1, { authorizationId: NU.diet1, hospitalId: NU.h1, patientId: NU.patient1, encounterId: NU.encounter1, dietId: NU.dietStandard, revision: 1, validFrom: SEEDED_AT, validUntil: null, supersededAt: null, priorId: null });
  const restrictions = new Map<string, RestrictionRow>();
  const sensitivities = new Map<string, SensitivityRow>();
  const preferences = new Map<string, { preferenceId: string; patientId: string; mealId: string; choice: string }>();
  const requests = new Map<string, RequestRow>();
  let requestSeq = 0;

  // ---------------------------------------------------------------- context helpers
  const staffOf = (ctx: Ctx) => actorStaff(ctx.hospitalId);
  const linkedPatient = (ctx: Ctx): string | null => {
    const p = patientLinks.get(ctx.actor.name);
    const e = p ? [...shared.encounters.values()].find((x) => x.patientId === p) : undefined;
    return p && e && e.hospitalId === ctx.hospitalId ? p : null;
  };
  const encounterIn = (ctx: Ctx, patientId: string, encounterId: string) => {
    const e = shared.encounters.get(encounterId);
    return e && e.hospitalId === ctx.hospitalId && e.patientId === patientId ? e : null;
  };
  const isCare = (s: StaffRow | null, encounterId: string): s is StaffRow => !!s && (shared.careTeams.get(encounterId)?.has(s.staffId) ?? false);
  const isCook = (s: StaffRow | null, departmentId: string): s is StaffRow => !!s && cooks.has(s.staffId) && s.departmentId === departmentId;
  /** Clinical authority: a Care-team doctor with the specialization the hospital's policy names, never for their own record ([NS]). */
  const isClinician = (ctx: Ctx, encounterId: string) => {
    const s = staffOf(ctx);
    return isCare(s, encounterId) && specializations.get(s.staffId) === policies.get(ctx.hospitalId);
  };
  /** MOCK assumption 4: the patient context is visible to the linked patient and the encounter's Care team; otherwise 404. */
  const seesContext = (ctx: Ctx, patientId: string, encounterId: string) => linkedPatient(ctx) === patientId || isCare(staffOf(ctx), encounterId);
  /** MOCK assumption 4: a request is visible to its linked patient, its Care team and the nutrition staff of its department; otherwise 404. */
  const sees = (ctx: Ctx, r: RequestRow) => linkedPatient(ctx) === r.patientId || isCare(staffOf(ctx), r.encounterId) || isCook(staffOf(ctx), r.departmentId);
  const requestIn = (ctx: Ctx, requestId: string | undefined) => {
    const r = requestId ? requests.get(requestId) : undefined;
    return r && r.hospitalId === ctx.hospitalId ? r : null;
  };
  const instantMs = (s: string) => Date.parse(s);
  const placementRoom = (encounterId: string) => [...shared.placements.values()].find((p) => p.encounterId === encounterId && p.active)?.roomId ?? null;
  const contextOf = (patientId: string) => contextVersions.get(patientId) ?? 0;
  const append = (r: RequestRow, eventType: string, resourceId: string) => r.history.push({ eventType, resourceId, recordedAt: tick() });
  /**
   * A change of diet, restriction or sensitivity advances the patient context ([NS] § Vlerësimi) and marks every open request of
   * the patient. MOCK assumption 5: the mark is a `nutrition.context.changed` event that also raises the request version.
   */
  const contextChanged = (patientId: string) => {
    contextVersions.set(patientId, contextOf(patientId) + 1);
    for (const r of requests.values())
      if (r.patientId === patientId && r.requestStatus === 'OPEN') {
        r.version += 1;
        append(r, 'nutrition.context.changed', r.requestId);
      }
  };

  // ---------------------------------------------------------------- eligibility (server side; the client only shows it)
  const active = <T extends { validFrom: string; validUntil: string | null }>(x: T, t: number) => instantMs(x.validFrom) <= t && (x.validUntil === null || t < instantMs(x.validUntil));
  /**
   * [NS] § Vlerësimi, six outcomes. MOCK assumption 6 (precedence; the narrative lists the outcomes, not an order):
   * UNAVAILABLE, AUTHORIZATION_EXPIRED, CONFLICT (undisputed), REVIEW_REQUIRED, MISSING_INFORMATION, NO_KNOWN_CONFLICT.
   */
  function evaluate(hospitalId: string, patientId: string, encounterId: string, offerId: string): string {
    const o = offers.get(offerId);
    const p = o ? periods.get(o.serviceId) : undefined;
    const m = o ? mealRevisions.get(o.mealRevisionId) : undefined;
    const e = shared.encounters.get(encounterId);
    const t = now();
    if (!o || !p || !m || !o.active || !p.active || p.hospitalId !== hospitalId || !e || !e.active || t >= instantMs(p.endsAt)) return 'UNAVAILABLE';
    // The same authorization must cover the check instant and the start of the period ([NS] § Autoriteti dietik).
    const start = Math.max(t, instantMs(p.startsAt));
    const auth = [...dietAuths.values()].find((d) => d.patientId === patientId && d.supersededAt === null && active(d, t) && active(d, start));
    if (!auth) return 'AUTHORIZATION_EXPIRED';
    const declOf = (allergenId: string): Decl[] => [m.allergens.get(allergenId) ?? 'UNKNOWN', ...m.ingredientRevisionIds.map((x) => ingredientRevisions.get(x)?.allergens.get(allergenId) ?? 'UNKNOWN')];
    const exposed = (allergenId: string) => declOf(allergenId).some((d) => EXPOSURE.includes(d));
    const undocumented = (allergenId: string) => declOf(allergenId).some((d) => d === 'UNKNOWN');
    const liveRestrictions = [...restrictions.values()].filter((x) => x.patientId === patientId && x.revokedAt === null && active(x, t));
    const liveSensitivities = [...sensitivities.values()].filter((x) => x.patientId === patientId && x.currentStatus !== 'RESOLVED');
    const ingredientIds = m.ingredientRevisionIds.map((x) => ingredientRevisions.get(x)?.ingredientId);
    let conflict_ = !m.dietIds.includes(auth.dietId);
    for (const x of liveRestrictions) {
      if (x.kind === 'ORAL_HOLD') conflict_ = true;
      if (x.kind === 'INGREDIENT' && ingredientIds.includes(x.ingredientId ?? '')) conflict_ = true;
      if (x.kind === 'ALLERGEN' && x.allergenId && exposed(x.allergenId)) conflict_ = true;
      if (x.kind === 'CATEGORY' && x.policyCode === m.categoryCode) conflict_ = true;
      if (x.kind === 'TEXTURE' && x.policyCode !== m.textureCode) conflict_ = true;
    }
    let review = false;
    for (const x of liveSensitivities) {
      if (x.allergenId === null) review = true;
      else if (exposed(x.allergenId)) {
        if (x.currentStatus === 'DISPUTED') review = true;
        else conflict_ = true;
      }
    }
    if (conflict_) return 'CONFLICT';
    if (review) return 'REVIEW_REQUIRED';
    const relevant = [...liveSensitivities.map((x) => x.allergenId), ...liveRestrictions.map((x) => x.allergenId)].filter((x): x is string => !!x);
    if (!m.compositionComplete || !m.declarationsComplete || relevant.some(undocumented)) return 'MISSING_INFORMATION';
    return 'NO_KNOWN_CONFLICT';
  }
  const eligibilityOf = (r: RequestRow) => evaluate(r.hospitalId, r.patientId, r.encounterId, r.offerId);
  const available = (o: OfferRow) => o.capacity - o.committed;

  // ---------------------------------------------------------------- projections
  const currentPreparation = (r: RequestRow) => r.preparations[r.preparations.length - 1] ?? null;
  const verificationCurrent = (r: RequestRow) => {
    const x = currentPreparation(r);
    return !!x && x.approved === true && x.contextVersion === contextOf(r.patientId);
  };
  const openException = (r: RequestRow) => r.exceptions.find((x) => x.open) ?? null;
  const requestView = (r: RequestRow, ctx: Ctx) => {
    const o = offers.get(r.offerId)!;
    const m = mealRevisions.get(o.mealRevisionId)!;
    const x = currentPreparation(r);
    // [NS] § Kontrolli i qasjes: the issue room only for the patient, the Care team or the assigned worker.
    const roomVisible = linkedPatient(ctx) === r.patientId || isCare(staffOf(ctx), r.encounterId) || (r.assignment !== null && r.assignment.staffId === staffOf(ctx)?.staffId);
    return {
      requestId: r.requestId,
      requestStatus: r.requestStatus,
      taskStatus: r.taskStatus,
      version: r.version,
      selectionId: r.selectionId,
      selectionRevision: r.selectionRevision,
      mealRevisionId: m.revisionId,
      displayName: m.label,
      portions: r.portions,
      eligibility: r.requestStatus === 'OPEN' ? eligibilityOf(r) : 'UNAVAILABLE',
      reviewApproved: r.reviewApproved,
      reservationId: r.reservation?.reservationId ?? null,
      portionStatus: r.reservation?.state ?? null,
      preparationId: x?.preparationId ?? null,
      preparationApproved: x?.approved ?? null,
      verificationCurrent: verificationCurrent(r),
      issueId: r.issue?.issueId ?? null,
      deliveryId: r.delivery?.deliveryId ?? null,
      receiptAccepted: r.delivery?.accepted ?? null,
      roomId: roomVisible ? (r.issue?.roomId ?? null) : null,
      openExceptionId: openException(r)?.exceptionId ?? null,
    };
  };
  const listRow = (r: RequestRow) => ({ requestId: r.requestId, serviceDate: periods.get(r.serviceId)!.serviceDate, periodCode: periods.get(r.serviceId)!.periodCode, requesterSource: r.requesterSource, version: r.version, requestStatus: r.requestStatus });
  const preparationRow = (x: PreparationRow) => ({ ...x });
  const mealView = (m: MealRevRow) => ({
    mealRevisionId: m.revisionId,
    mealId: m.mealId,
    revision: m.revision,
    displayName: m.label,
    categoryCode: m.categoryCode,
    textureCode: m.textureCode,
    compositionComplete: m.compositionComplete,
    declarationsComplete: m.declarationsComplete,
    ingredients: m.ingredientRevisionIds.map((rid) => {
      const ir = ingredientRevisions.get(rid)!;
      return { id: ir.revisionId, ingredientId: ir.ingredientId, label: ir.label, declarationsComplete: ir.declarationsComplete, allergens: [...ir.allergens].map(([allergenId, declaration]) => ({ allergenId, declaration })) };
    }),
    allergens: [...m.allergens].map(([allergenId, declaration]) => ({ allergenId, declaration })),
  });
  const sensitivityView = (x: SensitivityRow) => {
    const ev = x.evidence[x.evidence.length - 1];
    return { sensitivityId: x.sensitivityId, evidenceId: ev.evidenceId, allergenId: x.allergenId, kind: x.kind, evidenceStatus: ev.status, currentStatus: x.currentStatus, source: ev.source, revision: ev.revision, priorId: ev.priorId, recordedAt: ev.recordedAt };
  };

  // ---------------------------------------------------------------- command guards
  type Guard = { reply: Reply } | { r: RequestRow; s: StaffRow | null };
  /**
   * Request commands: 404 (not in this hospital, or not visible — MOCK assumption 4), then the REQUEST version, then the acting
   * context (403), then the state (409). MOCK assumption 7: every applied request command raises the version by one and appends one event.
   */
  function command(ctx: Ctx, context: (r: RequestRow) => boolean): Guard {
    const r = requestIn(ctx, ctx.p.requestId);
    if (!r || !sees(ctx, r)) return { reply: notFound() };
    if (ctx.b.version !== r.version) return { reply: stale() };
    if (!context(r)) return { reply: forbidden() };
    if (r.requestStatus !== 'OPEN') return { reply: conflict() };
    return { r, s: staffOf(ctx) };
  }
  const applied = (r: RequestRow, eventType: string, resourceId: string, field: string, value: string): Reply => {
    r.version += 1;
    append(r, eventType, resourceId);
    return result(field, value);
  };
  const cook = (ctx: Ctx) => (r: RequestRow) => isCook(staffOf(ctx), r.departmentId);
  /** [NS] § Kontrolli i qasjes: reservation, preparation, issue and delivery need the ACCEPTED task of the acting worker. */
  const assignee = (ctx: Ctx) => (r: RequestRow) => isCook(staffOf(ctx), r.departmentId) && r.assignment?.staffId === staffOf(ctx)?.staffId && r.assignment?.accepted === true;
  /** The orderer side: the linked patient (source PATIENT) or the Care team (source CARE). MOCK assumption 8: the source must match the actor. */
  const ordererFor = (ctx: Ctx, source: unknown) => (r: RequestRow) => (source === 'PATIENT' ? linkedPatient(ctx) === r.patientId : source === 'CARE' && isCare(staffOf(ctx), r.encounterId));

  /** Patient-context commands: 404 outside the hospital or the visible context; the clinical authority otherwise 403. */
  function contextCommand(ctx: Ctx, clinicianOnly: boolean): { reply: Reply } | { patientId: string; encounterId: string } {
    const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
    if (!e || !seesContext(ctx, e.patientId, e.encounterId)) return { reply: notFound() };
    if (clinicianOnly && !isClinician(ctx, e.encounterId)) return { reply: forbidden() };
    return { patientId: e.patientId, encounterId: e.encounterId };
  }
  const isRef = (v: unknown) => typeof v === 'string' && v.length > 0;

  const handlers: Partial<Record<OperationId, Handler>> = {
    // ---------------------------------------------------------------- catalog and configuration
    readNutritionCatalog: (ctx) => {
      if (nutritionDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      const items = [...offers.values()]
        .filter((o) => {
          const p = periods.get(o.serviceId)!;
          return o.active && p.active && p.departmentId === ctx.p.departmentId && p.serviceDate === ctx.p.serviceDate;
        })
        .sort((a, b) => (periods.get(a.serviceId)!.startsAt + a.offerId < periods.get(b.serviceId)!.startsAt + b.offerId ? -1 : 1))
        .map((o) => {
          const p = periods.get(o.serviceId)!;
          const m = mealRevisions.get(o.mealRevisionId)!;
          return { offerId: o.offerId, serviceId: o.serviceId, mealRevisionId: m.revisionId, mealCode: meals.get(m.mealId)!.code, displayName: m.label, periodCode: p.periodCode, opensAt: p.startsAt, closesAt: p.endsAt, declaredCapacity: o.capacity, availablePortions: available(o), offerVersion: o.version };
        });
      return resource({ items });
    },
    readNutritionMeal: (ctx) => {
      const m = mealRevisions.get(ctx.p.mealRevisionId);
      return m && meals.get(m.mealId)!.hospitalId === ctx.hospitalId ? resource(mealView(m)) : notFound();
    },
    /** The clinical specialization of the hospital's dietary authority. MOCK assumption 3: hospital administrators only. */
    configurePolicyNutrition: (ctx) => {
      if (!hospitalAdmins.has(staffOf(ctx)?.staffId ?? '')) return forbidden();
      if (![...specializations.values()].includes(ctx.b.specializationId as string)) return conflict();
      policies.set(ctx.hospitalId, ctx.b.specializationId as string);
      return result('hospitalId', ctx.hospitalId);
    },
    configureAllergenNutrition: (ctx) => configureCode(ctx, allergens, 'allergenId'),
    configureDietNutrition: (ctx) => configureCode(ctx, diets, 'dietId'),
    configureIngredientNutrition: (ctx) => {
      if (!hospitalAdmins.has(staffOf(ctx)?.staffId ?? '')) return forbidden();
      if ([...ingredients.values()].some((x) => x.hospitalId === ctx.hospitalId && x.code === ctx.b.code)) return conflict();
      const ingredientId = id('nutrition', 'e1');
      ingredients.set(ingredientId, { ingredientId, hospitalId: ctx.hospitalId, code: ctx.b.code as string, version: 0, revisions: [] });
      return result('ingredientId', ingredientId);
    },
    /** A new immutable ingredient revision ([NS] § Katalogu). MOCK assumption 9: the body version is the ingredient version (0 before the first revision). */
    publishIngredientNutrition: (ctx) => {
      const g = ingredients.get(ctx.p.ingredientId);
      if (!g || g.hospitalId !== ctx.hospitalId) return notFound();
      if (!hospitalAdmins.has(staffOf(ctx)?.staffId ?? '')) return forbidden();
      if (ctx.b.version !== g.version) return stale();
      const decl = ctx.b.declarations as { allergenId: string; declaration: Decl }[];
      if (decl.some((d) => allergens.get(d.allergenId)?.hospitalId !== ctx.hospitalId) || new Set(decl.map((d) => d.allergenId)).size !== decl.length) return conflict();
      const revisionId = id('nutrition', 'e2');
      ingredientRevisions.set(revisionId, { revisionId, ingredientId: g.ingredientId, revision: g.revisions.length + 1, label: ctx.b.label as string, declarationsComplete: ctx.b.declarationsComplete as boolean, allergens: new Map(decl.map((d) => [d.allergenId, d.declaration])) });
      g.revisions.push(revisionId);
      g.version += 1;
      return result('ingredientRevisionId', revisionId);
    },
    /** MOCK assumption 9: a new meal code needs version 0; an existing one its current version. */
    configureMealNutrition: (ctx) => {
      if (!hospitalAdmins.has(staffOf(ctx)?.staffId ?? '')) return forbidden();
      const existing = [...meals.values()].find((x) => x.hospitalId === ctx.hospitalId && x.code === ctx.b.code);
      if (existing) {
        if (ctx.b.version !== existing.version) return stale();
        existing.active = ctx.b.active as boolean;
        existing.version += 1;
        return result('mealId', existing.mealId);
      }
      if (ctx.b.version !== 0) return stale();
      const mealId = id('nutrition', 'e4');
      meals.set(mealId, { mealId, hospitalId: ctx.hospitalId, code: ctx.b.code as string, active: ctx.b.active as boolean, version: 1, revisions: [] });
      return result('mealId', mealId);
    },
    /** A new immutable meal revision naming exact ingredient revisions and diets ([NS] § Katalogu). */
    publishMealNutrition: (ctx) => {
      const meal = meals.get(ctx.p.mealId);
      if (!meal || meal.hospitalId !== ctx.hospitalId) return notFound();
      if (!hospitalAdmins.has(staffOf(ctx)?.staffId ?? '')) return forbidden();
      if (ctx.b.version !== meal.version) return stale();
      const ing = ctx.b.ingredientRevisionIds as string[];
      const dietIds = ctx.b.dietIds as string[];
      const decl = ctx.b.declarations as { allergenId: string; declaration: Decl }[];
      if (ing.some((x) => ingredients.get(ingredientRevisions.get(x)?.ingredientId ?? '')?.hospitalId !== ctx.hospitalId)) return conflict();
      if (dietIds.some((x) => diets.get(x)?.hospitalId !== ctx.hospitalId) || decl.some((d) => allergens.get(d.allergenId)?.hospitalId !== ctx.hospitalId)) return conflict();
      const revisionId = id('nutrition', 'e5');
      mealRevisions.set(revisionId, {
        revisionId,
        mealId: meal.mealId,
        revision: meal.revisions.length + 1,
        label: ctx.b.label as string,
        categoryCode: ctx.b.categoryCode as string,
        textureCode: ctx.b.textureCode as string,
        compositionComplete: ctx.b.compositionComplete as boolean,
        declarationsComplete: ctx.b.declarationsComplete as boolean,
        ingredientRevisionIds: [...ing],
        dietIds: [...dietIds],
        allergens: new Map(decl.map((d) => [d.allergenId, d.declaration])),
      });
      meal.revisions.push(revisionId);
      meal.version += 1;
      return result('mealRevisionId', revisionId);
    },
    /**
     * A service period of a department, local date and code ([NS] § Periudhat). The end is exclusive and may be after midnight.
     * MOCK assumption 10: a new (department, date, code) needs version 0; the interval must be non-empty.
     */
    configurePeriodNutrition: (ctx) => {
      if (nutritionDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      const s = staffOf(ctx);
      if (!s || !(hospitalAdmins.has(s.staffId) || (departmentAdmins.has(s.staffId) && s.departmentId === ctx.p.departmentId))) return forbidden();
      const startsAt = new Date(ctx.b.startsAt as string).toISOString();
      const endsAt = new Date(ctx.b.endsAt as string).toISOString();
      if (!(instantMs(startsAt) < instantMs(endsAt))) return invalid();
      const existing = [...periods.values()].find((p) => p.departmentId === ctx.p.departmentId && p.serviceDate === ctx.b.serviceDate && p.periodCode === ctx.b.periodCode);
      if (existing) {
        if (ctx.b.version !== existing.version) return stale();
        Object.assign(existing, { startsAt, endsAt, active: ctx.b.active as boolean, version: existing.version + 1 });
        return result('serviceId', existing.serviceId);
      }
      if (ctx.b.version !== 0) return stale();
      const serviceId = id('nutrition', 'b1');
      periods.set(serviceId, { serviceId, hospitalId: ctx.hospitalId, departmentId: ctx.p.departmentId, serviceDate: ctx.b.serviceDate as string, periodCode: ctx.b.periodCode as string, startsAt, endsAt, active: ctx.b.active as boolean, version: 1 });
      return result('serviceId', serviceId);
    },
    /** One offer per meal in a period; capacity never below the committed portions ([NS] § Transaksionet 2). */
    configureOfferNutrition: (ctx) => {
      const p = periods.get(ctx.p.serviceId);
      if (!p || p.hospitalId !== ctx.hospitalId) return notFound();
      const s = staffOf(ctx);
      if (!s || !(hospitalAdmins.has(s.staffId) || (departmentAdmins.has(s.staffId) && s.departmentId === p.departmentId))) return forbidden();
      const m = mealRevisions.get(ctx.b.mealRevisionId as string);
      if (!m || meals.get(m.mealId)!.hospitalId !== ctx.hospitalId) return conflict();
      const existing = [...offers.values()].find((o) => o.serviceId === p.serviceId && mealRevisions.get(o.mealRevisionId)!.mealId === m.mealId);
      const capacity = ctx.b.capacity as number;
      if (existing) {
        if (ctx.b.version !== existing.version) return stale();
        if (capacity < existing.committed) return conflict();
        Object.assign(existing, { mealRevisionId: m.revisionId, capacity, active: ctx.b.active as boolean, version: existing.version + 1 });
        return result('offerId', existing.offerId);
      }
      if (ctx.b.version !== 0) return stale();
      const offerId = id('nutrition', 'b2');
      offers.set(offerId, { offerId, serviceId: p.serviceId, mealRevisionId: m.revisionId, capacity, committed: 0, historical: 0, active: ctx.b.active as boolean, version: 1 });
      return result('offerId', offerId);
    },
    readNutritionService: (ctx) => {
      const p = periods.get(ctx.p.serviceId);
      if (!p || p.hospitalId !== ctx.hospitalId) return notFound();
      return resource({ serviceId: p.serviceId, serviceDate: p.serviceDate, timeZone: shared.zones[p.hospitalId] ?? 'Europe/Berlin', periodCode: p.periodCode, startsAt: p.startsAt, endsAt: p.endsAt, version: p.version });
    },
    /** MOCK assumption 11: `historicalCommitments` is the decimal text of every portion ever committed to the offer. */
    readNutritionCapacity: (ctx) => {
      const o = offers.get(ctx.p.offerId);
      if (!o || periods.get(o.serviceId)!.hospitalId !== ctx.hospitalId) return notFound();
      const committed = [...requests.values()].filter((r) => r.reservation?.offerId === o.offerId && ['HELD', 'ISSUED', 'RETAINED'].includes(r.reservation.state)).reduce((n, r) => n + r.reservation!.portions, 0);
      return resource({ offerId: o.offerId, capacity: o.capacity, committed: o.committed, historicalCommitments: String(o.historical), consistent: committed === o.committed, version: o.version });
    },

    // ---------------------------------------------------------------- patient dietary context
    readNutritionContext: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      return e && seesContext(ctx, e.patientId, e.encounterId) ? resource({ contextVersion: contextOf(e.patientId) }) : notFound();
    },
    readNutritionDiets: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      if (!e || !seesContext(ctx, e.patientId, e.encounterId)) return notFound();
      const items = [...dietAuths.values()].filter((d) => d.patientId === e.patientId && d.hospitalId === ctx.hospitalId).map(({ authorizationId, dietId, revision, validFrom, validUntil, supersededAt, priorId }) => ({ authorizationId, dietId, revision, validFrom, validUntil, supersededAt, priorId }));
      return resource({ items });
    },
    readNutritionSensitivities: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      if (!e || !seesContext(ctx, e.patientId, e.encounterId)) return notFound();
      return resource({ items: [...sensitivities.values()].filter((x) => x.patientId === e.patientId && x.hospitalId === ctx.hospitalId).map(sensitivityView) });
    },
    readNutritionRestrictions: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      if (!e || !seesContext(ctx, e.patientId, e.encounterId)) return notFound();
      const items = [...restrictions.values()].filter((x) => x.patientId === e.patientId && x.hospitalId === ctx.hospitalId).map(({ restrictionId, kind, ingredientId, allergenId, policyCode, validFrom, validUntil, revokedAt, priorId }) => ({ restrictionId, kind, ingredientId, allergenId, policyCode, validFrom, validUntil, revokedAt, priorId }));
      return resource({ items });
    },
    /** MOCK assumption 4: eligibility for the linked patient, the Care team and the nutrition staff of the offer's department. */
    readNutritionEligibility: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      const o = offers.get(ctx.p.offerId);
      const p = o ? periods.get(o.serviceId) : undefined;
      if (!e || !o || !p || p.hospitalId !== ctx.hospitalId) return notFound();
      if (!seesContext(ctx, e.patientId, e.encounterId) && !isCook(staffOf(ctx), p.departmentId)) return notFound();
      return resource({ eligibility: evaluate(ctx.hospitalId, e.patientId, e.encounterId, o.offerId) });
    },
    /** A new authorization revision supersedes the current one ([NS] § Autoriteti dietik). MOCK assumption 2: `version` is the context version. */
    authorizeDietNutrition: (ctx) => {
      const g = contextCommand(ctx, true);
      if ('reply' in g) return g.reply;
      if (ctx.b.version !== contextOf(g.patientId)) return stale();
      if (diets.get(ctx.b.dietId as string)?.hospitalId !== ctx.hospitalId) return conflict();
      const t = tick();
      const validUntil = ctx.b.validUntil ? new Date(ctx.b.validUntil as string).toISOString() : null;
      if (validUntil !== null && instantMs(validUntil) <= instantMs(t)) return invalid();
      const prior = [...dietAuths.values()].find((d) => d.patientId === g.patientId && d.supersededAt === null);
      if (prior) prior.supersededAt = t;
      const authorizationId = id('nutrition', '7a');
      dietAuths.set(authorizationId, { authorizationId, hospitalId: ctx.hospitalId, patientId: g.patientId, encounterId: g.encounterId, dietId: ctx.b.dietId as string, revision: (prior?.revision ?? 0) + 1, validFrom: t, validUntil, supersededAt: null, priorId: prior?.authorizationId ?? null });
      contextChanged(g.patientId);
      return result('authorizationId', authorizationId);
    },
    /** Kind-specific scope ([NS] `dietary_restrictions` checks); a replacement revokes its predecessor and links it. */
    recordRestrictionNutrition: (ctx) => {
      const g = contextCommand(ctx, true);
      if ('reply' in g) return g.reply;
      if (ctx.b.contextVersion !== contextOf(g.patientId)) return stale();
      const kind = ctx.b.kind as string;
      const ingredientId = (ctx.b.ingredientId as string | null | undefined) ?? null;
      const allergenId = (ctx.b.allergenId as string | null | undefined) ?? null;
      const policyCode = (ctx.b.policyCode as string | null | undefined) ?? null;
      if ((kind === 'INGREDIENT') !== (ingredientId !== null) || (kind === 'ALLERGEN') !== (allergenId !== null) || ['CATEGORY', 'TEXTURE'].includes(kind) !== (policyCode !== null)) return invalid();
      if (ingredientId && ingredients.get(ingredientId)?.hospitalId !== ctx.hospitalId) return conflict();
      if (allergenId && allergens.get(allergenId)?.hospitalId !== ctx.hospitalId) return conflict();
      const t = tick();
      const validFrom = ctx.b.validFrom ? new Date(ctx.b.validFrom as string).toISOString() : t;
      const validUntil = ctx.b.validUntil ? new Date(ctx.b.validUntil as string).toISOString() : null;
      if (validUntil !== null && instantMs(validUntil) <= instantMs(validFrom)) return invalid();
      const replacesId = (ctx.b.replacesId as string | null | undefined) ?? null;
      if (replacesId) {
        const prior = restrictions.get(replacesId);
        if (!prior || prior.patientId !== g.patientId || prior.revokedAt !== null) return conflict();
        prior.revokedAt = t;
      }
      const restrictionId = id('nutrition', '7b');
      restrictions.set(restrictionId, { restrictionId, hospitalId: ctx.hospitalId, patientId: g.patientId, encounterId: g.encounterId, kind, ingredientId, allergenId, policyCode, validFrom, validUntil, revokedAt: null, priorId: replacesId });
      contextChanged(g.patientId);
      return result('restrictionId', restrictionId);
    },
    revokeRestrictionNutrition: (ctx) => {
      const g = contextCommand(ctx, true);
      if ('reply' in g) return g.reply;
      const x = restrictions.get(ctx.p.restrictionId);
      if (!x || x.patientId !== g.patientId) return notFound();
      if (ctx.b.contextVersion !== contextOf(g.patientId)) return stale();
      if (x.revokedAt !== null) return conflict();
      x.revokedAt = tick();
      contextChanged(g.patientId);
      return result('restrictionId', x.restrictionId);
    },
    /**
     * A report by the linked patient (source PATIENT) or a Care member (source CARE) ([NS] § Autoriteti dietik). A repeated report is kept
     * as evidence and never weakens the active clinical decision. MOCK assumption 8: the source must match the actor.
     */
    reportSensitivityNutrition: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      if (!e || !seesContext(ctx, e.patientId, e.encounterId)) return notFound();
      const source = ctx.b.source as string;
      if (source === 'PATIENT' ? linkedPatient(ctx) !== e.patientId : !isCare(staffOf(ctx), e.encounterId)) return forbidden();
      const allergenId = (ctx.b.allergenId as string | null | undefined) ?? null;
      if (allergenId && allergens.get(allergenId)?.hospitalId !== ctx.hospitalId) return conflict();
      const t = tick();
      let x = [...sensitivities.values()].find((s) => s.patientId === e.patientId && s.kind === ctx.b.kind && s.allergenId === allergenId);
      if (!x) {
        x = { sensitivityId: id('nutrition', '7c'), hospitalId: ctx.hospitalId, patientId: e.patientId, encounterId: e.encounterId, allergenId, kind: ctx.b.kind as string, currentStatus: 'REPORTED', evidence: [] };
        sensitivities.set(x.sensitivityId, x);
      }
      const prior = x.evidence[x.evidence.length - 1];
      x.evidence.push({ evidenceId: id('nutrition', '7d'), status: 'REPORTED', source, revision: (prior?.revision ?? 0) + 1, priorId: prior?.evidenceId ?? null, recordedAt: t });
      // A repeated report does not weaken an active decision; a resolved issue becomes reported again.
      if (x.currentStatus === 'RESOLVED') x.currentStatus = 'REPORTED';
      contextChanged(e.patientId);
      return result('sensitivityId', x.sensitivityId);
    },
    /** A documented clinical decision with provenance ([NS]). MOCK assumption 2: `version` is the context version. */
    decideSensitivityNutrition: (ctx) => {
      const g = contextCommand(ctx, true);
      if ('reply' in g) return g.reply;
      const x = sensitivities.get(ctx.p.sensitivityId);
      if (!x || x.patientId !== g.patientId) return notFound();
      if (ctx.b.version !== contextOf(g.patientId)) return stale();
      const prior = x.evidence[x.evidence.length - 1];
      const evidenceId = id('nutrition', '7d');
      x.evidence.push({ evidenceId, status: ctx.b.decision as string, source: 'CARE', revision: prior.revision + 1, priorId: prior.evidenceId, recordedAt: tick() });
      x.currentStatus = ctx.b.decision as string;
      contextChanged(g.patientId);
      return result('evidenceId', evidenceId);
    },
    /** A verified patient's own choice; it changes neither diet, restriction, allergy evidence nor eligibility ([NS]). */
    recordPreferenceNutrition: (ctx) => {
      const e = encounterIn(ctx, ctx.p.patientId, ctx.p.encounterId);
      if (!e || !seesContext(ctx, e.patientId, e.encounterId)) return notFound();
      if (linkedPatient(ctx) !== e.patientId) return forbidden();
      const meal = meals.get(ctx.b.mealId as string);
      if (!meal || meal.hospitalId !== ctx.hospitalId) return conflict();
      const preferenceId = id('nutrition', '7e');
      preferences.set(preferenceId, { preferenceId, patientId: e.patientId, mealId: meal.mealId, choice: ctx.b.choice as string });
      return result('preferenceId', preferenceId);
    },

    // ---------------------------------------------------------------- requests
    /** MOCK assumption 19: newest first; only requests the caller sees (assumption 4). */
    readNutritionRequests: (ctx) => {
      const dept = ctx.q.get('departmentId');
      const enc = ctx.q.get('encounterId');
      const rows = [...requests.values()]
        .filter((r) => r.hospitalId === ctx.hospitalId && sees(ctx, r) && (!dept || r.departmentId === dept) && (!enc || r.encounterId === enc))
        .sort((a, b) => b.createdSeq - a.createdSeq)
        .map(listRow);
      return page(rows, ctx.req, ctx.op);
    },
    readNutritionRequest: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      return r && sees(ctx, r) ? resource(requestView(r, ctx)) : notFound();
    },
    /**
     * A request of the linked patient (source PATIENT) or the Care team (source CARE) for an offer ([NS] § Gjendjet). One occupied slot per
     * patient, date and period. MOCK assumption 12: refused (409) when the offer is UNAVAILABLE or no authorization covers it, or when its
     * available portions are short; other outcomes are created and decided at review.
     */
    createRequestNutrition: (ctx) => {
      const e = encounterIn(ctx, ctx.b.patientId as string, ctx.b.encounterId as string);
      if (!e) return notFound();
      const source = ctx.b.source as string;
      if (source === 'PATIENT' ? linkedPatient(ctx) !== e.patientId : !isCare(staffOf(ctx), e.encounterId)) return forbidden();
      const o = offers.get(ctx.b.offerId as string);
      const p = o ? periods.get(o.serviceId) : undefined;
      if (!o || !p || p.hospitalId !== ctx.hospitalId) return conflict();
      const eligibility = evaluate(ctx.hospitalId, e.patientId, e.encounterId, o.offerId);
      if (eligibility === 'UNAVAILABLE' || eligibility === 'AUTHORIZATION_EXPIRED') return conflict();
      const portions = ctx.b.portions as number;
      if (available(o) < portions) return conflict();
      if ([...requests.values()].some((r) => r.patientId === e.patientId && !r.slotReleased && periods.get(r.serviceId)!.serviceDate === p.serviceDate && periods.get(r.serviceId)!.periodCode === p.periodCode)) return conflict();
      const preferenceId = (ctx.b.preferenceId as string | null | undefined) ?? null;
      if (preferenceId && preferences.get(preferenceId)?.patientId !== e.patientId) return conflict();
      const requestId = id('nutrition', '1');
      const r: RequestRow = {
        requestId,
        hospitalId: ctx.hospitalId,
        patientId: e.patientId,
        encounterId: e.encounterId,
        serviceId: p.serviceId,
        departmentId: p.departmentId,
        requesterSource: source as 'PATIENT' | 'CARE',
        version: 0,
        requestStatus: 'OPEN',
        taskStatus: 'PENDING',
        slotReleased: false,
        selectionId: id('nutrition', '2'),
        selectionRevision: 1,
        offerId: o.offerId,
        portions,
        preferenceId,
        reviewApproved: null,
        assignment: null,
        reservation: null,
        preparations: [],
        issue: null,
        delivery: null,
        exceptions: [],
        history: [],
        createdSeq: ++requestSeq,
      };
      requests.set(requestId, r);
      append(r, 'nutrition.request.created', requestId);
      return result('requestId', requestId);
    },
    /** A separate review of the selection by the department's nutrition staff. MOCK assumption 13: approval needs a current NO_KNOWN_CONFLICT; a refusal names a reason. */
    reviewRequestNutrition: (ctx) => {
      const g = command(ctx, cook(ctx));
      if ('reply' in g) return g.reply;
      const approved = ctx.b.approved as boolean;
      const reason = (ctx.b.reason as string | null | undefined) ?? null;
      if (!approved && reason === null) return invalid();
      if (g.r.reviewApproved !== null) return conflict();
      if (approved && eligibilityOf(g.r) !== 'NO_KNOWN_CONFLICT') return conflict();
      g.r.reviewApproved = approved;
      return applied(g.r, approved ? 'nutrition.selection.approved' : 'nutrition.selection.refused', g.r.selectionId, 'selectionId', g.r.selectionId);
    },
    /**
     * A new selection in the same period ([NS] § Periudhat): eligibility and capacity are checked, the previous selection is kept, the old hold
     * is released and a new review and reservation are needed. A failed modification keeps the previous selection and reservation.
     * MOCK assumption 14: refused after preparation.
     */
    modifyRequestNutrition: (ctx) => {
      const g = command(ctx, ordererFor(ctx, ctx.b.source));
      if ('reply' in g) return g.reply;
      if (g.r.preparations.length > 0) return conflict();
      const o = offers.get(ctx.b.offerId as string);
      if (!o || o.serviceId !== g.r.serviceId) return conflict();
      const eligibility = evaluate(ctx.hospitalId, g.r.patientId, g.r.encounterId, o.offerId);
      const portions = ctx.b.portions as number;
      const held = g.r.reservation?.state === 'HELD' && g.r.reservation.offerId === o.offerId ? g.r.reservation.portions : 0;
      if (eligibility === 'UNAVAILABLE' || eligibility === 'AUTHORIZATION_EXPIRED' || available(o) + held < portions) return conflict();
      if (g.r.reservation?.state === 'HELD') {
        g.r.reservation.state = 'RELEASED';
        offers.get(g.r.reservation.offerId)!.committed -= g.r.reservation.portions;
        g.r.reservation = null;
      }
      Object.assign(g.r, { offerId: o.offerId, portions, preferenceId: (ctx.b.preferenceId as string | null | undefined) ?? null, reviewApproved: null, selectionId: id('nutrition', '2'), selectionRevision: g.r.selectionRevision + 1, taskStatus: 'PENDING', assignment: null });
      return applied(g.r, 'nutrition.selection.modified', g.r.selectionId, 'selectionId', g.r.selectionId);
    },
    /** The offer targets ANOTHER active worker of the department ([NS] § Gjendjet "Caktimi synon një punonjës tjetër"). */
    assignTaskNutrition: (ctx) => {
      const g = command(ctx, cook(ctx));
      if ('reply' in g) return g.reply;
      const target = shared.staff.get(ctx.b.staffId as string);
      if (g.r.reviewApproved !== true || !target || !isCook(target, g.r.departmentId) || target.staffId === g.s?.staffId) return conflict();
      if (g.r.assignment && g.r.assignment.accepted !== false && !ctx.b.replaceActive) return conflict();
      const assignmentId = id('nutrition', '3');
      g.r.assignment = { assignmentId, staffId: target.staffId, accepted: null };
      g.r.taskStatus = 'ASSIGNED';
      return applied(g.r, 'nutrition.task.assigned', assignmentId, 'assignmentId', assignmentId);
    },
    respondAssignmentNutrition: (ctx) => {
      const g = command(ctx, cook(ctx));
      if ('reply' in g) return g.reply;
      const a = g.r.assignment;
      if (!a || a.assignmentId !== ctx.p.assignmentId) return notFound();
      if (a.staffId !== g.s?.staffId) return forbidden();
      if (a.accepted !== null) return conflict();
      a.accepted = ctx.b.accepted as boolean;
      g.r.taskStatus = a.accepted ? 'ACCEPTED' : 'PENDING';
      if (!a.accepted) g.r.assignment = null;
      return applied(g.r, a.accepted ? 'nutrition.task.accepted' : 'nutrition.task.declined', a.assignmentId, 'assignmentId', a.assignmentId);
    },
    /** `HELD` for all requested portions; the offer's committed projection rises ([NS] § Periudhat; [NAPI] NT-API-08). */
    reservePortionsNutrition: (ctx) => {
      const g = command(ctx, assignee(ctx));
      if ('reply' in g) return g.reply;
      const o = offers.get(g.r.offerId)!;
      if (g.r.reviewApproved !== true || g.r.reservation?.state === 'HELD' || g.r.preparations.length > 0 || available(o) < g.r.portions) return conflict();
      const reservationId = id('nutrition', '4');
      g.r.reservation = { reservationId, offerId: o.offerId, portions: g.r.portions, state: 'HELD' };
      o.committed += g.r.portions;
      o.historical += g.r.portions;
      g.r.taskStatus = 'IN_PROGRESS';
      return applied(g.r, 'nutrition.capacity.reserved', reservationId, 'reservationId', reservationId);
    },
    /** Only a valid RELEASED lowers the commitment; before preparation only ([NS]). */
    releasePortionsNutrition: (ctx) => {
      const g = command(ctx, assignee(ctx));
      if ('reply' in g) return g.reply;
      const x = g.r.reservation;
      if (!x || x.state !== 'HELD' || g.r.preparations.length > 0) return conflict();
      x.state = 'RELEASED';
      offers.get(x.offerId)!.committed -= x.portions;
      g.r.reservation = null;
      g.r.taskStatus = 'ACCEPTED';
      return applied(g.r, 'nutrition.capacity.released', x.reservationId, 'reservationId', x.reservationId);
    },
    /**
     * Preparation evidence bound to the exact selection, reservation and CURRENT patient context ([NS] § Vlerësimi; [NAPI] NT-API-09).
     * The meal and portions must be those of the selection; eligibility is re-checked.
     */
    prepareMealNutrition: (ctx) => {
      const g = command(ctx, assignee(ctx));
      if ('reply' in g) return g.reply;
      const o = offers.get(g.r.offerId)!;
      if (g.r.reservation?.state !== 'HELD' || ctx.b.mealRevisionId !== o.mealRevisionId || ctx.b.portions !== g.r.portions) return conflict();
      const last = currentPreparation(g.r);
      // A rejected preparation, or one recorded under an older patient context (stale evidence), is superseded by a new one;
      // a pending or approved preparation of the CURRENT context is not (MOCK assumption 18).
      if (last && last.approved !== false && last.contextVersion === contextOf(g.r.patientId)) return conflict();
      if (eligibilityOf(g.r) !== 'NO_KNOWN_CONFLICT') return conflict();
      const x: PreparationRow = {
        preparationId: id('nutrition', '5'),
        selectionId: g.r.selectionId,
        reservationId: g.r.reservation.reservationId,
        revision: g.r.preparations.length + 1,
        portions: g.r.portions,
        contextVersion: contextOf(g.r.patientId),
        preparedByStaffId: g.s!.staffId,
        preparedAt: tick(),
        approved: null,
        rejectionReason: null,
        verifiedByStaffId: null,
        verifiedAt: null,
      };
      g.r.preparations.push(x);
      g.r.taskStatus = 'PENDING_VERIFICATION';
      return applied(g.r, 'nutrition.preparation.recorded', x.preparationId, 'preparationId', x.preparationId);
    },
    /**
     * INDEPENDENT verification of the exact current preparation in the current context ([NS] "Verifikuesi nuk mund të jetë autori"; [NAPI] NT-API-10):
     * the preparer is refused with 403; a preparation of an older context is refused (409); a rejection needs a reason (400).
     */
    verifyPreparationNutrition: (ctx) => {
      const g = command(ctx, cook(ctx));
      if ('reply' in g) return g.reply;
      const x = currentPreparation(g.r);
      if (!x || x.preparationId !== ctx.p.preparationId) return notFound();
      if (x.preparedByStaffId === g.s?.staffId) return forbidden();
      const approved = ctx.b.approved as boolean;
      if (!approved && !ctx.b.reason) return invalid();
      if (x.approved !== null || x.contextVersion !== contextOf(g.r.patientId)) return conflict();
      Object.assign(x, { approved, rejectionReason: approved ? null : (ctx.b.reason as string), verifiedByStaffId: g.s!.staffId, verifiedAt: tick() });
      g.r.taskStatus = approved ? 'VERIFIED' : 'IN_PROGRESS';
      return applied(g.r, approved ? 'nutrition.preparation.verified' : 'nutrition.preparation.rejected', x.preparationId, 'preparationId', x.preparationId);
    },
    /**
     * Issue of the exact approved preparation to the patient's CURRENT room ([NS] § Gjendjet; [NAPI] NT-API-13): the verification must match
     * the current context, eligibility is re-checked, the period must still be in force. The reservation is resolved as ISSUED.
     */
    issueMealNutrition: (ctx) => {
      const g = command(ctx, assignee(ctx));
      if ('reply' in g) return g.reply;
      const x = currentPreparation(g.r);
      if (!x || x.preparationId !== ctx.b.preparationId) return conflict();
      if (g.r.issue || !verificationCurrent(g.r) || ctx.b.portions !== x.portions || eligibilityOf(g.r) !== 'NO_KNOWN_CONFLICT') return conflict();
      if (ctx.b.roomId !== placementRoom(g.r.encounterId) || now() >= instantMs(periods.get(g.r.serviceId)!.endsAt)) return conflict();
      const issueId = id('nutrition', '6');
      g.r.issue = { issueId, preparationId: x.preparationId, roomId: ctx.b.roomId as string, issuedByStaffId: g.s!.staffId, issuedAt: tick(), portions: x.portions };
      g.r.reservation!.state = 'ISSUED';
      return applied(g.r, 'nutrition.meal.issued', issueId, 'issueId', issueId);
    },
    /** One reported delivery per issue, to the same effective room, with the diet still valid ([NS] § Gjendjet). */
    recordDeliveryNutrition: (ctx) => {
      const g = command(ctx, assignee(ctx));
      if ('reply' in g) return g.reply;
      const i = g.r.issue;
      if (!i || i.issueId !== ctx.b.issueId || g.r.delivery) return conflict();
      if (ctx.b.roomId !== i.roomId || ctx.b.roomId !== placementRoom(g.r.encounterId) || !verificationCurrent(g.r) || eligibilityOf(g.r) !== 'NO_KNOWN_CONFLICT') return conflict();
      const deliveryId = id('nutrition', '8');
      g.r.delivery = { deliveryId, issueId: i.issueId, deliveredByStaffId: g.s!.staffId, deliveredAt: tick(), accepted: null, reportedPortions: null, receivedAt: null, receivedByStaffId: null, receiptSource: null };
      return applied(g.r, 'nutrition.meal.delivered', deliveryId, 'deliveryId', deliveryId);
    },
    /**
     * Receipt by the linked patient or an authorized Care member ([NS] § Gjendjet): acceptance of the exact quantity, or a discrepancy that opens
     * an escalation (RECEIPT_DISCREPANCY). It records custody, NOT consumption ([NAPI] "Konsumi kërkon kontratë tjetër").
     * MOCK assumption 15: acceptance must report the issued portions (400 otherwise).
     */
    confirmDeliveryNutrition: (ctx) => {
      const g = command(ctx, ordererFor(ctx, ctx.b.source));
      if ('reply' in g) return g.reply;
      const d = g.r.delivery;
      if (!d || d.deliveryId !== ctx.p.deliveryId) return notFound();
      if (d.accepted !== null) return conflict();
      const accepted = ctx.b.accepted as boolean;
      const reported = ctx.b.reportedPortions as number;
      if (accepted && reported !== g.r.issue!.portions) return invalid();
      Object.assign(d, { accepted, reportedPortions: reported, receivedAt: tick(), receivedByStaffId: g.s?.staffId ?? null, receiptSource: ctx.b.source as string });
      if (!accepted) g.r.exceptions.push({ exceptionId: id('nutrition', '9'), reason: 'RECEIPT_DISCREPANCY', reportedBy: ctx.actor.name, open: true });
      return applied(g.r, accepted ? 'nutrition.receipt.accepted' : 'nutrition.receipt.discrepancy', d.deliveryId, 'deliveryId', d.deliveryId);
    },
    readNutritionCustody: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      if (!r || !sees(ctx, r) || !r.issue) return notFound();
      const d = r.delivery;
      return resource({
        issueId: r.issue.issueId,
        preparationId: r.issue.preparationId,
        issuedByStaffId: r.issue.issuedByStaffId,
        issuedAt: r.issue.issuedAt,
        deliveryId: d?.deliveryId ?? null,
        deliveredByStaffId: d?.deliveredByStaffId ?? null,
        deliveredAt: d?.deliveredAt ?? null,
        accepted: d?.accepted ?? null,
        reportedPortions: d?.reportedPortions ?? null,
        receivedAt: d?.receivedAt ?? null,
        receivedByStaffId: d?.receivedByStaffId ?? null,
        receiptSource: d?.receiptSource ?? null,
      });
    },
    readNutritionPreparations: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      return r && sees(ctx, r) ? page(r.preparations.map(preparationRow), ctx.req, ctx.op) : notFound();
    },
    /** MOCK assumption 16: one open exception at a time; `asPatient` must match the actor. */
    reportExceptionNutrition: (ctx) => {
      const asPatient = ctx.b.asPatient as boolean;
      const g = command(ctx, (r) => (asPatient ? linkedPatient(ctx) === r.patientId : isCare(staffOf(ctx), r.encounterId) || isCook(staffOf(ctx), r.departmentId)));
      if ('reply' in g) return g.reply;
      if (openException(g.r)) return conflict();
      const exceptionId = id('nutrition', '9');
      g.r.exceptions.push({ exceptionId, reason: ctx.b.reason as string, reportedBy: ctx.actor.name, open: true });
      return applied(g.r, 'nutrition.exception.reported', exceptionId, 'exceptionId', exceptionId);
    },
    /**
     * A decision by ANOTHER actor with a reference ([NS] "Vendimi i përjashtimit kërkon aktor tjetër dhe referencë"). CONTINUE only before
     * delivery; CLOSE_UNFULFILLED keeps prepared or issued portions (RETAINED / ISSUED). MOCK assumption 17: the request then ends CANCELLED.
     */
    resolveExceptionNutrition: (ctx) => {
      const g = command(ctx, cook(ctx));
      if ('reply' in g) return g.reply;
      const x = g.r.exceptions.find((e) => e.exceptionId === ctx.p.exceptionId);
      if (!x) return notFound();
      if (x.reportedBy === ctx.actor.name) return forbidden();
      if (!x.open || !isRef(ctx.b.reference)) return conflict();
      if (ctx.b.outcome === 'CONTINUE') {
        if (g.r.delivery) return conflict();
      } else {
        if (g.r.reservation?.state === 'HELD') g.r.reservation.state = g.r.preparations.length > 0 ? 'RETAINED' : 'RELEASED';
        if (g.r.reservation?.state === 'RELEASED') offers.get(g.r.reservation.offerId)!.committed -= g.r.reservation.portions;
        g.r.requestStatus = 'CANCELLED';
        g.r.taskStatus = 'CANCELLED';
      }
      x.open = false;
      g.r.version += 1;
      append(g.r, 'nutrition.exception.resolved', x.exceptionId);
      return result('exceptionId', x.exceptionId);
    },
    /** Routine cancellation before preparation releases the slot and the hold ([NS] § Periudhat); after preparation an exception is needed. */
    cancelRequestNutrition: (ctx) => {
      const g = command(ctx, ordererFor(ctx, ctx.b.source));
      if ('reply' in g) return g.reply;
      if (g.r.preparations.length > 0) return conflict();
      if (g.r.reservation?.state === 'HELD') {
        g.r.reservation.state = 'RELEASED';
        offers.get(g.r.reservation.offerId)!.committed -= g.r.reservation.portions;
      }
      g.r.slotReleased = true;
      g.r.requestStatus = 'CANCELLED';
      g.r.taskStatus = 'CANCELLED';
      g.r.version += 1;
      append(g.r, 'nutrition.request.cancelled', g.r.requestId);
      return result('requestId', g.r.requestId);
    },
    /** Completion after an accepted receipt and with no open exception ([NS] "Nuk regjistrohet konsum"). */
    completeRequestNutrition: (ctx) => {
      const g = command(ctx, cook(ctx));
      if ('reply' in g) return g.reply;
      if (g.r.delivery?.accepted !== true || openException(g.r)) return conflict();
      g.r.requestStatus = 'COMPLETED';
      g.r.taskStatus = 'COMPLETED';
      g.r.version += 1;
      append(g.r, 'nutrition.request.completed', g.r.requestId);
      return result('requestId', g.r.requestId);
    },
    readNutritionHistory: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      return r && sees(ctx, r) ? page(r.history, ctx.req, ctx.op) : notFound();
    },
  };

  /** Allergen and diet definitions by unique code. MOCK assumption 3: hospital administrators only; a duplicate code is a 409. */
  function configureCode(ctx: Ctx, m: Map<string, CodeRow>, field: string): Reply {
    if (!hospitalAdmins.has(staffOf(ctx)?.staffId ?? '')) return forbidden();
    if ([...m.values()].some((x) => x.hospitalId === ctx.hospitalId && x.code === ctx.b.code)) return conflict();
    const rowId = id('nutrition', field === 'allergenId' ? 'e0' : 'e3');
    m.set(rowId, { id: rowId, hospitalId: ctx.hospitalId, code: ctx.b.code as string, label: ctx.b.label as string });
    return result(field, rowId);
  }

  void actor;
  core.register(NU_PREFIX, handlers);

  return {
    request: (requestId: string) => requests.get(requestId)!,
    offer: (offerId: string) => offers.get(offerId)!,
    contextVersion: (patientId: string) => contextOf(patientId),
    /** Test-only: `n` synthetic historical (cancelled, slot released) requests of patient 1 for the pagination scenarios. */
    bulkRequests: (n: number) => {
      for (let i = 0; i < n; i += 1) {
        const requestId = N(`1b${String(i).padStart(4, '0')}`);
        requests.set(requestId, {
          requestId,
          hospitalId: NU.h1,
          patientId: NU.patient1,
          encounterId: NU.encounter1,
          serviceId: NU.lunch,
          departmentId: NU.nutDept,
          requesterSource: 'CARE',
          version: 1,
          requestStatus: 'CANCELLED',
          taskStatus: 'CANCELLED',
          slotReleased: true,
          selectionId: N(`2b${String(i).padStart(4, '0')}`),
          selectionRevision: 1,
          offerId: NU.offerA,
          portions: 1,
          preferenceId: null,
          reviewApproved: null,
          assignment: null,
          reservation: null,
          preparations: [],
          issue: null,
          delivery: null,
          exceptions: [],
          history: [{ eventType: 'nutrition.request.created', resourceId: requestId, recordedAt: SEEDED_AT }],
          createdSeq: ++requestSeq,
        });
      }
    },
    /** Test-only: moves a patient's placement to another room (a Care fact; the destination check reads it). */
    movePatient: (encounterId: string, roomId: string) => {
      for (const p of shared.placements.values()) if (p.encounterId === encounterId) p.roomId = roomId;
    },
  };
}
