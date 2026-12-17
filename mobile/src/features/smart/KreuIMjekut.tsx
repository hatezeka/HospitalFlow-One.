import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { STATUSET_E_DISPONUESHMERISE, vendosDisponueshmerine, type Disponueshmeria } from '../kartela/api';
import { useStiletEKarteles } from '../kartela/stilet';
import { oraEData } from '../kujdesi/etiketat';
import { njofto, useKontrolliILidhjes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { cfareKerkonVemendje, merrKreunEMjekut, type KreuIMjekut, type Vemendja } from './api';

/**
 * SMART-02: karta e pare te kreu i mjekut. Tregon, sipas rendesise, cfare pret
 * veprim nga mjeku (te gjitha numrat vijne nga serveri) dhe statusin e tij.
 * Statusi eshte ai qe mjeku vendos vete: nuk eshte vendndodhje.
 */
export function KreuIMjekutSmart({
  userId,
  onDestinacioni,
}: {
  userId: string;
  onDestinacioni: (d: Vemendja['destinacioni']) => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [kreu, setKreu] = useState<KreuIMjekut | null>(null);
  const [gabim, setGabim] = useState(false);
  const [statusiHapur, setStatusiHapur] = useState(false);
  const [duke, setDuke] = useState(false);

  const ngarko = useCallback(async () => {
    try {
      setKreu(await merrKreunEMjekut());
      setGabim(false);
    } catch {
      setGabim(true);
    }
  }, []);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive(
    [
      { tabela: 'task_escalations', filtri: `mjeku_id=eq.${userId}` },
      { tabela: 'appointments', filtri: `mjeku_id=eq.${userId}` },
      { tabela: 'detyrat_e_kujdesit' },
    ],
    () => void ngarko()
  );

  const kaLidhje = useKontrolliILidhjes();
  const vendos = async (v: Disponueshmeria) => {
    if (!kaLidhje()) return; // UX-S0 (R-03)
    if (duke || !kreu || v === kreu.profili.disponueshmeria) return;
    setDuke(true);
    try {
      await vendosDisponueshmerine(v);
      setKreu({ ...kreu, profili: { ...kreu.profili, disponueshmeria: v, disponueshmeria_me: new Date().toISOString() } });
      setStatusiHapur(false);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  if (gabim && !kreu) {
    return (
      <Pressable onPress={() => void ngarko()} accessibilityRole="button" style={[s.card, s.row, { marginHorizontal: 16, marginTop: 6 }]}>
        <Ikona emri="info" ngjyra={c.danger} madhesia={18} />
        <Text style={[s.muted, s.flex]}>{t('m5_load_failed')}</Text>
        <Text style={{ color: c.accent, fontWeight: '700' }}>{t('m5_retry_btn')}</Text>
      </Pressable>
    );
  }
  if (!kreu) return null;

  const vemendja = cfareKerkonVemendje(kreu);
  const statusi = kreu.profili.disponueshmeria;
  const ngjyraENivelit = (n: Vemendja['niveli']) => (n === 'rrezik' ? c.danger : n === 'kujdes' ? c.warning : c.accent);

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
      <View style={s.row}>
        <Ikona emri={vemendja.some((v) => v.niveli === 'rrezik') ? 'urgjent' : 'kryer'} ngjyra={vemendja.length ? c.danger : c.success} madhesia={18} />
        <Text style={[s.title, s.flex]}>{t('m24_attention_title')}</Text>
      </View>

      {vemendja.length === 0 ? <Text style={s.faint}>{t('m24_attention_none')}</Text> : null}
      {vemendja.map((v) => (
        <Pressable
          key={v.celesi}
          onPress={() => onDestinacioni(v.destinacioni)}
          accessibilityRole="button"
          style={({ pressed }) => [s.row, { paddingVertical: 6 }, pressed && { opacity: 0.7 }]}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ngjyraENivelit(v.niveli) }} />
          <Text style={[s.body, s.flex]}>{t(`m24_att_${v.celesi}` as CelesiM5, { n: v.n })}</Text>
          <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={16} />
        </Pressable>
      ))}

      <View style={{ height: 1, backgroundColor: c.borderSoft, marginVertical: 4 }} />

      <Text style={s.faint}>
        {[
          t('m24_patients_n', { n: kreu.pacientet }),
          kreu.terminet.tjetri ? t('m24_next_appt', { ora: oraEData(kreu.terminet.tjetri) }) : null,
          kreu.profili.reparti,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>

      <Pressable
        onPress={() => setStatusiHapur((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: statusiHapur }}
        style={[s.row, { paddingVertical: 4 }]}
      >
        <Text style={[s.label, s.flex]}>{t('m11_my_status')}</Text>
        <Text style={{ color: c.accent, fontWeight: '700' }}>
          {statusi ? t(`m11_av_${statusi}` as CelesiM5) : t('m11_av_unknown')}
        </Text>
        <Ikona emri="perpara" ngjyra={c.accent} madhesia={14} />
      </Pressable>
      {statusiHapur ? (
        <>
          <View style={s.wrap}>
            {STATUSET_E_DISPONUESHMERISE.map((v) => {
              const aktiv = v === statusi;
              return (
                <Pressable
                  key={v}
                  style={[s.chip, aktiv && s.chipOn]}
                  onPress={() => void vendos(v)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: aktiv, busy: duke }}
                >
                  <Text style={[s.chipText, aktiv && s.chipTextOn]}>{t(`m11_av_${v}` as CelesiM5)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={s.faint}>{t('m11_av_hint')}</Text>
        </>
      ) : null}
    </View>
  );
}
