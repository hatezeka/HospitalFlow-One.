import type { Lokacioni } from './api';

/** "Interna · " para dhomes, kur reparti njihet. */
export const prefiksiIRepartit = (reparti: Lokacioni | null) => (reparti ? `${reparti.emri} · ` : '');
