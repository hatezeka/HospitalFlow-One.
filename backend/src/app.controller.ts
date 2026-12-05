import { Controller, Get } from '@nestjs/common';
import * as z from 'zod';
import { DocumentHttpOperation } from './http/openapi-operation.js';
import { AppService } from './app.service.js';
import { Public } from './modules/auth/public-route.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @Public()
  @DocumentHttpOperation({
    operationId: 'getServiceGreeting',
    summary: 'Get the service greeting',
    success: { kind: 'plain', schema: z.string(), mediaType: 'text/html' },
  })
  getHello(): string {
    return this.appService.getHello();
  }
}
