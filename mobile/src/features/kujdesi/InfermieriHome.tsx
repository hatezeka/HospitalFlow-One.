import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';

import { useTema } from '@/tema/tema';

import { merrKerkesat, type Kerkesa } from './api';
import {
  statusiKerkeses,
  emriIKategorise,
  emriIPrioritetit,
  kohaMePare,
} from './etiketat';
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
      setGabim(e instanceof Error ? e.message : 'Leximi dështoi.');
    } finally {
      setDuke(false);
    }
  }, []);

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
        nentitulli="Infermier · HospitalFlow One"
        titulli={`Mirë se erdhe, ${emri}`}
        inicialet={emri.slice(0, 2).toUpperCase() || 'IN'}
        onDil={onDil}
      />
      <Statistikat
        te={[
          { vlera: duke ? '–' : teReja.length, label: 'Të reja', ngjyra: c.warning },
          { vlera: duke ? '–' : teMiat.length, label: 'Të miat', ngjyra: c.accent },
          { vlera: duke ? '–' : teMjeku, label: 'Te mjeku', ngjyra: c.danger },
          { vlera: duke ? '–' : pergjigje, label: 'Përgjigje', ngjyra: c.success },
        ]}
      />
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: `Të reja (${teReja.length})` },
          { value: 'te_miat', label: `Të miat (${teMiat.length})` },
          { value: 'perfunduara', label: 'Përfunduara' },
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
                  ? 'Asnjë kërkesë e re'
                  : skeda === 'te_miat'
                    ? 'Nuk ke detyra aktive'
                    : 'Asnjë kërkesë e përfunduar'
              }
              teksti="Tërhiq poshtë për të rifreskuar."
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
                titulli={`Dhoma ${item.dhoma}${item.shtrati ? ` · ${item.shtrati}` : ''}`}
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

      <ButoniPoshte titulli="＋  Kërkesë e re" onPress={onKerkeseERe} />
    </View>
  );
}
