# Communication lifecycle

Inbox, category filters, history and unread count use the selected hospital membership. Details require an authorized reference. Read, acknowledgement, archive and message receipt are separate explicit actions. Supported related resources are resolved from an authorized trace and checked by their own route and domain authorization.

Preference writes pair the last server version with an idempotency key. The hospital policy may require a notification irrespective of a user preference. Endpoint registration takes an opaque UUID proof reference and presents the server state. PENDING, VERIFIED and REVOKED describe registration and authorization. Verification by a real provider belongs to integration.

Thread creation and explicit lookup are reached from an authorized request reference. A known existing thread reference is checked against that request. Access to messages and participants is decided by the backend for that thread. Drafts are scoped to the mounted hospital context. A command with an unknown outcome retains the original payload and key for explicit replay. Audit is request-scoped and realtime metrics expose an aggregate active-connection count.

The synthetic backend models membership, ownership, pagination, versions, idempotent replay, explicit state transitions and finite streams. Its event fixtures project approved P15 event kinds to seeded authorized recipients. The tests for Laboratory and Radiology separately exercise the domain fixtures before and after acknowledging a notification. The fixtures do not execute the real event materializer, database RLS, provider verification or production concurrency.

## Cross-domain checks

The Jest fixtures exercise the approved projection for each representative event below. Absence means the selected fixture event has no P15 notification route. The event coverage narrative governs each individual kind and its recipient policy.

| Domain | Representative fixture | Observed Communication behavior |
| --- | --- | --- |
| Patient | service_requests.created | WORKFLOW notice |
| Nursing | coordination.nursing.assigned | CLINICAL notice |
| Doctor | coordination.review.created | CLINICAL notice |
| Appointment | appointment.booking.created | No notice for this kind |
| Cleaning | task_assignments.created | WORKFLOW notice |
| Ambulance | ambulance.mission.assigned | No notice for this kind |
| Emergency Dispatch | emergency.incoming.offered | No notice for this kind |
| Emergency Team | emergency.communication.recorded | EMERGENCY notice |
| Internal Transport | transport.task.assigned | No notice for this kind |
| Equipment and Maintenance | task_assignments.created | WORKFLOW notice |
| Laboratory | laboratory.result.released | CLINICAL notice; acknowledgement leaves the pending clinical acknowledgement intact |
| Radiology | radiology.report.released | CLINICAL notice; acknowledgement leaves the order and clinical evidence unchanged |
| Pharmacy | pharmacy.inventory.batch_restricted | No notice for this kind |
| Nutrition | nutrition.request.context_changed | CLINICAL notice |

[Binding P15 event coverage](../../contracts/narrative/P15-9e1367c/docs/architecture/communication-event-coverage.md)
