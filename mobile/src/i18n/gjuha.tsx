import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { TEKSTET, type CelesiTekstit, type Gjuha } from './teksti';
import { PERKTHIMET_M5 } from './m5';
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
      let teksti = gjejTekstin(gjuha, celesi);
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

/** Celesat e moduleve klinike (m5_ … m16_ e me tej) jane ne `tekstiM5`. */
const ESHTE_KLINIK = /^m\d+_/;

/**
 * Teksti per gjuhen: modulet klinike kerkohen ne perkthimet e tyre, pastaj ne anglisht dhe shqip;
 * pjesa tjeter ne `teksti.ts`. Kurre undefined: ne rastin me te keq kthehet vete celesi.
 */
export function gjejTekstin(gjuha: Gjuha, celesi: CelesiTekstit | CelesiM5): string {
  if (ESHTE_KLINIK.test(celesi)) {
    const k = celesi as CelesiM5;
    const ne = gjuha === 'sq' ? TEKSTET_M5.sq[k] : gjuha === 'en' ? TEKSTET_M5.en[k] : PERKTHIMET_M5[gjuha]?.[k];
    return ne ?? TEKSTET_M5.en[k] ?? TEKSTET_M5.sq[k] ?? celesi;
  }
  const k = celesi as CelesiTekstit;
  return TEKSTET[gjuha][k] ?? TEKSTET.sq[k] ?? celesi;
}
