import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';

/**
 * Tema e aplikacionit: light ("Clinical Clean") dhe dark ("Command Center").
 * Te dyja paletat kane te njejtat celesa, keshtu ekranet nderrojne pa ndryshim kodi.
 */
export type Ngjyrat = {
  primary: string;
  primaryText: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
  background: string;
  surface: string;
  surfaceAlt: string;
  sidebar: string;
  border: string;
  borderSoft: string;
  text: string;
  textMuted: string;
  textFaint: string;
  placeholder: string;
  danger: string;
  dangerSoft: string;
  dangerBorder: string;
  warning: string;
  warningSoft: string;
  success: string;
  successSoft: string;
  onSuccess: string;
  info: string;
  infoSoft: string;
  shadow: string;
  loginBg: string;
  /** Sfondi i hyrjes: blu e mbyllur lart, me e celur poshte. */
  loginGradient: string;
};

export const NGJYRAT_LIGHT: Ngjyrat = {
  primary: '#113855',
  primaryText: '#FFFFFF',
  accent: '#3276A9',
  accentSoft: '#E8EFF6',
  onAccent: '#FFFFFF',
  background: '#F5F7FA',
  surface: '#FFFFFF',
  surfaceAlt: '#F8FAFC',
  sidebar: '#F8FAFC',
  border: '#E3E8EE',
  borderSoft: '#EEF2F6',
  text: '#0F2F47',
  textMuted: '#5E7487',
  textFaint: '#8A9AA8',
  placeholder: '#94A6B5',
  danger: '#B42318',
  dangerSoft: '#FEF3F2',
  dangerBorder: '#FECDCA',
  warning: '#B54708',
  warningSoft: '#FFFAEB',
  success: '#067647',
  successSoft: '#ECFDF3',
  onSuccess: '#FFFFFF',
  info: '#175CD3',
  infoSoft: '#EFF8FF',
  shadow: '#0F2F47',
  loginBg: '#113855',
  loginGradient: 'linear-gradient(180deg, #071F36 0%, #113855 45%, #2D6E9E 100%)',
};

export const NGJYRAT_DARK: Ngjyrat = {
  primary: '#3B82F6',
  primaryText: '#FFFFFF',
  accent: '#60A5FA',
  accentSoft: '#1B3350',
  onAccent: '#FFFFFF',
  background: '#0B1622',
  surface: '#13243A',
  surfaceAlt: '#0F1D2E',
  sidebar: '#0E1B2A',
  border: '#2A3F57',
  borderSoft: '#1E3047',
  text: '#E6EDF5',
  textMuted: '#B8C6D6',
  textFaint: '#9AABBF',
  placeholder: '#8295AB',
  danger: '#F87171',
  dangerSoft: '#40201F',
  dangerBorder: '#5B2323',
  warning: '#FBBF24',
  warningSoft: '#33270B',
  success: '#4ADE80',
  successSoft: '#0F2E22',
  onSuccess: '#06281A',
  info: '#60A5FA',
  infoSoft: '#1B3350',
  shadow: '#000000',
  loginBg: '#0B1622',
  loginGradient: 'linear-gradient(180deg, #040B15 0%, #0B1F36 45%, #1F4A75 100%)',
};

export type ModiTemes = 'light' | 'dark';
/** Zgjedhja e perdoruesit: e celet, e erret ose sipas pajisjes. */
export type ZgjedhjaETemes = ModiTemes | 'system';

const CELESI = 'hf_tema';

function lexoZgjedhjen(): ZgjedhjaETemes {
  try {
    const v = localStorage.getItem(CELESI);
    return v === 'dark' || v === 'light' ? v : 'system';
  } catch {
    return 'system';
  }
}

function ruajZgjedhjen(z: ZgjedhjaETemes) {
  try {
    if (z === 'system') localStorage.removeItem(CELESI);
    else localStorage.setItem(CELESI, z);
  } catch {
    // Zgjedhja vlen vetem per kete sesion.
  }
}

type TemaContextType = {
  /** Tema qe shfaqet tani. */
  modi: ModiTemes;
  /** Cfare ka zgjedhur perdoruesi (perfshire "sipas pajisjes"). */
  zgjedhja: ZgjedhjaETemes;
  eErret: boolean;
  c: Ngjyrat;
  /** Nderron mes te celetes dhe te erretes (zgjedhje e qarte). */
  ndrysho: () => void;
  vendos: (z: ZgjedhjaETemes) => void;
};

const TemaContext = createContext<TemaContextType | null>(null);

export function TemaProvider({ children }: { children: ReactNode }) {
  const [zgjedhja, setZgjedhja] = useState<ZgjedhjaETemes>(lexoZgjedhjen);
  // Ide nga P16.01: kur s'ka zgjedhje, ndiqet tema e pajisjes.
  const pajisja = useColorScheme();
  const modi: ModiTemes = zgjedhja === 'system' ? (pajisja === 'dark' ? 'dark' : 'light') : zgjedhja;

  const vendos = useCallback((z: ZgjedhjaETemes) => {
    ruajZgjedhjen(z);
    setZgjedhja(z);
  }, []);

  const ndrysho = useCallback(() => {
    vendos(modi === 'dark' ? 'light' : 'dark');
  }, [modi, vendos]);

  const vlera = useMemo(
    () => ({
      modi,
      zgjedhja,
      eErret: modi === 'dark',
      c: modi === 'dark' ? NGJYRAT_DARK : NGJYRAT_LIGHT,
      ndrysho,
      vendos,
    }),
    [modi, zgjedhja, ndrysho, vendos]
  );

  return <TemaContext.Provider value={vlera}>{children}</TemaContext.Provider>;
}

export function useTema() {
  const ctx = useContext(TemaContext);
  if (!ctx) throw new Error('useTema duhet te perdoret brenda TemaProvider');
  return ctx;
}
