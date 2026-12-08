/**
 * Verifies the portable copy of the P15 narrative contract documents in
 * `contracts/narrative/P15-9e1367c/` against the package's own
 * `SHA256SUMS.txt` and against the pinned generator inputs.
 *
 *   node scripts/verify-contract-narrative.mjs        (npm run contracts:narrative)
 *
 * Checks (exit 1 on any failure):
 *  1. `CONTRACT_MANIFEST.json` hashes to `package.manifestSha256` of
 *     `contracts/source/SOURCE.json` and names the pinned commit and tree.
 *  2. Every entry of `SHA256SUMS.txt` is either present with exactly that
 *     SHA-256, or listed in EXCLUDED below with its reason; excluded entries
 *     that the mobile pin already holds are verified there instead.
 *  3. The folder holds no file that `SHA256SUMS.txt` does not list (except
 *     `SHA256SUMS.txt` itself).
 *
 * The original archive (outside the repository) is never modified; this copy
 * was taken from its verified extraction (archive SHA-256 in SOURCE.json).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(mobile, 'contracts', 'narrative', 'P15-9e1367c');
const pin = JSON.parse(readFileSync(join(mobile, 'contracts', 'source', 'SOURCE.json'), 'utf8'));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Package entries deliberately not copied, with the reason and where they are verified instead. */
const EXCLUDED = {
  'docs/architecture/openapi.json': { reason: 'identical generator input, pinned in contracts/source', pinned: 'contracts/source/docs/architecture/openapi.json' },
  'backend/src/modules/authorization/permission-codes.generated.ts': { reason: 'identical generator input, pinned in contracts/source', pinned: 'contracts/source/backend/src/modules/authorization/permission-codes.generated.ts' },
  'backend/prisma/migrations/README.md': { reason: 'backend migration documentation, not a frontend contract' },
  'docs/architecture/database-operation-manifest.json': { reason: 'backend database inventory, not a frontend contract' },
  'docs/architecture/p14-publication-backup-manifest.json': { reason: 'backend publication backup inventory, not a frontend contract' },
};

const failures = [];
const manifestHash = sha(join(dir, 'CONTRACT_MANIFEST.json'));
if (manifestHash !== pin.package.manifestSha256) failures.push(`CONTRACT_MANIFEST.json ${manifestHash} != SOURCE.json ${pin.package.manifestSha256}`);
const manifest = JSON.parse(readFileSync(join(dir, 'CONTRACT_MANIFEST.json'), 'utf8'));
if (manifest.source.commit !== pin.source.commit || manifest.source.tree !== pin.source.tree) failures.push('CONTRACT_MANIFEST.json commit/tree differ from SOURCE.json');

const listed = new Map();
for (const line of readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8').split('\n').filter(Boolean)) {
  const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
  if (!m) {
    failures.push(`malformed SHA256SUMS line: ${line}`);
    continue;
  }
  listed.set(m[2], m[1]);
}
if (listed.size !== pin.package.checksums) failures.push(`SHA256SUMS lists ${listed.size}, SOURCE.json says ${pin.package.checksums}`);

let present = 0;
let pinned = 0;
for (const [file, expected] of listed) {
  const ex = EXCLUDED[file];
  if (ex) {
    if (existsSync(join(dir, file))) failures.push(`excluded file is present: ${file}`);
    if (ex.pinned) {
      const actual = sha(join(mobile, ex.pinned));
      if (actual !== expected) failures.push(`${ex.pinned} ${actual} != package ${expected}`);
      else pinned += 1;
    }
    continue;
  }
  const p = join(dir, file);
  if (!existsSync(p)) failures.push(`missing ${file}`);
  else if (sha(p) !== expected) failures.push(`hash ${file}`);
  else present += 1;
}
for (const name of Object.keys(EXCLUDED)) if (!listed.has(name)) failures.push(`EXCLUDED names an unlisted entry: ${name}`);

const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
for (const f of walk(dir)) {
  const rel = relative(dir, f).split('\\').join('/');
  if (rel !== 'SHA256SUMS.txt' && !listed.has(rel)) failures.push(`unlisted file: ${rel}`);
}

console.log(`P15 narrative ${pin.source.commit.slice(0, 12)}: ${present} files verified, ${pinned} verified in contracts/source, ${Object.keys(EXCLUDED).length - pinned} excluded as backend-only, ${listed.size} listed`);
if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(1);
}
