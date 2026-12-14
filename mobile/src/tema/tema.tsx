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
  /** Ngjyra e fjales "One" ne koke (ndryshon sipas rolit). */
  brandOne: string;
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
  brandOne: '#9FE1CB',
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
  brandOne: '#9FE1CB',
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

// ---------------------------------------------------------------
// Ngjyra e rolit: vetem koka (gradienti) dhe butonat kryesore.
// Ngjyrat e statusit (urgjent, pranuar, perfunduar) nuk ndryshojne.
// ---------------------------------------------------------------

export type RoliINgjyres = 'infermiere' | 'mjek' | 'pastrim';

const NGJYRAT_E_ROLIT: Record<RoliINgjyres, { light: Partial<Ngjyrat>; dark: Partial<Ngjyrat> }> = {
  // Infermierja mban blune e aplikacionit.
  infermiere: { light: { brandOne: '#8CC8F2' }, dark: { brandOne: '#8CC8F2' } },
  // Mjeku: teal i bute, i mbyllur lart dhe me i celet poshte.
  mjek: {
    light: {
      primary: '#134846',
      accent: '#1F7A72',
      accentSoft: '#E1F2EF',
      loginBg: '#134846',
      loginGradient: 'linear-gradient(180deg, #08292A 0%, #134846 45%, #3A7C76 100%)',
      brandOne: '#9FE1CB',
    },
    dark: {
      primary: '#2F8F86',
      accent: '#4FB5AA',
      accentSoft: '#123532',
      loginBg: '#0A2826',
      loginGradient: 'linear-gradient(180deg, #03100F 0%, #0A2826 45%, #1F5652 100%)',
      brandOne: '#9FE1CB',
    },
  },
  // Pastrimi: qelibar i ngrohte.
  pastrim: {
    light: {
      primary: '#5A3A14',
      accent: '#9A6B32',
      accentSoft: '#F7EBDC',
      loginBg: '#5A3A14',
      loginGradient: 'linear-gradient(180deg, #2A1A08 0%, #5A3A14 45%, #9A6B32 100%)',
      brandOne: '#F5C98A',
    },
    dark: {
      primary: '#C08A3E',
      accent: '#D9A35C',
      accentSoft: '#33260F',
      loginBg: '#2A1A08',
      loginGradient: 'linear-gradient(180deg, #120B03 0%, #2A1A08 45%, #5E4220 100%)',
      brandOne: '#F5C98A',
    },
  },
};

/** Ndryshimet e ngjyrave per nje rol (p.sh. ne ekranin e hyrjes pasi zgjidhet roli). */
export function ngjyratERolit(roli: RoliINgjyres, eErret: boolean): Partial<Ngjyrat> {
  return NGJYRAT_E_ROLIT[roli][eErret ? 'dark' : 'light'];
}

/** Mbeshtjell ekranet e nje roli qe koka dhe butonat te marrin ngjyren e tij. */
export function TemaERolit({ roli, children }: { roli: RoliINgjyres; children: ReactNode }) {
  const ctx = useTema();
  const vlera = useMemo(() => {
    const ndryshimet = NGJYRAT_E_ROLIT[roli][ctx.eErret ? 'dark' : 'light'];
    return { ...ctx, c: { ...ctx.c, ...ndryshimet } };
  }, [ctx, roli]);
  return <TemaContext.Provider value={vlera}>{children}</TemaContext.Provider>;
}
