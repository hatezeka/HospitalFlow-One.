import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { NursingController } from './nursing.controller.js';
import { NursingReadsService } from './nursing-reads.service.js';
import { NursingReviewsController } from './nursing-reviews.controller.js';
import { NursingReviewService } from './nursing-review.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [NursingController, NursingReviewsController],
  providers: [NursingReadsService, NursingReviewService],
})
export class NursingModule {}
