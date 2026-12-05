import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from './contextual-operation.service.js';
import { requireResource, resourceId } from './resource-input.js';

export const patientContextPermissions = [
  'identity.membership.read.self',
] as const satisfies OperationPermissions;
export const encounterContextPermissions = [
  'encounter.read.assigned',
] as const satisfies OperationPermissions;
export const departmentContextPermissions = [
  'identity.membership.read.self',
] as const satisfies OperationPermissions;

export interface PatientContext {
  patientId: string;
}

export interface OwnPatientProfile extends PatientContext {
  recordCode: string;
  identityStatus: 'VERIFIED';
}

export interface EncounterContext {
  encounterId: string;
  patientId: string;
  status: string;
}

export interface AssignedEncounter extends EncounterContext {
  encounterCode: string;
  type: 'OUTPATIENT' | 'INPATIENT' | 'EMERGENCY';
  status: 'REGISTERED' | 'ACTIVE';
  openedAt: string;
  updatedAt: string;
}

export const assignedEncounterSelect = Prisma.sql`
  SELECT e.id AS "encounterId", e.patient_id AS "patientId",
    e.encounter_code AS "encounterCode", e.encounter_type::text AS type, e.status::text,
    to_char(e.opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "openedAt",
    to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
  FROM hospitalflow_care.encounters e
`;

export interface DepartmentAssignmentContext {
  staffId: string;
  departmentId: string;
  wardId: string | null;
}

@Injectable()
export class CareContextService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  readPatient(request: Request, input: unknown): Promise<PatientContext> {
    const patientId = resourceId(input);
    return this.operations.execute(
      request,
      patientContextPermissions,
      async (tx, h) => {
        const [patient] = await tx.$queryRaw<PatientContext[]>`
        SELECT own.patient_id AS "patientId"
        FROM hospitalflow_care.own_verified_patient_context(${h}::uuid, ${patientId}::uuid) own
      `;
        return requireResource(patient);
      },
    );
  }

  async ownPatient(
    tx: Prisma.TransactionClient,
    hospitalId: string,
  ): Promise<OwnPatientProfile> {
    const [patient] = await tx.$queryRaw<OwnPatientProfile[]>`
      SELECT p.id AS "patientId", p.record_code AS "recordCode",
        p.identity_status::text AS "identityStatus"
      FROM hospitalflow_care.patients p
      JOIN LATERAL hospitalflow_care.own_verified_patient_context(${hospitalId}::uuid, p.id) own
        ON own.patient_id = p.id
      WHERE p.hospital_id = ${hospitalId}::uuid
      LIMIT 1
    `;
    return requireResource(patient);
  }

  async assignedEncounter(
    tx: Prisma.TransactionClient,
    hospitalId: string,
    encounterId: string,
    patientId?: string,
  ): Promise<AssignedEncounter> {
    const patientFilter = patientId
      ? Prisma.sql`AND e.patient_id = ${patientId}::uuid`
      : Prisma.empty;
    const [encounter] = await tx.$queryRaw<AssignedEncounter[]>`
      ${assignedEncounterSelect}
      WHERE e.hospital_id = ${hospitalId}::uuid AND e.id = ${encounterId}::uuid
        ${patientFilter}
    `;
    return requireResource(encounter);
  }

  readEncounter(
    request: Request,
    input: { patientId: unknown; encounterId: unknown },
  ): Promise<EncounterContext> {
    const patientId = resourceId(input.patientId);
    const encounterId = resourceId(input.encounterId);
    return this.operations.execute(
      request,
      encounterContextPermissions,
      async (tx, h) => {
        const encounter = await this.assignedEncounter(
          tx,
          h,
          encounterId,
          patientId,
        );
        return {
          encounterId: encounter.encounterId,
          patientId: encounter.patientId,
          status: encounter.status,
        };
      },
    );
  }

  readDepartmentAssignments(
    request: Request,
    input: unknown,
  ): Promise<DepartmentAssignmentContext[]> {
    const departmentId = resourceId(input);
    return this.operations.execute(
      request,
      departmentContextPermissions,
      async (tx, h) => {
        const rows = await tx.$queryRaw<DepartmentAssignmentContext[]>`
        SELECT s.staff_id AS "staffId", s.department_id AS "departmentId", s.ward_id AS "wardId"
        FROM hospitalflow_care.staff_department_assignments s
        WHERE s.hospital_id = ${h}::uuid AND s.department_id = ${departmentId}::uuid
          AND s.staff_id = hospitalflow_care.current_staff(s.hospital_id) AND s.ended_at IS NULL
        ORDER BY s.id LIMIT 25
      `;
        requireResource(rows[0]);
        return rows;
      },
    );
  }
}
