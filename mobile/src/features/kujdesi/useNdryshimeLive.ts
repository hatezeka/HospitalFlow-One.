import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { konfigurimiSupabase, supabase } from '../../../lib/supabase';

/** Tabelat qe migrimi M9 i shton ne publikimin `supabase_realtime`. */
export type TabelaLive =
  | 'service_requests'
  | 'task_escalations'
  | 'appointments'
  | 'detyrat_e_kujdesit'
  | 'mesazhet_e_kujdesit'
  | 'shenjat_vitale'
  | 'shenimet_infermierore'
  | 'ftesat_e_lokacionit'
  // M17 (A6): radha e pastrimit dhe dhomat (pranimi/shkarkimi).
  | 'kerkesat_pastrimit'
  | 'hospitalizimet'
  // M30: publikimi i versionit te hartes dhe mbylljet e perkohshme (pa gjeometri).
  | 'harta_versionet'
  | 'harta_mbylljet'
  // M33: pritorja e recepsionit (rreshti nuk ka emer; emrat vijne nga RPC).
  | 'vizitat_e_klinikes'
  // M34: pacientet qe kerkojne mjekun (RLS: vetem mjeku i zgjedhur ose mjeket e fushes).
  | 'kerkesat_per_mjekun'
  // M35: radha e barnatores (RLS: vetem barnatoret me licence; pa emra pacientesh).
  | 'furnizimet_e_terapise';

/** Nje tabele dhe, sipas deshires, nje filter Realtime (p.sh. `id=eq.<uuid>`). */
export type BurimiLive = { tabela: TabelaLive; filtri?: string };

/** Pritja para rifreskimit: disa ndryshime njeri pas tjetrit sjellin nje lexim te vetem. */
export const PRITJA_MS = 400;

/** Bashkon shume thirrje brenda `ms` milisekondave ne nje thirrje te vetme. */
export function krijoGrumbullues(fn: () => void, ms: number) {
  let kohematesi: ReturnType<typeof setTimeout> | null = null;
  return {
    thirr() {
      if (kohematesi) clearTimeout(kohematesi);
      kohematesi = setTimeout(() => {
        kohematesi = null;
        fn();
      }, ms);
    },
    anulo() {
      if (kohematesi) clearTimeout(kohematesi);
      kohematesi = null;
    },
  };
}

let numeruesi = 0;

/**
 * Rifreskim live (M9): kur ndryshon nje rresht ne tabelat e dhena, therret
 * `onNdryshim` (zakonisht leximin e ekranit). Realtime dergon vetem rreshtat
 * qe RLS e lejon perdoruesin t'i lexoje; te dhenat lexohen perseri nga
 * serveri, jo nga ngjarja.
 *
 * Rifreskon edhe kur aplikacioni kthehet ne plan te pare dhe pas rilidhjes,
 * sepse ndryshimet gjate shkeputjes nuk vijne si ngjarje.
 * Pa konfigurim Supabase, ose pa migrimin M9 ne server, nuk ben asgje:
 * rifreskimi me dore mbetet.
 */
export function useNdryshimeLive(
  burimet: readonly BurimiLive[],
  onNdryshim: () => void,
  aktiv = true
) {
  const thirrja = useRef(onNdryshim);
  useEffect(() => {
    thirrja.current = onNdryshim;
  }, [onNdryshim]);

  // Celes i qendrueshem, qe nje varg i ri ne cdo render te mos e rihape kanalin.
  const celesi = burimet.map((b) => `${b.tabela}|${b.filtri ?? ''}`).join(';');

  useEffect(() => {
    if (!aktiv || !konfigurimiSupabase.ok || celesi === '') return;

    const grumbulluesi = krijoGrumbullues(() => thirrja.current(), PRITJA_MS);
    numeruesi += 1;
    const kanali = supabase.channel(`hf-live-${numeruesi}`);

    for (const pjesa of celesi.split(';')) {
      const [tabela, filtri] = pjesa.split('|');
      kanali.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tabela, ...(filtri ? { filter: filtri } : {}) },
        () => grumbulluesi.thirr()
      );
    }

    let uLidhMeParë = false;
    kanali.subscribe((statusi) => {
      if (statusi !== 'SUBSCRIBED') return;
      // Pas rilidhjes mund te kene humbur ndryshime: lexojme nje here.
      if (uLidhMeParë) grumbulluesi.thirr();
      uLidhMeParë = true;
    });

    const degjuesi = AppState.addEventListener('change', (gjendja) => {
      if (gjendja === 'active') grumbulluesi.thirr();
    });

    return () => {
      grumbulluesi.anulo();
      degjuesi.remove();
      void supabase.removeChannel(kanali);
    };
  }, [celesi, aktiv]);
}
