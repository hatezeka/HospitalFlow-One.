/**
 * P16.08 consolidation: the six service workspaces of P16.08 together cover
 * exactly the 233 published operations of their path prefixes. Each operation
 * belongs to one workspace only and is mapped to a screen exactly once in
 * docs/p16-08/SCREEN_OPERATION_MAPPING.md.
 */
import fs from 'node:fs';
import path from 'node:path';

import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

import { workspaceById, type WorkspaceId } from './workspace-catalog';

const P16_08: readonly { readonly id: WorkspaceId; readonly prefix: string; readonly count: number; readonly section: string }[] = [
  { id: 'transport', prefix: '/api/v1/hospitals/internal-transport/', count: 29, section: 'A Internal Transport' },
  { id: 'equipment', prefix: '/api/v1/hospitals/equipment/', count: 39, section: 'B Equipment and Maintenance' },
  { id: 'laboratory', prefix: '/api/v1/hospitals/laboratory/', count: 37, section: 'C Laboratory' },
  { id: 'radiology', prefix: '/api/v1/hospitals/radiology/', count: 38, section: 'D Radiology' },
  { id: 'pharmacy', prefix: '/api/v1/hospitals/pharmacy/', count: 45, section: 'E Pharmacy' },
  { id: 'nutrition', prefix: '/api/v1/hospitals/nutrition/', count: 45, section: 'F Nutrition' },
];

const ALL_IDS = Object.keys(OPERATIONS) as OperationId[];

describe('P16.08 — 233 operations across six workspaces', () => {
  it.each(P16_08)('$id: the workspace operations are exactly the published $prefix paths ($count)', ({ id, prefix, count }) => {
    const ops = workspaceById(id).operations;
    expect(ops).toHaveLength(count);
    expect(new Set(ops).size).toBe(count);
    const published = ALL_IDS.filter((op) => OPERATIONS[op].path.startsWith(prefix));
    expect([...ops].sort()).toEqual([...published].sort());
  });

  it('the six workspaces are disjoint and total 233 operations', () => {
    const all = P16_08.flatMap((w) => workspaceById(w.id).operations);
    expect(all).toHaveLength(233);
    expect(new Set(all).size).toBe(233);
  });

  it('every operation is mapped exactly once, in the section of its workspace', () => {
    const doc = fs.readFileSync(path.join(__dirname, '../../docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const sections = doc.split(/^## /m);
    const mapped: string[] = [];
    for (const w of P16_08) {
      const section = sections.find((s) => s.startsWith(w.section));
      expect({ section: w.section, found: section !== undefined }).toEqual({ section: w.section, found: true });
      const rows = section!
        .split(/\r?\n/)
        .map((l) => /^\| `?([a-z][A-Za-z]+)`? \|/.exec(l)?.[1])
        .filter((op): op is string => !!op && op !== 'operationId');
      expect({ section: w.section, rows: [...rows].sort() }).toEqual({ section: w.section, rows: [...workspaceById(w.id).operations].sort() });
      for (const id of rows as OperationId[]) {
        const operation = OPERATIONS[id];
        const prefix = '| ' + "`" + id + "` | `" + operation.method + "` | `" + operation.path + "` | ";
        expect(section?.split(/\r?\n/).filter((line) => line.startsWith(prefix))).toHaveLength(1);
      }
      mapped.push(...rows);
    }
    expect(mapped).toHaveLength(233);
    expect(new Set(mapped).size).toBe(233);
  });
});

/**
 * Release-build guard (found by browser check W58b, P16.08 final reconciliation). The React
 * Compiler of the exported bundle turns a property read through a non-null assertion inside a
 * closure (e.g. `() => api.eligibility(p!, offer!.offerId)`) into a memo dependency evaluated on
 * EVERY render, so the screen crashed while `offer` was still null. Jest does not apply the
 * compiler, so only this source rule and the browser checks can see it.
 */
describe('P16.08 screens never read a property through a non-null assertion where the compiler can hoist it', () => {
  const featureDir = path.join(__dirname, '../features');
  const screensOf = (feature: string) => {
    const dir = path.join(featureDir, feature, 'screens');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.tsx')).map((f) => path.join(dir, f));
  };
  const code = (f: string) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const NON_NULL_READ = /\b\w+!\.\w/;

  it('no resource loader of the six workspaces does', () => {
    const hits: string[] = [];
    for (const feature of ['internal-transport', 'equipment', 'laboratory', 'radiology', 'pharmacy', 'nutrition'])
      for (const f of screensOf(feature))
        code(f)
          .split('\n')
          .forEach((l, i) => {
            if (l.includes('useApiResource(') && NON_NULL_READ.test(l)) hits.push(`${path.basename(f)}:${i + 1}`);
          });
    expect(hits).toEqual([]);
  });

  it('the Pharmacy and Nutrition screens (written in P16.08) contain no such read at all', () => {
    const files = [...screensOf('pharmacy'), ...screensOf('nutrition')];
    expect(files.length).toBeGreaterThanOrEqual(9);
    const hits = files.flatMap((f) =>
      code(f)
        .split('\n')
        .flatMap((l, i) => (NON_NULL_READ.test(l) ? [`${path.basename(f)}:${i + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
