import { Module } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { RequestValidationPipe } from './http/request-validation.pipe.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ContextualAccessModule } from './modules/contextual-access/contextual-access.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { WorkflowModule } from './modules/workflow/workflow.module.js';
import { PatientManagementModule } from './modules/patient-management/patient-management.module.js';
import { NursingModule } from './modules/nursing/nursing.module.js';
import { ApplicationProfileModule } from './modules/identity/application-profile.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

@Module({
  imports: [
    HealthModule,
    AuthModule,
    ApplicationProfileModule,
    ContextualAccessModule,
    WorkflowModule,
    PatientManagementModule,
    NursingModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_PIPE, useClass: RequestValidationPipe },
  ],
})
export class AppModule {}
