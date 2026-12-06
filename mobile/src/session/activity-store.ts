/**
 * Last-activity timestamp for the 60-minute inactivity sign-out (adapted from
 * `master` src/providers/sesioni.tsx, which used localStorage
 * `hf_aktiviteti_fundit`). Kept beside the session in secure storage, never in
 * the preference store. It holds a number only, no personal data.
 */
import type { SessionStorage } from './secure-session-storage';
import type { ActivityStore } from './session-controller';

export const ACTIVITY_KEY = 'hf1.session.lastActivity';

export function createActivityStore(storage: SessionStorage): ActivityStore {
  return {
    async read() {
      const raw = await storage.getItem(ACTIVITY_KEY);
      const value = raw === null ? NaN : Number(raw);
      return Number.isFinite(value) && value > 0 ? value : null;
    },
    write: (timestamp) => storage.setItem(ACTIVITY_KEY, String(Math.floor(timestamp))),
    clear: () => storage.removeItem(ACTIVITY_KEY),
  };
}
