import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2] && resolve(process.argv[2]);
const outputFromSource = output && relative(source, output);
if (
  !output ||
  !(isAbsolute(outputFromSource) || outputFromSource.startsWith('..' + sep))
) {
  throw new Error('Pass a new output directory outside backend.');
}
if (!existsSync(join(source, 'dist/main.js')) || !process.env.npm_execpath) {
  throw new Error(
    'Run npm run build followed by npm run prepare:runtime -- <output>.',
  );
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const pkg = readJson(join(source, 'package.json'));
const buildLock = readJson(join(source, 'package-lock.json'));

delete pkg.devDependencies;
delete pkg.overrides['@prisma/config@7.10.1'];
delete pkg.overrides['@nestjs/mau'];
pkg.scripts = {
  'start:prod': pkg.scripts['start:prod'],
  'start:notifications': pkg.scripts['start:notifications'],
};

mkdirSync(output);
writeFileSync(
  join(output, 'package.json'),
  JSON.stringify(pkg, null, 2) + '\n',
);
writeFileSync(
  join(output, 'package-lock.json'),
  JSON.stringify(buildLock, null, 2) + '\n',
);
execFileSync(
  process.execPath,
  [
    process.env.npm_execpath,
    'install',
    '--package-lock-only',
    '--offline',
    '--omit=dev',
  ],
  { cwd: output, stdio: 'inherit' },
);

const runtimeLock = readJson(join(output, 'package-lock.json'));
for (const [path, entry] of Object.entries(runtimeLock.packages)) {
  if (!path) continue;
  const original = buildLock.packages[path];
  if (
    !original ||
    original.version !== entry.version ||
    original.integrity !== entry.integrity
  ) {
    throw new Error(
      `Runtime resolution changed for ${path}. Review the source lockfile.`,
    );
  }
  if (
    /(?:^|\/)node_modules\/(?:prisma|@prisma\/config|effect|@nestjs\/(?:cli|mau)|typescript|vitest)$/.test(
      path,
    )
  ) {
    throw new Error(`Unexpected build dependency in runtime: ${path}.`);
  }
}
cpSync(join(source, 'dist'), join(output, 'dist'), { recursive: true });
