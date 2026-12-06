/**
 * Resolves the authoritative backend contract inputs for the mobile snapshot
 * and client generators, and verifies them before use.
 *
 * Two sources are possible:
 *
 * 1. A PINNED, verified contract package in `mobile/contracts/source/`
 *    (written only by `scripts/import-contract-package.mjs`). `SOURCE.json`
 *    records the backend commit, the package archive SHA-256 and the SHA-256
 *    of each input. Every input is re-hashed on every run; any mismatch
 *    stops generation and checks (exit 2). Nothing is trusted unverified.
 * 2. Otherwise, the repository-relative backend files (the original P07
 *    behaviour): `../docs/architecture/openapi.json` and
 *    `../backend/src/modules/authorization/permission-codes.generated.ts`.
 *
 * The inputs are read-only. The mobile tooling never edits backend files.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const mobileRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const repoRoot = join(mobileRoot, '..');
export const pinnedDir = join(mobileRoot, 'contracts/source');
export const INPUTS = {
  openApi: 'docs/architecture/openapi.json',
  permissions: 'backend/src/modules/authorization/permission-codes.generated.ts',
};

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function fail(message) {
  console.error(`Contract source verification failed: ${message}`);
  process.exit(2);
}

/**
 * @returns {{ kind: 'pinned' | 'repository', label: string, provenance: string,
 *   openApiText: string, permissionText: string, openApiPath: string, permissionPath: string }}
 */
export function loadContractSource() {
  const pinFile = join(pinnedDir, 'SOURCE.json');
  if (existsSync(pinFile)) {
    let pin;
    try {
      pin = JSON.parse(readFileSync(pinFile, 'utf8'));
    } catch {
      fail('contracts/source/SOURCE.json is not valid JSON');
    }
    if (!/^[0-9a-f]{40}$/.test(pin?.source?.commit ?? '')) fail('SOURCE.json has no full source commit');
    if (!/^[0-9a-f]{64}$/.test(pin?.package?.archiveSha256 ?? '')) fail('SOURCE.json has no archive SHA-256');
    const read = (key) => {
      const entry = pin.inputs?.[key];
      if (!entry || entry.path !== INPUTS[key] || !/^[0-9a-f]{64}$/.test(entry.sha256 ?? '')) fail(`SOURCE.json has no valid entry for ${INPUTS[key]}`);
      const file = join(pinnedDir, entry.path);
      if (!existsSync(file)) fail(`pinned input missing: contracts/source/${entry.path}`);
      const bytes = readFileSync(file);
      if (sha256(bytes) !== entry.sha256) fail(`SHA-256 mismatch for contracts/source/${entry.path}`);
      if (typeof entry.bytes === 'number' && bytes.length !== entry.bytes) fail(`size mismatch for contracts/source/${entry.path}`);
      return { text: bytes.toString('utf8'), path: file };
    };
    const openApi = read('openApi');
    const permissions = read('permissions');
    return {
      kind: 'pinned',
      label: `mobile/contracts/source (backend commit ${pin.source.commit})`,
      provenance: `${pin.source.repository} @ ${pin.source.commit} · package SHA-256 ${pin.package.archiveSha256}`,
      openApiText: openApi.text,
      permissionText: permissions.text,
      openApiPath: openApi.path,
      permissionPath: permissions.path,
    };
  }
  const openApiPath = join(repoRoot, INPUTS.openApi);
  const permissionPath = join(repoRoot, INPUTS.permissions);
  for (const p of [openApiPath, permissionPath]) if (!existsSync(p)) fail(`contract source not found: ${p}`);
  return {
    kind: 'repository',
    label: 'repository backend sources',
    provenance: 'repository working tree',
    openApiText: readFileSync(openApiPath, 'utf8'),
    permissionText: readFileSync(permissionPath, 'utf8'),
    openApiPath,
    permissionPath,
  };
}
