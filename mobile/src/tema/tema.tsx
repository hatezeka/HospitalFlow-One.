import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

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
};

export const NGJYRAT_DARK: Ngjyrat = {
  primary: '#3B82F6',
  primaryText: '#FFFFFF',
  accent: '#60A5FA',
  accentSoft: '#16283B',
  onAccent: '#FFFFFF',
  background: '#0B1622',
  surface: '#111F30',
  surfaceAlt: '#0E1B2A',
  sidebar: '#0E1B2A',
  border: '#1C2B3C',
  borderSoft: '#172536',
  text: '#E6EDF5',
  textMuted: '#9FB0C2',
  textFaint: '#7D8FA3',
  placeholder: '#5D6F84',
  danger: '#F87171',
  dangerSoft: '#3A1B1B',
  dangerBorder: '#5B2323',
  warning: '#FBBF24',
  warningSoft: '#33270B',
  success: '#4ADE80',
  successSoft: '#0F2E22',
  onSuccess: '#06281A',
  info: '#60A5FA',
  infoSoft: '#16283B',
  shadow: '#000000',
  loginBg: '#0B1622',
};

export type ModiTemes = 'light' | 'dark';

const CELESI = 'hf_tema';

function lexoModin(): ModiTemes {
  try {
    return localStorage.getItem(CELESI) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

type TemaContextType = {
  modi: ModiTemes;
  eErret: boolean;
  c: Ngjyrat;
  ndrysho: () => void;
};

const TemaContext = createContext<TemaContextType | null>(null);

export function TemaProvider({ children }: { children: ReactNode }) {
  const [modi, setModi] = useState<ModiTemes>(lexoModin);

  const ndrysho = useCallback(() => {
    setModi((m) => {
      const iRi: ModiTemes = m === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(CELESI, iRi);
      } catch {
        // Zgjedhja vlen vetem per kete sesion.
      }
      return iRi;
    });
  }, []);

  const vlera = useMemo(
    () => ({
      modi,
      eErret: modi === 'dark',
      c: modi === 'dark' ? NGJYRAT_DARK : NGJYRAT_LIGHT,
      ndrysho,
    }),
    [modi, ndrysho]
  );

  return <TemaContext.Provider value={vlera}>{children}</TemaContext.Provider>;
}

export function useTema() {
  const ctx = useContext(TemaContext);
  if (!ctx) throw new Error('useTema duhet te perdoret brenda TemaProvider');
  return ctx;
}
