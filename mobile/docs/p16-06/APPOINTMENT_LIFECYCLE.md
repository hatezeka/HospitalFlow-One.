# Appointment lifecycle as presented by the mobile client

The authoritative lifecycle is the P09 database contract, exposed through 26 INT-01 operations. The client **does not run a scheduling engine**. It does not compute availability, decide conflicts or move a booking between states. It sends one command and renders the status that the server returns (`appointment-presentation.ts`).

## Statuses and offered commands

| Status | Commands offered (subject to the perspective and that command's own `x-authorization`) |
|---|---|
| `REQUESTED` | reception: **confirm**, **reject**, reschedule, cancel · patient: reschedule, cancel |
| `CONFIRMED` | reception: **check in**, reschedule, cancel, **no-show** (only after `endsAt`, on a minute clock) · patient: reschedule, cancel |
| `CHECKED_IN` | assigned doctor: **start visit** |
| `IN_PROGRESS` | assigned doctor: **complete visit** |
| `COMPLETED`, `CANCELLED`, `REJECTED`, `NO_SHOW`, `RESCHEDULED`, `EXPIRED` | none (terminal) |

An unknown status is presented neutrally as "unknown" and offers nothing.

Each perspective has its own commands (`ops-access.ts › PERSPECTIVE_COMMAND_CODES`):

- **self**: `cancel.self` and `reschedule.self` only;
- **reception**: `confirm`, `cancel.manage`, `reschedule.manage`, `check.in` and `no.show`;
- **doctor**: `appointment.execute` only.

A self code never unlocks a reception command, and a reception code never unlocks a self command.

## Distinctions that are preserved

- **Availability is not a reservation.** Slots are shown as "available at the time of the search". The booking result is the server's answer: `REQUESTED` or `CONFIRMED`, or a refusal such as "slot taken".
- **A booking is not a clinical encounter.** Nothing in the appointment flow creates, reads or changes an encounter.
- **Check-in is not visit completion.** These are separate commands with separate permissions.
- **Reschedule is atomic.** It is one `rescheduleAppointmentBooking` command. The client never chains cancel and book. If a reschedule fails, the original booking stays and is shown as such (scenario D).
- **Patient identity.** Self-booking sends no patient identifier; the server resolves the patient from the verified link (scenario A). Assisted booking takes the patient from an **exact record-code lookup** only.

## Calendars (doctor)

- Schedules and exceptions are created and retired under the calendar's `calendarRevision`, a bigint sent as text. A stale revision is refused by the server. The UI then reloads, and the draft is kept (scenario D).
- An exception's local start and end are entered as a hospital-local date and time. They are converted with the **hospital** offset. A repeated wall time asks which occurrence is meant, and a nonexistent wall time is refused before sending (`LocalMomentInput`, `resolveMoment`; scenario E).

## Mutation safety

See `AUTHORIZATION_AND_MUTATION_SAFETY.md`. In short:

- every command carries `Idempotency-Key` and the expected `version`;
- the same unresolved logical action reuses the same key (`sameAppointmentAction`);
- an unknown outcome is reconciled by reading the booking again, never by an automatic retry.
