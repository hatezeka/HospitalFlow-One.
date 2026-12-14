import { useEffect, useState } from 'react';

/**
 * Mesazhi i gabimit te hyrjes, i shfaqur brenda ekranit (jo si pop-up),
 * qe te duket edhe ne shfletues ku window.alert mund te bllokohet.
 */
type Degjuesi = (mesazhi: string | null) => void;
const degjuesit = new Set<Degjuesi>();
let iFundit: string | null = null;

export function vendosGabiminEHyrjes(mesazhi: string | null) {
  iFundit = mesazhi;
  degjuesit.forEach((d) => d(mesazhi));
}

export function useGabimiIHyrjes() {
  const [mesazhi, setMesazhi] = useState<string | null>(iFundit);
  useEffect(() => {
    degjuesit.add(setMesazhi);
    return () => {
      degjuesit.delete(setMesazhi);
    };
  }, []);
  return mesazhi;
}
