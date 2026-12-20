import { useState } from 'react';
import { Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { useLeximi } from '../admin/perbashket';
import { useKontrolliILidhjes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { merrVizitatEMjekut, minutaPritje, oraLokale, veprimNeVizite, type VeprimiIVizites, type VizitaEMjekut } from './api';
import { ButoniMeIkone, useStiletERecepsionit, useTani } from './pjeset';

/**
 * M33: pacientet qe recepsioni i ka derguar ketij mjeku sot. Mjeku therret tjetrin nga
 * pritorja dhe e mbyll viziten; recepsioni e sheh menjehere. Nuk shfaqet kur s'ka asnje.
 */
export function KartaEPacienteveTeKlinikes({ userId }: { userId: string }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const tani = useTani();
  const kaLidhje = useKontrolliILidhjes();
  const { data, gabim, rifresko } = useLeximi(merrVizitatEMjekut, userId);
  useNdryshimeLive([{ tabela: 'vizitat_e_klinikes', filtri: `mjeku_id=eq.${userId}` }], rifresko);
  const [gabimVeprimi, setGabimVeprimi] = useState<string | null>(null);

  const bej = async (id: string, veprimi: VeprimiIVizites) => {
    if (!kaLidhje()) return;
    setGabimVeprimi(null);
    try {
      await veprimNeVizite(id, veprimi);
    } catch (e) {
      setGabimVeprimi(e instanceof Error ? e.message : String(e));
    } finally {
      rifresko();
    }
  };

  if (gabim && !data) {
    return (
      <View style={[s.blloku, s.rreshti, { marginHorizontal: 16, marginTop: 6, padding: 14 }]}>
        <Text style={[s.muted, { flex: 1 }]}>{t('m33_doc_load_failed')}</Text>
        <ButoniMeIkone titulli={t('m5_retry_btn')} onPress={rifresko} />
      </View>
    );
  }
  if (!data || data.length === 0) return null;

  const brenda = data.find((v) => v.statusi === 'NE_VIZITE');
  const presin = data.filter((v) => v.statusi === 'NE_PRITJE');
  const tjeter = presin[0];
  const priten = data.filter((v) => v.statusi === 'E_CAKTUAR');

  const personi = (v: VizitaEMjekut, nen: string) => (
    <View style={{ flex: 1 }}>
      <Text style={s.emri}>
        {v.radha_nr ? `#${v.radha_nr} ` : ''}
        {v.klienti}
        {v.mosha !== null ? `, ${v.mosha}` : ''}
      </Text>
      <Text style={s.muted}>
        {v.sherbimi} · {nen}
      </Text>
    </View>
  );

  return (
    <View style={[s.blloku, { marginHorizontal: 16, marginTop: 6, padding: 14 }]}>
      <View style={[s.rreshti, { gap: 8 }]}>
        <Ikona emri="grup" ngjyra={c.accent} madhesia={20} />
        <Text style={[s.titull, { flex: 1 }]}>{t('m33_doc_title')}</Text>
        <Text style={s.metrika}>{t('m33_n_waiting', { n: presin.length })}</Text>
      </View>
      {gabimVeprimi ? (
        <Text accessibilityRole="alert" style={{ color: c.danger, fontSize: 14 }}>
          {gabimVeprimi}
        </Text>
      ) : null}
      {brenda ? (
        <View style={{ gap: 10, backgroundColor: c.infoSoft, borderRadius: 12, padding: 12 }}>
          <View style={s.rreshti}>{personi(brenda, t('m33_st_NE_VIZITE'))}</View>
          <ButoniMeIkone lloji="sukses" ikona="kryer" titulli={t('m33_do_PERFUNDO')} onPress={() => bej(brenda.id, 'PERFUNDO')} />
        </View>
      ) : null}
      {tjeter && !brenda ? (
        <ButoniMeIkone lloji="kryesor" ikona="mjeku" titulli={t('m33_call_next', { emri: tjeter.klienti })} onPress={() => bej(tjeter.id, 'FILLO')} />
      ) : null}
      {presin.map((v) => (
        <View key={v.id} style={s.rreshti}>
          {personi(v, t('m33_waiting_min', { n: minutaPritje(v.mberriti_me, tani) }))}
          {!brenda && v.id !== tjeter?.id ? <ButoniMeIkone titulli={t('m33_call')} onPress={() => bej(v.id, 'FILLO')} /> : null}
        </View>
      ))}
      {priten.length > 0 ? (
        <Text style={s.muted}>
          {t('m33_next_bookings')}: {priten.slice(0, 4).map((v) => `${oraLokale(v.fillon_me)} ${v.klienti}`).join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}
