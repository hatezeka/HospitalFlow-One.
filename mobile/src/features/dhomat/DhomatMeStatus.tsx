import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import type { Ngjyrat } from '@/tema/tema';

import { filloPastrimin, merrPastrimin, perfundoPastrimin } from '../dokumentimi/api';
import { useStiletEKarteles } from '../kartela/stilet';
import { useEtiketat } from '../kujdesi/etiketat';
import { Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto, useKonfirmim } from '../kujdesi/ui';
import { merrDhomat, numeroStatuset, renditDhomat, STATUSET_E_DHOMES, type DhomaMeStatus, type StatusiIDhomes } from './api';

const PAMJA: Record<StatusiIDhomes, { celesi: CelesiM5; ikona: EmriIkones; ngjyra: (c: Ngjyrat) => [string, string] }> = {
  PER_PASTRIM: { celesi: 'm16_st_to_clean', ikona: 'pastrim', ngjyra: (c) => [c.warning, c.warningSoft] },
  NE_PASTRIM: { celesi: 'm16_st_cleaning', ikona: 'proces', ngjyra: (c) => [c.info, c.infoSoft] },
  E_ZENE: { celesi: 'm16_st_occupied', ikona: 'carcafe', ngjyra: (c) => [c.accent, c.accentSoft] },
  E_GATSHME: { celesi: 'm16_st_ready', ikona: 'kryer', ngjyra: (c) => [c.success, c.successSoft] },
};

/**
 * Statusi i dhomave (M16, A3): kush punon ne repart sheh cilat dhoma presin pastrim,
 * cilat jane ne pastrim, te zena ose te gatshme. Pastruesi i merr dhe i kryen nga ketu
 * (Merre → Fillo pastrimin → U krye). Pa emra pacientesh: vetem numri i tyre.
 */
