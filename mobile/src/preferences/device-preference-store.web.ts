/**
 * Web variant: uses the browser's own Web Storage, so the showcase and
 * future screens never load the expo-sqlite WebAssembly worker just to
 * remember a theme or language.
 */
import { createMemoryBackend, createPreferenceStore, type PreferenceStore } from './preference-store';

export function createDevicePreferenceStore(): PreferenceStore {
  let storage: Storage | undefined;
  try {
    storage = typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    storage = undefined; // e.g. storage disabled by browser privacy settings
  }
  return createPreferenceStore(storage ?? createMemoryBackend());
}
