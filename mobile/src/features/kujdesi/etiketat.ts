import { useMemo } from 'react';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import type { Ngjyrat } from '@/tema/tema';

import type { StatusiEskalimit, StatusiKerkeses } from './api';

type Pamja = { label: string; simboli: string; fg: string; bg: string };
type Perkthe = (celesi: CelesiM5 | 'prio_ulet' | 'prio_normal' | 'prio_larte') => string;

const STATUSET_E_KERKESES: Record<
  StatusiKerkeses,
  { celesi: CelesiM5; simboli: string; ngjyra: (c: Ngjyrat) => [string, string] }
> = {
  PENDING: { celesi: 'm5_st_pending', simboli: '…', ngjyra: (c) => [c.warning, c.warningSoft] },
  ACCEPTED: { celesi: 'm5_st_accepted', simboli: '✓', ngjyra: (c) => [c.accent, c.accentSoft] },
  IN_PROGRESS: { celesi: 'm5_st_in_progress', simboli: '↻', ngjyra: (c) => [c.accent, c.accentSoft] },
  ESCALATED: { celesi: 'm5_st_escalated', simboli: '⇡', ngjyra: (c) => [c.danger, c.dangerSoft] },
  DOCTOR_RESPONDED: {
    celesi: 'm5_st_doctor_responded',
    simboli: '✉',
    ngjyra: (c) => [c.success, c.successSoft],
  },
  FOLLOW_UP: { celesi: 'm5_st_follow_up', simboli: '↺', ngjyra: (c) => [c.warning, c.warningSoft] },
  COMPLETED: { celesi: 'm5_st_completed', simboli: '✓', ngjyra: (c) => [c.success, c.successSoft] },
  CANCELLED: { celesi: 'm5_st_cancelled', simboli: '×', ngjyra: (c) => [c.textMuted, c.surfaceAlt] },
};

const STATUSET_E_ESKALIMIT: Record<
  StatusiEskalimit,
  { celesi: CelesiM5; simboli: string; ngjyra: (c: Ngjyrat) => [string, string] }
> = {
  PENDING_REVIEW: { celesi: 'm5_es_pending_review', simboli: '!', ngjyra: (c) => [c.danger, c.dangerSoft] },
  ACCEPTED: { celesi: 'm5_es_accepted', simboli: '↻', ngjyra: (c) => [c.accent, c.accentSoft] },
  RESPONDED: { celesi: 'm5_es_responded', simboli: '✉', ngjyra: (c) => [c.success, c.successSoft] },
  ACKNOWLEDGED: { celesi: 'm5_es_acknowledged', simboli: '✓', ngjyra: (c) => [c.success, c.successSoft] },
};

export const KATEGORITE = [
  { value: 'asistence', celesi: 'm5_cat_asistence', simboli: '✋' },
  { value: 'levizje', celesi: 'm5_cat_levizje', simboli: '⇄' },
  { value: 'kujdes_personal', celesi: 'm5_cat_kujdes_personal', simboli: '♡' },
  { value: 'shqetesim', celesi: 'm5_cat_shqetesim', simboli: '!' },
  { value: 'pajisje', celesi: 'm5_cat_pajisje', simboli: '⚙' },
  { value: 'sherbime', celesi: 'm5_cat_sherbime', simboli: '☰' },
  { value: 'koordinim_mjekesor', celesi: 'm5_cat_koordinim_mjekesor', simboli: '✚' },
  { value: 'tjeter', celesi: 'm5_cat_tjeter', simboli: '…' },
] as const satisfies readonly { value: string; celesi: CelesiM5; simboli: string }[];

export const KATEGORITE_E_PERGJIGJES = [
  { value: 'rishikimi_perfundoi', celesi: 'm5_rc_rishikimi_perfundoi' },
  { value: 'nevojitet_info', celesi: 'm5_rc_nevojitet_info' },
  { value: 'vazhdim_infermieror', celesi: 'm5_rc_vazhdim_infermieror' },
  { value: 'mjeku_vjen', celesi: 'm5_rc_mjeku_vjen' },
  { value: 'referim_specialist', celesi: 'm5_rc_referim_specialist' },
  { value: 'koordinim_sherbimi', celesi: 'm5_rc_koordinim_sherbimi' },
  { value: 'tjeter', celesi: 'm5_rc_tjeter' },
] as const satisfies readonly { value: string; celesi: CelesiM5 }[];

