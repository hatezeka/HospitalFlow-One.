import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { LaboratoryCommandsService } from './laboratory-commands.service.js';
import { LaboratoryOrderCommandsController } from './laboratory-order-commands.controller.js';
import { LaboratoryProcessingCommandsController } from './laboratory-processing-commands.controller.js';
import { LaboratoryReadsController } from './laboratory-reads.controller.js';
import { LaboratoryReadsService } from './laboratory-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    LaboratoryReadsController,
    LaboratoryOrderCommandsController,
    LaboratoryProcessingCommandsController,
  ],
  providers: [LaboratoryReadsService, LaboratoryCommandsService],
})
export class LaboratoryManagementModule {}
