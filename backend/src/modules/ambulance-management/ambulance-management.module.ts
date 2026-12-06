import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { AmbulanceCommandsController } from './ambulance-commands.controller.js';
import { AmbulanceCommandsService } from './ambulance-commands.service.js';
import { AmbulanceReadsController } from './ambulance-reads.controller.js';
import { AmbulanceReadsService } from './ambulance-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [AmbulanceReadsController, AmbulanceCommandsController],
  providers: [AmbulanceReadsService, AmbulanceCommandsService],
})
export class AmbulanceManagementModule {}
