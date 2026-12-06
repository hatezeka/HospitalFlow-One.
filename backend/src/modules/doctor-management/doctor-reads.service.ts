import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import {
  CursorCodec,
  type CursorPosition,
  type CursorScope,
} from '../../http/cursor-codec.js';
import { pageFromLookahead } from '../../http/pagination.js';
import {
  assignedEncounterSelect,
  type AssignedEncounter,
} from '../contextual-access/care-context.service.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import type {
  encounterPage,
  patientPage,
  patientView,
} from '../patient-management/patient-contracts.js';
import {
  doctorContextPermissions,
  doctorHistoryPermissions,
  doctorInboxPermissions,
  doctorPatientPermissions,
  type departmentAssignment,
  type doctorProfile,
  type doctorResponseHistory,
  type doctorReview,
  type doctorReviewAssignment,
  type specializationAssignment,
} from './doctor-contracts.js';

type Profile = z.output<typeof doctorProfile>;
type Department = z.output<typeof departmentAssignment>;
type Specialization = z.output<typeof specializationAssignment>;
type Patient = z.output<typeof patientView>;
type Review = z.output<typeof doctorReview>;
type Assignment = z.output<typeof doctorReviewAssignment>;
type Response = z.output<typeof doctorResponseHistory>;
type Page = { limit: number; cursor?: string };

type Collection<Row> = {
  name: string;
  permissions: OperationPermissions;
  order: string;
  filters?: CursorScope['filters'];
  position(row: Row): CursorPosition;
};

function before(
  time: Prisma.Sql,
  id: Prisma.Sql,
  cursor: CursorPosition | null,
) {
  return cursor
    ? Prisma.sql`AND (${time}, ${id}) < (${cursor.timestamp}::timestamptz, ${cursor.id}::uuid)`
    : Prisma.empty;
}

function physicianCare(staffId: string) {
  return Prisma.sql`
    AND EXISTS (
      SELECT 1 FROM hospitalflow_care.care_team_assignments a
      WHERE (a.hospital_id, a.encounter_id) = (e.hospital_id, e.id)
        AND a.staff_id = ${staffId}::uuid AND a.kind = 'PHYSICIAN' AND a.ended_at IS NULL
    )
    AND hospitalflow_care.can_care(e.hospital_id, e.id, 'patient.record.read.assigned')
  `;
}

