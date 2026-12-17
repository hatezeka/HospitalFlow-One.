import { Platform } from 'react-native';

/**
 * Ne web, ekranet (p.sh. "hyrja") ngarkohen si skedare te vecante. Pas nje publikimi te ri,
 * skedaret e versionit te vjeter nuk ekzistojne me (404). Nje faqe e hapur me pare deshton
 * kur kerkon ekranin tjeter, p.sh. pas "Dil". Zgjidhja: ringarkimi i faqes merr versionin e ri.
 */
export function eshteGabimNgarkimi(gabimi: unknown): boolean {
  if (!(gabimi instanceof Error)) return false;
  return (
    gabimi.name === 'AsyncRequireError' ||
    /Loading module .* failed|Failed to fetch|ChunkLoadError|dynamically imported module/i.test(gabimi.message)
  );
}

const CELESI = 'hf1.ringarkimi';
/** Brenda ketij afati nuk ringarkohet perseri vete, qe faqja te mos hyje ne rreth. */
export const AFATI_I_RINGARKIMIT_MS = 15000;

type Ruajtja = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Ringarkon faqen vetem ne web dhe vetem nje here brenda afatit.
 * Kthen true nese ringarkimi nisi; false nese duhet shfaqur ekrani i gabimit.
 */
export function ringarkoNjeHere(
  ringarko: () => void = () => window.location.reload(),
  ruajtja: Ruajtja | null = typeof window !== 'undefined' ? window.sessionStorage : null,
  tani: number = Date.now(),
): boolean {
  if (Platform.OS !== 'web' || !ruajtja) return false;
  try {
    const hera = Number(ruajtja.getItem(CELESI) ?? 0);
    if (hera && tani - hera < AFATI_I_RINGARKIMIT_MS) return false;
    ruajtja.setItem(CELESI, String(tani));
  } catch {
    return false;
  }
  ringarko();
  return true;
}
