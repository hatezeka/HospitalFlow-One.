import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { EmergencyHandoverController } from './emergency-handover.controller.js';
import { EmergencyTeamCommandsController } from './team-commands.controller.js';
import { EmergencyTeamCommandsService } from './team-commands.service.js';
import { EmergencyTeamReadsController } from './team-reads.controller.js';
import { EmergencyTeamReadsService } from './team-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    EmergencyTeamReadsController,
    EmergencyTeamCommandsController,
    EmergencyHandoverController,
  ],
  providers: [EmergencyTeamReadsService, EmergencyTeamCommandsService],
})
export class EmergencyTeamModule {}
