import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import {
  HospitalContextController,
  OwnHospitalMembershipsController,
} from './hospital-context.controller.js';
import { HospitalContextService } from './hospital-context.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [OwnHospitalMembershipsController, HospitalContextController],
  providers: [HospitalContextService],
  exports: [HospitalContextService],
})
export class HospitalContextModule {}
