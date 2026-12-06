import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { CleaningReadsController } from './cleaning-reads.controller.js';
import { CleaningCommandsController } from './cleaning-commands.controller.js';
import { CleaningConfigurationController } from './cleaning-configuration.controller.js';
import { CleaningReadsService } from './cleaning-reads.service.js';
import { CleaningCommandsService } from './cleaning-commands.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    CleaningReadsController,
    CleaningCommandsController,
    CleaningConfigurationController,
  ],
  providers: [CleaningReadsService, CleaningCommandsService],
})
export class CleaningManagementModule {}
