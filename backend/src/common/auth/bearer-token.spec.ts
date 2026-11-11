import { describe, expect, it } from 'vitest';
import { extractBearerToken } from './bearer-token.js';

describe('extractBearerToken', () => {
  it('extracts a valid Bearer token', () => {
    expect(extractBearerToken('Bearer abc123')).toBe('abc123');
  });

  it('accepts lowercase bearer scheme', () => {
    expect(extractBearerToken('bearer abc123')).toBe('abc123');
  });

  it('rejects missing authorization', () => {
    expect(extractBearerToken(undefined)).toBeNull();
  });

  it('rejects an empty authorization', () => {
    expect(extractBearerToken('')).toBeNull();
  });

  it('rejects Basic authorization', () => {
    expect(extractBearerToken('Basic abc123')).toBeNull();
  });

  it('rejects Bearer without token', () => {
    expect(extractBearerToken('Bearer ')).toBeNull();
  });

  it('rejects multiple tokens', () => {
    expect(extractBearerToken('Bearer abc def')).toBeNull();
  });
});
