import { Injectable } from '@nestjs/common';

@Injectable()
export class HealthService {
  getHealth() {
    return {
      status: 'ok',
      service: 'hospitalflow-one-api',
      timestamp: new Date().toISOString(),
    };
  }
}
