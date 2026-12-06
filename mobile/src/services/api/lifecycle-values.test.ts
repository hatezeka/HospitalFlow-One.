import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { en } from '@/localization/resources/en';
import { sq } from '@/localization/resources/sq';

import {
  ASSIGNMENT_STATUS_PRESENTATION,
  CARE_TEAM_DUTIES,
  ENCOUNTER_STATUSES,
  ENCOUNTER_STATUS_PRESENTATION,
  ENCOUNTER_TYPES,
  isOneOf,
  PRIORITY_PRESENTATION,
  REQUEST_STATUS_PRESENTATION,
  TASK_ASSIGNMENT_STATUSES,
  TASK_STATUS_PRESENTATION,
  VERIFICATION_PRESENTATION,
  VERIFICATION_STATUSES,
  WORKFLOW_PRIORITIES,
  WORKFLOW_REQUEST_STATUSES,
  WORKFLOW_TASK_STATUSES,
} from './lifecycle-values';

/** Read-only: the published P07 contract owned by the backend team. */
const openapi: unknown = JSON.parse(readFileSync(join(__dirname, '../../../../docs/architecture/openapi.json'), 'utf8'));

function collectEnums(node: unknown, out: string[][] = []): string[][] {
  if (Array.isArray(node)) node.forEach((n) => collectEnums(n, out));
  else if (node && typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if (Array.isArray(record.enum) && record.enum.every((v) => typeof v === 'string')) out.push(record.enum as string[]);
    Object.values(record).forEach((v) => collectEnums(v, out));
  }
  return out;
}

const published = collectEnums(openapi).map((values) => [...values].sort().join('|'));
const isPublished = (values: readonly string[]) => published.includes([...values].sort().join('|'));

describe('lifecycle values match the published OpenAPI contract', () => {
  it.each([
    ['workflow task status', WORKFLOW_TASK_STATUSES],
    ['verification status', VERIFICATION_STATUSES],
    ['workflow request status', WORKFLOW_REQUEST_STATUSES],
    ['workflow priority', WORKFLOW_PRIORITIES],
    ['task assignment status', TASK_ASSIGNMENT_STATUSES],
    ['encounter status', ENCOUNTER_STATUSES],
    ['encounter type', ENCOUNTER_TYPES],
    ['care-team duty', CARE_TEAM_DUTIES],
  ])('%s is an exact published enum (no invented value)', (_name, values) => {
    expect(isPublished(values)).toBe(true);
  });

  it('presents every value with labels in both languages', () => {
    const tables = [TASK_STATUS_PRESENTATION, VERIFICATION_PRESENTATION, REQUEST_STATUS_PRESENTATION, ASSIGNMENT_STATUS_PRESENTATION, ENCOUNTER_STATUS_PRESENTATION];
    for (const table of tables) {
      for (const { labelKey } of Object.values(table)) {
        expect(sq[labelKey]).toBeTruthy();
        expect(en[labelKey]).toBeTruthy();
      }
    }
  });

  it('maps workflow priority to operational urgency, never to the immediate level', () => {
    expect(Object.values(PRIORITY_PRESENTATION).map((p) => p.urgency)).not.toContain('immediate');
    expect(PRIORITY_PRESENTATION.URGENT.urgency).toBe('urgent');
  });

  it('narrows only exact published strings', () => {
    expect(isOneOf(WORKFLOW_TASK_STATUSES, 'VERIFIED')).toBe(true);
    expect(isOneOf(WORKFLOW_TASK_STATUSES, 'verified')).toBe(false);
    expect(isOneOf(WORKFLOW_TASK_STATUSES, 'READY')).toBe(false);
    expect(isOneOf(WORKFLOW_TASK_STATUSES, 3)).toBe(false);
  });
});
