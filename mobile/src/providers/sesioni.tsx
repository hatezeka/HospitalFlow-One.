import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';

import { supabase } from '../../lib/supabase';
import { hiqPushin } from '../features/njoftimet/push';

// Sa kohe mund te qendroje perdoruesi larg aplikacionit
// para se t'i kerkohet identifikimi perseri.
const KOHA_MAKSIMALE_MS = 60 * 60 * 1000; // 60 minuta
const CELESI_AKTIVITETIT = 'hf_aktiviteti_fundit';

function ruajAktivitetin() {
  try {
    localStorage.setItem(CELESI_AKTIVITETIT, String(Date.now()));
  } catch {
    // Ruajtja deshtoi: sesioni thjesht nuk do te skadoje kete here.
  }
}

function kaSkaduar() {
  try {
    const vlera = localStorage.getItem(CELESI_AKTIVITETIT);
    if (!vlera) return false;
    return Date.now() - Number(vlera) > KOHA_MAKSIMALE_MS;
  } catch {
    return false;
  }
}

function pastroAktivitetin() {
  try {
    localStorage.removeItem(CELESI_AKTIVITETIT);
  } catch {
    // Asgje per te bere.
  }
}

type SesioniContextType = {
  session: Session | null;
  loading: boolean;
};

const SesioniContext = createContext<SesioniContextType>({
  session: null,
  loading: true,
});

export function SesioniProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        // Sesioni fillestar kontrollohet me poshte (bashke me kohen e mungeses),
        // qe kryefaqja te mos shfaqet per nje cast para daljes automatike.
        if (!active || event === 'INITIAL_SESSION') return;

        if (event === 'SIGNED_IN') ruajAktivitetin();
        if (event === 'SIGNED_OUT') pastroAktivitetin();

        setSession(nextSession);
        setLoading(false);
      }
    );

    const kontrolloSesionin = async () => {
      const { data } = await supabase.auth.getSession();

      // Nese perdoruesi ka qene larg me shume se 60 minuta, mbyll sesionin.
      if (data.session && kaSkaduar()) {
        await hiqPushin();
        await supabase.auth.signOut();
        if (active) {
          setSession(null);
          setLoading(false);
        }
        return;
      }

      if (data.session) ruajAktivitetin();

      if (active) {
        setSession(data.session);
        setLoading(false);
      }
    };

    kontrolloSesionin().catch((error) => {
      console.error('Gabim ne sesion:', error);
      if (active) setLoading(false);
    });

    // Kur aplikacioni del ne sfond ruhet koha; kur kthehet kontrollohet.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void kontrolloSesionin();
      } else {
        ruajAktivitetin();
      }
    });

    // Gjate perdorimit, koha e aktivitetit perditesohet cdo 30 sekonda,
    // qe edhe nese aplikacioni mbyllet plotesisht te dihet perdorimi i fundit.
    const intervali = setInterval(() => {
      if (AppState.currentState === 'active') ruajAktivitetin();
    }, 30 * 1000);

    // Ne web: rifreskimi i faqes nuk llogaritet si mungese.
    const neLargim = () => ruajAktivitetin();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', neLargim);
    }

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      appState.remove();
      clearInterval(intervali);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', neLargim);
      }
    };
  }, []);

  return (
    <SesioniContext.Provider value={{ session, loading }}>
      {children}
    </SesioniContext.Provider>
  );
}

export function useSesioni() {
  return useContext(SesioniContext);
}
