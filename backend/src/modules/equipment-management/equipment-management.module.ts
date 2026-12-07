import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { EquipmentAssetCommandsController } from './equipment-asset-commands.controller.js';
import { EquipmentCommandsService } from './equipment-commands.service.js';
import { EquipmentMaintenanceCommandsController } from './equipment-maintenance-commands.controller.js';
import { EquipmentReadsController } from './equipment-reads.controller.js';
import { EquipmentReadsService } from './equipment-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    EquipmentReadsController,
    EquipmentAssetCommandsController,
    EquipmentMaintenanceCommandsController,
  ],
  providers: [EquipmentReadsService, EquipmentCommandsService],
})
export class EquipmentManagementModule {}
