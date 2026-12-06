/**
 * Build-time application flags. Only EXPO_PUBLIC_* values are readable in the
 * bundle, so nothing secret may ever be configured here.
 */

/**
 * The design-system showcase exists only in development builds. A release
 * build (`__DEV__ === false`) can never enable it, whatever the flag says.
 * Developers may hide it locally with EXPO_PUBLIC_HF1_SHOWCASE=false.
 */
export function isShowcaseEnabled(isDev: boolean, flag: string | undefined): boolean {
  return isDev && flag !== 'false';
}

export const SHOWCASE_ENABLED = isShowcaseEnabled(
  typeof __DEV__ !== 'undefined' && __DEV__,
  process.env.EXPO_PUBLIC_HF1_SHOWCASE,
);
