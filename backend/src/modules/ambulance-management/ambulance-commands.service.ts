import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  availabilityManage,
  crewManage,
  equipmentInspect,
  fleetManage,
  missionAssign,
  missionExecute,
  missionRespond,
  readinessConfirm,
  shiftManage,
  type activateShiftBody,
  type ambulanceVersion,
  type availabilityBody,
  type cancelMissionBody,
  type createMissionBody,
  type createRequirementBody,
  type crewKey,
  type crewMembershipBody,
  type declineMissionBody,
  type inspectionBody,
  type maintenanceBody,
  type missionKey,
  type reassignMissionBody,
  type registerCatalogBody,
  type registerVehicleBody,
  type shiftKey,
  type typeKey,
  type vehicleKey,
} from './ambulance-contracts.js';
import { rethrowAmbulanceFailure } from './ambulance-errors.js';

@Injectable()
export class AmbulanceCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private command(
    request: Request,
    permissions: OperationPermissions,
    sql: (h: string) => Prisma.Sql,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, async (tx, h) => {
        const [row] = await tx
          .$queryRaw<{ id: string }[]>(sql(h))
          .catch(rethrowAmbulanceFailure);
        return requireResource(row).id;
      }),
    );
  }

  createFleetType(
    request: Request,
    body: z.output<typeof registerCatalogBody>,
    key: string,
  ) {
    return this.command(
      request,
      fleetManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.create_fleet_type(
        ${h}::uuid,
        ${body.code}::text,
        ${body.label}::text,
        ${key}::uuid
      ) AS id`,
    );
  }

  createRequirement(
    request: Request,
    path: z.output<typeof typeKey>,
    body: z.output<typeof createRequirementBody>,
    key: string,
  ) {
    return this.command(
      request,
      fleetManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.create_requirement(
        ${h}::uuid,
        ${path.typeId}::uuid,
        ${body.code}::text,
        ${body.label}::text,
        ${body.mandatory}::boolean,
        ${key}::uuid
      ) AS id`,
    );
  }

  registerVehicle(
    request: Request,
    body: z.output<typeof registerVehicleBody>,
    key: string,
  ) {
    return this.command(
      request,
      fleetManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.register_vehicle(
        ${h}::uuid,
        ${body.typeId}::uuid,
        ${body.code}::text,
        ${body.label}::text,
        ${key}::uuid
      ) AS id`,
    );
  }

  maintenance(
    request: Request,
    path: z.output<typeof vehicleKey>,
    body: z.output<typeof maintenanceBody>,
    key: string,
  ) {
    return this.command(
      request,
      fleetManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.set_vehicle_state(
        ${h}::uuid,
        ${path.vehicleId}::uuid,
        ${body.state}::hospitalflow_ambulance.availability,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  restriction(
    request: Request,
    path: z.output<typeof vehicleKey>,
    body: z.output<typeof availabilityBody>,
    key: string,
  ) {
    return this.command(
      request,
      availabilityManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.set_management_restriction(
        ${h}::uuid,
        ${path.vehicleId}::uuid,
        ${body.state}::hospitalflow_ambulance.availability,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  retireVehicle(
    request: Request,
    path: z.output<typeof vehicleKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      fleetManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.retire_vehicle(
        ${h}::uuid,
        ${path.vehicleId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  registerCrew(
    request: Request,
    body: z.output<typeof registerCatalogBody>,
    key: string,
  ) {
    return this.command(
      request,
      crewManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.register_crew(
        ${h}::uuid,
        ${body.code}::text,
        ${body.label}::text,
        ${key}::uuid
      ) AS id`,
    );
  }

  changeMembership(
    request: Request,
    path: z.output<typeof crewKey>,
    body: z.output<typeof crewMembershipBody>,
    key: string,
  ) {
    return this.command(
      request,
      crewManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.set_crew_member(
        ${h}::uuid,
        ${path.crewId}::uuid,
        ${body.staffId}::uuid,
        ${body.action === 'ASSIGN' ? body.duty : null}::hospitalflow_ambulance.crew_duty,
        ${body.action === 'ASSIGN' ? body.lead : null}::boolean,
        ${body.action === 'ASSIGN'}::boolean,
        ${key}::uuid
      ) AS id`,
    );
  }

  retireCrew(request: Request, path: z.output<typeof crewKey>, key: string) {
    return this.command(
      request,
      crewManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.retire_catalog(
        ${h}::uuid,
        'CREW'::text,
        ${path.crewId}::uuid,
        ${key}::uuid
      ) AS id`,
    );
  }

  activateShift(
    request: Request,
    body: z.output<typeof activateShiftBody>,
    key: string,
  ) {
    return this.command(
      request,
      shiftManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.activate_shift(
        ${h}::uuid,
        ${body.vehicleId}::uuid,
        ${body.crewId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  completeShift(
    request: Request,
    path: z.output<typeof shiftKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      shiftManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.complete_management_shift(
        ${h}::uuid,
        ${path.shiftId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  recordInspection(
    request: Request,
    path: z.output<typeof shiftKey>,
    body: z.output<typeof inspectionBody>,
    key: string,
  ) {
    return this.command(
      request,
      equipmentInspect,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.inspect_management_shift(
        ${h}::uuid,
        ${path.shiftId}::uuid,
        ${body.cleaned}::boolean,
        ${body.restocked}::boolean,
        ${JSON.stringify(body.checks)}::jsonb,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  confirmReadiness(
    request: Request,
    path: z.output<typeof shiftKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      readinessConfirm,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.confirm_management_readiness(
        ${h}::uuid,
        ${path.shiftId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  createMission(
    request: Request,
    body: z.output<typeof createMissionBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.assign_mission(
        ${h}::uuid,
        ${body.reference}::text,
        ${body.shiftId}::uuid,
        ${key}::uuid
      ) AS id`,
    );
  }

  reassignMission(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof reassignMissionBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.reassign_management_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.shiftId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  acceptMission(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      missionRespond,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.advance_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'ACCEPTED'::hospitalflow_ambulance.mission_status,
        NULL::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  declineMission(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof declineMissionBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionRespond,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.advance_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'DECLINED'::hospitalflow_ambulance.mission_status,
        ${body.reason}::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  departMission(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      missionExecute,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.advance_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'EN_ROUTE_TO_SCENE'::hospitalflow_ambulance.mission_status,
        NULL::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  cancelMission(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof cancelMissionBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.cancel_management_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.reason}::hospitalflow_ambulance.mission_reason,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }
}
