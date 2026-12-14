import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { TEKSTET, type CelesiTekstit, type Gjuha } from './teksti';
import { TEKSTET_M5, type CelesiM5 } from './tekstiM5';

const CELESI_RUAJTJES = 'hf_gjuha';

function lexoGjuhen(): Gjuha {
  try {
    const vlera = localStorage.getItem(CELESI_RUAJTJES);
    return vlera && vlera in TEKSTET ? (vlera as Gjuha) : 'sq';
  } catch {
    return 'sq';
  }
}

type GjuhaContextType = {
  gjuha: Gjuha;
  ndrysho: (g: Gjuha) => void;
  /** Teksti per celesin, me zevendesim te {n}, {emri} etj. */
  t: (celesi: CelesiTekstit | CelesiM5, vlerat?: Record<string, string | number>) => string;
};

const GjuhaContext = createContext<GjuhaContextType | null>(null);

export function GjuhaProvider({ children }: { children: ReactNode }) {
  const [gjuha, setGjuha] = useState<Gjuha>(lexoGjuhen);

  const ndrysho = useCallback((g: Gjuha) => {
    setGjuha(g);
    try {
      localStorage.setItem(CELESI_RUAJTJES, g);
    } catch {
      // Zgjedhja vlen vetem per kete sesion.
    }
  }, []);

  const t = useCallback(
    (celesi: CelesiTekstit | CelesiM5, vlerat?: Record<string, string | number>) => {
      let teksti: string;
      if (celesi.startsWith('m5_') || celesi.startsWith('m6_')) {
        // Moduli M5 ka shqip dhe anglisht; gjuhet e tjera perdorin anglishten.
        const k = celesi as CelesiM5;
        teksti = gjuha === 'sq' ? TEKSTET_M5.sq[k] : TEKSTET_M5.en[k];
      } else {
        const k = celesi as CelesiTekstit;
        teksti = TEKSTET[gjuha][k] ?? TEKSTET.sq[k];
      }
      if (vlerat) {
        for (const [k, v] of Object.entries(vlerat)) {
          teksti = teksti.replace(`{${k}}`, String(v));
        }
      }
      return teksti;
    },
    [gjuha]
  );

  const vlera = useMemo(() => ({ gjuha, ndrysho, t }), [gjuha, ndrysho, t]);

  return <GjuhaContext.Provider value={vlera}>{children}</GjuhaContext.Provider>;
}

export function useGjuha() {
  const ctx = useContext(GjuhaContext);
  if (!ctx) throw new Error('useGjuha duhet te perdoret brenda GjuhaProvider');
  return ctx;
}
