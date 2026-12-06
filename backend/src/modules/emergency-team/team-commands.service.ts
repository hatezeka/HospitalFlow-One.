import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import { rethrowAmbulanceFailure } from '../ambulance-management/ambulance-errors.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
} from '../database/database-error.js';
import type { versionBody } from '../workflow/workflow-contracts.js';
import {
  type acceptHandoverBody,
  handoverAccept,
  handoverReview,
  type reviewHandoverBody,
} from './handover-contracts.js';
import {
  type alertBody,
  type arrivalBody,
  type assignPreparationBody,
  type assignSpecialistBody,
  type assignTeamBody,
  type availabilityBody,
  communicate,
  configure,
  type configureMemberBody,
  type configurePreparationBody,
  type configureTeamBody,
  type configureUnitBody,
  confirmArrival,
  confirmReadiness,
  incomingAcknowledge,
  type incomingPath,
  type messagePath,
  type offerResponseBody,
  type preparationPath,
  type preparationResultBody,
  type releaseBody,
  type reportPath,
  type requestSpecialistBody,
  type reserveRoomBody,
  roomReserve,
  type sendMessageBody,
  specialistManage,
  type specialistPath,
  specialistRespond,
  type specialistResponseBody,
  teamAcknowledge,
  teamAssign,
  type teamPath,
} from './team-contracts.js';

