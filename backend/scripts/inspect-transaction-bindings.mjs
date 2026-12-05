import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(
  readFileSync(
    new URL(
      '../../docs/architecture/database-operation-manifest.json',
      import.meta.url,
    ),
    'utf8',
  ),
);

// Application-level choices. Signatures, results and grants come from the existing catalog.
const bindings = [
  {
    service: 'WorkflowContextService.startTask',
    schema: 'hospitalflow_workflow',
    name: 'advance_task',
    mode: 'mutation',
    action: 'START',
    idempotency: 'delegated',
    nativeOperation: 'advance_task',
    version: 'task',
    retry: 'confirmed-rollback',
  },
  {
    service: 'WorkflowContextService.createRoomRequest',
    schema: 'hospitalflow_workflow',
    name: 'create_request',
    mode: 'mutation',
    action: 'CLEANING',
    idempotency: 'delegated',
    nativeOperation: 'create_request',
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowContextService.createInitialTask',
    schema: 'hospitalflow_workflow',
    name: 'create_task',
    mode: 'mutation',
    idempotency: 'delegated',
    nativeOperation: 'create_task',
    version: 'new-request-zero',
    retry: 'none',
  },
  {
    service: 'EquipmentReservationService.reserveForOperations',
    schema: 'hospitalflow_equipment',
    name: 'reserve',
    mode: 'mutation',
    action: 'OPERATIONS',
    idempotency: 'direct',
    nativeOperation: 'equipment_reserve',
    version: 'asset',
    retry: 'none',
  },
  {
    service: 'NotificationInboxService.list',
    schema: 'hospitalflow_communication',
    name: 'list_inbox',
    mode: 'read',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowContextService.createRequest',
    schema: 'hospitalflow_workflow',
    name: 'create_request',
    mode: 'mutation',
    action: 'CLEANING or PATIENT_ASSISTANCE',
    idempotency: 'delegated',
    nativeOperation: 'create_request',
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowContextService.createTaskInRequest',
    schema: 'hospitalflow_workflow',
    name: 'create_task',
    mode: 'mutation',
    idempotency: 'delegated',
    nativeOperation: 'create_task',
    version: 'request',
    retry: 'none',
  },
  {
    service: 'WorkflowRequestsService.finish',
    schema: 'hospitalflow_workflow',
    name: 'finish_request',
    mode: 'mutation',
    action: 'Complete or cancel',
    idempotency: 'delegated',
    nativeOperation: 'finish_request',
    version: 'request',
    retry: 'none',
  },
  {
    service: 'WorkflowAssignmentsService.assign',
    schema: 'hospitalflow_workflow',
    name: 'assign_task',
    mode: 'mutation',
    action: 'Initial offer or replacement',
    idempotency: 'delegated',
    nativeOperation: 'assign_task',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowAssignmentsService.respond',
    schema: 'hospitalflow_workflow',
    name: 'respond_assignment',
    mode: 'mutation',
    action: 'Accept or reject',
    idempotency: 'delegated',
    nativeOperation: 'respond_assignment',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowContextService.advanceTask',
    schema: 'hospitalflow_workflow',
    name: 'advance_task',
    mode: 'mutation',
    action: 'SUBMIT, COMPLETE or CANCEL',
    idempotency: 'delegated',
    nativeOperation: 'advance_task',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowReadsService.readRequest and listRequests',
    schema: 'hospitalflow_workflow',
    name: 'read_request',
    mode: 'read',
    action: 'service_requests RLS evaluator',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowReadsService read/list task, assignment and pending verification task',
    schema: 'hospitalflow_workflow',
    name: 'read_task',
    mode: 'read',
    action: 'tasks and task_assignments RLS evaluator',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowObligationsService.decideVerification',
    schema: 'hospitalflow_workflow',
    name: 'verify_task',
    mode: 'mutation',
    action: 'Approve or reject',
    idempotency: 'delegated',
    nativeOperation: 'verify_task',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowObligationsService.addDependency',
    schema: 'hospitalflow_workflow',
    name: 'add_dependency',
    mode: 'mutation',
    action: 'Register prerequisite',
    idempotency: 'delegated',
    nativeOperation: 'add_dependency',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowObligationsService.escalate',
    schema: 'hospitalflow_workflow',
    name: 'escalate_task',
    mode: 'mutation',
    action: 'Open',
    idempotency: 'delegated',
    nativeOperation: 'escalate_task',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowObligationsService.resolveEscalation',
    schema: 'hospitalflow_workflow',
    name: 'resolve_escalation',
    mode: 'mutation',
    action: 'Resolve',
    idempotency: 'delegated',
    nativeOperation: 'resolve_escalation',
    version: 'task',
    retry: 'none',
  },
  {
    service: 'WorkflowReadsService list/read verification history',
    schema: 'hospitalflow_workflow',
    name: 'read_verifications',
    mode: 'read',
    action: 'Task history or verification identity',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowReadsService.listDependencies',
    schema: 'hospitalflow_workflow',
    name: 'read_dependencies',
    mode: 'read',
    action: 'Authorized graph edges and selected task blocking state',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  },
  {
    service: 'WorkflowReadsService list/read escalations',
    schema: 'hospitalflow_workflow',
    name: 'read_escalations',
    mode: 'read',
    action: 'Task history or escalation identity',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  },
  {
    service: 'PatientService.requestAssistance',
    schema: 'hospitalflow_workflow',
    name: 'create_patient_assistance',
    mode: 'mutation',
    idempotency: 'delegated',
    nativeOperation: 'create_request',
    version: null,
    retry: 'none',
  },
  {
    service: 'PatientService.updateOwnContact',
    schema: 'hospitalflow_care',
    name: 'update_own_patient_contact',
    mode: 'mutation',
    idempotency: 'none',
    nativeOperation: null,
    version: 'patient-contact',
    retry: 'none',
  },
  ...[
    ['NursingReviewService.escalate', 'escalate_to_doctor', 'coord_escalate'],
    ['NursingReviewService.clarify', 'supply_clarification', 'coord_clarify'],
    ['NursingReviewService.acknowledge', 'acknowledge_response', 'coord_ack'],
    ['NursingReviewService.resolve', 'resolve_review', 'coord_resolve'],
  ].map(([service, name, nativeOperation]) => ({
    service,
    schema: 'hospitalflow_coordination',
    name,
    mode: 'mutation',
    idempotency: 'direct',
    nativeOperation,
    version: 'originating-nursing-task',
    retry: 'none',
  })),
  ...[
    ['NursingReadsService.profileFor', 'hospitalflow_coordination', 'own_nursing_staff'],
    ['NursingReadsService.departments', 'hospitalflow_coordination', 'read_nursing_departments'],
    ['NursingReadsService.assignments', 'hospitalflow_coordination', 'read_nursing_assignments'],
    ['NursingReadsService.assistance', 'hospitalflow_coordination', 'read_assigned_patient_assistance'],
    ['NursingReadsService.review', 'hospitalflow_coordination', 'read_nursing_review'],
    ['PatientReadsService.ownContact', 'hospitalflow_care', 'read_own_patient_contact'],
    ['PatientReadsService.ownEncounterHistory', 'hospitalflow_care', 'own_encounter_history_cursor_binding'],
    ['PatientReadsService.ownEncounterHistory', 'hospitalflow_care', 'read_own_encounter_history'],
    ['PatientReadsService.ownEncounters', 'hospitalflow_care', 'read_own_encounters'],
    ['PatientReadsService.ownEncounterLocation', 'hospitalflow_care', 'read_own_encounter_location'],
    ['PatientReadsService.ownCareTeam', 'hospitalflow_care', 'read_own_care_team'],
    ['PatientReadsService.ownRequestProgress', 'hospitalflow_workflow', 'read_own_patient_request_progress'],
  ].map(([service, schema, name]) => ({
    service,
    schema,
    name,
    mode: 'read',
    idempotency: 'none',
    nativeOperation: null,
    version: null,
    retry: 'none',
  })),
];

