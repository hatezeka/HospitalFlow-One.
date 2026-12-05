import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIdentityUuid } from '../auth/access-token.js';
import { IdentitySyncError } from './identity-sync-error.js';

const ADMIN_SOURCE = 'hospitalflow.identity.admin';
const REVOCATION_SOURCE = 'hospitalflow.identity.revocation';
const SIGNING_CONTEXT = 'hospitalflow.profile-lifecycle.v1\n';
const MAX_EVENT_AGE_SECONDS = 300;
const MAX_CLOCK_SKEW_SECONDS = 30;
const MAX_OCCURRENCE_SECONDS = 253_402_300_799;
const MAX_PAYLOAD_LENGTH = 4_096;
export const MAX_SYNC_INPUT_BYTES = 16_384;

const updateFields = new Set([
  'version',
  'source',
  'issuer',
  'eventId',
  'subject',
  'issuedAt',
  'occurredAt',
  'sourceRevision',
  'action',
  'displayName',
]);

type EventIdentity = {
  readonly source: typeof ADMIN_SOURCE | typeof REVOCATION_SOURCE;
  readonly eventId: string;
  readonly subject: string;
  readonly sourceRevision?: number;
  readonly occurredAt?: number;
};
export type ProfileLifecycleEvent = EventIdentity &
  (
    | { readonly action: 'provision' | 'update'; readonly displayName: string }
    | { readonly action: 'disable' }
  );

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function verifyEnvelope(
  input: unknown,
  adminKey: Buffer,
  revocationKey?: Buffer,
): {
  data: Record<string, unknown>;
  source: EventIdentity['source'];
  accessToken: unknown;
} {
  if (!isObject(input)) throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');

  const { payload, signature, accessToken } = input;
  if (
    typeof payload !== 'string' ||
    payload.length > MAX_PAYLOAD_LENGTH ||
    typeof signature !== 'string' ||
    signature.length !== 43
  ) {
    throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');
  }

  const presented = Buffer.from(signature, 'base64url');
  if (
    presented.length !== 32 ||
    presented.toString('base64url') !== signature
  ) {
    throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');
  }
  const matches = (key: Buffer) =>
    timingSafeEqual(
      presented,
      createHmac('sha256', key)
        .update(SIGNING_CONTEXT)
        .update(payload)
        .digest(),
    );
  const admin = matches(adminKey);
  const revocation = revocationKey !== undefined && matches(revocationKey);
  if (!admin && !revocation)
    throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');

  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload)
    throw new IdentitySyncError('SYNC_EVENT_INVALID');

  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new IdentitySyncError('SYNC_EVENT_INVALID');
  }
  if (!isObject(data)) throw new IdentitySyncError('SYNC_EVENT_INVALID');

  const source = data.source;
  if (
    (source === ADMIN_SOURCE && admin) ||
    (source === REVOCATION_SOURCE && revocation)
  ) {
    return { data, source, accessToken };
  }
  throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');
}

function integerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

export function verifyProfileLifecycleEvent(
  input: unknown,
  key: Buffer,
  expectedIssuer: string,
  revocationKey?: Buffer,
): { event: ProfileLifecycleEvent; accessToken?: string } {
  const { data, source, accessToken } = verifyEnvelope(
    input,
    key,
    revocationKey,
  );
  const {
    issuer,
    version,
    eventId,
    subject,
    issuedAt,
    action,
    displayName,
    sourceRevision,
    occurredAt,
  } = data;
  if (issuer !== expectedIssuer)
    throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');
  if (source === REVOCATION_SOURCE && action !== 'disable')
    throw new IdentitySyncError('SYNC_SOURCE_UNAUTHORIZED');
  if (
    version !== 1 ||
    (action !== 'provision' && action !== 'disable' && action !== 'update')
  )
    throw new IdentitySyncError('SYNC_EVENT_UNSUPPORTED');

  if (
    !isIdentityUuid(eventId) ||
    !isIdentityUuid(subject) ||
    !integerInRange(issuedAt, 1, MAX_OCCURRENCE_SECONDS) ||
    (sourceRevision !== undefined &&
      !integerInRange(sourceRevision, 1, Number.MAX_SAFE_INTEGER)) ||
    (occurredAt !== undefined &&
      !integerInRange(
        occurredAt,
        0,
        Math.min(MAX_OCCURRENCE_SECONDS, issuedAt + MAX_CLOCK_SKEW_SECONDS),
      ))
  ) {
    throw new IdentitySyncError('SYNC_EVENT_INVALID');
  }

  const now = Math.floor(Date.now() / 1000);
  if (issuedAt > now + MAX_CLOCK_SKEW_SECONDS)
    throw new IdentitySyncError('SYNC_EVENT_INVALID');
  if (issuedAt < now - MAX_EVENT_AGE_SECONDS)
    throw new IdentitySyncError('SYNC_EVENT_STALE');

  const identity: EventIdentity = {
    source,
    eventId: eventId.toLowerCase(),
    subject: subject.toLowerCase(),
    ...(sourceRevision !== undefined ? { sourceRevision } : {}),
    ...(occurredAt !== undefined ? { occurredAt } : {}),
  };
  if (action === 'disable') {
    if (accessToken !== undefined || displayName !== undefined)
      throw new IdentitySyncError('SYNC_EVENT_INVALID');
    return { event: { ...identity, action } };
  }

  if (
    typeof displayName !== 'string' ||
    displayName.length === 0 ||
    Array.from(displayName).length > 120 ||
    displayName.trim() !== displayName ||
    /[\p{Cc}\p{Cs}]/u.test(displayName) ||
    (action === 'update' &&
      Object.keys(data).some((field) => !updateFields.has(field)))
  ) {
    throw new IdentitySyncError('SYNC_EVENT_INVALID');
  }
  if (
    typeof accessToken !== 'string' ||
    accessToken.length === 0 ||
    accessToken.length > 8_192
  )
    throw new IdentitySyncError('SYNC_SUBJECT_UNVERIFIED');

  return { event: { ...identity, action, displayName }, accessToken };
}
