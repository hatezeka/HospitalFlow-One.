import type { Gjuha } from '../teksti';
import type { CelesiM5 } from '../tekstiM5';

import de from './de';
import el from './el';
import es from './es';
import fr from './fr';
import hr from './hr';
import it from './it';
import mk from './mk';
import pt from './pt';
import ru from './ru';
import sr from './sr';
import tr from './tr';
import zh from './zh';

/**
 * Perkthimet e moduleve klinike (M5–M16) pertej shqipes dhe anglishtes.
 * Perkthim automatik nga anglishtja (16.12.2026); kerkon rishikim nga folës amtare para perdorimit real.
 * Celesi qe mungon ne nje gjuhe shfaqet ne anglisht.
 */
export type PerkthimiM5 = Partial<Record<CelesiM5, string>>;

export const PERKTHIMET_M5: Partial<Record<Gjuha, PerkthimiM5>> = { de, fr, it, es, pt, tr, sr, hr, mk, el, ru, zh };
