/**
 * Device-backed preference store.
 *
 * Uses the Web Storage API that `expo-sqlite/localStorage/install` provides
 * on native (the same mechanism the existing app already uses), and the
 * browser's storage on web. Kept in its own module so that tests and pure
 * logic never load the native SQLite module.
 */
import 'expo-sqlite/localStorage/install';

import { createMemoryBackend, createPreferenceStore, type PreferenceStore } from './preference-store';

export function createDevicePreferenceStore(): PreferenceStore {
  const storage = (globalThis as { localStorage?: Storage }).localStorage;
  return createPreferenceStore(storage ?? createMemoryBackend());
}
