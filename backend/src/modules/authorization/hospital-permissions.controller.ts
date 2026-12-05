import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { AuthorizationService } from './authorization.service.js';
import { permissionCodes } from './permission-codes.generated.js';

@Controller('hospitals')
export class HospitalPermissionsController {
  constructor(
    @Inject(AuthorizationService)
    private readonly authorization: AuthorizationService,
  ) {}

  @Get('permissions')
  @Header('Cache-Control', 'no-store')
  @DocumentHttpOperation({
    operationId: 'listOwnEffectivePermissions',
    summary: 'List the caller’s effective permissions in the selected hospital',
    description: 'An eligible membership with no effective permissions receives an empty list.',
    success: {
      kind: 'plain',
      schema: z.strictObject({
        permissions: z.array(z.enum(permissionCodes)),
      }),
    },
  })
  async own(@Req() request: Request) {
    return { permissions: await this.authorization.ownCapabilities(request) };
  }
}
