/**
 * MOCK: synthetic nursing / workflow backend for P16.05 tests.
 *
 * Answers the published P07 operations used by the Nurse workspace with bodies
 * shaped exactly like the OpenAPI contract, behind a fake `fetch` passed to
 * the REAL typed client. No network, no backend, no real person: identifiers
 * use the reserved `5e000000-` prefix. Evidence produced with it is
 * "synthetic contract-shaped", never "real backend integration".
 *
 * Modelled from the contract and the P07 coordination rules
 * (docs/architecture/clinical-coordination.md at 9744482) — and only those:
 *  - every command checks `version` against the task → 409 EXPECTED_VERSION_CONFLICT;
 *  - a command in a state that does not allow it → 409 BUSINESS_STATE_CONFLICT;
 *  - Idempotency-Key replay: same key + same operation/body → the same reply;
 *    same key + different body → 409 IDEMPOTENCY_CONFLICT;
 *  - acknowledgement is bound to the EXACT effective response id;
 *  - a NURSING_FOLLOW_UP_REQUIRED acknowledgement creates one follow-up task.
 * DOCTOR side (P16.05, verified P11 package bae1b57): the 15 published
 * `/doctors/*` operations are answered over HTTP following the P08 rules in
 * docs/architecture/doctor-management-api.md @ bae1b57 — and only those:
 *  - doctor commands check the DOCTOR task `version` → 409 EXPECTED_VERSION_CONFLICT;
 *  - accept (OFFERED) → start → ONE initial response (final outcome) when no
 *    response exists; a response before acceptance is masked (404);
 *  - clarification creates an ADDITIONAL_INFORMATION_REQUIRED version and must
 *    name the effective version when one exists; an amendment names the
 *    EXPECTED effective version; both are refused while a clarification is
 *    unanswered, and once a mandatory follow-up exists;
 *  - complete requires the effective FINAL version to be acknowledged;
 *  - reads are limited to the doctor's own review assignment (404 otherwise);
 *    the inbox lists OFFERED/ACCEPTED, the history FINISHED, the response
 *    history ACCEPTED/FINISHED; a revoked Care link masks everything (404);
 *  - the follow-up task is FINISH_TO_START on the doctor task.
 * Permission checks are made by the app under test (F-01/F-02 and per-operation
 * gating); the mock does not evaluate permission codes, except that a caller
 * without a doctor staff record gets 404 on `/doctors/me` as the contract says.
 * The `doctor` helpers below remain for the P07-era nurse tests: they SIMULATE
 * doctor effects directly in the state and are labelled as such there.
 */
import { createApiClient, type ApiClient } from '@/services/api/client/api-client';

const H = '/api/v1/hospitals';
export const NURSING_API_BASE = 'https://api.hf1.invalid';

let seq = 0;
const nextId = (block: string) => `5e000000-0000-4000-8000-${block}${String(++seq).padStart(12 - block.length, '0')}`;

export const NUR = {
  staff: '5e000000-0000-4000-8000-00000000a001',
  dept1: '5e000000-0000-4000-8000-00000000d001',
  dept2: '5e000000-0000-4000-8000-00000000d002',
  ward1: '5e000000-0000-4000-8000-00000000d101',
  patient1: '5e000000-0000-4000-8000-00000000c001',
  patient2: '5e000000-0000-4000-8000-00000000c002',
  enc1: '5e000000-0000-4000-8000-00000000e001',
  enc2: '5e000000-0000-4000-8000-00000000e002',
  req1: '5e000000-0000-4000-8000-00000000f001',
  task1: '5e000000-0000-4000-8000-00000000b001',
  asg1: '5e000000-0000-4000-8000-00000000a101',
  physician: '5e000000-0000-4000-8000-00000000a201',
  physician2: '5e000000-0000-4000-8000-00000000a202',
  docDept: '5e000000-0000-4000-8000-00000000d301',
  docSpec: '5e000000-0000-4000-8000-00000000d401',
} as const;

/** Every permission code a full doctor needs for the 15 P08 doctor operations. */
export const DOCTOR_CODES = [
  'encounter.read.assigned',
  'patient.record.read.assigned',
  'doctor.review.accept',
  'doctor.review.execute',
  'doctor.response.create',
  'doctor.response.amend',
  'doctor.clarification.request',
  'workflow.task.accept',
  'workflow.task.execute',
  'clinical.coordination.history.read',
] as const;

