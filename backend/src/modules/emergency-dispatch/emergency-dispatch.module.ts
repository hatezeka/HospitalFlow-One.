import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { EmergencyDispatchCommandsController } from './dispatch-commands.controller.js';
import { EmergencyDispatchCommandsService } from './dispatch-commands.service.js';
import { EmergencyDispatchReadsController } from './dispatch-reads.controller.js';
import { EmergencyDispatchReadsService } from './dispatch-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    EmergencyDispatchReadsController,
    EmergencyDispatchCommandsController,
  ],
  providers: [EmergencyDispatchReadsService, EmergencyDispatchCommandsService],
})
export class EmergencyDispatchModule {}
