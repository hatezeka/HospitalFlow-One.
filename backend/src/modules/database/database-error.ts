interface DriverFailure {
  originalCode?: unknown;
  originalMessage?: unknown;
  kind?: unknown;
}

interface DatabaseFailure {
  code?: unknown;
  message?: unknown;
  routine?: unknown;
  meta?: {
    code?: unknown;
    message?: unknown;
    driverAdapterError?: { cause?: DriverFailure };
  };
  cause?: DriverFailure;
}

function driverCause(
  failure: DatabaseFailure | null | undefined,
): DriverFailure | undefined {
  return failure?.meta?.driverAdapterError?.cause ?? failure?.cause;
}

export function databaseErrorCode(error: unknown): string | undefined {
  const failure = error as DatabaseFailure | null | undefined;
  const code =
    failure?.meta?.driverAdapterError?.cause?.originalCode ??
    failure?.meta?.code ??
    failure?.cause?.originalCode ??
    failure?.code;
  return typeof code === 'string' ? code : undefined;
}

// Match exact diagnostics from known routines internally. This value never becomes a response.
export function databaseErrorMessage(error: unknown): string | undefined {
  const failure = error as DatabaseFailure | null | undefined;
  const message =
    failure?.meta?.driverAdapterError?.cause?.originalMessage ??
    failure?.meta?.message ??
    failure?.cause?.originalMessage ??
    failure?.message;
  return typeof message === 'string' ? message : undefined;
}

const connectionMessages = new Set([
  'Client has encountered a connection error and is not queryable',
  'Connection terminated',
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'timeout exceeded when trying to connect',
]);

const connectionCodes = new Set([
  '3D000',
  '53300',
  '57014',
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1010',
  'P1011',
  'P1017',
  'P2024',
  'P2028',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
]);

const accessKinds = new Set(['DatabaseAccessDenied', 'AuthenticationFailed']);

export function databaseFailureKind(error: unknown) {
  const failure = error as DatabaseFailure | null | undefined;
  const code = databaseErrorCode(error);
  const message = databaseErrorMessage(error);
  const driverKind = driverCause(failure)?.kind;

  if (
    (typeof driverKind === 'string' && accessKinds.has(driverKind)) ||
    code?.startsWith('28') ||
    (code === '42501' &&
      (failure?.routine === 'aclcheck_error' ||
        /^permission denied (?:for|to)\b/i.test(message ?? '')))
  )
    return 'database-access';
  if (code === '42501') return 'authorization-denied';
  if (code === '40001' || code === '40P01' || code === 'P2034')
    return 'transaction-conflict';
  if (code === '23505' || code === 'P2002') return 'unique-constraint';
  if (code === '23503' || code === 'P2003') return 'foreign-key';
  if (code?.startsWith('23') || code === 'P2004') return 'constraint';
  if (
    code?.startsWith('08') ||
    code?.startsWith('57P0') ||
    connectionCodes.has(code ?? '') ||
    connectionMessages.has(message ?? '')
  )
    return 'unavailable';
  return 'unexpected';
}

export function isNativeIdempotencyConflict(error: unknown): boolean {
  return (
    databaseErrorCode(error) === '23505' &&
    databaseErrorMessage(error) ===
      'Idempotency key conflicts with a different payload.'
  );
}

export function isRetryableDatabaseConflict(error: unknown): boolean {
  const code = databaseErrorCode(error);
  return (
    code === '40P01' ||
    code === 'P2034' ||
    (code === '40001' &&
      /^could not serialize access\b/i.test(databaseErrorMessage(error) ?? ''))
  );
}
