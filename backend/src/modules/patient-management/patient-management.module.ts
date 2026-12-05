import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { EncounterController } from './encounter.controller.js';
import { EncounterService } from './encounter.service.js';
import { PatientReadsService } from './patient-reads.service.js';
import { PatientSelfController } from './patient-self.controller.js';
import { PatientController } from './patient.controller.js';
import { PatientService } from './patient.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [PatientSelfController, PatientController, EncounterController],
  providers: [PatientService, PatientReadsService, EncounterService],
})
export class PatientManagementModule {}
