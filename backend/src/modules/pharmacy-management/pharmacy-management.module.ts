import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { PharmacyInventoryCommandsController } from './pharmacy-inventory-commands.controller.js';
import { PharmacyRequestCommandsController } from './pharmacy-request-commands.controller.js';
import { PharmacyReadsController } from './pharmacy-reads.controller.js';
import { PharmacyOperationsService } from './pharmacy-operations.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    PharmacyInventoryCommandsController,
    PharmacyRequestCommandsController,
    PharmacyReadsController,
  ],
  providers: [PharmacyOperationsService],
})
export class PharmacyManagementModule {}
