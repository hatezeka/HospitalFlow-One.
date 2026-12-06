import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { InternalTransportCommandsController } from './internal-transport-commands.controller.js';
import { InternalTransportCommandsService } from './internal-transport-commands.service.js';
import { InternalTransportReadsController } from './internal-transport-reads.controller.js';
import { InternalTransportReadsService } from './internal-transport-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    InternalTransportReadsController,
    InternalTransportCommandsController,
  ],
  providers: [InternalTransportReadsService, InternalTransportCommandsService],
})
export class InternalTransportModule {}
