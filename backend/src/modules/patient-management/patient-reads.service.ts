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
  CareContextService,
  encounterContextPermissions,
  patientContextPermissions,
  type AssignedEncounter,
} from '../contextual-access/care-context.service.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import {
  ownContactPermissions,
  ownEncounterHistoryPermissions,
  ownRequestReadPermissions,
  staffPatientReadPermissions,
  type careTeamView,
  type encounterPage,
  type locationView,
  type ownCareTeamView,
  type ownContactView,
  type ownEncounterHistoryPage,
  type ownEncounterHistoryView,
  type ownEncounterPage,
  type ownEncounterView,
  type ownLocationView,
  type ownRequestPage,
  type ownRequestProgressView,
  type ownRequestView,
  type patientPage,
  type patientView,
  type relatedCarePage,
} from './patient-contracts.js';

type Patient = z.output<typeof patientView>;
type Location = z.output<typeof locationView>;
type TeamAssignment = z.output<typeof careTeamView>;
type OwnRequest = z.output<typeof ownRequestView>;
type OwnContact = z.output<typeof ownContactView>;
type OwnEncounter = z.output<typeof ownEncounterView>;
type OwnEncounterHistory = z.output<typeof ownEncounterHistoryView>;
type OwnLocation = z.output<typeof ownLocationView>;
type OwnCareTeam = z.output<typeof ownCareTeamView>;
type OwnRequestProgress = z.output<typeof ownRequestProgressView>;
type Page = { limit: number; cursor?: string };
type PatientPage = z.output<typeof patientPage>;
type EncounterPage = z.output<typeof encounterPage>;
type RelatedCarePage = z.output<typeof relatedCarePage>;
type OwnRequestPage = z.output<typeof ownRequestPage>;

const patientSelect = Prisma.sql`
  SELECT p.id AS "patientId", p.record_code AS "recordCode", p.identity_status::text AS "identityStatus",
    to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
  FROM hospitalflow_care.patients p
`;
// Care's patient RLS also admits a verified account link. Staff views need a separate
// professional relationship, even for a clinician who has a patient account.
const professionallyAssigned = Prisma.sql`
  AND EXISTS (
    SELECT 1 FROM hospitalflow_care.encounters assigned
    WHERE assigned.hospital_id = p.hospital_id AND assigned.patient_id = p.id
      AND hospitalflow_care.can_care(p.hospital_id, assigned.id, 'patient.record.read.assigned')
  )
`;
const ownRequestSelect = Prisma.sql`
  SELECT r.id AS "requestId", r.encounter_id AS "encounterId", r.status::text,
    to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
    to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
  FROM hospitalflow_workflow.service_requests r
`;

function beforePosition(
  time: Prisma.Sql,
  id: Prisma.Sql,
  cursor: CursorPosition | null,
) {
  return cursor
    ? Prisma.sql`AND (${time}, ${id}) < (${cursor.timestamp}::timestamptz, ${cursor.id}::uuid)`
    : Prisma.empty;
}

type Binding<Row> = {
  collection: string;
  permission: OperationPermissions;
  order: string;
  filters: CursorScope['filters'];
  position: (row: Row) => CursorPosition;
};

