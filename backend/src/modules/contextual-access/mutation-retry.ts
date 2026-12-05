import { RetryableHospitalTransactionConflict } from '../hospital-context/hospital-context-errors.js';

export type MutationRetry = 'confirmed-rollback' | 'none';

export const mutationRetryLimits = {
  maximumAttempts: 2,
  totalMs: 6_500,
  backoffMs: 25,
  minimumAttemptMs: 150,
} as const;

export async function runMutationAttempts<T>(
  policy: MutationRetry,
  attempt: (budgetMs?: number) => Promise<T>,
): Promise<T> {
  if (policy === 'none') return attempt();
  const deadline = performance.now() + mutationRetryLimits.totalMs;
  const remaining = () => Math.floor(deadline - performance.now());

  try {
    return await attempt(mutationRetryLimits.totalMs);
  } catch (error) {
    if (
      !(error instanceof RetryableHospitalTransactionConflict) ||
      remaining() <
        mutationRetryLimits.minimumAttemptMs + mutationRetryLimits.backoffMs
    ) {
      throw error;
    }
    await new Promise<void>((resolve) =>
      setTimeout(resolve, mutationRetryLimits.backoffMs),
    );
    const budget = remaining();
    if (budget < mutationRetryLimits.minimumAttemptMs) throw error;
    return attempt(budget);
  }
}
