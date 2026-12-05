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
  nursingAssignmentPermissions,
  nursingContextPermissions,
  nursingPatientPermissions,
  nursingReviewReadPermissions,
  type assignedAssistance,
  type departmentAssignment,
  type nursingAssignment,
  type nursingAssignmentsPage,
  type nursingProfile,
  type nursingReview,
} from './nursing-contracts.js';

type Profile = z.output<typeof nursingProfile>;
type Patient = z.output<typeof patientView>;
type Department = z.output<typeof departmentAssignment>;
type Assignment = z.output<typeof nursingAssignment>;
type Page = { limit: number; cursor?: string };

type Collection<Row> = {
  name: string;
  permissions: OperationPermissions;
  order: string;
  filters?: CursorScope['filters'];
  position(row: Row): CursorPosition;
};

function beforePosition(
  time: Prisma.Sql,
  id: Prisma.Sql,
  before: CursorPosition | null,
) {
  return before
    ? Prisma.sql`AND (${time}, ${id}) < (${before.timestamp}::timestamptz, ${before.id}::uuid)`
    : Prisma.empty;
}

@Injectable()
export class NursingReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private async profileFor(tx: Prisma.TransactionClient, hospitalId: string) {
    const [profile] = await tx.$queryRaw<Profile[]>`
      SELECT own.staff_id AS "staffId", s.staff_code AS "staffCode", own.nursing_roles AS roles
      FROM hospitalflow_coordination.own_nursing_staff(${hospitalId}::uuid) own
      JOIN hospitalflow_care.staff s ON s.hospital_id = ${hospitalId}::uuid AND s.id = own.staff_id
    `;
    return requireResource(profile);
  }

  profile(request: Request) {
    return this.operations.execute(
      request,
      nursingContextPermissions,
      (tx, h) => this.profileFor(tx, h),
    );
  }

  private page<Row>(
    request: Request,
    query: Page,
    collection: Collection<Row>,
    rows: (
      tx: Prisma.TransactionClient,
      hospitalId: string,
      staffId: string,
      before: CursorPosition | null,
    ) => Promise<Row[]>,
  ) {
    return this.operations.execute(
      request,
      collection.permissions,
      async (tx, h) => {
        const { staffId } = await this.profileFor(tx, h);
        const { subject, membershipId } =
          this.hospitals.requireContext(request);
        const scope: CursorScope = {
          collection: collection.name,
          hospitalId: h,
          subject,
          membershipId,
          order: collection.order,
          filters: [staffId, ...(collection.filters ?? [])],
        };
        const position = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const page = await rows(tx, h, staffId, position);
        return pageFromLookahead(page, query.limit, (row) =>
          this.cursors.encode(collection.position(row), scope),
        );
      },
    );
  }

  departments(request: Request, query: Page) {
    return this.page<Department>(
      request,
      query,
      {
        name: 'nursing.departments',
        permissions: nursingContextPermissions,
        order: 'startedAt:desc,id:desc',
        position: (row) => ({ timestamp: row.startedAt, id: row.assignmentId }),
      },
      (tx, h, _staffId, before) => tx.$queryRaw<Department[]>`
      SELECT assignment_id AS "assignmentId", department_id AS "departmentId",
        ward_id AS "wardId", started_at_utc AS "startedAt"
      FROM hospitalflow_coordination.read_nursing_departments(
        ${h}::uuid, ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
      )
      ORDER BY started_at_utc DESC, assignment_id DESC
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
        name: 'nursing.patients',
        permissions: nursingPatientPermissions,
        order: 'createdAt:desc,id:desc',
        filters: [code, identity],
        position: (row) => ({ timestamp: row.createdAt, id: row.patientId }),
      },
      (tx, h, staffId, before) => tx.$queryRaw<Patient[]>`
      SELECT p.id AS "patientId", p.record_code AS "recordCode", p.identity_status::text AS "identityStatus",
        to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
      FROM hospitalflow_care.patients p
      WHERE p.hospital_id = ${h}::uuid
        AND (${code}::text IS NULL OR p.record_code = ${code}::text)
        AND (${identity}::text IS NULL OR p.identity_status = ${identity}::hospitalflow_care.identity_status)
        AND EXISTS (
          SELECT 1 FROM hospitalflow_care.encounters e
          JOIN hospitalflow_care.care_team_assignments a ON (a.hospital_id, a.encounter_id) = (e.hospital_id, e.id)
          WHERE e.hospital_id = p.hospital_id AND e.patient_id = p.id AND a.staff_id = ${staffId}::uuid
            AND a.kind = 'NURSE' AND a.ended_at IS NULL
            AND hospitalflow_care.can_care(e.hospital_id, e.id, 'patient.record.read.assigned')
        )
        ${beforePosition(Prisma.sql`p.created_at`, Prisma.sql`p.id`, before)}
      ORDER BY p.created_at DESC, p.id DESC LIMIT ${query.limit + 1}
    `,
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
        name: 'nursing.patient.encounters',
        permissions: nursingPatientPermissions,
        order: 'openedAt:desc,id:desc',
        filters: [patientId, status, type],
        position: (row) => ({ timestamp: row.openedAt, id: row.encounterId }),
      },
      (tx, h, staffId, before) => tx.$queryRaw<AssignedEncounter[]>`
      ${assignedEncounterSelect}
      WHERE e.hospital_id = ${h}::uuid AND e.patient_id = ${patientId}::uuid
        AND (${status}::text IS NULL OR e.status = ${status}::hospitalflow_care.encounter_status)
        AND (${type}::text IS NULL OR e.encounter_type = ${type}::hospitalflow_care.encounter_type)
        AND EXISTS (
          SELECT 1 FROM hospitalflow_care.care_team_assignments a
          WHERE a.hospital_id = e.hospital_id AND a.encounter_id = e.id AND a.staff_id = ${staffId}::uuid
            AND a.kind = 'NURSE' AND a.ended_at IS NULL
            AND hospitalflow_care.can_care(e.hospital_id, e.id, 'patient.record.read.assigned')
        )
        ${beforePosition(Prisma.sql`e.opened_at`, Prisma.sql`e.id`, before)}
      ORDER BY e.opened_at DESC, e.id DESC LIMIT ${query.limit + 1}
    `,
    );
  }

  assignments(
    request: Request,
    query: z.output<typeof nursingAssignmentsPage>,
  ) {
    return this.page<Assignment>(
      request,
      query,
      {
        name: 'nursing.assignments',
        permissions: nursingAssignmentPermissions,
        order: 'assignedAt:desc,id:desc',
        filters: [query.scope, query.requestId ?? null],
        position: (row) => ({
          timestamp: row.assignedAt,
          id: row.assignmentId,
        }),
      },
      (tx, h, _staffId, before) => tx.$queryRaw<Assignment[]>`
      SELECT assignment_id AS "assignmentId", request_id AS "requestId", encounter_id AS "encounterId",
        task_id AS "taskId", review_id AS "reviewId", assignment_status AS "assignmentStatus",
        request_status AS "requestStatus", task_status AS "taskStatus", task_version AS "taskVersion",
        assigned_at_utc AS "assignedAt", ended_at_utc AS "endedAt"
      FROM hospitalflow_coordination.read_nursing_assignments(
        ${h}::uuid, ${query.scope === 'history'}::boolean, ${query.requestId ?? null}::uuid,
        ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
      )
      ORDER BY assigned_at_utc DESC, assignment_id DESC
    `,
    );
  }

  assistance(request: Request, requestId: string) {
    return this.operations.execute(
      request,
      nursingAssignmentPermissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<z.output<typeof assignedAssistance>[]>`
        SELECT request_id AS "requestId", encounter_id AS "encounterId", description
        FROM hospitalflow_coordination.read_assigned_patient_assistance(${h}::uuid, ${requestId}::uuid)
      `;
        return requireResource(row);
      },
    );
  }

  review(request: Request, reviewId: string) {
    return this.operations.execute(
      request,
      nursingReviewReadPermissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<z.output<typeof nursingReview>[]>`
        SELECT review_id AS "reviewId", request_id AS "requestId", encounter_id AS "encounterId",
          nursing_task_id AS "nursingTaskId", nursing_task_version AS "nursingTaskVersion",
          doctor_task_id AS "doctorTaskId", doctor_task_status AS "doctorTaskStatus",
          review_status AS "reviewStatus", response, follow_up AS "followUp"
        FROM hospitalflow_coordination.read_nursing_review(${h}::uuid, ${reviewId}::uuid)
      `;
        return requireResource(row);
      },
    );
  }
}
