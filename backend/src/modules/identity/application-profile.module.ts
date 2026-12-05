import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ApplicationProfileController } from './application-profile.controller.js';
import { ApplicationProfileService } from './application-profile.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [ApplicationProfileController],
  providers: [ApplicationProfileService],
})
export class ApplicationProfileModule {}
