import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { uuidInput } from '../../http/request-fields.js';
import { ApplicationProfileService } from './application-profile.service.js';

@Controller('identity')
export class ApplicationProfileController {
  constructor(
    @Inject(ApplicationProfileService)
    private readonly profiles: ApplicationProfileService,
  ) {}

  @Get('profile')
  @Header('Cache-Control', 'no-store')
  @DocumentHttpOperation({
    operationId: 'getOwnProfile',
    summary: 'Get the caller’s active application profile',
    success: {
      kind: 'plain',
      schema: z.strictObject({
        profile: z.strictObject({
          id: uuidInput,
          displayName: z.string(),
          status: z.literal('ACTIVE'),
        }),
      }),
    },
  })
  async getOwnProfile(@Req() request: Request) {
    return { profile: await this.profiles.resolveOwn(request) };
  }
}