export const PRIORITETET = [
  { value: 'ulet', celesi: 'prio_ulet' },
  { value: 'normal', celesi: 'prio_normal' },
  { value: 'larte', celesi: 'prio_larte' },
] as const;

function krijoEtiketat(t: Perkthe, tAgo: (n: number, njesia: 'min' | 'h' | 'd' | 'now') => string) {
  const statusiKerkeses = (c: Ngjyrat): Record<StatusiKerkeses, Pamja> => {
    const r = {} as Record<StatusiKerkeses, Pamja>;
    for (const [k, v] of Object.entries(STATUSET_E_KERKESES)) {
      const [fg, bg] = v.ngjyra(c);
      r[k as StatusiKerkeses] = { label: t(v.celesi), simboli: v.simboli, fg, bg };
    }
    return r;
  };

  const statusiEskalimit = (c: Ngjyrat): Record<StatusiEskalimit, Pamja> => {
    const r = {} as Record<StatusiEskalimit, Pamja>;
    for (const [k, v] of Object.entries(STATUSET_E_ESKALIMIT)) {
      const [fg, bg] = v.ngjyra(c);
      r[k as StatusiEskalimit] = { label: t(v.celesi), simboli: v.simboli, fg, bg };
    }
    return r;
  };

  const kategorite = KATEGORITE.map((k) => ({ value: k.value, simboli: k.simboli, label: t(k.celesi) }));
  const kategoriteEPergjigjes = KATEGORITE_E_PERGJIGJES.map((k) => ({
    value: k.value,
    label: t(k.celesi),
  }));
  const prioritetet = PRIORITETET.map((p) => ({ value: p.value, label: t(p.celesi) }));

  return {
    statusiKerkeses,
    statusiEskalimit,
    kategorite,
    kategoriteEPergjigjes,
    prioritetet,
    emriIKategorise: (value: string) => kategorite.find((k) => k.value === value)?.label ?? value,
    emriIKategoriseSePergjigjes: (value: string) =>
      kategoriteEPergjigjes.find((k) => k.value === value)?.label ?? value,
    emriIPrioritetit: (value: string) => prioritetet.find((p) => p.value === value)?.label ?? value,
    emriIStatusit: (value: string | null) => {
      if (!value) return '';
      const v = STATUSET_E_KERKESES[value as StatusiKerkeses];
      return v ? t(v.celesi) : value;
    },
    /** Koha relative, p.sh. "10 min". */
    kohaMePare: (dataISO: string) => {
      const ms = Date.now() - new Date(dataISO).getTime();
      if (Number.isNaN(ms)) return '';
      const min = Math.floor(ms / 60000);
      if (min < 1) return tAgo(0, 'now');
      if (min < 60) return tAgo(min, 'min');
      const ore = Math.floor(min / 60);
      if (ore < 24) return tAgo(ore, 'h');
      return tAgo(Math.floor(ore / 24), 'd');
    },
  };
}

/** Etiketat e statuseve, kategorive dhe prioriteteve ne gjuhen aktive. */
export function useEtiketat() {
  const { t } = useGjuha();
  return useMemo(
    () =>
      krijoEtiketat(t, (n, njesia) =>
        njesia === 'now' ? t('ago_now') : t(`ago_${njesia}`, { n })
      ),
    [t]
  );
}

export function oraEData(dataISO: string): string {
  const d = new Date(dataISO);
  if (Number.isNaN(d.getTime())) return '';
  const dy = (n: number) => String(n).padStart(2, '0');
  return `${dy(d.getDate())}.${dy(d.getMonth() + 1)} ${dy(d.getHours())}:${dy(d.getMinutes())}`;
}
