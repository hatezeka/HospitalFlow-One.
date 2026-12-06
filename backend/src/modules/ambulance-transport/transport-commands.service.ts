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
import {
  type ambulanceVersion,
  equipmentInspect,
  type inspectionBody,
  missionExecute,
  type missionKey,
  readinessConfirm,
  type shiftKey,
} from '../ambulance-management/ambulance-contracts.js';
import {
  type arrivalBody,
  assessmentRecord,
  type clarificationBody,
  type clinicalEvidenceBody,
  type destinationBody,
  destinationManage,
  type etaBody,
  etaUpdate,
  handoverSubmit,
  type handoverSubmitBody,
  interventionRecord,
  locationPublish,
  missionComplete,
  type observationBody,
  patientRegister,
  type prearrivalBody,
  prearrivalSubmit,
  type registerEncounterBody,
  type sceneEvidenceBody,
  type supportBody,
  type supportKey,
  supportRequest,
} from './transport-contracts.js';

function rethrowTransportFailure(error: unknown): never {
  if (
    databaseErrorCode(error) === '40001' &&
    databaseErrorMessage(error) === 'Emergency coordination version conflict.'
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  return rethrowAmbulanceFailure(error);
}

@Injectable()
export class AmbulanceTransportCommandsService {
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
          .catch(rethrowTransportFailure);
        return requireResource(row).id;
      }),
    );
  }

  publish(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof observationBody>,
    key: string,
  ) {
    return this.command(
      request,
      locationPublish,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.publish_position(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.latitude}::double precision,
        ${body.longitude}::double precision,
        ${body.accuracyMeters}::double precision,
        ${body.measuredAt}::timestamptz,
        ${key}::uuid
      ) AS id`,
    );
  }

  recordScene(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof sceneEvidenceBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionExecute,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.record_scene(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.latitude}::double precision,
        ${body.longitude}::double precision,
        ${body.accuracyMeters}::double precision,
        ${body.address}::text,
        ${body.source}::hospitalflow_ambulance.scene_source,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  arriveAtScene(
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
        'AT_SCENE'::hospitalflow_ambulance.mission_status,
        NULL::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  registerEncounter(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof registerEncounterBody>,
    key: string,
  ) {
    return this.command(
      request,
      patientRegister,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.register_encounter(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.patientId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  pickup(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      patientRegister,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.advance_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'PICKED_UP'::hospitalflow_ambulance.mission_status,
        NULL::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  startTransport(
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
        'TRANSPORTING'::hospitalflow_ambulance.mission_status,
        NULL::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  selectDestination(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof destinationBody>,
    key: string,
  ) {
    return this.command(
      request,
      destinationManage,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.set_destination(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.receivingHospitalId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  arriveAtDestination(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof arrivalBody>,
    key: string,
  ) {
    return this.command(
      request,
      missionExecute,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.advance_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'AT_HOSPITAL'::hospitalflow_ambulance.mission_status,
        NULL::hospitalflow_ambulance.mission_reason,
        ${body.destinationSelectionId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  setEta(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof etaBody>,
    key: string,
  ) {
    return this.command(
      request,
      etaUpdate,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.set_eta(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.destinationSelectionId}::uuid,
        ${body.arrivalEstimate}::timestamptz,
        ${body.uncertaintySeconds}::integer,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  prearrival(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof prearrivalBody>,
    key: string,
  ) {
    return this.command(
      request,
      prearrivalSubmit,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.submit_prearrival(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.destinationSelectionId}::uuid,
        ${body.kind}::hospitalflow_ambulance.notice_kind,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  assessment(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof clinicalEvidenceBody>,
    key: string,
  ) {
    return this.command(
      request,
      assessmentRecord,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.record_care(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'ASSESSMENT'::hospitalflow_ambulance.care_record_kind,
        ${body.occurredAt}::timestamptz,
        ${body.supersedesId}::uuid,
        ${body.retracted}::boolean,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  intervention(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof clinicalEvidenceBody>,
    key: string,
  ) {
    return this.command(
      request,
      interventionRecord,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.record_care(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'INTERVENTION'::hospitalflow_ambulance.care_record_kind,
        ${body.occurredAt}::timestamptz,
        ${body.supersedesId}::uuid,
        ${body.retracted}::boolean,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  requestSupport(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof supportBody>,
    key: string,
  ) {
    return this.command(
      request,
      supportRequest,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.request_support(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.kind}::hospitalflow_ambulance.support_kind,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  withdrawSupport(
    request: Request,
    path: z.output<typeof supportKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      supportRequest,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.withdraw_support(
        ${h}::uuid,
        ${path.supportRequestId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  prepareHandover(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      handoverSubmit,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.prepare_handover(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  submitHandover(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof handoverSubmitBody>,
    key: string,
  ) {
    return this.command(
      request,
      handoverSubmit,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.submit_handover(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.handoverId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  clarifyHandover(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof clarificationBody>,
    key: string,
  ) {
    return this.command(
      request,
      handoverSubmit,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.clarify_transport_handover(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.handoverVersion}::integer,
        ${body.answer}::hospitalflow_emergency.clarification_answer,
        ${body.incomingVersion}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  complete(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      missionComplete,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.complete_transport(
        ${h}::uuid,
        ${path.missionId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  endWithoutTransport(
    request: Request,
    path: z.output<typeof missionKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      missionComplete,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.advance_mission(
        ${h}::uuid,
        ${path.missionId}::uuid,
        'NO_TRANSPORT'::hospitalflow_ambulance.mission_status,
        'NO_PATIENT_ASSUMED'::hospitalflow_ambulance.mission_reason,
        NULL::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  inspectRecovery(
    request: Request,
    path: z.output<typeof shiftKey>,
    body: z.output<typeof inspectionBody>,
    key: string,
  ) {
    return this.command(
      request,
      equipmentInspect,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.inspect_transport_recovery(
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

  confirmRecovery(
    request: Request,
    path: z.output<typeof shiftKey>,
    body: z.output<typeof ambulanceVersion>,
    key: string,
  ) {
    return this.command(
      request,
      readinessConfirm,
      (h) => Prisma.sql`
      SELECT hospitalflow_ambulance.confirm_transport_recovery(
        ${h}::uuid,
        ${path.shiftId}::uuid,
        ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }
}
