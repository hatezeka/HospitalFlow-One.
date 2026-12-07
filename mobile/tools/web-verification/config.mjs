// Configuration for the browser-verification harness. Every path comes from the
// environment (or a safe default outside the repository); nothing is hard-coded
// to a temporary session directory.
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MOBILE = path.resolve(HERE, '..', '..');

function required(name, value) {
  if (!value) throw new Error(`Set ${name} (see mobile/tools/web-verification/README.md).`);
  return path.resolve(value);
}

export function loadConfig() {
  return {
    /** Directory holding node_modules/playwright-core and node_modules/esbuild (outside mobile/). */
    tools: required('HF1_WEB_TOOLS', process.env.HF1_WEB_TOOLS),
    /** Output of `npx expo export --platform web` built with the synthetic EXPO_PUBLIC_* values. */
    exportDir: required('HF1_WEB_EXPORT', process.env.HF1_WEB_EXPORT),
    /** Results, screenshots and the bundled harness backend (default: system temp, never the repository). */
    out: path.resolve(process.env.HF1_WEB_OUT ?? path.join(os.tmpdir(), 'hf1-web-verification')),
    /** Installed Chrome; no browser is downloaded. */
    chrome: process.env.HF1_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    /** Optional comma-separated module filter, e.g. `doctor` (default: every module). */
    only: (process.env.HF1_WEB_ONLY ?? '').split(',').filter(Boolean),
  };
}
