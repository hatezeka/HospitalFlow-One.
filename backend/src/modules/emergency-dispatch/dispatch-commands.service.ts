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
  type assignBody,
  type cancelBody,
  caseClose,
  type caseCoordinationBody,
  caseCreate,
  type caseKey,
  caseManage,
  type caseMissionKey,
  type classificationBody,
  classify,
  type closeBody,
  communicate,
  type grantKey,
  type linkBody,
  type locationBody,
  locationVerify,
  type messageBody,
  type messageKey,
  missionAssign,
  type offerBody,
  type reassignBody,
  type registerCaseBody,
  sharingManage,
  sharingRevoke,
  type supportBody,
  supportManage,
} from './dispatch-contracts.js';

function rethrowDispatchFailure(error: unknown): never {
  if (
    databaseErrorCode(error) === '40001' &&
    databaseErrorMessage(error) === 'Emergency coordination version conflict.'
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  return rethrowAmbulanceFailure(error);
}

@Injectable()
export class EmergencyDispatchCommandsService {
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
          .catch(rethrowDispatchFailure);
        return requireResource(row).id;
      }),
    );
  }

  register(
    request: Request,
    body: z.output<typeof registerCaseBody>,
    key: string,
  ) {
    return this.command(
      request,
      caseCreate,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.register_case(
        ${h}::uuid,
        ${body.reference}::text,
        ${body.priority}::hospitalflow_workflow.priority,
        ${key}::uuid
      ) AS id`,
    );
  }

  recordLocation(
    request: Request,
    path: z.output<typeof caseKey>,
    body: z.output<typeof locationBody>,
    key: string,
  ) {
    const latitude = 'latitude' in body ? body.latitude : null;
    const longitude = 'longitude' in body ? body.longitude : null;
    const accuracy =
      'accuracyMeters' in body ? (body.accuracyMeters ?? null) : null;
    const description =
      'description' in body ? (body.description ?? null) : null;
    return this.command(
      request,
      locationVerify,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.record_location(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${body.source}::hospitalflow_emergency.location_source,
        ${latitude}::numeric,
        ${longitude}::numeric,
        ${accuracy}::integer,
        ${description}::text,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  coordinate(
    request: Request,
    path: z.output<typeof caseKey>,
    body: z.output<typeof caseCoordinationBody>,
    key: string,
  ) {
    return this.command(
      request,
      caseManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.manage_case(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${body.priority}::hospitalflow_workflow.priority,
        ${body.classifierStaffId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  recordClassification(
    request: Request,
    path: z.output<typeof caseKey>,
    body: z.output<typeof classificationBody>,
    key: string,
  ) {
    return this.command(
      request,
      classify,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.record_classification(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${body.attestation}::hospitalflow_emergency.clinical_attestation,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  assign(
    request: Request,
    path: z.output<typeof caseKey>,
    body: z.output<typeof assignBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.assign_mission(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${body.reference}::text,
        ${body.shiftId}::uuid,
        ${body.caseVersion}::integer,
        ${key}::uuid,
        ${body.capabilityId ?? null}::uuid
      ) AS id`,
    );
  }

  link(
    request: Request,
    path: z.output<typeof caseKey>,
    body: z.output<typeof linkBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.link_mission(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${body.missionId}::uuid,
        ${body.missionVersion}::integer,
        ${body.caseVersion}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  reassign(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    body: z.output<typeof reassignBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.reassign_mission(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        ${body.shiftId}::uuid,
        ${body.missionVersion}::integer,
        ${body.caseVersion}::integer,
        ${key}::uuid,
        ${body.capabilityId ?? null}::uuid
      ) AS id`,
    );
  }

  cancel(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    body: z.output<typeof cancelBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionAssign,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.cancel_dispatch_mission(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        ${body.reason}::hospitalflow_ambulance.mission_reason,
        ${body.caseVersion}::integer,
        ${body.missionVersion}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  coordinateSupport(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    body: z.output<typeof supportBody>,
    key: string,
  ) {
    return this.command(
      request,
      supportManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.coordinate_support(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        ${body.kind}::hospitalflow_ambulance.support_kind,
        ${body.resolve}::boolean,
        ${body.caseVersion}::integer,
        ${body.missionVersion}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  offer(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    body: z.output<typeof offerBody>,
    key: string,
  ) {
    return this.command(
      request,
      sharingManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.offer_incoming(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        ${body.destinationId}::uuid,
        ${body.caseVersion}::integer,
        ${body.missionVersion}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  revoke(
    request: Request,
    path: z.output<typeof grantKey>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      sharingRevoke,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.revoke_dispatch_grant(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        ${path.grantId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  close(
    request: Request,
    path: z.output<typeof caseKey>,
    body: z.output<typeof closeBody>,
    key: string,
  ) {
    return this.command(
      request,
      caseClose,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.close_case(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${body.outcome}::hospitalflow_emergency.case_outcome,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  sendMessage(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    body: z.output<typeof messageBody>,
    key: string,
  ) {
    const recipient = body.context === 'DISPATCH' ? 'CREW' : 'DISPATCH';
    return this.command(
      request,
      communicate,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.send_message(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        NULL::uuid,
        ${body.context}::hospitalflow_emergency.message_audience,
        ${recipient}::hospitalflow_emergency.message_audience,
        ${body.kind}::hospitalflow_emergency.message_kind,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  acknowledge(
    request: Request,
    path: z.output<typeof messageKey>,
    key: string,
  ) {
    return this.command(
      request,
      communicate,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.acknowledge_dispatch_message(
        ${h}::uuid,
        ${path.caseId}::uuid,
        ${path.missionId}::uuid,
        ${path.messageId}::uuid,
        ${key}::uuid
      ) AS id`,
    );
  }
}
