/**
 * Appointment presentation (P16.06): labels and the commands a state may
 * OFFER. The lifecycle is the backend's (P09 / P02.07). This file never
 * changes a state on the client; it only decides which contract command a
 * button may start. The server re-checks status, window and version, and its
 * answer is what the screen shows next.
 *
 *   REQUESTED  (hold, ≤ 15 min) → CONFIRMED | REJECTED | CANCELLED | RESCHEDULED | EXPIRED
 *   CONFIRMED  → CHECKED_IN | CANCELLED | RESCHEDULED | NO_SHOW (after its interval)
 *   CHECKED_IN → IN_PROGRESS (assigned doctor, after the planned start)
 *   IN_PROGRESS→ COMPLETED   (assigned doctor)
 *
 * Booking is NOT an encounter: completing a visit closes the administrative
 * appointment only; clinical encounters stay with Care.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canAppointmentCommand, type AppointmentCommand, type AppointmentPerspective, type Perms } from '../ops/ops-access';
import type { AppointmentBooking, BookingReason, BookingStatus } from './appointment-contracts';

type T = Translator['t'];

const STATUS_TONE: Readonly<Record<BookingStatus, PresentedStatus['tone']>> = {
  REQUESTED: 'warning',
  CONFIRMED: 'info',
  CHECKED_IN: 'info',
  IN_PROGRESS: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  REJECTED: 'neutral',
  NO_SHOW: 'warning',
  RESCHEDULED: 'neutral',
  EXPIRED: 'neutral',
};

export function bookingStatus(t: T, status: BookingStatus): PresentedStatus {
  return { label: t(`ops.appointment.status.${status}` as TranslationKey), tone: STATUS_TONE[status] };
}

export function bookingReason(t: T, reason: BookingReason): string {
  return t(`ops.appointment.reason.${reason}` as TranslationKey);
}

export const TERMINAL_STATUSES: readonly BookingStatus[] = ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'];

const STATUS_COMMANDS: Readonly<Record<BookingStatus, readonly AppointmentCommand[]>> = {
  REQUESTED: ['confirm', 'reject', 'reschedule', 'cancel'],
  CONFIRMED: ['checkIn', 'reschedule', 'cancel', 'noShow'],
  CHECKED_IN: ['start'],
  IN_PROGRESS: ['complete'],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
  NO_SHOW: [],
  RESCHEDULED: [],
  EXPIRED: [],
};

/**
 * Commands to OFFER for one booking in one perspective at time `now`:
 * permitted by the contract for that perspective AND meaningful in the
 * current status. A no-show is offered only after the booked interval ended
 * (P09). Everything else is decided by the server.
 */
export function offeredCommands(permissions: Perms, perspective: AppointmentPerspective, booking: AppointmentBooking, now: number): AppointmentCommand[] {
  return STATUS_COMMANDS[booking.status].filter((c) => {
    if (!canAppointmentCommand(permissions, perspective, c)) return false;
    if (c === 'noShow') return Date.parse(booking.endsAt) <= now;
    return true;
  });
}

/** A REQUESTED booking with a hold is reserved only provisionally, until `holdUntil`. */
export function isProvisional(booking: AppointmentBooking): boolean {
  return booking.status === 'REQUESTED';
}
