import type { ComponentType } from 'react';

/**
 * Metro folds `__DEV__` to a constant before collecting dependencies, so a
 * release bundle contains neither the showcase nor its synthetic fixtures.
 * (Verified by searching the exported release bundle; see docs/p16-01.)
 */
const Showcase: ComponentType | null = __DEV__
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('@/features/dev-showcase/DesignSystemShowcase') as typeof import('@/features/dev-showcase/DesignSystemShowcase'))
      .DesignSystemShowcase
  : null;

export default function DesignSystemRoute() {
  return Showcase ? <Showcase /> : null;
}
