import { safeHospitalFailure } from '../hospital-context/hospital-context-errors.js';
import {
  databaseFailureKind,
  isRetryableDatabaseConflict,
} from './database-error.js';

describe('Database failure categories before HTTP mapping', () => {
  it.each([
    [
      { code: '42501', message: 'Communication operation denied.' },
      'authorization-denied',
    ],
    [{ code: '42501', routine: 'aclcheck_error' }, 'database-access'],
    [
      {
        code: 'P2010',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '42501',
              originalMessage: 'permission denied for function list_inbox',
            },
          },
        },
      },
      'database-access',
    ],
    [{ code: '23505' }, 'unique-constraint'],
    [{ code: 'P2002' }, 'unique-constraint'],
    [{ code: '23503' }, 'foreign-key'],
    [{ code: 'P2003' }, 'foreign-key'],
    [{ code: '23514' }, 'constraint'],
    [{ code: 'P2004' }, 'constraint'],
    [{ code: '40001' }, 'transaction-conflict'],
    [{ code: '40P01' }, 'transaction-conflict'],
    [{ code: 'P2034' }, 'transaction-conflict'],
    [{ code: '08006' }, 'unavailable'],
    [{ code: 'P2024' }, 'unavailable'],
    [{ code: 'P1010' }, 'unavailable'],
    [{ code: '42P01' }, 'unexpected'],
  ] as const)(
    'classifies database evidence without exporting its text (%#)',
    (error, expected) => {
      expect(databaseFailureKind(error)).toBe(expected);
    },
  );

  it('distinguishes native database access failure and unexpected integrity errors from denial', () => {
    expect(safeHospitalFailure({ code: '42501' }, true).getStatus()).toBe(403);
    expect(
      safeHospitalFailure(
        { code: '42501', message: 'permission denied for function list_inbox' },
        true,
      ).getStatus(),
    ).toBe(503);
    for (const code of ['23505', 'P2002', '23503', 'P2003', '23514', 'P2004']) {
      const exception = safeHospitalFailure(
        { code, message: 'synthetic-private-diagnostic' },
        true,
      );
      expect(exception.getStatus()).toBe(500);
      expect(exception.getResponse()).toMatchObject({
        code: 'HOSPITAL_TRANSACTION_FAILED',
      });
      expect(JSON.stringify(exception.getResponse())).not.toContain(
        'synthetic-private-diagnostic',
      );
    }
  });

  it('only marks positively identified transaction conflicts as retryable', () => {
    expect(isRetryableDatabaseConflict({ code: '40P01' })).toBe(true);
    expect(isRetryableDatabaseConflict({ code: 'P2034' })).toBe(true);
    expect(
      isRetryableDatabaseConflict({
        code: '40001',
        message: 'could not serialize access due to concurrent update',
      }),
    ).toBe(true);
    expect(
      isRetryableDatabaseConflict({
        code: '40001',
        message: 'Workflow version conflict.',
      }),
    ).toBe(false);
    expect(isRetryableDatabaseConflict({ code: '40001' })).toBe(false);
    expect(safeHospitalFailure({ code: '40P01' }, true)).toMatchObject({
      publicInfo: { retryable: true },
    });
  });
});
