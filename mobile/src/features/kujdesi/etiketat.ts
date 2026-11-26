import { HF } from '@/constants/theme';

import type { StatusiEskalimit, StatusiKerkeses } from './api';

type Pamja = { label: string; simboli: string; fg: string; bg: string };

export const STATUSI_KERKESES: Record<StatusiKerkeses, Pamja> = {
  PENDING: { label: 'Në pritje', simboli: '…', fg: HF.warning, bg: HF.warningSoft },
  ACCEPTED: { label: 'Pranuar', simboli: '✓', fg: HF.accent, bg: HF.accentSoft },
  IN_PROGRESS: { label: 'Në proces', simboli: '↻', fg: HF.accent, bg: HF.accentSoft },
  ESCALATED: { label: 'Te mjeku', simboli: '⇡', fg: HF.danger, bg: HF.dangerSoft },
  DOCTOR_RESPONDED: { label: 'Mjeku u përgjigj', simboli: '✉', fg: HF.success, bg: HF.successSoft },
  FOLLOW_UP: { label: 'Vazhdim', simboli: '↺', fg: HF.warning, bg: HF.warningSoft },
  COMPLETED: { label: 'Përfunduar', simboli: '✓', fg: HF.success, bg: HF.successSoft },
  CANCELLED: { label: 'Anuluar', simboli: '×', fg: HF.textMuted, bg: HF.background },
};

export const STATUSI_ESKALIMIT: Record<StatusiEskalimit, Pamja> = {
  PENDING_REVIEW: { label: 'E re', simboli: '!', fg: HF.danger, bg: HF.dangerSoft },
  ACCEPTED: { label: 'Në rishikim', simboli: '↻', fg: HF.accent, bg: HF.accentSoft },
  RESPONDED: { label: 'Përgjigjur', simboli: '✉', fg: HF.success, bg: HF.successSoft },
  ACKNOWLEDGED: { label: 'Konfirmuar', simboli: '✓', fg: HF.success, bg: HF.successSoft },
};

export const KATEGORITE = [
  { value: 'asistence', label: 'Ndihmë e përgjithshme', simboli: '✋' },
  { value: 'levizje', label: 'Lëvizje', simboli: '⇄' },
  { value: 'kujdes_personal', label: 'Kujdes personal', simboli: '♡' },
  { value: 'shqetesim', label: 'Shqetësim', simboli: '!' },
  { value: 'pajisje', label: 'Pajisje', simboli: '⚙' },
  { value: 'sherbime', label: 'Shërbime', simboli: '☰' },
  { value: 'koordinim_mjekesor', label: 'Koordinim mjekësor', simboli: '✚' },
  { value: 'tjeter', label: 'Tjetër', simboli: '…' },
] as const;

export const KATEGORITE_E_PERGJIGJES = [
  { value: 'rishikimi_perfundoi', label: 'Rishikimi përfundoi' },
  { value: 'nevojitet_info', label: 'Nevojitet më shumë info' },
  { value: 'vazhdim_infermieror', label: 'Vazhdim nga infermieri' },
  { value: 'mjeku_vjen', label: 'Mjeku vjen' },
  { value: 'referim_specialist', label: 'Referim te specialisti' },
  { value: 'koordinim_sherbimi', label: 'Koordinim shërbimi' },
  { value: 'tjeter', label: 'Tjetër' },
] as const;

export const PRIORITETET = [
  { value: 'ulet', label: 'I ulët' },
  { value: 'normal', label: 'Normal' },
  { value: 'larte', label: 'I lartë' },
] as const;

export function emriIKategorise(value: string): string {
  return KATEGORITE.find((k) => k.value === value)?.label ?? value;
}

export function emriIKategoriseSePergjigjes(value: string): string {
  return KATEGORITE_E_PERGJIGJES.find((k) => k.value === value)?.label ?? value;
}

export function emriIPrioritetit(value: string): string {
  return PRIORITETET.find((p) => p.value === value)?.label ?? value;
}

export function emriIStatusit(value: string | null): string {
  if (!value) return '';
  return STATUSI_KERKESES[value as StatusiKerkeses]?.label ?? value;
}

/** Koha relative, p.sh. "10 min". */
export function kohaMePare(dataISO: string): string {
  const ms = Date.now() - new Date(dataISO).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'tani';
  if (min < 60) return `${min} min`;
  const ore = Math.floor(min / 60);
  if (ore < 24) return `${ore} orë`;
  return `${Math.floor(ore / 24)} ditë`;
}

export function oraEData(dataISO: string): string {
  const d = new Date(dataISO);
  if (Number.isNaN(d.getTime())) return '';
  const dy = (n: number) => String(n).padStart(2, '0');
  return `${dy(d.getDate())}.${dy(d.getMonth() + 1)} ${dy(d.getHours())}:${dy(d.getMinutes())}`;
}
