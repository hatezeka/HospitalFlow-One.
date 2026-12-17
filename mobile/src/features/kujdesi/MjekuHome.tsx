import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { merrEmrat, merrEskalimet, merrTerminet, type EskalimiMeKerkese, type StatusiEskalimit } from './api';
import { permbledhjaEEskalimit } from './Sbar';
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
  vemendja,
}: {
  userId: string;
  emri: string;
  onHap: (eskalimiId: string) => void;
  /** Sa kerkesa per termin presin (per shenjen ne shiritin poshte). */
  onTerminePritje: (n: number) => void;
  onDil: () => void;
  /** UX04: kartat dytesore (veprimet e shpejta, agjenda, ftesat) dalin POSHTE listes se eskalimeve. */
  siper?: ReactNode;
  /** SMART-02: karta "Kerkon vemendjen tende"; merr funksionin qe zgjedh skeden e eskalimeve. */
  vemendja?: (zgjidhSkeden: (s: 'te_reja' | 'ne_rishikim') => void) => ReactNode;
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
    try {
      // RLS i kthen mjekut vetem eskalimet qe i jane derguar atij.
      const te = await merrEskalimet();
      const teMiat = te.filter((e) => e.mjeku_id === userId);
      setEskalimet(teMiat);
      // UX-S0 (R-01): gabimi hiqet vetem pas nje leximi te suksesshem,
      // jo para tij (perndryshe nje rifreskim live fshinte gabimin dhe tregonte liste te vjeter).
      setGabim(null);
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
  const meNumer = (label: string, s: Skeda) => (duke || gabim ? label : `${label} (${numero(s)})`);
  const poshte = siper ? <View style={l.poshte}>{siper}</View> : undefined;

  // Koka lëviz bashkë me listën, që kartat sipër të mos e ngushtojnë listën (si te infermierja).
  const koka = (
    <>
      <Hero
        nentitulli={t('m5_role_doctor')}
        titulli={t('m5_welcome', { emri })}
        inicialet={inicialetE(emri, 'MJ')}
        onDil={onDil}
      />
      {/* UX04: pa pllaka numrash qe perseritin skedat; numri del te vete skeda. */}
      {vemendja?.(setSkeda)}
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: meNumer(t('m5_new'), 'te_reja') },
          { value: 'ne_rishikim', label: meNumer(t('m5_in_review'), 'ne_rishikim') },
          { value: 'pergjigjur', label: meNumer(t('m5_responded'), 'pergjigjur') },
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
          {duke ? null : <View style={l.poshteBosh}>{siper}</View>}
        </ScrollView>
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(e) => e.id}
          ListHeaderComponent={koka}
          ListHeaderComponentStyle={l.koka}
          ListFooterComponent={poshte}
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
                nentitulli={`${t('m5_from_nurse', { emri: emrat[item.infermieri_id] ?? t('m5_nurse') })}: ${permbledhjaEEskalimit(item)}`}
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
  poshte: { marginHorizontal: -16, marginTop: 20 },
  poshteBosh: { marginTop: 20 },
});
