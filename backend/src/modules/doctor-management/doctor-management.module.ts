import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { DoctorsController } from './doctors.controller.js';
import { DoctorReadsService } from './doctor-reads.service.js';
import { DoctorReviewCommandsController } from './doctor-review-commands.controller.js';
import { DoctorReviewService } from './doctor-review.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [DoctorsController, DoctorReviewCommandsController],
  providers: [DoctorReadsService, DoctorReviewService],
})
export class DoctorManagementModule {}
