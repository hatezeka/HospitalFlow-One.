/**
 * P16.08-0: scripts/import-contract-package.mjs verifies both the historical
 * manifest format (version 1, INT-01 and earlier: no source tree) and the P15
 * format (manifestVersion 2: source tree required and checked against --tree).
 *
 * Every run uses --verify-only, so a test can never write the real pin in
 * contracts/source. Packages are synthetic and built in a temporary directory.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const SCRIPT = join(__dirname, '../../../scripts/import-contract-package.mjs');
const COMMIT = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

type Options = {
  manifestVersion?: number;
  tree?: string | null;
  commit?: string;
  extraUnlisted?: boolean;
  corrupt?: boolean;
};

function makePackage(o: Options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'hf1-import-'));
  const dir = join(root, 'pkg');
  const files: Record<string, string> = {
    'docs/architecture/openapi.json': '{"openapi":"3.1.2","paths":{}}\n',
    'backend/src/modules/authorization/permission-codes.generated.ts': "export const c = ['x.read'];\n",
  };
  const artifacts = Object.entries(files).map(([p, c]) => ({ sourcePath: p, exportedPath: p, sha256: sha(c), bytes: Buffer.byteLength(c), gitBlob: '0'.repeat(40) }));
  const source: Record<string, unknown> = { repository: 'synthetic/repo', commit: o.commit ?? COMMIT, parentCommit: 'c'.repeat(40), branch: 'synthetic' };
  if (o.tree !== null && o.tree !== undefined) source.tree = o.tree;
  const manifest: Record<string, unknown> = { source, artifacts };
  if (o.manifestVersion !== undefined) manifest.manifestVersion = o.manifestVersion;
  files['CONTRACT_MANIFEST.json'] = `${JSON.stringify(manifest, null, 2)}\n`;
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
  const sums = Object.entries(files).map(([p, c]) => `${o.corrupt && p.endsWith('openapi.json') ? sha('other') : sha(c)}  ${p}`);
  writeFileSync(join(dir, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
  if (o.extraUnlisted) writeFileSync(join(dir, 'unlisted.txt'), 'x');
  const archive = join(root, 'package.zip');
  writeFileSync(archive, 'synthetic archive bytes');
  return { root, dir, archive, archiveSha: sha('synthetic archive bytes') };
}

function run(pkg: ReturnType<typeof makePackage>, extra: string[] = []) {
  const r = spawnSync(process.execPath, [SCRIPT, '--archive', pkg.archive, '--archive-sha256', pkg.archiveSha, '--commit', COMMIT, '--dir', pkg.dir, '--verify-only', ...extra], { encoding: 'utf8' });
  rmSync(pkg.root, { recursive: true, force: true });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('import-contract-package: historical (v1) and P15 (v2) manifests', () => {
  it('accepts a version 1 manifest without a tree, as before', () => {
    const r = run(makePackage());
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/manifestVersion 1/);
    expect(r.out).toMatch(/nothing written/);
  });

  it('refuses --tree for a version 1 manifest, which cannot prove a tree', () => {
    const r = run(makePackage(), ['--tree', TREE]);
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/manifest tree undefined/);
  });

  it('accepts a version 2 manifest only with the matching --tree', () => {
    const ok = run(makePackage({ manifestVersion: 2, tree: TREE }), ['--tree', TREE]);
    expect(ok.status).toBe(0);
    expect(ok.out).toMatch(/manifestVersion 2/);
  });

  it('refuses a version 2 manifest without --tree, with a different tree, or without source.tree', () => {
    expect(run(makePackage({ manifestVersion: 2, tree: TREE })).out).toMatch(/requires --tree/);
    const wrong = run(makePackage({ manifestVersion: 2, tree: TREE }), ['--tree', 'd'.repeat(40)]);
    expect(wrong.status).toBe(2);
    expect(wrong.out).toMatch(/manifest tree/);
    expect(run(makePackage({ manifestVersion: 2, tree: null }), ['--tree', TREE]).out).toMatch(/requires source\.tree/);
  });

  it('keeps the general provenance checks for both formats', () => {
    for (const manifestVersion of [undefined, 2]) {
      const tree = manifestVersion ? ['--tree', TREE] : [];
      const base = { manifestVersion, tree: manifestVersion ? TREE : null };
      expect(run(makePackage({ ...base, commit: 'e'.repeat(40) }), tree).out).toMatch(/manifest commit/);
      expect(run(makePackage({ ...base, corrupt: true }), tree).out).toMatch(/checksum mismatch/);
      expect(run(makePackage({ ...base, extraUnlisted: true }), tree).out).toMatch(/not covered by SHA256SUMS/);
      const badArchive = makePackage(base);
      const r = spawnSync(process.execPath, [SCRIPT, '--archive', badArchive.archive, '--archive-sha256', 'f'.repeat(64), '--commit', COMMIT, '--dir', badArchive.dir, '--verify-only', ...tree], { encoding: 'utf8' });
      rmSync(badArchive.root, { recursive: true, force: true });
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/archive SHA-256/);
    }
  });

  it('refuses an unsupported manifestVersion and a malformed --tree', () => {
    expect(run(makePackage({ manifestVersion: 0 })).out).toMatch(/unsupported manifestVersion/);
    expect(run(makePackage({ manifestVersion: 2, tree: TREE }), ['--tree', 'xyz']).out).toMatch(/expected tree malformed/);
  });
});
