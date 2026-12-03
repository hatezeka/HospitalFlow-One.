import { useCallback, useEffect, useState } from 'react';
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
  Statistikat,
  useStilet,
} from './ui';

/** Pacienti: kerkon ndihme me nje prekje dhe ndjek statusin (Workflow A). */
export default function PacientiHome({
  userId,
  emri,
  onHap,
  onKerkoNdihme,
  onDil,
}: {
  userId: string;
  emri: string;
  onHap: (kerkesaId: string) => void;
  onKerkoNdihme: () => void;
  onDil: () => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiKerkeses, emriIKategorise, kohaMePare } = useEtiketat();
  const stilet = useStilet();
  const [kerkesat, setKerkesat] = useState<Kerkesa[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    setDuke(true);
    setGabim(null);
    try {
      const te = await merrKerkesat();
      setKerkesat(te.filter((k) => k.krijuar_nga === userId));
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const aktive = kerkesat.filter((k) => !['COMPLETED', 'CANCELLED'].includes(k.statusi)).length;
  const kryer = kerkesat.filter((k) => k.statusi === 'COMPLETED').length;

  return (
    <View style={stilet.container}>
      <Hero
        nentitulli={t('m5_role_patient')}
        titulli={t('m5_welcome', { emri })}
        inicialet={emri.slice(0, 2).toUpperCase() || 'PA'}
        onDil={onDil}
      />
      <Statistikat
        te={[
          { vlera: duke ? '–' : aktive, label: t('filter_active'), ngjyra: c.accent },
          { vlera: duke ? '–' : kryer, label: t('filter_done'), ngjyra: c.success },
        ]}
      />

      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <FlatList
          data={kerkesat}
          keyExtractor={(k) => k.id}
          contentContainerStyle={stilet.list}
          refreshing={false}
          onRefresh={() => void ngarko()}
          ListEmptyComponent={
            <Bosh
              titulli={t('m5_no_requests')}
              teksti={t('m5_patient_hint')}
            />
          }
          renderItem={({ item }) => {
            const p = statusiKerkeses(c)[item.statusi];
            return (
              <Kartela
                simboli={p.simboli}
                fg={p.fg}
                bg={p.bg}
                titulli={emriIKategorise(item.kategoria)}
                nentitulli={`${t('m5_room_n', { n: item.dhoma })} — ${item.pershkrimi}`}
                koha={kohaMePare(item.krijuar_me)}
                onPress={() => onHap(item.id)}
                etiketat={<Etiketa label={p.label} fg={p.fg} bg={p.bg} />}
              />
            );
          }}
        />
      )}

      <ButoniPoshte titulli={t('m5_ask_help')} onPress={onKerkoNdihme} />
    </View>
  );
}
