// Bundles harness-backend.ts (and the labelled synthetic backends it wraps) for Node.
// The bundle is written to the output directory, never into the repository.
import { createRequire } from 'node:module';
import path from 'node:path';

import { HERE, MOBILE } from './config.mjs';

/**
 * The P16.07 flow drivers (`src/test-utils/emergency-*-flow.ts`) reuse the feature API factories,
 * whose modules also export React hooks built on `@/session/SessionProvider` (React Native,
 * Supabase). The harness never calls those hooks, so that one module is replaced by a stub that
 * fails loudly if it were ever used. Nothing else is substituted.
 */
const sessionStub = {
  name: 'hf1-session-provider-stub',
  setup(build) {
    build.onResolve({ filter: /^@\/session\/SessionProvider$/ }, () => ({ path: 'session-provider-stub', namespace: 'hf1-stub' }));
    build.onLoad({ filter: /.*/, namespace: 'hf1-stub' }, () => ({
      contents: "export function useHospitalApi() { throw new Error('useHospitalApi is not available in the harness backend'); }",
      loader: 'js',
    }));
  },
};

export async function buildBackend(config) {
  const require = createRequire(path.join(config.tools, 'package.json'));
  const esbuild = require('esbuild');
  const outfile = path.join(config.out, 'harness-backend.cjs');
  await esbuild.build({
    entryPoints: [path.join(HERE, 'harness-backend.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    // `@/…` imports resolve through the app's own tsconfig `paths`.
    tsconfig: path.join(MOBILE, 'tsconfig.json'),
    // The synthetic backends wrap their fetch handler in `jest.fn`; outside Jest a
    // pass-through stand-in is enough (no mock assertions are made by the harness).
    banner: { js: 'var jest = { fn: (impl) => impl ?? (() => undefined) };' },
    plugins: [sessionStub],
    logLevel: 'warning',
  });
  return outfile;
}
