import type { Matja } from './api';

/** Rreshti i shkurter i nje matjeje: vetem vlerat e regjistruara, pa interpretim. */
export const pershkrimiIMatjes = (m: Matja) =>
  [
    m.ta_sistolike !== null ? `TA ${m.ta_sistolike}/${m.ta_diastolike}` : null,
    m.pulsi !== null ? `P ${m.pulsi}` : null,
    m.temperatura !== null ? `T ${m.temperatura}°C` : null,
    m.spo2 !== null ? `SpO₂ ${m.spo2}%` : null,
    m.frymemarrja !== null ? `FR ${m.frymemarrja}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * M26: serveri lejon korrigjimin vetem brenda 24 oresh nga regjistrimi dhe vetem nje here.
 * Aplikacioni nuk e dergon kurre `p_matur_me`, prandaj `matur_me` eshte koha e regjistrimit.
 * Kjo vetem fsheh lidhjen; vendimi mbetet ne server.
 */
export const DRITARJA_E_KORRIGJIMIT_MS = 24 * 60 * 60 * 1000;
export const mundTeKorrigjohet = (m: Pick<Matja, 'matur_me' | 'korrigjon_id'>, tani = Date.now()) =>
  !m.korrigjon_id && tani - Date.parse(m.matur_me) < DRITARJA_E_KORRIGJIMIT_MS;