/** Every permission code a full nurse needs for the P07 nursing + workflow operations. */
export const NURSE_CODES = [
  'encounter.read.assigned',
  'patient.record.read.assigned',
  'workflow.request.read.assigned',
  'workflow.task.read.assigned',
  'workflow.task.execute',
  'workflow.task.accept',
  'workflow.task.reject',
  'workflow.task.escalate',
  'nursing.review.escalate',
  'nursing.response.acknowledge',
  'nursing.clarification.respond',
  'clinical.coordination.history.read',
] as const;

export type SyntheticRequest = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body?: unknown } | 'network';
type Fault = (req: SyntheticRequest) => Reply | undefined;

type Task = {
  taskId: string;
  requestId: string;
  taskCode: string;
  departmentId: string | null;
  required: boolean;
  requiresVerification: boolean;
  status: string;
  priority: string;
  version: number;
  ownAssignmentId: string | null;
  createdAt: string;
  updatedAt: string;
};
type Assignment = {
  assignmentId: string;
  requestId: string;
  encounterId: string;
  taskId: string;
  reviewId: string | null;
  assignmentStatus: string;
  requestStatus: string;
  assignedAt: string;
  endedAt: string | null;
};
type Response = {
  responseId: string;
  ordinal: number;
  outcome: string;
  submittedAt: string;
  clarification: { answer: string; recordedAt: string } | null;
  acknowledgedAt: string | null;
};
type DoctorAssignment = { assignmentId: string; staffId: string; status: 'OFFERED' | 'ACCEPTED' | 'FINISHED'; assignedAt: string; endedAt: string | null };
type Review = {
  /** The doctor's review assignment (created with the review over HTTP). */
  doctorAssignment?: DoctorAssignment;
  reviewId: string;
  requestId: string;
  encounterId: string;
  nursingTaskId: string;
  doctorTaskId: string;
  doctorTaskStatus: string;
  reviewStatus: string;
  responses: Response[];
  followUp: string | null;
};

const NOW = '2026-12-06T10:00:00Z';

