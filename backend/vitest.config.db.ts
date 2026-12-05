import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    include: ['test/database/**/*.db-spec.ts'],
    maxWorkers: 3,
    hookTimeout: 150_000,
    testTimeout: 30_000,
  },
});
