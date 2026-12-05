import { ApplicationHttpError } from '../../http/application-errors.js';
import { RetryableHospitalTransactionConflict } from '../hospital-context/hospital-context-errors.js';
import { mutationRetryLimits, runMutationAttempts } from './mutation-retry.js';

describe('Operation-specific mutation retry', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits once and passes the remaining budget to the fresh attempt', async () => {
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(new RetryableHospitalTransactionConflict())
      .mockResolvedValueOnce('result');
    const execution = runMutationAttempts('confirmed-rollback', attempt);
    await vi.advanceTimersByTimeAsync(mutationRetryLimits.backoffMs - 1);
    expect(attempt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(execution).resolves.toBe('result');
    expect(attempt.mock.calls).toEqual([[6_500], [6_475]]);
  });

  it('stops after two aborted attempts', async () => {
    const error = new RetryableHospitalTransactionConflict();
    const attempt = vi.fn().mockRejectedValue(error);
    const check = expect(
      runMutationAttempts('confirmed-rollback', attempt),
    ).rejects.toBe(error);
    await vi.advanceTimersByTimeAsync(250);
    await check;
    expect(attempt).toHaveBeenCalledTimes(mutationRetryLimits.maximumAttempts);
  });

  it('stops when the first attempt consumes the retry window', async () => {
    const error = new RetryableHospitalTransactionConflict();
    const attempt = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(error), mutationRetryLimits.totalMs - 100);
        }),
    );
    const check = expect(
      runMutationAttempts('confirmed-rollback', attempt),
    ).rejects.toBe(error);
    await vi.advanceTimersByTimeAsync(mutationRetryLimits.totalMs);
    await check;
    expect(attempt).toHaveBeenCalledOnce();
  });

  it.each([
    new ApplicationHttpError('EXPECTED_VERSION_CONFLICT'),
    new ApplicationHttpError('IDEMPOTENCY_CONFLICT'),
    new ApplicationHttpError('PERMISSION_DENIED'),
    new ApplicationHttpError('TRANSACTION_OUTCOME_UNKNOWN'),
    new ApplicationHttpError('HOSPITAL_CONTEXT_UNAVAILABLE'),
    new ApplicationHttpError('HOSPITAL_TRANSACTION_CONFLICT', {
      retryable: true,
    }),
  ])(
    'preserves non-proven failures without automatically retrying (%#)',
    async (error) => {
      const attempt = vi.fn().mockRejectedValue(error);
      await expect(
        runMutationAttempts('confirmed-rollback', attempt),
      ).rejects.toBe(error);
      expect(attempt).toHaveBeenCalledOnce();
    },
  );

  it('keeps automatic retry disabled for operations that did not opt in', async () => {
    const error = new RetryableHospitalTransactionConflict();
    const attempt = vi.fn().mockRejectedValue(error);
    await expect(runMutationAttempts('none', attempt)).rejects.toBe(error);
    expect(attempt).toHaveBeenCalledExactlyOnceWith();
  });
});
