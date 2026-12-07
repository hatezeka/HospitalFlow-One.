import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { RadiologyCommandsService } from './radiology-commands.service.js';
import { RadiologyOrderCommandsController } from './radiology-order-commands.controller.js';
import { RadiologyExaminationCommandsController } from './radiology-examination-commands.controller.js';
import { RadiologyReportCommandsController } from './radiology-report-commands.controller.js';
import { RadiologyReadsController } from './radiology-reads.controller.js';
import { RadiologyReadsService } from './radiology-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    RadiologyReadsController,
    RadiologyOrderCommandsController,
    RadiologyExaminationCommandsController,
    RadiologyReportCommandsController,
  ],
  providers: [RadiologyReadsService, RadiologyCommandsService],
})
export class RadiologyManagementModule {}
