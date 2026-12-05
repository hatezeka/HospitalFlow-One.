import { Module } from '@nestjs/common';
import { ContextualAccessModule } from '../contextual-access/contextual-access.module.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { WorkflowAssignmentsController } from './workflow-assignments.controller.js';
import { WorkflowAssignmentsService } from './workflow-assignments.service.js';
import { WorkflowObligationsController } from './workflow-obligations.controller.js';
import { WorkflowObligationsService } from './workflow-obligations.service.js';
import { WorkflowReadsService } from './workflow-reads.service.js';
import { WorkflowRequestsController } from './workflow-requests.controller.js';
import { WorkflowRequestsService } from './workflow-requests.service.js';
import { WorkflowTasksController } from './workflow-tasks.controller.js';

@Module({
  imports: [ContextualAccessModule, HospitalContextModule],
  controllers: [
    WorkflowRequestsController,
    WorkflowTasksController,
    WorkflowAssignmentsController,
    WorkflowObligationsController,
  ],
  providers: [
    WorkflowReadsService,
    WorkflowRequestsService,
    WorkflowAssignmentsService,
    WorkflowObligationsService,
  ],
})
export class WorkflowModule {}
