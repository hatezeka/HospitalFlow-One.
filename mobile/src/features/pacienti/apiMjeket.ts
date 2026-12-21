import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';
import { GabimRrjeti } from './api';

// ---------------------------------------------------------------
// M34: "Kërko mjekun". Tipet ndjekin supabase/migrations/20270112000000_m34_drejtimi_dhe_mjeku.sql.
// Fushen, listen dhe kush e merr kerkesen i vendos serveri.
// ---------------------------------------------------------------

export type DisponueshmeriaPublike = 'I_LIRE' | 'I_ZENE' | 'JO_NE_SHERBIM';

export type MjekuPerPacientin = {
  id: string;
  emri: string;
  mbiemri: string;
  specialiteti: string | null;
  /** Reparti ku punon (p.sh. "Kati 2 · Kardiologji"); nuk eshte vendndodhje live. */
  vendi: string | null;
  disponueshmeria: DisponueshmeriaPublike | null;
  i_imi: boolean;
  i_fushes: boolean;
};

export type MjeketPerPacientin = { fusha: string | null; mjeket: MjekuPerPacientin[] };

export type StatusiIKerkesesPerMjekun = 'DERGUAR' | 'PRANUAR' | 'PERFUNDUAR' | 'REFUZUAR' | 'ANULUAR';

export type KerkesaPerMjekun = {
  id: string;
  statusi: StatusiIKerkesesPerMjekun;
  arsyeja: string;
  /** E mbushur kur kerkesa shkoi te te gjithe mjeket e nje fushe. */
  fusha: string | null;
  mjeku: string | null;
  specialiteti: string | null;
  vendi: string | null;
  pergjigjja: string | null;
  krijuar_me: string;
  perditesuar_me: string;
};

export type KerkesaEPacientitPerMua = {
  id: string;
  statusi: 'DERGUAR' | 'PRANUAR';
  arsyeja: string;
  per_fushen: boolean;
  kodi: string;
  dhoma: string;
  shtrati: string | null;
  krijuar_me: string;
  /** Vetem kur mjeku eshte ne ekipin e pacientit; perndryshe kartela nuk hapet. */
  hospitalizimi_id: string | null;
};

/** Te kush shkon kerkesa: nje mjek i zgjedhur ose mjeket e nje fushe. */
export type Marresi = { mjeku: string } | { fusha: string };

async function rpc<T>(emri: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(emri, args);
  if (error) {
    if (/network|fetch failed|failed to fetch|timeout/i.test(error.message ?? '')) throw new GabimRrjeti(error.message);
    throw gabimNgaServeri(error);
  }
  return data as T;
}

export const merrMjeketPerPacientin = () => rpc<MjeketPerPacientin>('pacienti_mjeket');
export const merrKerkesatPerMjekun = async () => (await rpc<KerkesaPerMjekun[] | null>('pacienti_kerkesat_per_mjekun')) ?? [];
export const kerkoMjekun = (marresi: Marresi, arsyeja: string, celesi: string) =>
  rpc<{ id: string; ekzistonte: boolean }>('pacienti_kerkon_mjekun', {
    p_mjeku: 'mjeku' in marresi ? marresi.mjeku : null,
    p_fusha: 'fusha' in marresi ? marresi.fusha : null,
    p_arsyeja: arsyeja.trim(),
    p_idempotence: celesi,
  });
export const anuloKerkesenPerMjekun = (id: string) => rpc<null>('pacienti_anulon_kerkesen_per_mjekun', { p_id: id });

export const merrKerkesatEPacienteve = async () =>
  (await rpc<KerkesaEPacientitPerMua[] | null>('mjeku_kerkesat_e_pacienteve')) ?? [];
export const veproKerkesenPerMjekun = (id: string, veprimi: 'PRANO' | 'PERFUNDO' | 'REFUZO', teksti?: string) =>
  rpc<StatusiIKerkesesPerMjekun>('mjeku_vepro_kerkesen', { p_id: id, p_veprimi: veprimi, p_teksti: teksti?.trim() || null });

// ---------------------------------------------------------------
// Ndihmes te paster (te testuar)
// ---------------------------------------------------------------

export const eshteEHapurPerMjekun = (st: StatusiIKerkesesPerMjekun) => st === 'DERGUAR' || st === 'PRANUAR';

/** Kerkimi nuk dallon shkronjat e medha dhe ë/ç nga e/c ("Krasniqi", "krasniqi"; "Kërkim", "kerkim"). */
export const normalizo = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Filtron sipas emrit, mbiemrit, profesionit ose vendit; secila fjale e shkruar duhet te gjendet. */
export function filtroMjeket(
  mjeket: readonly MjekuPerPacientin[],
  kerkimi: string,
  fusha: string | null,
  emriIFushes: (sp: string) => string
): MjekuPerPacientin[] {
  const fjalet = normalizo(kerkimi.replace(/\bdr\b\.?/gi, ' ')).split(/\s+/).filter(Boolean);
  return mjeket.filter((m) => {
    if (fusha && m.specialiteti !== fusha) return false;
    const teksti = normalizo([m.emri, m.mbiemri, m.specialiteti ? emriIFushes(m.specialiteti) : '', m.vendi ?? ''].join(' '));
    return fjalet.every((f) => teksti.includes(f));
  });
}

export type GrupetEMjekeve = { imi: MjekuPerPacientin[]; fusha: MjekuPerPacientin[]; tjere: MjekuPerPacientin[] };

/** I pari mjeku i pacientit, pastaj mjeket e fushes se tij, pastaj te tjeret. Renditja e serverit ruhet. */
export function grupoMjeket(mjeket: readonly MjekuPerPacientin[]): GrupetEMjekeve {
  return {
    imi: mjeket.filter((m) => m.i_imi),
    fusha: mjeket.filter((m) => !m.i_imi && m.i_fushes),
    tjere: mjeket.filter((m) => !m.i_imi && !m.i_fushes),
  };
}

/** Fushat qe kane te pakten nje mjek, me fushen e pacientit te paren. */
export function fushatNeListe(m: MjeketPerPacientin): string[] {
  const te = [...new Set(m.mjeket.map((x) => x.specialiteti).filter((x): x is string => !!x))].sort();
  return m.fusha && te.includes(m.fusha) ? [m.fusha, ...te.filter((x) => x !== m.fusha)] : te;
}

/** Fushes i dergohet vetem kur te pakten nje mjek i saj mund te jete ne sherbim. */
export const fushaKaMjekNeSherbim = (m: MjeketPerPacientin, fusha: string) =>
  m.mjeket.some((x) => x.specialiteti === fusha && x.disponueshmeria !== 'JO_NE_SHERBIM');
