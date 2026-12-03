import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { merrKerkesat, type Kerkesa } from './api';
import { useEtiketat } from './etiketat';
import {
  Bosh,
  ButoniPoshte,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  Hero,
  Kartela,
  Skedat,
  Statistikat,
  useStilet,
} from './ui';

type Skeda = 'te_reja' | 'te_miat' | 'perfunduara';

const RENDI_I_PRIORITETIT = { larte: 0, normal: 1, ulet: 2 } as const;

/** Paneli i infermierit (NU-01, NU-02, NU-04). */
export default function InfermieriHome({
  userId,
  emri,
  onHap,
  onKerkeseERe,
  onDil,
}: {
  userId: string;
  emri: string;
  onHap: (kerkesaId: string) => void;
  onKerkeseERe: () => void;
  onDil: () => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiKerkeses, emriIKategorise, emriIPrioritetit, kohaMePare } = useEtiketat();
  const stilet = useStilet();
  const [kerkesat, setKerkesat] = useState<Kerkesa[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [skeda, setSkeda] = useState<Skeda>('te_reja');

  const ngarko = useCallback(async () => {
    setDuke(true);
    setGabim(null);
    try {
      setKerkesat(await merrKerkesat());
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  // Statistikat llogariten nga te dhenat reale (AC-22).
  const teReja = kerkesat.filter((k) => k.statusi === 'PENDING');
  const teMiat = kerkesat.filter(
    (k) => k.infermieri_id === userId && !['COMPLETED', 'CANCELLED'].includes(k.statusi)
  );
  const perfunduara = kerkesat.filter(
    (k) => k.infermieri_id === userId && k.statusi === 'COMPLETED'
  );
  const teMjeku = teMiat.filter((k) => k.statusi === 'ESCALATED').length;
  const pergjigje = teMiat.filter((k) => k.statusi === 'DOCTOR_RESPONDED').length;

  const lista = useMemo(() => {
    const zgjedhur =
      skeda === 'te_reja' ? teReja : skeda === 'te_miat' ? teMiat : perfunduara;
    if (skeda === 'perfunduara') return zgjedhur;
    // Renditja: prioriteti i larte i pari, pastaj me te vjetrat (NU-04).
    return [...zgjedhur].sort(
      (a, b) =>
        RENDI_I_PRIORITETIT[a.prioriteti] - RENDI_I_PRIORITETIT[b.prioriteti] ||
        a.krijuar_me.localeCompare(b.krijuar_me)
    );
  }, [skeda, teReja, teMiat, perfunduara]);

  return (
    <View style={stilet.container}>
      <Hero
        nentitulli={t('m5_role_nurse')}
        titulli={t('m5_welcome', { emri })}
        inicialet={emri.slice(0, 2).toUpperCase() || 'IN'}
        onDil={onDil}
      />
      <Statistikat
        te={[
          { vlera: duke ? '–' : teReja.length, label: t('m5_new'), ngjyra: c.warning },
          { vlera: duke ? '–' : teMiat.length, label: t('m5_mine'), ngjyra: c.accent },
          { vlera: duke ? '–' : teMjeku, label: t('m5_with_doctor'), ngjyra: c.danger },
          { vlera: duke ? '–' : pergjigje, label: t('m5_responses'), ngjyra: c.success },
        ]}
      />
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: `${t('m5_new')} (${teReja.length})` },
          { value: 'te_miat', label: `${t('m5_mine')} (${teMiat.length})` },
          { value: 'perfunduara', label: t('m5_completed_tab') },
        ]}
      />

      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(k) => k.id}
          contentContainerStyle={stilet.list}
          refreshing={false}
          onRefresh={() => void ngarko()}
          ListEmptyComponent={
            <Bosh
              titulli={
                skeda === 'te_reja'
                  ? t('m5_empty_new')
                  : skeda === 'te_miat'
                    ? t('m5_empty_mine')
                    : t('m5_empty_done')
              }
              teksti={t('m5_pull_refresh')}
            />
          }
          renderItem={({ item }) => {
            const p = statusiKerkeses(c)[item.statusi];
            const larte = item.prioriteti === 'larte';
            return (
              <Kartela
                simboli={p.simboli}
                fg={p.fg}
                bg={p.bg}
                titulli={`${t('m5_room_n', { n: item.dhoma })}${item.shtrati ? ` · ${item.shtrati}` : ''}`}
                nentitulli={`${emriIKategorise(item.kategoria)} — ${item.pershkrimi}`}
                koha={kohaMePare(item.krijuar_me)}
                urgjente={larte && item.statusi !== 'COMPLETED'}
                onPress={() => onHap(item.id)}
                etiketat={
                  <>
                    <Etiketa label={p.label} fg={p.fg} bg={p.bg} />
                    <Etiketa
                      label={emriIPrioritetit(item.prioriteti)}
                      fg={larte ? c.danger : c.textMuted}
                      bg={larte ? c.dangerSoft : c.background}
                    />
                  </>
                }
              />
            );
          }}
        />
      )}

      <ButoniPoshte titulli={`＋  ${t('m5_new_title')}`} onPress={onKerkeseERe} />
    </View>
  );
}