export function createNursingBackend(seed: { task?: Partial<Task>; physicians?: number; patients?: number; withAssistance?: boolean; description?: string | null } = {}) {
  const tasks = new Map<string, Task>();
  const t1: Task = {
    taskId: NUR.task1,
    requestId: NUR.req1,
    taskCode: 'PATIENT_ASSISTANCE',
    departmentId: NUR.dept1,
    required: true,
    requiresVerification: false,
    status: 'ASSIGNED',
    priority: 'NORMAL',
    version: 4,
    ownAssignmentId: NUR.asg1,
    createdAt: '2026-12-06T08:00:00Z',
    updatedAt: '2026-12-06T08:05:00Z',
    ...seed.task,
  };
  tasks.set(t1.taskId, t1);
  const state = {
    context: { staffId: NUR.staff, staffCode: 'NUR-0001', roles: ['NURSE'] },
    departments: [
      { assignmentId: '5e000000-0000-4000-8000-00000000d201', departmentId: NUR.dept1, wardId: NUR.ward1, startedAt: '2026-01-01T07:00:00Z' },
      { assignmentId: '5e000000-0000-4000-8000-00000000d202', departmentId: NUR.dept2, wardId: null, startedAt: '2026-02-01T07:00:00Z' },
    ],
    patients: Array.from({ length: seed.patients ?? 2 }, (_, i) => ({
      patientId: i === 0 ? NUR.patient1 : i === 1 ? NUR.patient2 : `5e000000-0000-4000-8000-0000000c${String(i).padStart(4, '0')}`,
      recordCode: `SYN-${String(i + 1).padStart(4, '0')}`,
      identityStatus: i % 2 === 0 ? 'VERIFIED' : 'TEMPORARY',
      createdAt: '2026-11-01T09:00:00Z',
    })),
    encounters: [
      { encounterId: NUR.enc1, patientId: NUR.patient1, encounterCode: 'ENC-0001', type: 'INPATIENT', status: 'ACTIVE', openedAt: '2026-11-30T08:15:00Z', updatedAt: '2026-12-01T08:15:00Z' },
      { encounterId: NUR.enc2, patientId: NUR.patient1, encounterCode: 'ENC-0002', type: 'OUTPATIENT', status: 'REGISTERED', openedAt: '2026-12-05T08:15:00Z', updatedAt: '2026-12-05T08:15:00Z' },
    ],
    assignments: [
      { assignmentId: NUR.asg1, requestId: NUR.req1, encounterId: NUR.enc1, taskId: NUR.task1, reviewId: null, assignmentStatus: 'OFFERED', requestStatus: 'OPEN', assignedAt: '2026-12-06T08:05:00Z', endedAt: null },
    ] as Assignment[],
    assistance: new Map<string, string | null>(seed.withAssistance === false ? [] : [[NUR.req1, seed.description === undefined ? 'Synthetic: needs help to sit up' : seed.description]]),
    careTeam: [
      ...Array.from({ length: seed.physicians ?? 1 }, (_, i) => ({
        encounterId: NUR.enc1,
        staffId: i === 0 ? NUR.physician : NUR.physician2,
        kind: 'PHYSICIAN',
        assignmentId: `5e000000-0000-4000-8000-00000000a3${String(i).padStart(2, '0')}`,
        startedAt: '2026-11-30T09:00:00Z',
        endedAt: null as string | null,
      })),
      { encounterId: NUR.enc1, staffId: NUR.staff, kind: 'NURSE', assignmentId: '5e000000-0000-4000-8000-00000000a399', startedAt: '2026-11-30T09:00:00Z', endedAt: null as string | null },
    ],
    escalations: [] as { escalationId: string; taskId: string; requestId: string; status: string; reason: string; destinationDepartmentId: string; openedByMembershipId: string; resolvedByMembershipId: null; createdAt: string; resolvedAt: null }[],
    reviews: new Map<string, Review>(),
    tasks,
    idempotency: new Map<string, { fingerprint: string; reply: Reply }>(),
    /** The signed-in doctor (P08 reads are limited to the own staff record and review assignments). */
    doctorSelf: {
      present: true,
      staffId: NUR.physician as string,
      staffCode: 'DOC-0001',
      careRevoked: false,
      departments: [{ assignmentId: '5e000000-0000-4000-8000-00000000d311', departmentId: NUR.docDept, wardId: null as string | null, startedAt: '2026-01-05T07:00:00Z' }],
      specializations: [{ assignmentId: '5e000000-0000-4000-8000-00000000d411', specializationId: NUR.docSpec, code: 'INTMED', name: 'Synthetic internal medicine', assignedAt: '2026-01-05T07:00:00Z' }],
      /** Patients assigned to this doctor through Care (patient2 is not). */
      patientIds: [NUR.patient1 as string],
    },
  };
  const calls: SyntheticRequest[] = [];
  const faults: { match: (r: SyntheticRequest) => boolean; fault: Fault; once: boolean }[] = [];

  const meta = () => ({ requestId: nextId('0000b') });
  const resource = (data: unknown, status = 200): Reply => ({ status, body: { data, meta: meta() } });
  const error = (status: number, code: string): Reply => ({ status, body: { error: { code, retryable: false }, meta: meta() } });
  function page<T>(rows: T[], q: URLSearchParams): Reply {
    const limit = Number(q.get('limit') ?? '20');
    const start = q.get('cursor') ? Number(q.get('cursor')!.slice(1)) : 0;
    const hasMore = start + limit < rows.length;
    return { status: 200, body: { data: rows.slice(start, start + limit), meta: { ...meta(), pagination: { limit, hasMore, nextCursor: hasMore ? `c${start + limit}` : null } } } };
  }
  const bump = (task: Task) => {
    task.version += 1;
    task.updatedAt = NOW;
  };
  const effective = (r: Review) => r.responses[r.responses.length - 1] ?? null;
  /** Keeps the review's doctor task status and the doctor task itself in step. */
  const setDoctorTask = (r: Review, status: string) => {
    r.doctorTaskStatus = status;
    const dt = tasks.get(r.doctorTaskId);
    if (dt && dt.taskId !== r.nursingTaskId) {
      dt.status = status;
      bump(dt);
    }
  };
  const taskRow = (t: Task) => ({ ...t });
  const assignmentRow = (a: Assignment) => {
    const t = tasks.get(a.taskId)!;
    return { ...a, taskStatus: t.status, taskVersion: t.version };
  };
  const reviewBody = (r: Review) => {
    const nt = tasks.get(r.nursingTaskId)!;
    const f = r.followUp ? tasks.get(r.followUp)! : null;
    return {
      reviewId: r.reviewId,
      requestId: r.requestId,
      encounterId: r.encounterId,
      nursingTaskId: r.nursingTaskId,
      nursingTaskVersion: nt.version,
      doctorTaskId: r.doctorTaskId,
      doctorTaskStatus: r.doctorTaskStatus,
      reviewStatus: r.reviewStatus,
      response: effective(r),
      followUp: f ? { taskId: f.taskId, status: f.status, version: f.version } : null,
    };
  };

  /** A command: version check against `task`, then `apply` (returns the success reply or an error). */
  function command(task: Task | undefined, version: unknown, apply: (task: Task) => Reply): Reply {
    if (!task) return error(404, 'RESOURCE_NOT_FOUND');
    if (version !== task.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
    return apply(task);
  }

  function mutate(req: SyntheticRequest, rest: string): Reply {
    const body = (req.body ?? {}) as Record<string, unknown>;
    let m: RegExpExecArray | null;
    if ((m = /^\/workflow\/assignments\/([^/]+)\/(accept|reject)$/.exec(rest))) {
      const a = state.assignments.find((x) => x.assignmentId === m![1]);
      if (!a) return error(404, 'RESOURCE_NOT_FOUND');
      return command(tasks.get(a.taskId), body.version, (t) => {
        if (t.status !== 'ASSIGNED' || a.assignmentStatus !== 'OFFERED') return error(409, 'BUSINESS_STATE_CONFLICT');
        if (m![2] === 'accept') {
          a.assignmentStatus = 'ACCEPTED';
          t.status = 'ACCEPTED';
        } else {
          a.assignmentStatus = 'REJECTED';
          a.endedAt = NOW;
          t.status = 'PENDING';
          t.ownAssignmentId = null;
        }
        bump(t);
        return resource({ assignmentId: a.assignmentId });
      });
    }
    if ((m = /^\/workflow\/requests\/([^/]+)\/tasks\/([^/]+)\/start$/.exec(rest))) {
      const t = tasks.get(m[2]);
      return command(t?.requestId === m[1] ? t : undefined, body.version, (task) => {
        if (task.status !== 'ACCEPTED') return error(409, 'BUSINESS_STATE_CONFLICT');
        // FINISH_TO_START: a mandatory follow-up starts only after the doctor task is done.
        const parent = [...state.reviews.values()].find((r) => r.followUp === task.taskId);
        if (parent && parent.doctorTaskStatus !== 'COMPLETED' && parent.doctorTaskStatus !== 'VERIFIED') return error(409, 'BUSINESS_STATE_CONFLICT');
        task.status = 'IN_PROGRESS';
        bump(task);
        return resource({ taskId: task.taskId });
      });
    }
    if ((m = /^\/workflow\/tasks\/([^/]+)\/(submit|complete)$/.exec(rest))) {
      return command(tasks.get(m[1]), body.version, (task) => {
        if (task.status !== 'IN_PROGRESS') return error(409, 'BUSINESS_STATE_CONFLICT');
        if (m![2] === 'submit' ? !task.requiresVerification : task.requiresVerification) return error(409, 'BUSINESS_STATE_CONFLICT');
        // An unresolved doctor review or an unfinished follow-up blocks completion (FINISH_TO_FINISH).
        const blocking = [...state.reviews.values()].some((r) => r.nursingTaskId === task.taskId && r.reviewStatus !== 'RESOLVED');
        if (m![2] === 'complete' && blocking) return error(409, 'BUSINESS_STATE_CONFLICT');
        task.status = m![2] === 'submit' ? 'PENDING_VERIFICATION' : 'COMPLETED';
        bump(task);
        const a = state.assignments.find((x) => x.taskId === task.taskId);
        if (a && task.status === 'COMPLETED') {
          a.assignmentStatus = 'FINISHED';
          a.endedAt = NOW;
        }
        return resource({ taskId: task.taskId });
      });
    }
    if ((m = /^\/workflow\/tasks\/([^/]+)\/escalations$/.exec(rest))) {
      return command(tasks.get(m[1]), body.version, (task) => {
        if (task.status !== 'ACCEPTED' && task.status !== 'IN_PROGRESS') return error(409, 'BUSINESS_STATE_CONFLICT');
        const escalationId = nextId('00e5');
        state.escalations.push({
          escalationId,
          taskId: task.taskId,
          requestId: task.requestId,
          status: 'OPEN',
          reason: body.reason as string,
          destinationDepartmentId: body.destinationDepartmentId as string,
          openedByMembershipId: NUR.staff,
          resolvedByMembershipId: null,
          createdAt: NOW,
          resolvedAt: null,
        });
        bump(task);
        return resource({ escalationId });
      });
    }
    if ((m = /^\/nursing\/tasks\/([^/]+)\/doctor-review$/.exec(rest))) {
      return command(tasks.get(m[1]), body.version, (task) => {
        if (task.status !== 'IN_PROGRESS') return error(409, 'BUSINESS_STATE_CONFLICT');
        if ([...state.reviews.values()].some((r) => r.nursingTaskId === task.taskId)) return error(409, 'BUSINESS_STATE_CONFLICT');
        const a = state.assignments.find((x) => x.taskId === task.taskId)!;
        if (!state.careTeam.some((c) => c.staffId === body.doctorStaffId && c.kind === 'PHYSICIAN' && c.encounterId === a.encounterId)) return error(409, 'BUSINESS_STATE_CONFLICT');
        const reviewId = nextId('00f9');
        const doctorTask: Task = { ...task, taskId: nextId('00d7'), taskCode: 'DOCTOR_REVIEW', status: 'ASSIGNED', version: 0, ownAssignmentId: null };
        tasks.set(doctorTask.taskId, doctorTask);
        state.reviews.set(reviewId, {
          reviewId,
          requestId: task.requestId,
          encounterId: a.encounterId,
          nursingTaskId: task.taskId,
          doctorTaskId: doctorTask.taskId,
          doctorTaskStatus: 'ASSIGNED',
          reviewStatus: 'OPEN',
          responses: [],
          followUp: null,
          doctorAssignment: { assignmentId: nextId('00da'), staffId: body.doctorStaffId as string, status: 'OFFERED', assignedAt: NOW, endedAt: null },
        });
        a.reviewId = reviewId;
        bump(task);
        return resource({ reviewId }, 201);
      });
    }
    if ((m = /^\/nursing\/responses\/([^/]+)\/(acknowledge|clarify)$/.exec(rest))) {
      const review = [...state.reviews.values()].find((r) => r.responses.some((x) => x.responseId === m![1]));
      if (!review) return error(404, 'RESOURCE_NOT_FOUND');
      return command(tasks.get(review.nursingTaskId), body.version, (task) => {
        const eff = effective(review)!;
        // Bound to the EXACT effective version: an obsolete version is refused.
        if (eff.responseId !== m![1] || review.reviewStatus !== 'OPEN') return error(409, 'BUSINESS_STATE_CONFLICT');
        if (m![2] === 'clarify') {
          if (eff.outcome !== 'ADDITIONAL_INFORMATION_REQUIRED' || eff.clarification) return error(409, 'BUSINESS_STATE_CONFLICT');
          eff.clarification = { answer: body.answer as string, recordedAt: NOW };
        } else {
          if (eff.outcome === 'ADDITIONAL_INFORMATION_REQUIRED' || eff.acknowledgedAt) return error(409, 'BUSINESS_STATE_CONFLICT');
          eff.acknowledgedAt = NOW;
          if (eff.outcome === 'NURSING_FOLLOW_UP_REQUIRED' && !review.followUp) {
            const f: Task = { ...task, taskId: nextId('00f0'), taskCode: 'NURSING_FOLLOW_UP', status: 'ASSIGNED', version: 0, ownAssignmentId: nextId('00a0') };
            tasks.set(f.taskId, f);
            review.followUp = f.taskId;
            state.assignments.push({
              assignmentId: f.ownAssignmentId!,
              requestId: f.requestId,
              encounterId: review.encounterId,
              taskId: f.taskId,
              reviewId: null,
              assignmentStatus: 'OFFERED',
              requestStatus: 'OPEN',
              assignedAt: NOW,
              endedAt: null,
            });
          }
        }
        bump(task);
        return resource({ responseId: eff.responseId });
      });
    }
    if ((m = /^\/nursing\/reviews\/([^/]+)\/resolve$/.exec(rest))) {
      const review = state.reviews.get(m[1]);
      if (!review) return error(404, 'RESOURCE_NOT_FOUND');
      return command(tasks.get(review.nursingTaskId), body.version, (task) => {
        const eff = effective(review);
        const follow = review.followUp ? tasks.get(review.followUp)! : null;
        const done = (s: string) => s === 'COMPLETED' || s === 'VERIFIED';
        if (review.reviewStatus !== 'OPEN' || !eff || !eff.acknowledgedAt || !done(review.doctorTaskStatus) || (follow && !done(follow.status))) return error(409, 'BUSINESS_STATE_CONFLICT');
        review.reviewStatus = 'RESOLVED';
        bump(task);
        return resource({ reviewId: review.reviewId });
      });
    }
    if ((m = /^\/doctors\/reviews\/([^/]+)\/(accept|start|complete|responses|clarifications|responses\/([^/]+)\/amend)$/.exec(rest))) {
      const review = ownReview(m[1]);
      if (!review) return error(404, 'RESOURCE_NOT_FOUND');
      const da = review.doctorAssignment!;
      const op = m[3] ? 'amend' : m[2];
      // A response or execution before acceptance is outside the doctor's accepted assignment: masked.
      if (op !== 'accept' && da.status !== 'ACCEPTED') return error(404, 'RESOURCE_NOT_FOUND');
      return command(tasks.get(review.doctorTaskId), body.version, (dt) => {
        const eff = effective(review);
        const openClarification = eff?.outcome === 'ADDITIONAL_INFORMATION_REQUIRED' && !eff.clarification;
        const final = (o: unknown) => o === 'REVIEW_COMPLETED' || o === 'NURSING_FOLLOW_UP_REQUIRED';
        const append = (outcome: string) => {
          const response: Response = { responseId: nextId('00ab'), ordinal: review.responses.length + 1, outcome, submittedAt: NOW, clarification: null, acknowledgedAt: null };
          review.responses.push(response);
          bump(dt);
          return resource({ responseId: response.responseId });
        };
        switch (op) {
          case 'accept':
            if (da.status !== 'OFFERED' || dt.status !== 'ASSIGNED') return error(409, 'BUSINESS_STATE_CONFLICT');
            da.status = 'ACCEPTED';
            setDoctorTask(review, 'ACCEPTED');
            return resource({ assignmentId: da.assignmentId });
          case 'start':
            if (dt.status !== 'ACCEPTED') return error(409, 'BUSINESS_STATE_CONFLICT');
            setDoctorTask(review, 'IN_PROGRESS');
            return resource({ taskId: dt.taskId });
          case 'complete':
            if (dt.status !== 'IN_PROGRESS' || !eff || !final(eff.outcome) || !eff.acknowledgedAt) return error(409, 'BUSINESS_STATE_CONFLICT');
            setDoctorTask(review, 'COMPLETED');
            da.status = 'FINISHED';
            da.endedAt = NOW;
            return resource({ taskId: dt.taskId });
          case 'responses':
            if (!final(body.outcome)) return error(400, 'REQUEST_VALIDATION_FAILED');
            if (dt.status !== 'IN_PROGRESS' || eff) return error(409, 'BUSINESS_STATE_CONFLICT');
            return append(body.outcome as string);
          case 'amend':
            if (!final(body.outcome)) return error(400, 'REQUEST_VALIDATION_FAILED');
            if (!eff || eff.responseId !== m![3]) return error(409, 'EXPECTED_VERSION_CONFLICT');
            if (dt.status !== 'IN_PROGRESS' || openClarification || review.followUp) return error(409, 'BUSINESS_STATE_CONFLICT');
            return append(body.outcome as string);
          default: {
            // clarifications
            const named = body.effectiveResponseId ?? null;
            if ((eff?.responseId ?? null) !== named) return error(409, 'EXPECTED_VERSION_CONFLICT');
            if (dt.status !== 'IN_PROGRESS' || openClarification || review.followUp) return error(409, 'BUSINESS_STATE_CONFLICT');
            return append('ADDITIONAL_INFORMATION_REQUIRED');
          }
        }
      });
    }
    return error(404, 'ROUTE_NOT_FOUND');
  }

  /** The review if it is assigned to the signed-in doctor (any assignment status) and Care is active. */
  function ownReview(reviewId: string): Review | undefined {
    const r = state.reviews.get(reviewId);
    return r && !state.doctorSelf.careRevoked && r.doctorAssignment?.staffId === state.doctorSelf.staffId ? r : undefined;
  }
  const doctorRow = (r: Review) => {
    const dt = tasks.get(r.doctorTaskId)!;
    const da = r.doctorAssignment!;
    return {
      reviewId: r.reviewId,
      requestId: r.requestId,
      encounterId: r.encounterId,
      doctorTaskId: r.doctorTaskId,
      taskVersion: dt.version,
      taskStatus: dt.status,
      assignmentId: da.assignmentId,
      assignmentStatus: da.status,
      assignedAt: da.assignedAt,
      endedAt: da.endedAt,
      reviewStatus: r.reviewStatus,
    };
  };
  /** The detail the doctor may see: coordination state only, never the patient's private description. */
  const doctorDetail = (r: Review) => {
    const dt = tasks.get(r.doctorTaskId)!;
    const da = r.doctorAssignment!;
    const f = r.followUp ? tasks.get(r.followUp)! : null;
    return {
      reviewId: r.reviewId,
      requestId: r.requestId,
      encounterId: r.encounterId,
      nursingTaskId: r.nursingTaskId,
      doctorTaskId: r.doctorTaskId,
      taskVersion: dt.version,
      taskStatus: dt.status,
      assignmentId: da.assignmentId,
      assignmentStatus: da.status,
      reviewStatus: r.reviewStatus,
      response: effective(r),
      followUp: f ? { taskId: f.taskId, status: f.status, version: f.version } : null,
    };
  };

  function doctorRead(rest: string, query: URLSearchParams): Reply | undefined {
    const me = state.doctorSelf;
    if (!rest.startsWith('/doctors/')) return undefined;
    if (!me.present) return error(404, 'RESOURCE_NOT_FOUND');
    if (rest === '/doctors/me') return resource({ staffId: me.staffId, staffCode: me.staffCode, role: 'DOCTOR' });
    if (rest === '/doctors/me/departments') return page(me.departments, query);
    if (rest === '/doctors/me/specializations') return page(me.specializations, query);
    const assigned = me.careRevoked ? [] : state.patients.filter((p) => me.patientIds.includes(p.patientId));
    if (rest === '/doctors/patients') {
      const rows = assigned.filter((p) => (!query.get('recordCode') || p.recordCode === query.get('recordCode')) && (!query.get('identityStatus') || p.identityStatus === query.get('identityStatus')));
      return page(rows, query);
    }
    let m = /^\/doctors\/patients\/([^/]+)\/encounters$/.exec(rest);
    if (m) {
      if (!assigned.some((p) => p.patientId === m![1])) return error(404, 'RESOURCE_NOT_FOUND');
      const rows = state.encounters.filter((e) => e.patientId === m![1] && (!query.get('status') || e.status === query.get('status')) && (!query.get('type') || e.type === query.get('type')));
      return page(rows, query);
    }
    const mine = [...state.reviews.values()].filter((r) => ownReview(r.reviewId));
    if (rest === '/doctors/reviews') return page(mine.filter((r) => r.doctorAssignment!.status !== 'FINISHED').map(doctorRow), query);
    if (rest === '/doctors/reviews/history') return page(mine.filter((r) => r.doctorAssignment!.status === 'FINISHED').map(doctorRow), query);
    m = /^\/doctors\/reviews\/([^/]+)(\/responses)?$/.exec(rest);
    if (m) {
      const r = ownReview(m[1]);
      if (!r) return error(404, 'RESOURCE_NOT_FOUND');
      if (!m[2]) return resource(doctorDetail(r));
      if (r.doctorAssignment!.status === 'OFFERED') return error(404, 'RESOURCE_NOT_FOUND');
      const eff = effective(r);
      return page([...r.responses].reverse().map((x) => ({ ...x, effective: x === eff })), query);
    }
    return error(404, 'ROUTE_NOT_FOUND');
  }

  function route(req: SyntheticRequest): Reply {
    const { method, path, query } = req;
    if (!path.startsWith(H)) return error(404, 'ROUTE_NOT_FOUND');
    const rest = path.slice(H.length);
    if (method === 'POST') {
      const key = req.headers['Idempotency-Key'];
      if (!key) return error(400, 'IDEMPOTENCY_KEY_REQUIRED');
      const fingerprint = `${rest} ${JSON.stringify(req.body)}`;
      const seen = state.idempotency.get(key);
      if (seen) return seen.fingerprint === fingerprint ? seen.reply : error(409, 'IDEMPOTENCY_CONFLICT');
      const reply = mutate(req, rest);
      if (reply !== 'network' && reply.status < 300) state.idempotency.set(key, { fingerprint, reply });
      return reply;
    }
    if (method !== 'GET') return error(405, 'METHOD_NOT_ALLOWED');
    const doctorReply = doctorRead(rest, query);
    if (doctorReply) return doctorReply;
    if (rest === '/nursing/me') return resource(state.context);
    if (rest === '/nursing/me/departments') return page(state.departments, query);
    if (rest === '/nursing/patients') return page(state.patients, query);
    let m = /^\/nursing\/patients\/([^/]+)\/encounters$/.exec(rest);
    if (m) {
      if (!state.patients.some((p) => p.patientId === m![1])) return error(404, 'RESOURCE_NOT_FOUND');
      const rows = state.encounters.filter((e) => e.patientId === m![1] && (!query.get('status') || e.status === query.get('status')));
      return page(rows, query);
    }
    if (rest === '/nursing/assignments') {
      const scope = query.get('scope') ?? 'current';
      const current = (a: Assignment) => a.assignmentStatus === 'OFFERED' || a.assignmentStatus === 'ACCEPTED';
      let rows = state.assignments.filter((a) => (scope === 'current' ? current(a) : !current(a)));
      if (query.get('requestId')) rows = rows.filter((a) => a.requestId === query.get('requestId'));
      return page(rows.map(assignmentRow), query);
    }
    m = /^\/nursing\/requests\/([^/]+)\/assistance$/.exec(rest);
    if (m) return state.assistance.has(m[1]) ? resource({ requestId: m[1], encounterId: NUR.enc1, description: state.assistance.get(m[1]) }) : error(404, 'RESOURCE_NOT_FOUND');
    m = /^\/encounters\/([^/]+)\/care-team$/.exec(rest);
    if (m) return page(state.careTeam.filter((c) => c.encounterId === m![1]), query);
    if (rest === '/workflow/tasks') {
      const rows = [...tasks.values()].filter((t) => t.ownAssignmentId !== null && t.taskCode !== 'DOCTOR_REVIEW' && (!query.get('status') || t.status === query.get('status')));
      return page(rows.map(taskRow), query);
    }
    m = /^\/workflow\/tasks\/([^/]+)$/.exec(rest);
    if (m) {
      const t = tasks.get(m[1]);
      return t && t.taskCode !== 'DOCTOR_REVIEW' ? resource(taskRow(t)) : error(404, 'RESOURCE_NOT_FOUND');
    }
    m = /^\/workflow\/tasks\/([^/]+)\/escalations$/.exec(rest);
    if (m) return page(state.escalations.filter((e) => e.taskId === m![1]), query);
    m = /^\/nursing\/reviews\/([^/]+)$/.exec(rest);
    if (m) return state.reviews.has(m[1]) ? resource(reviewBody(state.reviews.get(m[1])!)) : error(404, 'RESOURCE_NOT_FOUND');
    return error(404, 'ROUTE_NOT_FOUND');
  }

  const fetch = jest.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const req: SyntheticRequest = {
      method: init.method ?? 'GET',
      path: u.pathname,
      query: u.searchParams,
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    let reply: Reply | undefined;
    const i = faults.findIndex((f) => f.match(req));
    if (i >= 0) {
      reply = faults[i].fault(req);
      if (faults[i].once) faults.splice(i, 1);
    }
    reply ??= route(req);
    if (reply === 'network') throw new TypeError('Synthetic network failure');
    const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
    return { status: reply.status, headers: { get: () => null }, text: async () => text } as unknown as Response;
  });

  /** SIMULATED doctor side (no published doctor contract). */
  const doctor = {
    accept(reviewId: string) {
      const r = state.reviews.get(reviewId)!;
      if (r.doctorAssignment) r.doctorAssignment.status = 'ACCEPTED';
      setDoctorTask(r, 'IN_PROGRESS');
    },
    /** Submits a new response version (the first, or an amendment with ordinal + 1). */
    respond(reviewId: string, outcome: 'REVIEW_COMPLETED' | 'ADDITIONAL_INFORMATION_REQUIRED' | 'NURSING_FOLLOW_UP_REQUIRED') {
      const r = state.reviews.get(reviewId)!;
      const response: Response = { responseId: nextId('00ab'), ordinal: r.responses.length + 1, outcome, submittedAt: NOW, clarification: null, acknowledgedAt: null };
      r.responses.push(response);
      return response.responseId;
    },
    complete(reviewId: string) {
      const r = state.reviews.get(reviewId)!;
      if (r.doctorAssignment) r.doctorAssignment.status = 'FINISHED';
      setDoctorTask(r, 'COMPLETED');
    },
  };

  return {
    state,
    calls,
    fetch,
    doctor,
    fault(match: (r: SyntheticRequest) => boolean, fault: Fault, once = true) {
      faults.push({ match, fault, once });
    },
    posts(suffix?: string) {
      return calls.filter((c) => c.method === 'POST' && (!suffix || c.path === `${H}${suffix}`));
    },
    task(id: string = NUR.task1) {
      return tasks.get(id)!;
    },
    onlyReview() {
      return [...state.reviews.values()][0];
    },
    /** Finishes a follow-up task (simulated nurse work through the generic task flow). */
    finishTask(id: string) {
      const t = tasks.get(id)!;
      t.status = 'COMPLETED';
      t.version += 1;
    },
    client(): ApiClient {
      return createApiClient({ baseUrl: NURSING_API_BASE, getAccessToken: async () => 'synthetic-token', fetch: fetch as unknown as typeof globalThis.fetch });
    },
    route,
  };
}

export type NursingBackend = ReturnType<typeof createNursingBackend>;
export const NURSING_PATH_PREFIX = H;
