import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const baseline = '974448236df38211f291b32618c1d18f4d2878e2';
export const qaBranch = 'feature/hospitalflow-one-independent-qa';
export const loopback = '127.0.0.1';
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function syntheticId(label) {
  const hex = sha256('HospitalFlow QA01 / '+label).slice(0,32);
  return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20)].join('-');
}

export function requireLocal(url, protocol) {
  const target = new URL(url);
  assert.equal(target.hostname,loopback,'Expected a loopback-only service.');
  assert.equal(target.protocol,protocol,'Unexpected local service protocol.');
  return target;
}

export function sanitize(message) {
  return String(message)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,'Bearer [redacted]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g,'[redacted token]')
    .replace(/\b(?:sb_publishable_|sb_secret_|ghp_|github_pat_)[A-Za-z0-9_-]+/g,'[redacted key]')
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi,'[redacted database URL]')
    .replace(/(?:password|apikey)=\S+/gi,'[redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted contact]')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,'[redacted identifier]')
    .slice(0,650);
}

export function safeCode(value) {
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]{1,80}$/.test(value) ? value : undefined;
}
