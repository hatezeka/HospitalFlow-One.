import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { CareContextService } from '../contextual-access/care-context.service.js';
import { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { rethrowWorkflowFailure } from '../contextual-access/workflow-errors.js';
import { rethrowCareFailure } from './care-operation-errors.js';
import {
  ownContactPermissions,
  ownRequestCreatePermissions,
  registerPatientPermissions,
  type ownContactView,
  type updateOwnContactBody,
} from './patient-contracts.js';

@Injectable()
export class PatientService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(CareContextService) private readonly care: CareContextService,
  ) {}

  register(request: Request, recordCode: string) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        registerPatientPermissions,
        async (tx, h) => {
          const [patient] = await tx.$queryRaw<{ patientId: string }[]>`
          SELECT hospitalflow_care.register_patient(${h}::uuid, ${recordCode}::text) AS "patientId"
        `.catch(rethrowCareFailure);
          return requireResource(patient);
        },
      ),
    );
  }

  updateOwnContact(request: Request, body: z.output<typeof updateOwnContactBody>) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        ownContactPermissions,
        async (tx, h) => {
          const { patientId } = await this.care.ownPatient(tx, h);
          const [contact] = await tx.$queryRaw<z.output<typeof ownContactView>[]>`
            SELECT telephone, email, version
            FROM hospitalflow_care.update_own_patient_contact(
              ${h}::uuid, ${patientId}::uuid, ${body.expectedVersion}::integer,
              ${body.telephone !== undefined}::boolean, ${body.telephone ?? null}::text,
              ${body.email !== undefined}::boolean, ${body.email ?? null}::text
            )
          `.catch(rethrowCareFailure);
          return requireResource(contact);
        },
      ),
    );
  }

  requestAssistance(
    request: Request,
    encounterId: string,
    retryKey: string,
    description?: string,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        ownRequestCreatePermissions,
        async (tx, h) => {
          const { patientId } = await this.care.ownPatient(tx, h);
          const [row] = await tx.$queryRaw<{ requestId: string }[]>`
            SELECT hospitalflow_workflow.create_patient_assistance(
              ${h}::uuid, ${patientId}::uuid, ${encounterId}::uuid,
              ${description ?? null}::text, ${retryKey}::uuid
            ) AS "requestId"
          `.catch(rethrowWorkflowFailure);
          return requireResource(row);
        },
      ),
    );
  }
}
