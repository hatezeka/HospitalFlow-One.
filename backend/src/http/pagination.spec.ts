import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { AppConfig } from '../config/app-config.js';
import { CursorCodec, type CursorScope } from './cursor-codec.js';
import { pageFromLookahead, paginationQuery } from './pagination.js';

describe('Bounded cursor pagination', () => {
  const key = randomBytes(32);
  const config = {
    settings: { apiCursorSigningKey: key.toString('base64url') },
  } as AppConfig;
  const codec = new CursorCodec(config);
  const scope: CursorScope = {
    collection: 'communication.inbox',
    hospitalId: randomUUID(),
    subject: randomUUID(),
    membershipId: randomUUID(),
    order: 'createdAt:desc,recipientId:desc',
    filters: ['CLINICAL', null, false],
  };
  const position = { timestamp: '2026-10-25T00:30:00.000Z', id: randomUUID() };

  it('resolves defaults, authoritative caps and permitted zero-lookahead pages', () => {
    expect(paginationQuery().parse({})).toEqual({ limit: 20 });
    expect(paginationQuery().parse({ limit: '100' })).toEqual({ limit: 100 });
    expect(paginationQuery(7).parse({})).toEqual({ limit: 7 });
    expect(paginationQuery(99).safeParse({ limit: '100' }).success).toBe(false);
    for (const limit of [
      '0',
      '101',
      '1e1',
      '01',
      '1.0',
      'NaN',
      '',
      ['2', '2'],
      null,
    ]) {
      expect(paginationQuery().safeParse({ limit }).success).toBe(false);
    }
    const encode = vi.fn((row: string) => 'encoded-' + row);
    expect(pageFromLookahead([], 2, encode)).toEqual({
      items: [],
      limit: 2,
      nextCursor: null,
    });
    expect(pageFromLookahead(['a', 'b'], 2, encode)).toEqual({
      items: ['a', 'b'],
      limit: 2,
      nextCursor: null,
    });
    expect(encode).not.toHaveBeenCalled();
    expect(pageFromLookahead(['a', 'b', 'c'], 2, encode)).toEqual({
      items: ['a', 'b'],
      limit: 2,
      nextCursor: 'encoded-b',
    });
    expect(encode).toHaveBeenCalledExactlyOnceWith('b');
    expect(() => pageFromLookahead(['a', 'b', 'c', 'd'], 2, encode)).toThrow(
      'Internal Server Error',
    );
  });

  it('carries only the version and keyset position and accepts a configured key across instances', () => {
    const token = codec.encode(position, scope);
    expect(new CursorCodec(config).decode(token, scope)).toEqual(position);
    const [encoded] = token.split('.');
    expect(
      JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')),
    ).toEqual({ v: 1, ...position });
    expect(() =>
      new CursorCodec({ settings: {} } as AppConfig).decode(token, scope),
    ).toThrow();
  });

  it.each([
    ['collection', 'care.patients'],
    ['hospitalId', randomUUID()],
    ['membershipId', randomUUID()],
    ['subject', randomUUID()],
    ['order', 'createdAt:asc,recipientId:asc'],
    ['filters', ['WORKFLOW', null, false]],
  ] as const)('rejects a valid token in a changed %s scope', (field, other) => {
    const token = codec.encode(position, scope);
    expect(() => codec.decode(token, { ...scope, [field]: other })).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'CURSOR_INVALID' }),
      }),
    );
  });

  it('rejects altered signatures, padded forms and oversized or absent tokens', () => {
    const token = codec.encode(position, scope);
    const [encoded, signature] = token.split('.');
    const altered = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
    for (const value of [
      encoded + '.' + altered,
      encoded + '=.' + signature,
      token + '=',
      'x'.repeat(301),
      '',
      null,
      [token, token],
    ]) {
      expect(() => codec.decode(value, scope)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: 'CURSOR_INVALID' }),
        }),
      );
    }
  });

  it('rejects obsolete and invalid payloads even with a test-generated valid signature', () => {
    for (const candidate of [
      { v: 2, ...position },
      { v: 1, ...position, secret: 'synthetic-unapproved' },
      { v: 1, ...position, id: 'not-a-uuid' },
      { v: 1, ...position, timestamp: '2026-10-25T02:30:00+02:00' },
    ]) {
      const part = Buffer.from(JSON.stringify(candidate)).toString('base64url');
      const signature = createHmac('sha256', key)
        .update(
          JSON.stringify([
            'hospitalflow.cursor.v1',
            scope.collection,
            scope.hospitalId,
            scope.subject,
            scope.membershipId,
            scope.order,
            scope.filters,
            part,
          ]),
        )
        .digest('base64url');
      expect(() => codec.decode(part + '.' + signature, scope)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: 'CURSOR_INVALID' }),
        }),
      );
    }
  });
});