@Injectable()
export class DoctorReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private async profileFor(tx: Prisma.TransactionClient, h: string) {
    const [profile] = await tx.$queryRaw<Profile[]>`
      SELECT own.staff_id AS "staffId", own.staff_code AS "staffCode", 'DOCTOR' AS role
      FROM hospitalflow_coordination.own_doctor_profile(${h}::uuid) own
    `;
    return requireResource(profile);
  }

  profile(request: Request) {
    return this.operations.execute(request, doctorContextPermissions, (tx, h) =>
      this.profileFor(tx, h),
    );
  }

  private page<Row>(
    request: Request,
    query: Page,
    collection: Collection<Row>,
    rows: (
      tx: Prisma.TransactionClient,
      hospitalId: string,
      cursor: CursorPosition | null,
    ) => Promise<Row[]>,
  ) {
    return this.operations.execute(
      request,
      collection.permissions,
      async (tx, h) => {
        const { subject, membershipId } =
          this.hospitals.requireContext(request);
        const scope: CursorScope = {
          collection: collection.name,
          hospitalId: h,
          subject,
          membershipId,
          order: collection.order,
          filters: collection.filters ?? [],
        };
        const cursor = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        return pageFromLookahead(
          await rows(tx, h, cursor),
          query.limit,
          (row) => this.cursors.encode(collection.position(row), scope),
        );
      },
    );
  }

  departments(request: Request, query: Page) {
    return this.page<Department>(
      request,
      query,
      {
        name: 'doctor.departments',
        permissions: doctorContextPermissions,
        order: 'startedAt:desc,id:desc',
        position: (row) => ({ timestamp: row.startedAt, id: row.assignmentId }),
      },
      (tx, h, cursor) => tx.$queryRaw<Department[]>`
      SELECT assignment_id AS "assignmentId", department_id AS "departmentId",
        ward_id AS "wardId", started_at_utc AS "startedAt"
      FROM hospitalflow_coordination.read_doctor_departments(
        ${h}::uuid, ${cursor?.timestamp ?? null}::timestamptz,
        ${cursor?.id ?? null}::uuid, ${query.limit + 1}::integer)
      ORDER BY started_at_utc DESC, assignment_id DESC
    `,
    );
  }

  specializations(request: Request, query: Page) {
    return this.page<Specialization>(
      request,
      query,
      {
        name: 'doctor.specializations',
        permissions: doctorContextPermissions,
        order: 'assignedAt:desc,id:desc',
        position: (row) => ({
          timestamp: row.assignedAt,
          id: row.assignmentId,
        }),
      },
      (tx, h, cursor) => tx.$queryRaw<Specialization[]>`
      SELECT assignment_id AS "assignmentId", specialization_id AS "specializationId",
        code, name, assigned_at_utc AS "assignedAt"
      FROM hospitalflow_coordination.read_doctor_specializations(
        ${h}::uuid, ${cursor?.timestamp ?? null}::timestamptz,
        ${cursor?.id ?? null}::uuid, ${query.limit + 1}::integer)
      ORDER BY assigned_at_utc DESC, assignment_id DESC
    `,
    );
  }

  patients(request: Request, query: z.output<typeof patientPage>) {
    const code = query.recordCode ?? null;
    const identity = query.identityStatus ?? null;
    return this.page<Patient>(
      request,
      query,
      {
        name: 'doctor.patients',
        permissions: doctorPatientPermissions,
        order: 'createdAt:desc,id:desc',
        filters: [code, identity],
        position: (row) => ({ timestamp: row.createdAt, id: row.patientId }),
      },
      async (tx, h, cursor) => {
        const { staffId } = await this.profileFor(tx, h);
        return tx.$queryRaw<Patient[]>`
        SELECT p.id AS "patientId", p.record_code AS "recordCode", p.identity_status::text AS "identityStatus",
          to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
        FROM hospitalflow_care.patients p
        WHERE p.hospital_id = ${h}::uuid AND p.status = 'ACTIVE'
          AND (${code}::text IS NULL OR p.record_code = ${code}::text)
          AND (${identity}::text IS NULL OR p.identity_status = ${identity}::hospitalflow_care.identity_status)
          AND EXISTS (
            SELECT 1 FROM hospitalflow_care.encounters e
            WHERE (e.hospital_id, e.patient_id) = (p.hospital_id, p.id)
              AND e.status IN ('REGISTERED', 'ACTIVE')
              ${physicianCare(staffId)}
          )
          ${before(Prisma.sql`p.created_at`, Prisma.sql`p.id`, cursor)}
        ORDER BY p.created_at DESC, p.id DESC LIMIT ${query.limit + 1}
      `;
      },
    );
  }

  encounters(
    request: Request,
    patientId: string,
    query: z.output<typeof encounterPage>,
  ) {
    const status = query.status ?? null;
    const type = query.type ?? null;
    return this.page<AssignedEncounter>(
      request,
      query,
      {
        name: 'doctor.patient.encounters',
        permissions: doctorPatientPermissions,
        order: 'openedAt:desc,id:desc',
        filters: [patientId, status, type],
        position: (row) => ({ timestamp: row.openedAt, id: row.encounterId }),
      },
      async (tx, h, cursor) => {
        const { staffId } = await this.profileFor(tx, h);
        return tx.$queryRaw<AssignedEncounter[]>`
        ${assignedEncounterSelect}
        WHERE e.hospital_id = ${h}::uuid AND e.patient_id = ${patientId}::uuid
          AND (${status}::text IS NULL OR e.status = ${status}::hospitalflow_care.encounter_status)
          AND (${type}::text IS NULL OR e.encounter_type = ${type}::hospitalflow_care.encounter_type)
          ${physicianCare(staffId)}
          ${before(Prisma.sql`e.opened_at`, Prisma.sql`e.id`, cursor)}
        ORDER BY e.opened_at DESC, e.id DESC LIMIT ${query.limit + 1}
      `;
      },
    );
  }

  assignments(request: Request, query: Page, history: boolean) {
    return this.page<Assignment>(
      request,
      query,
      {
        name: history ? 'doctor.reviews.history' : 'doctor.reviews.inbox',
        permissions: history
          ? doctorHistoryPermissions
          : doctorInboxPermissions,
        order: 'assignedAt:desc,id:desc',
        position: (row) => ({
          timestamp: row.assignedAt,
          id: row.assignmentId,
        }),
      },
      (tx, h, cursor) => tx.$queryRaw<Assignment[]>`
      SELECT review_id AS "reviewId", request_id AS "requestId", encounter_id AS "encounterId",
        doctor_task_id AS "doctorTaskId", task_version AS "taskVersion", task_status AS "taskStatus",
        assignment_id AS "assignmentId", assignment_status AS "assignmentStatus",
        assigned_at_utc AS "assignedAt", ended_at_utc AS "endedAt", review_status AS "reviewStatus"
      FROM hospitalflow_coordination.read_doctor_review_assignments(
        ${h}::uuid, ${history}::boolean, ${cursor?.timestamp ?? null}::timestamptz,
        ${cursor?.id ?? null}::uuid, ${query.limit + 1}::integer)
      ORDER BY assigned_at_utc DESC, assignment_id DESC
    `,
    );
  }

  review(request: Request, reviewId: string) {
    return this.operations.execute(
      request,
      doctorHistoryPermissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<Review[]>`
        SELECT review_id AS "reviewId", request_id AS "requestId", encounter_id AS "encounterId",
          nursing_task_id AS "nursingTaskId", doctor_task_id AS "doctorTaskId",
          task_version AS "taskVersion", task_status AS "taskStatus", assignment_id AS "assignmentId",
          assignment_status AS "assignmentStatus", review_status AS "reviewStatus", response, follow_up AS "followUp"
        FROM hospitalflow_coordination.read_doctor_review(${h}::uuid, ${reviewId}::uuid)
      `;
        return requireResource(row);
      },
    );
  }

  responses(request: Request, reviewId: string, query: Page) {
    return this.page<Response>(
      request,
      query,
      {
        name: 'doctor.reviews.responses',
        permissions: doctorHistoryPermissions,
        order: 'ordinal:desc',
        filters: [reviewId],
        position: (row) => ({ timestamp: row.submittedAt, id: row.responseId }),
      },
      async (tx, h, cursor) => {
        const rows = await tx.$queryRaw<
          { response: Omit<Response, 'effective'>; effective: boolean }[]
        >`
        SELECT response, effective
        FROM hospitalflow_coordination.read_doctor_response_history(
          ${h}::uuid, ${reviewId}::uuid, ${cursor?.timestamp ?? null}::timestamptz,
          ${cursor?.id ?? null}::uuid, ${query.limit + 1}::integer)
        ORDER BY (response->>'ordinal')::integer DESC
      `;
        return rows.map((row) => ({
          ...row.response,
          effective: row.effective,
        }));
      },
    );
  }
}
