/**
 * SMART-02: te dhenat per diagramet e Pasqyres se mjekut. Funksione te pastra:
 * llogaritin vetem nga eskalimet reale te mjekut, pa vlera te shpikura dhe pa
 * "vleresim performance".
 */

export type EskalimiPerGrafik = {
  statusi: string;
  krijuar_me: string;
  pranuar_me: string | null;
};

export type Kolona = { celesi: string; label: string; vlera: number; data: Date };

/** Sa eskalime erdhen ne secilen nga `dite` ditet e fundit (dita e sotme e fundit). */
export function eskalimetSipasDites(eskalimet: readonly EskalimiPerGrafik[], tani: Date, dite = 7): Kolona[] {
  const sot = new Date(tani);
  sot.setHours(0, 0, 0, 0);
  const kolonat: Kolona[] = [];
  for (let i = dite - 1; i >= 0; i--) {
    const d = new Date(sot);
    d.setDate(sot.getDate() - i);
    kolonat.push({
      celesi: d.toISOString(),
      label: `${d.getDate()}.${d.getMonth() + 1}`,
      vlera: 0,
      data: d,
    });
  }
  for (const e of eskalimet) {
    const k = new Date(e.krijuar_me);
    k.setHours(0, 0, 0, 0);
    const kolona = kolonat.find((x) => x.data.getTime() === k.getTime());
    if (kolona) kolona.vlera += 1;
  }
  return kolonat;
}

/** Rendi i rrjedhes (jo sipas madhesise): ku ndodhet secili eskalim tani. */
export const RENDI_I_STATUSEVE = ['PENDING_REVIEW', 'ACCEPTED', 'RESPONDED', 'ACKNOWLEDGED', 'REFUZUAR'] as const;

export function sipasStatusit(eskalimet: readonly EskalimiPerGrafik[]): { statusi: string; vlera: number }[] {
  return RENDI_I_STATUSEVE.map((statusi) => ({
    statusi,
    vlera: eskalimet.filter((e) => e.statusi === statusi).length,
  }));
}

export const GRUPET_E_KOHES = ['nen_15m', 'deri_1h', 'deri_4h', 'mbi_4h'] as const;
export type GrupiIKohes = (typeof GRUPET_E_KOHES)[number];

/** Koha nga dergimi deri ne pranim, ne grupe. Eskalimet ende pa pranuar nuk numerohen. */
export function kohaDeriNePranim(eskalimet: readonly EskalimiPerGrafik[]): { grupi: GrupiIKohes; vlera: number }[] {
  const numrat: Record<GrupiIKohes, number> = { nen_15m: 0, deri_1h: 0, deri_4h: 0, mbi_4h: 0 };
  for (const e of eskalimet) {
    if (!e.pranuar_me) continue;
    const min = (Date.parse(e.pranuar_me) - Date.parse(e.krijuar_me)) / 60000;
    if (!Number.isFinite(min) || min < 0) continue;
    if (min < 15) numrat.nen_15m += 1;
    else if (min < 60) numrat.deri_1h += 1;
    else if (min < 240) numrat.deri_4h += 1;
    else numrat.mbi_4h += 1;
  }
  return GRUPET_E_KOHES.map((grupi) => ({ grupi, vlera: numrat[grupi] }));
}

/** Maksimumi per shkallen e boshtit; te pakten 1, qe shiritat bosh te mos ndajne me zero. */
export const maksimumi = (vlerat: readonly number[]) => Math.max(1, ...vlerat);