function rethrowReceivingFailure(error: unknown): never {
  if (
    databaseErrorCode(error) === '40001' &&
    databaseErrorMessage(error) === 'Emergency coordination version conflict.'
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  return rethrowAmbulanceFailure(error);
}

@Injectable()
export class EmergencyTeamCommandsService {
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
          .catch(rethrowReceivingFailure);
        return requireResource(row).id;
      }),
    );
  }

  configureUnit(
    request: Request,
    body: z.output<typeof configureUnitBody>,
    key: string,
  ) {
    return this.command(
      request,
      configure,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.configure_receiver(
        ${h}::uuid,
        ${body.departmentId}::uuid,
        ${body.roomType}::hospitalflow_org.room_type,
        ${body.specialistRequired}::boolean,
        ${key}::uuid
      ) AS id`,
    );
  }

  configureTeam(
    request: Request,
    body: z.output<typeof configureTeamBody>,
    key: string,
  ) {
    return this.command(
      request,
      configure,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.configure_team(
        ${h}::uuid,
        ${body.code}::text,
        ${key}::uuid
      ) AS id`,
    );
  }

  configureMember(
    request: Request,
    path: z.output<typeof teamPath>,
    body: z.output<typeof configureMemberBody>,
    key: string,
  ) {
    return this.command(
      request,
      configure,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.configure_member(
        ${h}::uuid,
        ${path.teamId}::uuid,
        ${body.staffId}::uuid,
        ${body.action === 'ADD' ? body.duty : null}::hospitalflow_emergency.team_duty,
        ${body.action === 'ADD' ? body.required : null}::boolean,
        ${body.action === 'ADD'}::boolean,
        ${key}::uuid
      ) AS id`,
    );
  }

  availability(
    request: Request,
    body: z.output<typeof availabilityBody>,
    key: string,
  ) {
    return this.command(
      request,
      teamAcknowledge,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.declare_availability(
        ${h}::uuid,
        ${body.availableUntil}::timestamptz,
        ${key}::uuid
      ) AS id`,
    );
  }

  offerResponse(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof offerResponseBody>,
    key: string,
  ) {
    return this.command(
      request,
      incomingAcknowledge,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.change_incoming(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.decision === 'ACKNOWLEDGE'}::boolean,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  assignTeam(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof assignTeamBody>,
    key: string,
  ) {
    return this.command(
      request,
      teamAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.assign_team(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.teamId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  ackTeam(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      teamAcknowledge,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.acknowledge_team(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  reserveRoom(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof reserveRoomBody>,
    key: string,
  ) {
    return this.command(
      request,
      roomReserve,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.reserve_receiving_room(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.roomId}::uuid,
        ${body.replace}::boolean,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  releaseResources(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof releaseBody>,
    key: string,
  ) {
    return this.command(
      request,
      teamAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.release_receiving_resources(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.resource !== 'TEAM'}::boolean,
        ${body.resource !== 'ROOM'}::boolean,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  configurePreparation(
    request: Request,
    body: z.output<typeof configurePreparationBody>,
    key: string,
  ) {
    return this.command(
      request,
      configure,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.configure_preparation(
        ${h}::uuid,
        ${body.code}::text,
        ${body.kind}::hospitalflow_emergency.preparation_kind,
        ${body.mandatory}::boolean,
        ${key}::uuid
      ) AS id`,
    );
  }

  assignPreparation(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof assignPreparationBody>,
    key: string,
  ) {
    return this.command(
      request,
      teamAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.assign_preparation(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.definitionId}::uuid,
        ${body.staffId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  recordPreparation(
    request: Request,
    path: z.output<typeof preparationPath>,
    body: z.output<typeof preparationResultBody>,
    key: string,
  ) {
    return this.command(
      request,
      teamAcknowledge,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.record_preparation(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${path.preparationId}::uuid,
        ${body.result}::hospitalflow_emergency.preparation_result,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  confirm(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      confirmReadiness,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.confirm_readiness(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  arrive(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof arrivalBody>,
    key: string,
  ) {
    return this.command(
      request,
      confirmArrival,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.observe_arrival(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.observation}::hospitalflow_emergency.arrival_kind,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  processAlert(
    request: Request,
    path: z.output<typeof reportPath>,
    body: z.output<typeof alertBody>,
    key: string,
  ) {
    return this.command(
      request,
      incomingAcknowledge,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.process_alert(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${path.reportId}::uuid,
        ${body.action === 'ACKNOWLEDGE'}::boolean,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  requestSpecialist(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof requestSpecialistBody>,
    key: string,
  ) {
    return this.command(
      request,
      specialistManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.request_specialist(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${body.specializationId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  assignSpecialist(
    request: Request,
    path: z.output<typeof specialistPath>,
    body: z.output<typeof assignSpecialistBody>,
    key: string,
  ) {
    return this.command(
      request,
      specialistManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.change_specialist(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${path.requestId}::uuid,
        'ASSIGNED'::hospitalflow_emergency.support_status,
        ${body.staffId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  cancelSpecialist(
    request: Request,
    path: z.output<typeof specialistPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      specialistManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.change_specialist(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${path.requestId}::uuid,
        'CANCELLED'::hospitalflow_emergency.support_status,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  respondSpecialist(
    request: Request,
    path: z.output<typeof specialistPath>,
    body: z.output<typeof specialistResponseBody>,
    key: string,
  ) {
    return this.command(
      request,
      specialistRespond,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.change_specialist(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${path.requestId}::uuid,
        ${body.status}::hospitalflow_emergency.support_status,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  sendMessage(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof sendMessageBody>,
    key: string,
  ) {
    return this.command(
      request,
      communicate,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.send_message(
        ${h}::uuid,
        ${body.caseId}::uuid,
        ${body.missionId}::uuid,
        ${path.incomingId}::uuid,
        'RECEIVING'::hospitalflow_emergency.message_audience,
        'CREW'::hospitalflow_emergency.message_audience,
        ${body.kind}::hospitalflow_emergency.message_kind,
        ${body.missionVersion}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  reviewHandover(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof reviewHandoverBody>,
    key: string,
  ) {
    return this.command(
      request,
      handoverReview,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.review_handover(
        ${h}::uuid, ${path.incomingId}::uuid,
        ${body.action}::hospitalflow_emergency.review_action,
        ${body.reason}::hospitalflow_emergency.review_reason,
        ${body.handoverVersion}::integer, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  acceptHandover(
    request: Request,
    path: z.output<typeof incomingPath>,
    body: z.output<typeof acceptHandoverBody>,
    key: string,
  ) {
    return this.command(
      request,
      handoverAccept,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.accept_handover(
        ${h}::uuid, ${path.incomingId}::uuid, ${body.handoverVersion}::integer,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  ackMessage(
    request: Request,
    path: z.output<typeof messagePath>,
    key: string,
  ) {
    return this.command(
      request,
      communicate,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.acknowledge_receiving_message(
        ${h}::uuid,
        ${path.incomingId}::uuid,
        ${path.messageId}::uuid,
        ${key}::uuid
      ) AS id`,
    );
  }
}
