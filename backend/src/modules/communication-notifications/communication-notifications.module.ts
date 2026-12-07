import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { CommunicationAuditController } from './communication-audit.controller.js';
import { CommunicationThreadController } from './communication-thread.controller.js';
import { NotificationInboxController } from './notification-inbox.controller.js';
import { NotificationOperationsService } from './notification-operations.service.js';
import { NotificationPreferencesController } from './notification-preferences.controller.js';
import { NotificationRealtimeController } from './notification-realtime.controller.js';
import { NotificationRealtimeService } from './notification-realtime.service.js';

@Module({
  imports: [AuthModule, ContextualAccessModule, HospitalContextModule],
  controllers: [
    CommunicationAuditController,
    CommunicationThreadController,
    NotificationInboxController,
    NotificationPreferencesController,
    NotificationRealtimeController,
  ],
  providers: [NotificationOperationsService, NotificationRealtimeService],
})
export class CommunicationNotificationsModule {}
