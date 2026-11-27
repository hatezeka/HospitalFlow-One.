import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { TEKSTET, type CelesiTekstit, type Gjuha } from './teksti';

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
  t: (celesi: CelesiTekstit, vlerat?: Record<string, string | number>) => string;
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
    (celesi: CelesiTekstit, vlerat?: Record<string, string | number>) => {
      let teksti: string = TEKSTET[gjuha][celesi] ?? TEKSTET.sq[celesi];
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
