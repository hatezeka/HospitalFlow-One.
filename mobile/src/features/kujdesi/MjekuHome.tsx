import { useCallback, useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { merrEskalimet, type EskalimiMeKerkese, type StatusiEskalimit } from './api';
import { useEtiketat } from './etiketat';
import {
  Bosh,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  Hero,
  Kartela,
  Skedat,
  Statistikat,
  useStilet,
} from './ui';

type Skeda = 'te_reja' | 'ne_rishikim' | 'pergjigjur';

const SKEDAT: Record<Skeda, StatusiEskalimit[]> = {
  te_reja: ['PENDING_REVIEW'],
  ne_rishikim: ['ACCEPTED'],
  pergjigjur: ['RESPONDED', 'ACKNOWLEDGED'],
};

/** Paneli i mjekut (DOC-01, DOC-13). */
export default function MjekuHome({
  userId,
  emri,
  onHap,
  onDil,
}: {
  userId: string;
  emri: string;
  onHap: (eskalimiId: string) => void;
  onDil: () => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiEskalimit, emriIPrioritetit, kohaMePare } = useEtiketat();
  const stilet = useStilet();
  const [eskalimet, setEskalimet] = useState<EskalimiMeKerkese[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [skeda, setSkeda] = useState<Skeda>('te_reja');

  const ngarko = useCallback(async () => {
    setDuke(true);
    setGabim(null);
    try {
      // RLS i kthen mjekut vetem eskalimet qe i jane derguar atij.
      const te = await merrEskalimet();
      setEskalimet(te.filter((e) => e.mjeku_id === userId));
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const numero = (s: Skeda) => eskalimet.filter((e) => SKEDAT[s].includes(e.statusi)).length;
  const lista = eskalimet.filter((e) => SKEDAT[skeda].includes(e.statusi));

  return (
    <View style={stilet.container}>
      <Hero
        nentitulli={t('m5_role_doctor')}
        titulli={t('m5_welcome', { emri })}
        inicialet={emri.slice(0, 2).toUpperCase() || 'MJ'}
        onDil={onDil}
      />
      <Statistikat
        te={[
          { vlera: duke ? '–' : numero('te_reja'), label: t('m5_new'), ngjyra: c.danger },
          { vlera: duke ? '–' : numero('ne_rishikim'), label: t('m5_in_review'), ngjyra: c.accent },
          { vlera: duke ? '–' : numero('pergjigjur'), label: t('m5_responded'), ngjyra: c.success },
        ]}
      />
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: t('m5_new') },
          { value: 'ne_rishikim', label: t('m5_in_review') },
          { value: 'pergjigjur', label: t('m5_responded') },
        ]}
      />

      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(e) => e.id}
          contentContainerStyle={stilet.list}
          refreshing={false}
          onRefresh={() => void ngarko()}
          ListEmptyComponent={
            <Bosh
              titulli={skeda === 'te_reja' ? t('m5_empty_esc') : t('m5_nothing')}
              teksti={t('m5_esc_hint')}
            />
          }
          renderItem={({ item }) => {
            const p = statusiEskalimit(c)[item.statusi];
            const larte = item.prioriteti === 'larte';
            return (
              <Kartela
                simboli={p.simboli}
                fg={p.fg}
                bg={p.bg}
                titulli={item.kerkesa ? t('m5_room_n', { n: item.kerkesa.dhoma }) : t('m5_request')}
                nentitulli={item.arsyeja}
                koha={kohaMePare(item.krijuar_me)}
                urgjente={larte && item.statusi === 'PENDING_REVIEW'}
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
    </View>
  );
}
