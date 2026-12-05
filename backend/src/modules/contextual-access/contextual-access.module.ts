import { Module } from '@nestjs/common';
import { ConfigModule } from '../../config/config.module.js';
import { CursorCodec } from '../../http/cursor-codec.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { CareContextService } from './care-context.service.js';
import { CommunicationContextService } from './communication-context.service.js';
import { ContextualOperationService } from './contextual-operation.service.js';
import { DomainProjectionService } from './domain-projection.service.js';
import { EquipmentReservationService } from './equipment-reservation.service.js';
import { NotificationInboxService } from './notification-inbox.service.js';
import { WorkflowContextService } from './workflow-context.service.js';
import { WorkflowIntakeService } from './workflow-intake.service.js';

const adapters = [
  CareContextService,
  CommunicationContextService,
  DomainProjectionService,
  EquipmentReservationService,
  NotificationInboxService,
  WorkflowContextService,
  WorkflowIntakeService,
];

@Module({
  imports: [HospitalContextModule, AuthorizationModule, ConfigModule],
  providers: [ContextualOperationService, CursorCodec, ...adapters],
  exports: [ContextualOperationService, CursorCodec, ...adapters],
})
export class ContextualAccessModule {}