@Injectable()
export class PatientReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(CareContextService) private readonly care: CareContextService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private paginate<Row>(
    request: Request,
    query: Page,
    binding: Binding<Row>,
    select: (
      tx: Prisma.TransactionClient,
      hospitalId: string,
      before: CursorPosition | null,
    ) => Promise<Row[]>,
  ) {
    return this.operations.execute(request, binding.permission, (tx, h) =>
      this.page(request, query, binding, (before) => select(tx, h, before)),
    );
  }

  private paginateOwn<Row>(
    request: Request,
    query: Page,
    binding: Omit<Binding<Row>, 'permission'>,
    select: (
      tx: Prisma.TransactionClient,
      hospitalId: string,
      patientId: string,
      before: CursorPosition | null,
    ) => Promise<Row[]>,
  ) {
    return this.operations.execute(
      request,
      patientContextPermissions,
      async (tx, h) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        return this.page(
          request,
          query,
          {
            ...binding,
            filters: [patientId, ...binding.filters],
          },
          (before) => select(tx, h, patientId, before),
        );
      },
    );
  }

  private async page<Row>(
    request: Request,
    query: Page,
    binding: Omit<Binding<Row>, 'permission'>,
    select: (before: CursorPosition | null) => Promise<Row[]>,
  ) {
    const { hospitalId, subject, membershipId } =
      this.hospitals.requireContext(request);
    const { collection, order, filters } = binding;
    const scope = {
      collection,
      hospitalId,
      subject,
      membershipId,
      order,
      filters,
    };
    const before = query.cursor
      ? this.cursors.decode(query.cursor, scope)
      : null;
    const rows = await select(before);
    return pageFromLookahead(rows, query.limit, (row) =>
      this.cursors.encode(binding.position(row), scope),
    );
  }

  ownProfile(request: Request) {
    return this.operations.execute(
      request,
      patientContextPermissions,
      (tx, h) => this.care.ownPatient(tx, h),
    );
  }

  ownContact(request: Request) {
    return this.operations.execute(
      request,
      ownContactPermissions,
      async (tx, h) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        const [contact] = await tx.$queryRaw<OwnContact[]>`
          SELECT telephone, email, version
          FROM hospitalflow_care.read_own_patient_contact(${h}::uuid, ${patientId}::uuid)
        `;
        return requireResource(contact);
      },
    );
  }

  ownEncounterHistory(
    request: Request,
    query: z.output<typeof ownEncounterHistoryPage>,
  ) {
    const status = query.status ?? null;
    return this.operations.execute(
      request,
      ownEncounterHistoryPermissions,
      async (tx, h) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        const [binding] = await tx.$queryRaw<{ linkId: string }[]>`
          SELECT hospitalflow_care.own_encounter_history_cursor_binding(
            ${h}::uuid, ${patientId}::uuid
          ) AS "linkId"
        `;
        return this.page<OwnEncounterHistory>(
          request,
          query,
          {
            collection: 'care.patient.ownEncounterHistory',
            order: 'openedAt:desc,id:desc',
            filters: [patientId, requireResource(binding).linkId, status],
            position: (row) => ({ timestamp: row.openedAt, id: row.encounterId }),
          },
          (before) => tx.$queryRaw<OwnEncounterHistory[]>`
            SELECT encounter_id AS "encounterId", encounter_type AS "type", status,
              opened_at_utc AS "openedAt", activation_recorded_at_utc AS "activationRecordedAt", closed_at_utc AS "closedAt"
            FROM hospitalflow_care.read_own_encounter_history(
              ${h}::uuid, ${patientId}::uuid, ${status}::text,
              ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
            )
            ORDER BY opened_at_utc DESC, encounter_id DESC
          `,
        );
      },
    );
  }

  ownEncounters(request: Request, query: z.output<typeof ownEncounterPage>) {
    return this.paginateOwn<OwnEncounter>(
      request,
      query,
      {
        collection: 'care.patient.ownEncounters',
        order: 'openedAt:desc,id:desc',
        filters: [query.status ?? null],
        position: (row) => ({ timestamp: row.openedAt, id: row.encounterId }),
      },
      (tx, h, patientId, before) => tx.$queryRaw<OwnEncounter[]>`
        SELECT encounter_id AS "encounterId", encounter_type AS "type", status, opened_at_utc AS "openedAt"
        FROM hospitalflow_care.read_own_encounters(
          ${h}::uuid, ${patientId}::uuid, ${query.status ?? null}::text,
          ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
        )
        ORDER BY opened_at_utc DESC, encounter_id DESC
      `,
    );
  }

  ownEncounterLocation(request: Request, encounterId: string) {
    return this.operations.execute(
      request,
      patientContextPermissions,
      async (tx, h) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        const [row] = await tx.$queryRaw<OwnLocation[]>`
        SELECT ${encounterId}::uuid AS "encounterId", location_id AS "locationId",
          room_id AS "roomId", bed_id AS "bedId", started_at_utc AS "startedAt"
        FROM hospitalflow_care.read_own_encounter_location(${h}::uuid, ${patientId}::uuid, ${encounterId}::uuid)
      `;
        return requireResource(row);
      },
    );
  }

  ownCareTeam(request: Request, encounterId: string, query: Page) {
    return this.paginateOwn<OwnCareTeam>(
      request,
      query,
      {
        collection: 'care.patient.ownCareTeam',
        order: 'startedAt:desc,id:desc',
        filters: [encounterId],
        position: (row) => ({ timestamp: row.startedAt, id: row.assignmentId }),
      },
      (tx, h, patientId, before) => tx.$queryRaw<OwnCareTeam[]>`
        SELECT assignment_id AS "assignmentId", duty, started_at_utc AS "startedAt"
        FROM hospitalflow_care.read_own_care_team(
          ${h}::uuid, ${patientId}::uuid, ${encounterId}::uuid, ${before?.timestamp ?? null}::timestamptz,
          ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
        )
        ORDER BY started_at_utc DESC, assignment_id DESC
      `,
    );
  }

  ownRequestProgress(request: Request, requestId: string) {
    return this.operations.execute(
      request,
      ownRequestReadPermissions,
      async (tx, h) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        const [row] = await tx.$queryRaw<OwnRequestProgress[]>`
        SELECT request_id AS "requestId", encounter_id AS "encounterId", status, description,
          created_at_utc AS "createdAt", updated_at_utc AS "updatedAt", tasks, verifications, escalations
        FROM hospitalflow_workflow.read_own_patient_request_progress(${h}::uuid, ${patientId}::uuid, ${requestId}::uuid)
      `;
        return requireResource(row);
      },
    );
  }

  private async findPatient(
    tx: Prisma.TransactionClient,
    hospitalId: string,
    patientId: string,
  ) {
    const [patient] = await tx.$queryRaw<Patient[]>`
      ${patientSelect}
      WHERE p.hospital_id = ${hospitalId}::uuid AND p.id = ${patientId}::uuid
        ${professionallyAssigned}
    `;
    return requireResource(patient);
  }

  patient(request: Request, patientId: string) {
    return this.operations.execute(
      request,
      staffPatientReadPermissions,
      (tx, h) => this.findPatient(tx, h, patientId),
    );
  }

  patients(request: Request, query: PatientPage) {
    const code = query.recordCode ?? null;
    const identity = query.identityStatus ?? null;
    return this.paginate<Patient>(
      request,
      query,
      {
        collection: 'care.patients',
        permission: staffPatientReadPermissions,
        order: 'createdAt:desc,id:desc',
        filters: [code, identity],
        position: (row) => ({ timestamp: row.createdAt, id: row.patientId }),
      },
      (tx, h, before) => tx.$queryRaw<Patient[]>`
      ${patientSelect}
      WHERE p.hospital_id = ${h}::uuid
        AND (${code}::text IS NULL OR p.record_code = ${code}::text)
        AND (${identity}::hospitalflow_care.identity_status IS NULL
          OR p.identity_status = ${identity}::hospitalflow_care.identity_status)
        ${professionallyAssigned}
        ${beforePosition(Prisma.sql`p.created_at`, Prisma.sql`p.id`, before)}
      ORDER BY p.created_at DESC, p.id DESC LIMIT ${query.limit + 1}
    `,
    );
  }

  encounters(request: Request, patientId: string, query: EncounterPage) {
    const status = query.status ?? null;
    const type = query.type ?? null;
    return this.paginate<AssignedEncounter>(
      request,
      query,
      {
        collection: 'care.patient.encounters',
        permission: staffPatientReadPermissions,
        order: 'openedAt:desc,id:desc',
        filters: [patientId, status, type],
        position: (row) => ({ timestamp: row.openedAt, id: row.encounterId }),
      },
      async (tx, h, before) => {
        await this.findPatient(tx, h, patientId);
        return tx.$queryRaw<AssignedEncounter[]>`
        ${assignedEncounterSelect}
        WHERE e.hospital_id = ${h}::uuid AND e.patient_id = ${patientId}::uuid
          AND (${status}::hospitalflow_care.encounter_status IS NULL
            OR e.status = ${status}::hospitalflow_care.encounter_status)
          AND (${type}::hospitalflow_care.encounter_type IS NULL
            OR e.encounter_type = ${type}::hospitalflow_care.encounter_type)
          ${beforePosition(Prisma.sql`e.opened_at`, Prisma.sql`e.id`, before)}
        ORDER BY e.opened_at DESC, e.id DESC LIMIT ${query.limit + 1}
      `;
      },
    );
  }

  encounter(request: Request, encounterId: string) {
    return this.operations.execute(
      request,
      encounterContextPermissions,
      (tx, h) => this.care.assignedEncounter(tx, h, encounterId),
    );
  }

  locations(request: Request, encounterId: string, query: RelatedCarePage) {
    return this.paginate<Location>(
      request,
      query,
      {
        collection: 'care.encounter.locations',
        permission: encounterContextPermissions,
        order: 'startedAt:desc,id:desc',
        filters: [encounterId, query.scope],
        position: (row) => ({ timestamp: row.startedAt, id: row.locationId }),
      },
      async (tx, h, before) => {
        await this.care.assignedEncounter(tx, h, encounterId);
        return tx.$queryRaw<Location[]>`
        SELECT l.id AS "locationId", l.encounter_id AS "encounterId",
          l.department_id AS "departmentId", l.ward_id AS "wardId", l.room_id AS "roomId", l.bed_id AS "bedId",
          to_char(l.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startedAt",
          to_char(l.ended_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "endedAt"
        FROM hospitalflow_care.encounter_locations l
        WHERE l.hospital_id = ${h}::uuid AND l.encounter_id = ${encounterId}::uuid
          AND (${query.scope === 'history'}::boolean OR l.ended_at IS NULL)
          ${beforePosition(Prisma.sql`l.started_at`, Prisma.sql`l.id`, before)}
        ORDER BY l.started_at DESC, l.id DESC LIMIT ${query.limit + 1}
      `;
      },
    );
  }

  careTeam(request: Request, encounterId: string, query: RelatedCarePage) {
    return this.paginate<TeamAssignment>(
      request,
      query,
      {
        collection: 'care.encounter.team',
        permission: encounterContextPermissions,
        order: 'startedAt:desc,id:desc',
        filters: [encounterId, query.scope],
        position: (row) => ({ timestamp: row.startedAt, id: row.assignmentId }),
      },
      async (tx, h, before) => {
        await this.care.assignedEncounter(tx, h, encounterId);
        return tx.$queryRaw<TeamAssignment[]>`
        SELECT a.id AS "assignmentId", a.encounter_id AS "encounterId", a.staff_id AS "staffId",
          a.kind::text,
          to_char(a.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startedAt",
          to_char(a.ended_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "endedAt"
        FROM hospitalflow_care.care_team_assignments a
        WHERE a.hospital_id = ${h}::uuid AND a.encounter_id = ${encounterId}::uuid
          AND (${query.scope === 'history'}::boolean OR a.ended_at IS NULL)
          ${beforePosition(Prisma.sql`a.started_at`, Prisma.sql`a.id`, before)}
        ORDER BY a.started_at DESC, a.id DESC LIMIT ${query.limit + 1}
      `;
      },
    );
  }

  ownRequests(request: Request, query: OwnRequestPage) {
    const { membershipId } = this.hospitals.requireContext(request);
    const status = query.status ?? null;
    return this.paginate<OwnRequest>(
      request,
      query,
      {
        collection: 'care.patient.ownRequests',
        permission: ownRequestReadPermissions,
        order: 'createdAt:desc,id:desc',
        filters: [status],
        position: (row) => ({ timestamp: row.createdAt, id: row.requestId }),
      },
      async (tx, h, before) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        return tx.$queryRaw<OwnRequest[]>`
        ${ownRequestSelect}
        WHERE r.hospital_id = ${h}::uuid AND r.patient_id = ${patientId}::uuid
          AND r.originator_membership_id = ${membershipId}::uuid AND r.encounter_id IS NOT NULL
          AND (${status}::hospitalflow_workflow.request_status IS NULL
            OR r.status = ${status}::hospitalflow_workflow.request_status)
          ${beforePosition(Prisma.sql`r.created_at`, Prisma.sql`r.id`, before)}
        ORDER BY r.created_at DESC, r.id DESC LIMIT ${query.limit + 1}
      `;
      },
    );
  }

  ownRequest(request: Request, requestId: string) {
    const { membershipId } = this.hospitals.requireContext(request);
    return this.operations.execute(
      request,
      ownRequestReadPermissions,
      async (tx, h) => {
        const { patientId } = await this.care.ownPatient(tx, h);
        const [result] = await tx.$queryRaw<OwnRequest[]>`
        ${ownRequestSelect}
        WHERE r.hospital_id = ${h}::uuid AND r.id = ${requestId}::uuid
          AND r.patient_id = ${patientId}::uuid AND r.originator_membership_id = ${membershipId}::uuid
          AND r.encounter_id IS NOT NULL
      `;
        return requireResource(result);
      },
    );
  }
}
