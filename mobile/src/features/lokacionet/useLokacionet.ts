import { useEffect, useState } from 'react';

import { merrLokacionet, type Lokacioni } from './api';

// Struktura e spitalit ndryshon rralle: lexohet nje here ne 5 minuta per gjithe ekranet.
let ruajtur: { koha: number; premtimi: Promise<Lokacioni[]> } | null = null;

function lexo(): Promise<Lokacioni[]> {
  if (!ruajtur || Date.now() - ruajtur.koha > 5 * 60000) {
    const premtimi = merrLokacionet().catch(() => {
      ruajtur = null;
      return [] as Lokacioni[];
    });
    ruajtur = { koha: Date.now(), premtimi };
  }
  return ruajtur.premtimi;
}

/** Vendet aktive per etiketat (reparti, rruga). Pa rrjet ose pa leje: liste bosh, pa gabim. */
export function useLokacionet(): Lokacioni[] {
  const [lista, setLista] = useState<Lokacioni[]>([]);
  useEffect(() => {
    let aktiv = true;
    void lexo().then((l) => {
      if (aktiv) setLista(l);
    });
    return () => {
      aktiv = false;
    };
  }, []);
  return lista;
}