export default function DhomatMeStatus({ userId, pastruesi = false, onKthehu }: { userId: string; pastruesi?: boolean; onKthehu?: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const { pyet, dritarja } = useKonfirmim();
  const [dhomat, setDhomat] = useState<DhomaMeStatus[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);
  const [filtri, setFiltri] = useState<StatusiIDhomes | 'te_gjitha'>('te_gjitha');
  const [zene, setZene] = useState<string | null>(null);

  const ngarko = useCallback(
    async (heshtur = false) => {
      try {
        setDhomat(await merrDhomat());
        setGabim(null);
      } catch (e) {
        if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      } finally {
        setRifreskim(false);
      }
    },
    [t]
  );

  // Leximi i pare (rilexim: terheqje poshte, pas veprimeve dhe "Provo perseri").
  useEffect(() => {
    let aktiv = true;
    merrDhomat()
      .then((d) => {
        if (aktiv) setDhomat(d);
      })
      .catch((e: unknown) => {
        if (aktiv) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      });
    return () => {
      aktiv = false;
    };
  }, [t]);

  const veprim = async (id: string, fn: () => Promise<unknown>) => {
    setZene(id);
    try {
      await fn();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
      await ngarko(true);
    }
  };

  const kryeje = async (d: DhomaMeStatus) => {
    if (!d.pastrimi_id) return;
    const po = await pyet({
      titulli: t('m16_done_q', { dhoma: d.kodi }),
      teksti: t('m16_done_q_body'),
      po: t('m16_done'),
      jo: t('m5_cancel'),
    });
    if (po) await veprim(d.pastrimi_id, () => perfundoPastrimin(d.pastrimi_id as string));
  };

  const veprimet = (d: DhomaMeStatus) => {
    if (!pastruesi || !d.pastrimi_id) return null;
    const id = d.pastrimi_id;
    if (!d.marre) return <Butoni titulli={t('m15_take')} duke={zene === id} onPress={() => veprim(id, () => merrPastrimin(id))} />;
    if (!d.imja) return null;
    if (!d.filluar_me) {
      return <Butoni titulli={t('m16_start')} duke={zene === id} onPress={() => veprim(id, () => filloPastrimin(id))} />;
    }
    return <Butoni titulli={t('m16_done')} duke={zene === id} onPress={() => kryeje(d)} />;
  };

  const numrat = dhomat ? numeroStatuset(dhomat) : null;
  const shfaqura = dhomat ? renditDhomat(filtri === 'te_gjitha' ? dhomat : dhomat.filter((d) => d.statusi === filtri)) : [];

  const permbajtja = gabim ? (
    <Gabim
      mesazhi={gabim}
      onProvo={() => {
        setGabim(null);
        setDhomat(null);
        void ngarko();
      }}
    />
  ) : dhomat === null || numrat === null ? (
    <DukeNgarkuar />
  ) : (
    <ScrollView
      contentContainerStyle={s.content}
      refreshControl={
        <RefreshControl
          refreshing={rifreskim}
          onRefresh={() => {
            setRifreskim(true);
            void ngarko(true);
          }}
        />
      }
    >
      <Text style={s.muted}>{t(pastruesi ? 'm16_sub_cleaner' : 'm16_sub_staff')}</Text>
      <View style={s.wrap}>
        {(['te_gjitha', ...STATUSET_E_DHOMES] as const).map((v) => (
          <Pressable
            key={v}
            style={[s.chip, filtri === v && s.chipOn]}
            onPress={() => setFiltri(v)}
            accessibilityRole="button"
            accessibilityState={{ selected: filtri === v }}
          >
            <Text style={[s.chipText, filtri === v && s.chipTextOn]}>
              {v === 'te_gjitha' ? t('m16_all', { n: dhomat.length }) : `${t(PAMJA[v].celesi)} · ${numrat[v]}`}
            </Text>
          </Pressable>
        ))}
      </View>

      {dhomat.length === 0 ? (
        <View style={s.card}>
          <Text style={s.title}>{t('m16_none')}</Text>
          <Text style={s.muted}>{t('m16_none_body')}</Text>
        </View>
      ) : shfaqura.length === 0 ? (
        <Text style={s.muted}>{t('m16_none_filter')}</Text>
      ) : (
        shfaqura.map((d) => {
          const p = PAMJA[d.statusi];
          const [fg, bg] = p.ngjyra(c);
          return (
            <View key={d.id} style={[s.card, d.prioriteti === 'larte' && d.pastrimi_id ? s.cardUrgent : null]}>
              <View style={s.row}>
                <View style={[s.icon, { backgroundColor: bg }]}>
                  <Ikona emri={p.ikona} ngjyra={fg} madhesia={20} />
                </View>
                <View style={s.flex}>
                  <Text style={s.title}>{d.emri}</Text>
                  {d.reparti ? <Text style={s.faint}>{d.reparti}</Text> : null}
                </View>
                <Etiketa label={t(p.celesi)} fg={fg} bg={bg} />
              </View>
              <Text style={s.muted}>
                {d.pacientet > 0 ? t('m16_patients', { n: d.pacientet }) : t('m16_no_patients')}
                {d.pastrimi_id && d.kerkuar_me ? ` · ${t('m16_requested', { koha: kohaMePare(d.kerkuar_me) })}` : ''}
                {d.pastrimi_id && d.prioriteti === 'larte' ? ` · ${t('m16_urgent')}` : ''}
              </Text>
              {d.pastrimi_id && d.marre ? (
                <Text style={s.faint}>
                  {d.imja ? t('m16_yours') : t('m15_taken_other')}
                  {d.filluar_me ? ` · ${t('m16_started', { koha: kohaMePare(d.filluar_me) })}` : ''}
                </Text>
              ) : null}
              {veprimet(d)}
            </View>
          );
        })
      )}
      <Text style={s.faint}>{t('m16_how')}</Text>
    </ScrollView>
  );

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m16_rooms')} onKthehu={onKthehu} />
      {permbajtja}
      {dritarja}
    </SafeAreaView>
  );
}

/** Karta ne kryefaqen e infermieres: sa dhoma presin pastrim ose jane ne pastrim. */
export function KartaEDhomave({ onHap }: { onHap: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [numrat, setNumrat] = useState<ReturnType<typeof numeroStatuset> | null>(null);

  useEffect(() => {
    let aktiv = true;
    merrDhomat()
      .then((d) => {
        if (aktiv) setNumrat(numeroStatuset(d));
      })
      .catch(() => {
        if (aktiv) setNumrat(null);
      });
    return () => {
      aktiv = false;
    };
  }, []);

  if (!numrat) return null;
  const neRadhe = numrat.PER_PASTRIM + numrat.NE_PASTRIM;
  return (
    <Pressable
      onPress={onHap}
      accessibilityRole="button"
      style={[s.card, s.row, { marginHorizontal: 16, marginTop: 6 }]}
    >
      <Ikona emri="pastrim" ngjyra={neRadhe > 0 ? c.warning : c.success} madhesia={18} />
      <Text style={[s.title, s.flex]}>
        {neRadhe > 0
          ? t('m16_card_busy', { n: numrat.PER_PASTRIM, m: numrat.NE_PASTRIM })
          : t('m16_card_ready', { n: numrat.E_GATSHME })}
      </Text>
      <Ikona emri="perpara" ngjyra={c.accent} madhesia={18} />
    </Pressable>
  );
}
