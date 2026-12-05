import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { rethrowCareFailure } from './care-operation-errors.js';
import {
  careTeamPermissions,
  lifecyclePermissions,
  locationPermissions,
  registerEncounterPermissions,
  type assignLocationBody,
  type careTeamBody,
  type newEncounterBody,
} from './patient-contracts.js';

type NewEncounter = z.output<typeof newEncounterBody>;
type LocationTarget = z.output<typeof assignLocationBody>;
type TeamMember = z.output<typeof careTeamBody>;
type NextStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

@Injectable()
export class EncounterService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private mutate<T>(
    request: Request,
    permissions: OperationPermissions,
    command: (tx: Prisma.TransactionClient, hospitalId: string) => Promise<T>,
  ): Promise<T> {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, (tx, h) =>
        command(tx, h).catch(rethrowCareFailure),
      ),
    );
  }

  register(request: Request, patientId: string, body: NewEncounter) {
    return this.mutate(request, registerEncounterPermissions, async (tx, h) => {
      const [encounter] = await tx.$queryRaw<{ encounterId: string }[]>`
        SELECT hospitalflow_care.register_encounter(
          ${h}::uuid, ${patientId}::uuid, ${body.encounterCode}::text, ${body.type}::hospitalflow_care.encounter_type
        ) AS "encounterId"
      `;
      return {
        encounterId: requireResource(encounter).encounterId,
        patientId,
        status: 'REGISTERED' as const,
      };
    });
  }

  transition<Status extends NextStatus>(
    request: Request,
    encounterId: string,
    status: Status,
  ) {
    return this.mutate(request, lifecyclePermissions, async (tx, h) => {
      await tx.$queryRaw`
        SELECT hospitalflow_care.transition_encounter(
          ${h}::uuid, ${encounterId}::uuid, ${status}::hospitalflow_care.encounter_status
        )::text
      `;
      return { encounterId, status };
    });
  }

  allocate(
    request: Request,
    encounterId: string,
    target: LocationTarget,
    expectedLocationId: string | null,
  ) {
    return this.mutate(request, locationPermissions, async (tx, h) => ({
      encounterId,
      locationId: requireResource(
        await this.move(tx, h, encounterId, target, expectedLocationId),
      ),
    }));
  }

  release(request: Request, encounterId: string, expectedLocationId: string) {
    return this.mutate(request, locationPermissions, async (tx, h) => {
      await this.move(tx, h, encounterId, {}, expectedLocationId);
      return { encounterId, locationId: null };
    });
  }

  private async move(
    tx: Prisma.TransactionClient,
    hospitalId: string,
    encounterId: string,
    target: LocationTarget,
    expectedLocationId: string | null,
  ) {
    const [result] = await tx.$queryRaw<{ locationId: string | null }[]>`
      SELECT hospitalflow_care.move_encounter(
        ${hospitalId}::uuid, ${encounterId}::uuid, ${target.departmentId ?? null}::uuid, ${target.wardId ?? null}::uuid,
        ${target.roomId ?? null}::uuid, ${target.bedId ?? null}::uuid, ${expectedLocationId}::uuid
      ) AS "locationId"
    `;
    return requireResource(result).locationId;
  }

  setCareTeam(
    request: Request,
    encounterId: string,
    member: TeamMember,
    assign: boolean,
  ) {
    return this.mutate(request, careTeamPermissions, async (tx, h) => {
      const [result] = await tx.$queryRaw<{ changed: boolean }[]>`
        SELECT hospitalflow_care.set_team_assignment(
          ${h}::uuid, ${encounterId}::uuid, ${member.staffId}::uuid, ${member.kind}::hospitalflow_care.care_team_kind,
          ${assign}::boolean
        ) AS changed
      `;
      requireResource(result?.changed ? result : undefined);
      return { encounterId, staffId: member.staffId, kind: member.kind };
    });
  }
}
