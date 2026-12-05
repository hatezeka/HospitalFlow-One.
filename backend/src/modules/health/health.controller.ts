import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as z from 'zod';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { Public } from '../auth/public-route.js';
import { DatabaseService } from '../database/database.service.js';
import { HealthService } from './health.service.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(HealthService) private readonly healthService: HealthService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  @Get()
  @Public()
  @DocumentHttpOperation({
    operationId: 'getLiveness',
    summary: 'Check process liveness',
    success: {
      kind: 'plain',
      schema: z.strictObject({
        status: z.literal('ok'),
        service: z.literal('hospitalflow-one-api'),
        timestamp: utcTimestampText,
      }),
    },
  })
  getHealth() {
    return this.healthService.getHealth();
  }

  @Get('ready')
  @Public()
  @DocumentHttpOperation({
    operationId: 'getReadiness',
    summary: 'Check readiness of the restricted PostgreSQL runtime',
    success: {
      kind: 'plain',
      schema: z.strictObject({
        status: z.literal('ready'),
        database: z.literal('available'),
      }),
    },
    unavailable: z.strictObject({
      status: z.literal('unavailable'),
      database: z.literal('unavailable'),
    }),
  })
  async getReadiness() {
    if (!(await this.database.isReady())) {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        database: 'unavailable',
      });
    }
    return { status: 'ready', database: 'available' };
  }
}
