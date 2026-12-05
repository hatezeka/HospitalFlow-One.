import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';

const businessConflicts = new Set([
  'Unknown or inactive workflow category.',
  'Patient and encounter context is required and direct routing is unavailable.',
  'An active, matching patient and encounter are required.',
  'Room does not match the encounter.',
  'Cleaning requires a room and prohibits patient context.',
  'Room is invalid or inactive.',
  'Department is invalid or inactive.',
  'Patient workflow requires an open encounter.',
  'Invalid request category, context or initial state.',
  'Invalid task requirements or department.',
  'Task creation requires an open, matching request and initial state.',
  'Assignee is ineligible for this task.',
  'Task cannot be reassigned in this state.',
  'Reassignment requires a different active assignee.',
  'Only a pending task can receive an initial assignment.',
  'Assignment is no longer awaiting a response.',
  'Request is terminal.',
  'Request has unfinished work, verification or escalation.',
  'An accepted assignment is required.',
  'Task action is blocked by state, dependency, verification or escalation.',
  'A mandatory predecessor must finish before execution.',
  'Task completion requires verified, assigned and unblocked work.',
  'Response, clarification or exact acknowledgment is unresolved.',
  'Clinical review requires explicit recovery before cancellation.',
  'Follow-up requires the effective acknowledged response.',
  'Open clinical escalation cannot be cancelled.',
  'Clinical reconciliation is required before revocation.',
  'No pending verification.',
  'Verification is already decided.',
  'Dependency requires an eligible task in the same open request.',
  'Dependency cycle.',
  'Invalid escalation state or destination.',
  'Escalation is already resolved.',
  'Escalation can only be resolved once.',
  'Clinical child tasks require explicit recovery.',
  'Clinical review, acknowledgment or follow-up is unresolved.',
]);

const workflowUniqueConflicts = new Set([
  'duplicate key value violates unique constraint "tasks_hospital_id_request_id_code_key"',
  'duplicate key value violates unique constraint "task_dependencies_hospital_id_request_id_task_id_predecesso_key"',
  'duplicate key value violates unique constraint "task_escalation_one_open"',
]);

export function rethrowWorkflowFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  const message = databaseErrorMessage(error);
  if (code === '40001' && message === 'Workflow version conflict.') {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (
    code === '23503' &&
    message ===
      'insert or update on table "task_dependencies" violates foreign key constraint "task_dependencies_hospital_id_request_id_predecessor_id_fkey"'
  ) {
    throw new ApplicationHttpError('RESOURCE_NOT_FOUND');
  }
  if (isNativeIdempotencyConflict(error)) {
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  }
  if (
    (code === '23514' && message && businessConflicts.has(message)) ||
    (code === '23505' && message && workflowUniqueConflicts.has(message))
  ) {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}
