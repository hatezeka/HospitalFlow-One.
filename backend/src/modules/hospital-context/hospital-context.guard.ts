import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { usesHospitalContext } from '../../http/api-routes.js';
import { HospitalContextService } from './hospital-context.service.js';

@Injectable()
export class HospitalContextGuard implements CanActivate {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (usesHospitalContext(request.path))
      await this.contexts.authorize(request);
    return true;
  }
}
