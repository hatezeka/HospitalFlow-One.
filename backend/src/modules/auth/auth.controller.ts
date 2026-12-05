import { Controller, Get, Header, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { uuidInput } from '../../http/request-fields.js';
import { serializeResponse } from '../../http/response-dto.js';
import { requireVerifiedIdentity } from './supabase-auth.guard.js';

const ownIdentityResponse = z.object({
  user: z.object({ id: uuidInput, email: z.string().nullable() }),
});

@Controller('auth')
export class AuthController {
  @Get('me')
  @Header('Cache-Control', 'no-store')
  @DocumentHttpOperation({
    operationId: 'getOwnIdentity',
    summary: 'Get the verified identity for the access token',
    success: { kind: 'plain', schema: ownIdentityResponse },
  })
  getMe(@Req() request: Request): z.output<typeof ownIdentityResponse> {
    return serializeResponse(ownIdentityResponse, {
      user: requireVerifiedIdentity(request),
    });
  }
}
