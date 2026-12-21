import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { supabase } from '../../../lib/supabase';
import { gabimNgaServeri } from '../../errors/gabimiIServerit';
import { useStiletEKarteles } from '../kartela/stilet';
import { GabimIKartes } from '../kujdesi/ui';
import type { FiltriIRadhes } from './api';

/** M29: numrat e turnit per kryeinfermieren, nga serveri. Pa emra, pa te dhena klinike, pa vleresim stafi. */
export type PasqyraETurnit = {
  kerkesa_pa_infermiere: number;
  urgjente_te_hapura: number;
  te_eskaluara: number;
  pret_konfirmim: number;
  detyra_me_afat_te_kaluar: number;
  detyra_te_pakryera_sot: number;
  dorezime_te_hapura: number;
  pengesa_te_hapura: number;
  konsultime_te_hapura: number;
};

export async function merrPasqyrenETurnit(): Promise<PasqyraETurnit | null> {
  const { data, error } = await supabase.rpc('pasqyra_e_turnit');
  if (error) throw gabimNgaServeri(error);
  return ((data ?? []) as PasqyraETurnit[])[0] ?? null;
}

type Rreshti = { celesi: keyof PasqyraETurnit; label: CelesiM5; rrezik?: boolean; onPress?: () => void };

/** Vetem rreshtat me numer > 0, qe karta te tregoje ku duhet vemendja. */
export const rreshtatMeNumer = (p: PasqyraETurnit, rreshtat: readonly Rreshti[]) => rreshtat.filter((r) => p[r.celesi] > 0);

export function KartaETurnit({
  onRadha,
  onDhomat,
  onDorezimi,
}: {
  onRadha: (filtri: FiltriIRadhes) => void;
  onDhomat: () => void;
  onDorezimi: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [p, setP] = useState<PasqyraETurnit | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      setP(await merrPasqyrenETurnit());
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  if (gabim) {
    return (
      <View style={{ marginHorizontal: 16, marginTop: 10 }}>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (!p) return null;

  const rreshtat = rreshtatMeNumer(p, [
    { celesi: 'urgjente_te_hapura', label: 'm29_shift_urgent', rrezik: true, onPress: () => onRadha('URGJENTE') },
    { celesi: 'kerkesa_pa_infermiere', label: 'm29_shift_unassigned', onPress: () => onRadha('AKTIVE') },
    { celesi: 'te_eskaluara', label: 'm29_shift_escalated', onPress: () => onRadha('TE_MJEKU') },
    { celesi: 'pret_konfirmim', label: 'm29_shift_confirm', onPress: () => onRadha('PRET_KONFIRMIM') },
    { celesi: 'detyra_me_afat_te_kaluar', label: 'm29_shift_overdue', rrezik: true, onPress: () => onRadha('PRIORITET_I_LARTE') },
    { celesi: 'detyra_te_pakryera_sot', label: 'm29_shift_not_done' },
    { celesi: 'dorezime_te_hapura', label: 'm29_shift_handover', onPress: onDorezimi },
    { celesi: 'pengesa_te_hapura', label: 'm29_shift_issues', onPress: onDhomat },
    { celesi: 'konsultime_te_hapura', label: 'm29_shift_consults' },
  ]);

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 10 }]}>
      <View style={s.row}>
        <Ikona emri="grafik" ngjyra={c.accent} madhesia={18} />
        <Text style={[s.title, s.flex]}>{t('m29_shift_title')}</Text>
      </View>
      {rreshtat.length === 0 ? <Text style={s.muted}>{t('m29_shift_calm')}</Text> : null}
      {rreshtat.map((r) => (
        <Pressable
          key={r.celesi}
          onPress={r.onPress}
          disabled={!r.onPress}
          accessibilityRole={r.onPress ? 'button' : 'text'}
          accessibilityLabel={`${t(r.label)}: ${p[r.celesi]}`}
          style={({ pressed }) => [s.row, { minHeight: 44 }, pressed && { opacity: 0.7 }]}
        >
          <Text style={[s.statNum, { minWidth: 36, color: r.rrezik ? c.danger : c.text }]}>{p[r.celesi]}</Text>
          <Text style={[s.body, s.flex]}>{t(r.label)}</Text>
          {r.onPress ? <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={16} /> : null}
        </Pressable>
      ))}
      <Text style={s.faint}>{t('m29_shift_note')}</Text>
    </View>
  );
}
