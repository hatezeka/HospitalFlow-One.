import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { AmbulanceTransportCommandsController } from './transport-commands.controller.js';
import { AmbulanceTransportCommandsService } from './transport-commands.service.js';
import { AmbulanceTransportReadsController } from './transport-reads.controller.js';
import { AmbulanceTransportReadsService } from './transport-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    AmbulanceTransportReadsController,
    AmbulanceTransportCommandsController,
  ],
  providers: [
    AmbulanceTransportReadsService,
    AmbulanceTransportCommandsService,
  ],
})
export class AmbulanceTransportModule {}