const operations = bindings.map((binding) => {
  const { schema, name } = binding;
  const matching = manifest.routines.filter(
    (entry) => entry.schema === schema && entry.name === name,
  );
  assert.equal(matching.length, 1, 'Review the selected routine or overload.');
  const [entry] = matching;
  assert.equal(entry.runtime, true);
  assert.equal(entry.public_execute, false);
  // The manifest also follows the shared writer behind the two request entry points.
  assert.equal(
    entry.idempotency,
    binding.idempotency === 'direct' || binding.nativeOperation === 'create_request',
  );
  assert.equal(
    /\bexpected(?:_version)? integer\b/.test(entry.identity),
    binding.version !== null,
  );
  assert.equal(
    entry.identity.includes('retry_key uuid'),
    binding.mode === 'mutation' && binding.idempotency !== 'none',
  );
  if (name === 'update_own_patient_contact' || (schema === 'hospitalflow_coordination' && binding.mode === 'mutation' && name !== 'resolve_review')) {
    assert.equal(entry.auditsOrPublishes, true);
  }
  return {
    ...binding,
    identity: entry.identity,
    result: entry.result,
    runtime: entry.runtime,
  };
});

const workflowReadRelations = [
  'service_requests',
  'tasks',
  'task_assignments',
  'request_categories',
  'task_verifications',
  'task_dependencies',
  'task_escalations',
  'patient_assistance_details',
].map((name) => {
  const entry = manifest.relations.find(
    (relation) =>
      relation.schema === 'hospitalflow_workflow' && relation.name === name,
  );
  assert.ok(entry?.rls, name + ' must have RLS enabled.');
  assert.deepEqual(
    entry.runtime_access,
    ['service_requests', 'tasks', 'task_assignments'].includes(name) ? ['SELECT'] : [],
  );
  return { name, rls: entry.rls, runtime: entry.runtime_access };
});

const contactRelation = manifest.relations.find(
  (entry) => entry.schema === 'hospitalflow_care' && entry.name === 'patient_contacts',
);
assert.ok(contactRelation?.rls);
assert.deepEqual(contactRelation.principals_with_access, []);
assert.deepEqual(contactRelation.runtime_columns, []);

process.stdout.write(
  JSON.stringify(
    {
      format: 1,
      manifestFormat: manifest.format,
      operations,
      workflowReadRelations,
      patientContactRelation: {
        name: contactRelation.name,
        rls: contactRelation.rls,
        runtime: contactRelation.runtime_access,
      },
    },
    null,
    2,
  ) + '\n',
);
