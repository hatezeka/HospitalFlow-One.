#!/usr/bin/env node
/**
 * Imports a verified backend contract package into `mobile/contracts/source/`.
 *
 *   node scripts/import-contract-package.mjs \
 *     --archive <package.zip> --archive-sha256 <expected> \
 *     --commit <expected 40-hex commit> --dir <already extracted package dir> \
 *     [--tree <expected 40-hex tree>] [--verify-only]
 *
 * Verification happens BEFORE anything is written, and any failure aborts with
 * exit code 2 and no change:
 *  - the archive SHA-256 equals the expected value;
 *  - every line of SHA256SUMS.txt matches its file, and no file in the
 *    package is unlisted;
 *  - CONTRACT_MANIFEST.json names the expected commit, and each manifest
 *    artifact matches its SHA-256 and size;
 *  - manifestVersion 2 and later (P15+) also record the source tree: the
 *    caller must pass --tree and it must equal source.tree. Version 1
 *    manifests (INT-01 and earlier) carry no tree and are verified as before;
 *    passing --tree for a manifest without a tree is refused;
 *  - both generator inputs are manifest artifacts.
 *
 * --verify-only runs every check above and writes nothing.
 *
 * Only the two generator inputs are copied (OpenAPI and permission codes),
 * with a pin file (`SOURCE.json`) that `contract-source.mjs` re-verifies on
 * every generation and check. Extraction itself is done by the operator
 * into an isolated directory; this script never unpacks archives.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { INPUTS, pinnedDir, sha256 } from './contract-source.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const fail = (m) => {
  console.error(`Import refused: ${m}`);
  process.exit(2);
};

const archive = arg('--archive');
const expectedArchive = arg('--archive-sha256');
const expectedCommit = arg('--commit');
const dir = arg('--dir') && resolve(arg('--dir'));
const expectedTree = arg('--tree');
const verifyOnly = process.argv.includes('--verify-only');
if (!archive || !expectedArchive || !expectedCommit || !dir) fail('usage: --archive --archive-sha256 --commit --dir');
if (!/^[0-9a-f]{64}$/.test(expectedArchive) || !/^[0-9a-f]{40}$/.test(expectedCommit)) fail('expected hash or commit malformed');
if (expectedTree !== undefined && !/^[0-9a-f]{40}$/.test(expectedTree)) fail('expected tree malformed');

const archiveSha = sha256(readFileSync(archive));
if (archiveSha !== expectedArchive) fail(`archive SHA-256 ${archiveSha} ≠ expected ${expectedArchive}`);

const inside = (p) => {
  const full = resolve(dir, p);
  if (!full.startsWith(dir + sep)) fail(`path escapes the package: ${p}`);
  return full;
};

// SHA256SUMS.txt: every listed file matches; nothing unlisted.
const sums = new Map();
for (const line of readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8').split('\n').filter(Boolean)) {
  const m = line.match(/^([0-9a-f]{64}) {2}(.+)$/);
  if (!m) fail(`malformed SHA256SUMS line: ${line}`);
  if (sha256(readFileSync(inside(m[2]))) !== m[1]) fail(`checksum mismatch: ${m[2]}`);
  sums.set(m[2], m[1]);
}
const files = [];
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isSymbolicLink()) fail(`symbolic link in package: ${relative(dir, p)}`);
    if (e.isDirectory()) walk(p);
    else files.push(relative(dir, p).split(sep).join('/'));
  }
};
walk(dir);
const unlisted = files.filter((f) => f !== 'SHA256SUMS.txt' && !sums.has(f));
if (unlisted.length) fail(`files not covered by SHA256SUMS.txt: ${unlisted.join(', ')}`);

// Manifest.
const manifest = JSON.parse(readFileSync(join(dir, 'CONTRACT_MANIFEST.json'), 'utf8'));
if (manifest.source?.commit !== expectedCommit) fail(`manifest commit ${manifest.source?.commit} ≠ expected ${expectedCommit}`);
const manifestVersion = manifest.manifestVersion ?? 1;
if (!Number.isInteger(manifestVersion) || manifestVersion < 1) fail(`unsupported manifestVersion ${manifest.manifestVersion}`);
if (manifestVersion >= 2) {
  if (!/^[0-9a-f]{40}$/.test(manifest.source?.tree ?? '')) fail('manifestVersion 2 requires source.tree');
  if (expectedTree === undefined) fail('manifestVersion 2 requires --tree');
}
if (expectedTree !== undefined && manifest.source?.tree !== expectedTree) fail(`manifest tree ${manifest.source?.tree} ≠ expected ${expectedTree}`);
const artifacts = new Map();
for (const a of manifest.artifacts ?? []) {
  const bytes = readFileSync(inside(a.exportedPath));
  if (sha256(bytes) !== a.sha256 || bytes.length !== a.bytes || sums.get(a.exportedPath) !== a.sha256) fail(`manifest artifact mismatch: ${a.exportedPath}`);
  artifacts.set(a.exportedPath, a);
}

for (const path of Object.values(INPUTS)) {
  const a = artifacts.get(path);
  if (!a || a.sourcePath !== path) fail(`generator input is not a manifest artifact: ${path}`);
}
if (verifyOnly) {
  console.log(`Verified, nothing written: commit ${manifest.source.commit}, manifestVersion ${manifestVersion}, ${sums.size} checksums, package ${archiveSha}.`);
  process.exit(0);
}

// Copy the two generator inputs and pin them.
const inputs = {};
for (const [key, path] of Object.entries(INPUTS)) {
  const a = artifacts.get(path);
  const target = join(pinnedDir, path);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(inside(path), target);
  if (sha256(readFileSync(target)) !== a.sha256 || statSync(target).size !== a.bytes) fail(`copy verification failed: ${path}`);
  inputs[key] = { path, sha256: a.sha256, bytes: a.bytes, gitBlob: a.gitBlob };
}
const pin = {
  pinVersion: 1,
  note: 'Verified backend contract inputs for mobile generation. Written by scripts/import-contract-package.mjs; verified by scripts/contract-source.mjs on every run. Do not edit.',
  source: {
    repository: manifest.source.repository,
    commit: manifest.source.commit,
    parentCommit: manifest.source.parentCommit,
    ...(manifest.source.tree ? { tree: manifest.source.tree } : {}),
    branch: manifest.source.branch,
    publication: manifest.publication?.status ?? null,
  },
  package: { manifestVersion, archiveSha256: archiveSha, manifestSha256: sums.get('CONTRACT_MANIFEST.json'), checksums: sums.size },
  inventory: manifest.inventory ?? null,
  inputs,
};
writeFileSync(join(pinnedDir, 'SOURCE.json'), `${JSON.stringify(pin, null, 2)}\n`);
console.log(`Imported ${Object.keys(inputs).length} inputs from commit ${manifest.source.commit} (package ${archiveSha}).`);
if (!existsSync(join(pinnedDir, 'SOURCE.json'))) fail('pin not written');
