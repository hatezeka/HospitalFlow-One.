import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';

import { supabase } from '../../lib/supabase';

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
      (_event, nextSession) => {
        if (active) {
          setSession(nextSession);
          setLoading(false);
        }
      }
    );

    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setLoading(false);
      }
    }).catch((error) => {
      console.error('Gabim ne sesion:', error);
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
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
