import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import * as z from 'zod';
import { AppConfig } from '../config/app-config.js';
import { ApplicationHttpError } from './application-errors.js';
import { MAX_CURSOR_LENGTH } from './pagination.js';
import { uuidInput } from './request-fields.js';
import { utcTimestampText } from './time-fields.js';

const payload = z.strictObject({
  v: z.literal(1),
  timestamp: utcTimestampText,
  id: uuidInput,
});
const offsetPayload = z.strictObject({
  v: z.literal(2),
  offset: z.int().min(0).max(2_147_483_547),
});
const revisionLifetimeSeconds = 15 * 60;
const revisionPayload = z.strictObject({
  v: z.literal(3),
  tag: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expires: z.int().positive(),
});
const tokenPattern = /^([A-Za-z0-9_-]{1,256})\.([A-Za-z0-9_-]{43})$/;
const maxPayloadBytes = 192;

export type CursorPosition = Pick<z.output<typeof payload>, 'timestamp' | 'id'>;

export interface CursorScope {
  readonly collection: string;
  readonly hospitalId: string;
  readonly subject: string;
  readonly membershipId: string;
  readonly order: string;
  readonly filters: readonly (string | number | boolean | null)[];
}

@Injectable()
export class CursorCodec {
  private readonly key: Buffer;

  constructor(@Inject(AppConfig) config: AppConfig) {
    const value = config.settings.apiCursorSigningKey;
    this.key = value ? Buffer.from(value, 'base64url') : randomBytes(32);
  }

  encode(position: CursorPosition, scope: CursorScope): string {
    const value = payload.safeParse({
      v: 1,
      timestamp: position.timestamp,
      id: position.id,
    });
    if (!value.success) throw new InternalServerErrorException();
    return this.encodePayload(value.data, scope);
  }

  encodeOffset(offset: number, scope: CursorScope): string {
    const value = offsetPayload.safeParse({ v: 2, offset });
    if (!value.success) throw new InternalServerErrorException();
    return this.encodePayload(value.data, scope);
  }

  decodeOffset(token: unknown, scope: CursorScope): number {
    const result = offsetPayload.safeParse(this.decodePayload(token, scope));
    if (!result.success) throw new ApplicationHttpError('CURSOR_INVALID');
    return result.data.offset;
  }

  revisionTag(revision: string, scope: CursorScope): string {
    return this.signature('realtime-revision:' + revision, scope).toString(
      'base64url',
    );
  }

  encodeRevision(tag: string, scope: CursorScope): string {
    const value = revisionPayload.safeParse({
      v: 3,
      tag,
      expires: Math.floor(Date.now() / 1000) + revisionLifetimeSeconds,
    });
    if (!value.success) throw new InternalServerErrorException();
    return this.encodePayload(value.data, scope);
  }

  decodeRevision(token: unknown, scope: CursorScope): string {
    const value = revisionPayload.safeParse(this.decodePayload(token, scope));
    if (!value.success || value.data.expires <= Math.floor(Date.now() / 1000))
      throw new ApplicationHttpError('CURSOR_INVALID');
    return value.data.tag;
  }

  private encodePayload(value: object, scope: CursorScope): string {
    const encoded = Buffer.from(JSON.stringify(value), 'utf8').toString(
      'base64url',
    );
    return encoded + '.' + this.signature(encoded, scope).toString('base64url');
  }

  decode(token: unknown, scope: CursorScope): CursorPosition {
    const result = payload.safeParse(this.decodePayload(token, scope));
    if (!result.success) throw new ApplicationHttpError('CURSOR_INVALID');
    return { timestamp: result.data.timestamp, id: result.data.id };
  }

  private decodePayload(token: unknown, scope: CursorScope): unknown {
    const match =
      typeof token === 'string' && token.length <= MAX_CURSOR_LENGTH
        ? tokenPattern.exec(token)
        : null;
    if (!match) throw new ApplicationHttpError('CURSOR_INVALID');

    const [, encoded, signature] = match;
    const bytes = Buffer.from(encoded, 'base64url');
    const submitted = Buffer.from(signature, 'base64url');
    const expected = this.signature(encoded, scope);

    if (
      bytes.length > maxPayloadBytes ||
      bytes.toString('base64url') !== encoded ||
      submitted.length !== expected.length ||
      submitted.toString('base64url') !== signature ||
      !timingSafeEqual(submitted, expected)
    ) {
      throw new ApplicationHttpError('CURSOR_INVALID');
    }

    try {
      return JSON.parse(bytes.toString('utf8')) as unknown;
    } catch {
      throw new ApplicationHttpError('CURSOR_INVALID');
    }
  }

  private signature(encoded: string, scope: CursorScope): Buffer {
    const binding = JSON.stringify([
      'hospitalflow.cursor.v1',
      scope.collection,
      scope.hospitalId,
      scope.subject,
      scope.membershipId,
      scope.order,
      scope.filters,
      encoded,
    ]);
    return createHmac('sha256', this.key).update(binding).digest();
  }
}
