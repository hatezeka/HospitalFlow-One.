import { useCallback, useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';

import { HF } from '@/constants/theme';

import { merrEskalimet, type EskalimiMeKerkese, type StatusiEskalimit } from './api';
import { STATUSI_ESKALIMIT, emriIPrioritetit, kohaMePare } from './etiketat';
import {
  Bosh,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  Hero,
  Kartela,
  Skedat,
  Statistikat,
  stilet,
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
      setGabim(e instanceof Error ? e.message : 'Leximi dështoi.');
    } finally {
      setDuke(false);
    }
  }, [userId]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const numero = (s: Skeda) => eskalimet.filter((e) => SKEDAT[s].includes(e.statusi)).length;
  const lista = eskalimet.filter((e) => SKEDAT[skeda].includes(e.statusi));

  return (
    <View style={stilet.container}>
      <Hero
        nentitulli="Mjek · HospitalFlow One"
        titulli={`Mirë se erdhe, ${emri}`}
        inicialet={emri.slice(0, 2).toUpperCase() || 'MJ'}
        onDil={onDil}
      />
      <Statistikat
        te={[
          { vlera: duke ? '–' : numero('te_reja'), label: 'Të reja', ngjyra: HF.danger },
          { vlera: duke ? '–' : numero('ne_rishikim'), label: 'Në rishikim', ngjyra: HF.accent },
          { vlera: duke ? '–' : numero('pergjigjur'), label: 'Përgjigjur', ngjyra: HF.success },
        ]}
      />
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: 'Të reja' },
          { value: 'ne_rishikim', label: 'Në rishikim' },
          { value: 'pergjigjur', label: 'Përgjigjur' },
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
              titulli={skeda === 'te_reja' ? 'Asnjë eskalim i ri' : 'Asgjë këtu'}
              teksti="Eskalimet nga infermierët shfaqen këtu. Tërhiq poshtë për të rifreskuar."
            />
          }
          renderItem={({ item }) => {
            const p = STATUSI_ESKALIMIT[item.statusi];
            const larte = item.prioriteti === 'larte';
            return (
              <Kartela
                simboli={p.simboli}
                fg={p.fg}
                bg={p.bg}
                titulli={item.kerkesa ? `Dhoma ${item.kerkesa.dhoma}` : 'Kërkesë'}
                nentitulli={item.arsyeja}
                koha={kohaMePare(item.krijuar_me)}
                urgjente={larte && item.statusi === 'PENDING_REVIEW'}
                onPress={() => onHap(item.id)}
                etiketat={
                  <>
                    <Etiketa label={p.label} fg={p.fg} bg={p.bg} />
                    <Etiketa
                      label={emriIPrioritetit(item.prioriteti)}
                      fg={larte ? HF.danger : HF.textMuted}
                      bg={larte ? HF.dangerSoft : HF.background}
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
