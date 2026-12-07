import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { NutritionInventoryCommandsController } from './nutrition-inventory-commands.controller.js';
import { NutritionRequestCommandsController } from './nutrition-request-commands.controller.js';
import { NutritionReadsController } from './nutrition-reads.controller.js';
import { NutritionOperationsService } from './nutrition-operations.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    NutritionInventoryCommandsController,
    NutritionRequestCommandsController,
    NutritionReadsController,
  ],
  providers: [NutritionOperationsService],
})
export class NutritionManagementModule {}
