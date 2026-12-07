import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import * as z from 'zod';
import { uuidInput } from '../http/request-fields.js';
import type {
  EndpointEnrollment,
  NotificationProvider,
  NotificationSubmission,
  ProviderOutcome,
} from './notification-provider.js';

export const syntheticEndpointConfiguration = z
  .array(
    z.strictObject({
      hospitalId: uuidInput,
      membershipId: uuidInput,
      endpointReference: uuidInput,
      scenario: z.enum([
        'ACCEPT',
        'DUPLICATE',
        'TRANSIENT_ONCE',
        'TRANSIENT_ALWAYS',
        'PERMANENT',
        'INVALID_ENDPOINT',
        'TIMEOUT',
        'UNKNOWN',
      ]),
    }),
  )
  .max(100);

type SyntheticEndpoint = z.output<
  typeof syntheticEndpointConfiguration
>[number];

function syntheticProof(parts: readonly (string | number)[]): string {
  const value = createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex');
  return [
    value.slice(0, 8),
    value.slice(8, 12),
    '4' + value.slice(13, 16),
    '8' + value.slice(17, 20),
    value.slice(20, 32),
  ].join('-');
}

// Test-only provider. Configured enrollment and deterministic proof simulate the
// independent provider system. Nothing is transmitted or persisted externally.
export class SyntheticNotificationProvider implements NotificationProvider {
  private readonly endpoints: Map<string, SyntheticEndpoint>;

  constructor(endpoints: readonly SyntheticEndpoint[]) {
    this.endpoints = new Map(
      endpoints.map((entry) => [entry.endpointReference, entry]),
    );
    if (this.endpoints.size !== endpoints.length) {
      throw new Error('Duplicate synthetic endpoint configuration.');
    }
  }

  async verifyEndpoint(
    enrollment: EndpointEnrollment,
    signal: AbortSignal,
  ): Promise<string | null> {
    signal.throwIfAborted();
    const known = this.endpoints.get(enrollment.endpointReference);
    return known?.hospitalId === enrollment.hospitalId &&
      known.membershipId === enrollment.membershipId
      ? syntheticProof([
          'enrollment',
          known.hospitalId,
          known.membershipId,
          known.endpointReference,
        ])
      : null;
  }

  async submit(
    submission: NotificationSubmission,
    signal: AbortSignal,
  ): Promise<ProviderOutcome> {
    signal.throwIfAborted();
    const known = this.endpoints.get(submission.endpointReference);
    if (known?.hospitalId !== submission.hospitalId)
      return { kind: 'INVALID_ENDPOINT' };
    switch (known.scenario) {
      case 'TRANSIENT_ONCE':
        if (submission.attempt === 1) return { kind: 'TEMPORARY_FAILURE' };
        break;
      case 'TRANSIENT_ALWAYS':
        return { kind: 'TEMPORARY_FAILURE' };
      case 'PERMANENT':
        return { kind: 'PERMANENT_FAILURE' };
      case 'INVALID_ENDPOINT':
        return { kind: 'INVALID_ENDPOINT' };
      case 'TIMEOUT':
        await delay(60_000, undefined, { signal });
        return { kind: 'UNKNOWN' };
      case 'UNKNOWN':
        return { kind: 'UNKNOWN' };
      // Duplicate acceptance is a stable provider result for the same job key.
      case 'DUPLICATE':
      case 'ACCEPT':
        break;
    }
    return {
      kind: 'ACCEPTED',
      proof: syntheticProof([
        'accepted',
        submission.hospitalId,
        submission.jobId,
      ]),
    };
  }

  confirmNonSubmission(
    submission: Omit<NotificationSubmission, 'copy'>,
  ): string | null {
    const known = this.endpoints.get(submission.endpointReference);
    // Only the timeout fixture guarantees that the synthetic provider performed no effect.
    if (
      known?.hospitalId !== submission.hospitalId ||
      known.scenario !== 'TIMEOUT'
    )
      return null;
    return syntheticProof([
      'not-submitted',
      submission.hospitalId,
      submission.jobId,
      submission.attempt,
    ]);
  }
}
