// Working-tree checkpoint of mobile/: archives every modified and untracked
// file under mobile/ (relative to HEAD), writes a manifest with per-file
// SHA-256, hashes the archive and verifies it by ACTUALLY extracting it.
//
//   node tools/validation/checkpoint.mjs <LABEL>
//
// Environment: HF1_BACKUP_DIR (default: ~/HospitalFlow-One-Backups/Frontend).
// Requires git and tar on PATH (GNU tar on Windows needs --force-local, which
// is passed only on win32). Exit code 1 when any file or the manifest differs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const label = process.argv[2] ?? '';
if (!/^[A-Za-z0-9-]+$/.test(label)) {
  console.error('usage: checkpoint.mjs <LABEL>  (letters, digits, dashes)');
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));
const git = (...a) => execFileSync('git', ['-C', here, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
const repo = git('rev-parse', '--show-toplevel').trim();
const outDir = process.env.HF1_BACKUP_DIR ?? join(homedir(), 'HospitalFlow-One-Backups', 'Frontend');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const tarFlags = process.platform === 'win32' ? ['--force-local'] : [];
const slash = (p) => p.replace(/\\/g, '/');

const base = git('rev-parse', 'HEAD').trim();
const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
const entries = git('-C', repo, 'status', '--porcelain=v1', '-uall', '-z', '--', 'mobile')
  .split('\0')
  .filter(Boolean)
  .map((l) => ({ code: l.slice(0, 2), file: l.slice(3) }));
const outside = git('-C', repo, 'status', '--porcelain=v1', '-uall')
  .split('\n')
  .filter((l) => l && !l.slice(3).startsWith('mobile/'));
const present = entries.filter((e) => existsSync(join(repo, e.file)));
const deleted = entries.filter((e) => !existsSync(join(repo, e.file)));
const files = present.map((e) => {
  const buf = readFileSync(join(repo, e.file));
  return { status: e.code.trim() || '?', file: e.file, bytes: buf.length, sha256: sha(buf) };
});

const name = `HospitalFlow-One-${label}-${base.slice(0, 7)}`;
mkdirSync(outDir, { recursive: true });
const archive = join(outDir, `${name}.tar.gz`);
const manifestName = `${name}.manifest.json`;
const manifestPath = join(outDir, manifestName);
if (existsSync(archive)) throw new Error(`exists: ${archive}`);
const manifest = {
  checkpoint: label,
  createdAt: new Date().toISOString(),
  baseCommit: base,
  branch,
  scope: 'mobile/ working-tree changes (modified + untracked) relative to the base commit',
  changesOutsideMobile: outside,
  deleted: deleted.map((e) => e.file),
  fileCount: files.length,
  files,
};
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
const listFile = join(tmpdir(), `${name}.list`);
writeFileSync(listFile, `${files.map((f) => f.file).join('\n')}\n`);
execFileSync('tar', [...tarFlags, '-czf', slash(archive), '-C', slash(repo), '-T', slash(listFile), '-C', slash(outDir), manifestName], { stdio: 'inherit' });
const archiveSha = sha(readFileSync(archive));
writeFileSync(`${archive}.sha256`, `${archiveSha}  ${basename(archive)}\n`);

const ex = mkdtempSync(join(tmpdir(), `${name}-x-`));
execFileSync('tar', [...tarFlags, '-xzf', slash(archive), '-C', slash(ex)]);
let verified = 0;
const failures = [];
for (const f of files) {
  const p = join(ex, f.file);
  if (!existsSync(p)) failures.push(`missing ${f.file}`);
  else if (sha(readFileSync(p)) !== f.sha256) failures.push(`hash ${f.file}`);
  else verified += 1;
}
const manifestVerified = sha(readFileSync(join(ex, manifestName))) === sha(readFileSync(manifestPath));
rmSync(ex, { recursive: true, force: true });
const result = { archive, archiveSha256: archiveSha, archiveBytes: statSync(archive).size, baseCommit: base, files: files.length, deleted: deleted.length, verified, manifestVerified, failures, changesOutsideMobile: outside.length };
writeFileSync(join(outDir, `${name}.verification.json`), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
if (failures.length || !manifestVerified) process.exit(1);
