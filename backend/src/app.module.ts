import { Module } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { RequestValidationPipe } from './http/request-validation.pipe.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CommunicationNotificationsModule } from './modules/communication-notifications/communication-notifications.module.js';
import { ContextualAccessModule } from './modules/contextual-access/contextual-access.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { WorkflowModule } from './modules/workflow/workflow.module.js';
import { PatientManagementModule } from './modules/patient-management/patient-management.module.js';
import { NursingModule } from './modules/nursing/nursing.module.js';
import { AmbulanceManagementModule } from './modules/ambulance-management/ambulance-management.module.js';
import { AmbulanceTransportModule } from './modules/ambulance-transport/ambulance-transport.module.js';
import { EmergencyDispatchModule } from './modules/emergency-dispatch/emergency-dispatch.module.js';
import { EmergencyTeamModule } from './modules/emergency-team/emergency-team.module.js';
import { InternalTransportModule } from './modules/internal-transport/internal-transport.module.js';
import { EquipmentManagementModule } from './modules/equipment-management/equipment-management.module.js';
import { LaboratoryManagementModule } from './modules/laboratory-management/laboratory-management.module.js';
import { NutritionManagementModule } from './modules/nutrition-management/nutrition-management.module.js';
import { PharmacyManagementModule } from './modules/pharmacy-management/pharmacy-management.module.js';
import { RadiologyManagementModule } from './modules/radiology-management/radiology-management.module.js';
import { CleaningManagementModule } from './modules/cleaning-management/cleaning-management.module.js';
import { AppointmentManagementModule } from './modules/appointment-management/appointment-management.module.js';
import { DoctorManagementModule } from './modules/doctor-management/doctor-management.module.js';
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
    DoctorManagementModule,
    AppointmentManagementModule,
    CleaningManagementModule,
    AmbulanceManagementModule,
    AmbulanceTransportModule,
    EmergencyDispatchModule,
    EmergencyTeamModule,
    InternalTransportModule,
    EquipmentManagementModule,
    LaboratoryManagementModule,
    RadiologyManagementModule,
    PharmacyManagementModule,
    NutritionManagementModule,
    CommunicationNotificationsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_PIPE, useClass: RequestValidationPipe },
  ],
})
export class AppModule {}
