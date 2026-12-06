import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { uuidInput } from '../../http/request-fields.js';
import { serializeResponse } from '../../http/response-dto.js';
import { HospitalContextService } from './hospital-context.service.js';

const hospitalMetadata = z.strictObject({
  hospitalId: uuidInput,
  name: z.string().min(1).meta({ maxLength: 200 }),
  timeZone: z
    .string()
    .min(1)
    .max(64)
    .describe("The selected hospital's IANA time zone as stored in PostgreSQL."),
});

const ownMembership = z.strictObject({
  hospitalId: uuidInput,
  membershipId: uuidInput,
});

@Controller('identity')
export class OwnHospitalMembershipsController {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  @Get('hospitals')
  @Header('Cache-Control', 'no-store')
  @DocumentHttpOperation({
    operationId: 'listOwnHospitalMemberships',
    summary: 'List the active hospital memberships of the caller',
    description: 'Hospital selection is unnecessary for discovering memberships. Results are ordered by hospital identifier.',
    success: {
      kind: 'plain',
      schema: z.strictObject({ hospitals: z.array(ownMembership) }),
    },
  })
  async discover(@Req() request: Request) {
    return { hospitals: await this.contexts.discover(request) };
  }
}

@Controller('hospitals')
export class HospitalContextController {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  @Get('context')
  @Header('Cache-Control', 'no-store')
  @DocumentHttpOperation({
    operationId: 'getHospitalContext',
    summary: 'Get the caller’s context for the selected hospital',
    success: {
      kind: 'plain',
      schema: z.strictObject({ context: ownMembership }),
    },
  })
  async current(@Req() request: Request) {
    return { context: await this.contexts.current(request) };
  }

  @Get('context/metadata')
  @Header('Cache-Control', 'no-store')
  @DocumentHttpOperation({
    operationId: 'getHospitalContextMetadata',
    summary: 'Get the name and authoritative time zone of the selected hospital',
    description: 'Requires an active membership in the hospital selected by X-Hospital-Id.',
    success: {
      kind: 'plain',
      schema: z.strictObject({ hospital: hospitalMetadata }),
    },
  })
  async metadata(@Req() request: Request) {
    const hospital = await this.contexts.metadata(request);
    return { hospital: serializeResponse(hospitalMetadata, hospital) };
  }
}
