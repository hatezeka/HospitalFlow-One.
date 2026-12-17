import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { merrEmrat, merrEskalimet, merrTerminet, type EskalimiMeKerkese, type StatusiEskalimit } from './api';
import { useNdryshimeLive } from './useNdryshimeLive';
import { useEtiketat } from './etiketat';
import { inicialetE } from './Pasqyra';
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
  pergjigjur: ['RESPONDED', 'ACKNOWLEDGED', 'REFUZUAR'],
};

/** Paneli i mjekut (DOC-01, DOC-13). */
export default function MjekuHome({
  userId,
  emri,
  onHap,
  onTerminePritje,
  onDil,
  siper,
}: {
  userId: string;
  emri: string;
  onHap: (eskalimiId: string) => void;
  /** Sa kerkesa per termin presin (per shenjen ne shiritin poshte). */
  onTerminePritje: (n: number) => void;
  onDil: () => void;
  /** Karte shtese poshte statistikave (p.sh. agjenda e sotme). */
  siper?: ReactNode;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiEskalimit, emriIPrioritetit, emriIKategorise, kohaMePare } = useEtiketat();
  const stilet = useStilet();
  const [eskalimet, setEskalimet] = useState<EskalimiMeKerkese[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [skeda, setSkeda] = useState<Skeda>('te_reja');
  const [emrat, setEmrat] = useState<Record<string, string>>({});

  const ngarko = useCallback(async (heshtur = false) => {
    // Rifreskimi live (heshtur) nuk e fsheh ekranin pas ngarkimit dhe nuk e zevendeson me gabim.
    if (!heshtur) setDuke(true);
    setGabim(null);
    try {
      // RLS i kthen mjekut vetem eskalimet qe i jane derguar atij.
      const te = await merrEskalimet();
      const teMiat = te.filter((e) => e.mjeku_id === userId);
      setEskalimet(teMiat);
      setEmrat(await merrEmrat(teMiat.map((e) => e.infermieri_id)));
      // Terminet (M6): nese migrimi ende nuk eshte ekzekutuar, numri mbetet 0.
      const sot = new Date();
      sot.setHours(0, 0, 0, 0);
      merrTerminet(sot)
        .then((te) => onTerminePritje(te.filter((x) => x.mjeku_id === userId && x.statusi === 'REQUESTED').length))
        .catch(() => onTerminePritje(0));
    } catch (e) {
      if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t, onTerminePritje]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive(
    [
      { tabela: 'task_escalations', filtri: `mjeku_id=eq.${userId}` },
      { tabela: 'appointments', filtri: `mjeku_id=eq.${userId}` },
    ],
    () => void ngarko(true)
  );

  const numero = (s: Skeda) => eskalimet.filter((e) => SKEDAT[s].includes(e.statusi)).length;
  const lista = eskalimet.filter((e) => SKEDAT[skeda].includes(e.statusi));

  // Koka lëviz bashkë me listën, që kartat sipër të mos e ngushtojnë listën (si te infermierja).
  const koka = (
    <>
      <Hero
        nentitulli={t('m5_role_doctor')}
        titulli={t('m5_welcome', { emri })}
        inicialet={inicialetE(emri, 'MJ')}
        onDil={onDil}
      />
      <Statistikat
        te={[
          { vlera: duke ? '–' : numero('te_reja'), label: t('m5_new'), ngjyra: c.danger, ikona: 'urgjent' },
          { vlera: duke ? '–' : numero('ne_rishikim'), label: t('m5_in_review'), ngjyra: c.accent, ikona: 'mjeku' },
          { vlera: duke ? '–' : numero('pergjigjur'), label: t('m5_responded'), ngjyra: c.success, ikona: 'kryer' },
        ]}
      />
      {siper}
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: t('m5_new') },
          { value: 'ne_rishikim', label: t('m5_in_review') },
          { value: 'pergjigjur', label: t('m5_responded') },
        ]}
      />
    </>
  );

  return (
    <View style={stilet.container}>
      {duke || gabim ? (
        <ScrollView contentContainerStyle={l.bosh}>
          {koka}
          {duke ? <DukeNgarkuar /> : <Gabim mesazhi={gabim ?? ''} onProvo={() => void ngarko()} />}
        </ScrollView>
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(e) => e.id}
          ListHeaderComponent={koka}
          ListHeaderComponentStyle={l.koka}
          contentContainerStyle={l.lista}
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
                ikona={p.ikona}
                fg={p.fg}
                bg={p.bg}
                titulli={
                  item.kerkesa
                    ? `${t('m5_room_n', { n: item.kerkesa.dhoma })} · ${emriIKategorise(item.kerkesa.kategoria)}`
                    : t('m5_request')
                }
                nentitulli={`${t('m5_from_nurse', { emri: emrat[item.infermieri_id] ?? t('m5_nurse') })}: ${item.arsyeja}`}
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

const l = StyleSheet.create({
  koka: { marginHorizontal: -16, marginBottom: 16 },
  lista: { paddingHorizontal: 16, paddingBottom: 110 },
  bosh: { flexGrow: 1, paddingBottom: 110 },
});
