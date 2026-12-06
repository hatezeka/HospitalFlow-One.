import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { AppointmentBookingCommandsController } from './appointment-booking-commands.controller.js';
import { AppointmentCalendarCommandsController } from './appointment-calendar-commands.controller.js';
import { AppointmentCommandsService } from './appointment-commands.service.js';
import { AppointmentReadsController } from './appointment-reads.controller.js';
import { AppointmentReadsService } from './appointment-reads.service.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    AppointmentReadsController,
    AppointmentBookingCommandsController,
    AppointmentCalendarCommandsController,
  ],
  providers: [AppointmentCommandsService, AppointmentReadsService],
})
export class AppointmentManagementModule {}
