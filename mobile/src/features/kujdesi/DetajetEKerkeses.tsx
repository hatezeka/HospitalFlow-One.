import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTema } from '@/tema/tema';

import {
  eskaloTeMjeku,
  filloKerkesen,
  infermieriKonfirmon,
  merrDetajet,
  merrEmrat,
  merrMjeket,
  perfundoKerkesen,
  pranoKerkesen,
  type DetajetEKerkeses as Detajet,
  type Roli,
} from './api';
import {
  statusiEskalimit,
  statusiKerkeses,
  emriIKategorise,
  emriIKategoriseSePergjigjes,
  emriIPrioritetit,
  oraEData,
} from './etiketat';
import {
  Butoni,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  Historiku,
  KokaEDetajit,
  Rreshti,
  Seksioni,
  Zgjedhjet,
  useStilet,
} from './ui';

/**
 * Detajet e kerkeses per infermierin (NU-03, NU-05..NU-09) dhe per
 * pacientin (vetem lexim). Butonat shfaqen sipas statusit, por vendimi
 * perfundimtar merret gjithmone nga serveri (RPC).
 */
export default function DetajetEKerkeses({
  kerkesaId,
  userId,
  roli,
  onKthehu,
}: {
  kerkesaId: string;
  userId: string;
  roli: Roli;
  onKthehu: () => void;
}) {
  const { c } = useTema();
  const stilet = useStilet();
  const [detajet, setDetajet] = useState<Detajet | null>(null);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [veprimi, setVeprimi] = useState<string | null>(null);

  // Formulari i eskalimit
  const [eskalim, setEskalim] = useState(false);
  const [mjeket, setMjeket] = useState<{ id: string; emri: string }[]>([]);
  const [mjeku, setMjeku] = useState<string | null>(null);
  const [arsyeja, setArsyeja] = useState('');

  const eshteInfermier = roli === 'NURSE' || roli === 'HEAD_NURSE';

  const ngarko = useCallback(async () => {
    setDuke(true);
    setGabim(null);
    try {
      const d = await merrDetajet(kerkesaId);
      setDetajet(d);
      setEmrat(
        await merrEmrat([
          d.kerkesa.infermieri_id ?? '',
          ...d.historia.map((h) => h.aktori_id),
          ...d.eskalimet.map((e) => e.mjeku_id),
        ])
      );
    } catch (e) {
      setGabim(e instanceof Error ? e.message : 'Leximi dështoi.');
    } finally {
      setDuke(false);
    }
  }, [kerkesaId]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const kryej = async (emri: string, fn: () => Promise<unknown>, mesazhi: string) => {
    setVeprimi(emri);
    try {
      await fn();
      Alert.alert('U ruajt', mesazhi);
      setEskalim(false);
      await ngarko();
    } catch (e) {
      // Asnje sukses i rreme: tregojme gabimin dhe rifreskojme gjendjen reale.
      Alert.alert('Veprimi nuk u krye', e instanceof Error ? e.message : 'Provo përsëri.');
      await ngarko();
    } finally {
      setVeprimi(null);
    }
  };

  const hapEskalimin = async () => {
    setEskalim(true);
    try {
      setMjeket(await merrMjeket());
    } catch (e) {
      Alert.alert('Mjekët nuk u lexuan', e instanceof Error ? e.message : 'Provo përsëri.');
    }
  };

  const dergoEskalimin = () => {
    if (!mjeku) {
      Alert.alert('Zgjidh mjekun', 'Zgjidh mjekun që do ta rishikojë kërkesën.');
      return;
    }
    if (arsyeja.trim().length < 5) {
      Alert.alert('Shkruaj arsyen', 'Arsyeja duhet të ketë të paktën 5 shkronja.');
      return;
    }
    void kryej(
      'eskalo',
      () => eskaloTeMjeku(kerkesaId, mjeku, arsyeja.trim()),
      'Kërkesa u dërgua te mjeku.'
    );
  };

  if (duke && !detajet) {
    return (
      <SafeAreaView style={stilet.container}>
        <KokaEDetajit titulli="Kërkesa" onKthehu={onKthehu} />
        <DukeNgarkuar />
      </SafeAreaView>
    );
  }

  if (gabim || !detajet) {
    return (
      <SafeAreaView style={stilet.container}>
        <KokaEDetajit titulli="Kërkesa" onKthehu={onKthehu} />
        <Gabim mesazhi={gabim ?? 'Kërkesa nuk u gjet.'} onProvo={() => void ngarko()} />
      </SafeAreaView>
    );
  }

  const { kerkesa, historia, eskalimet, pergjigjet, konfirmimet } = detajet;
  const p = statusiKerkeses(c)[kerkesa.statusi];
  const eMia = kerkesa.infermieri_id === userId;
  const eskalimiAktiv = eskalimet[eskalimet.length - 1];
  const pergjigjjaPaKonfirmim = pergjigjet.find(
    (pg) => !konfirmimet.some((k) => k.pergjigjja_id === pg.id)
  );

  return (
    <SafeAreaView style={stilet.container}>
      <KokaEDetajit titulli={`Dhoma ${kerkesa.dhoma}`} onKthehu={onKthehu} />
      <ScrollView contentContainerStyle={stilet.scroll}>
        <Seksioni titulli="KËRKESA">
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
            <Etiketa label={p.label} fg={p.fg} bg={p.bg} />
            <Etiketa
              label={emriIPrioritetit(kerkesa.prioriteti)}
              fg={kerkesa.prioriteti === 'larte' ? c.danger : c.textMuted}
              bg={kerkesa.prioriteti === 'larte' ? c.dangerSoft : c.background}
            />
          </View>
          <Text style={stilet.body}>{kerkesa.pershkrimi}</Text>
          <View style={stilet.gap} />
          <Rreshti label="Lloji" vlera={emriIKategorise(kerkesa.kategoria)} />
          <Rreshti label="Dhoma" vlera={kerkesa.dhoma} />
          {kerkesa.shtrati ? <Rreshti label="Shtrati" vlera={kerkesa.shtrati} /> : null}
          {kerkesa.pacienti_etiketa ? (
            <Rreshti label="Pacienti" vlera={kerkesa.pacienti_etiketa} />
          ) : null}
          <Rreshti label="Krijuar" vlera={oraEData(kerkesa.krijuar_me)} />
          <Rreshti
            label="Infermieri"
            vlera={
              kerkesa.infermieri_id
                ? eMia
                  ? 'Ti'
                  : emrat[kerkesa.infermieri_id] ?? 'I caktuar'
                : 'Ende pa caktuar'
            }
          />
        </Seksioni>

        {eskalimet.map((e) => {
          const pe = statusiEskalimit(c)[e.statusi];
          const pg = pergjigjet.filter((x) => x.eskalimi_id === e.id);
          return (
            <Seksioni key={e.id} titulli="ESKALIMI TE MJEKU">
              <View style={{ flexDirection: 'row', marginBottom: 8 }}>
                <Etiketa label={pe.label} fg={pe.fg} bg={pe.bg} />
              </View>
              <Rreshti label="Mjeku" vlera={emrat[e.mjeku_id] ?? 'Mjeku'} />
              <Rreshti label="Dërguar" vlera={oraEData(e.krijuar_me)} />
              <Text style={[stilet.muted, { marginTop: 8 }]}>Arsyeja</Text>
              <Text style={stilet.body}>{e.arsyeja}</Text>
              {pg.map((x) => {
                const konfirmuar = konfirmimet.find((k) => k.pergjigjja_id === x.id);
                return (
                  <View key={x.id} style={{ marginTop: 12 }}>
                    <Text style={[stilet.muted]}>
                      Përgjigjja e mjekut · {emriIKategoriseSePergjigjes(x.kategoria)}
                    </Text>
                    <Text style={stilet.body}>{x.pergjigjja}</Text>
                    <Text style={[stilet.muted, { fontSize: 12, marginTop: 4 }]}>
                      {oraEData(x.krijuar_me)}
                      {konfirmuar ? ` · Konfirmuar ${oraEData(konfirmuar.konfirmuar_me)}` : ''}
                    </Text>
                  </View>
                );
              })}
            </Seksioni>
          );
        })}

        {eshteInfermier && (
          <View style={{ gap: 10, marginBottom: 16 }}>
            {kerkesa.statusi === 'PENDING' && (
              <Butoni
                titulli="Prano kërkesën"
                duke={veprimi === 'prano'}
                onPress={() =>
                  void kryej('prano', () => pranoKerkesen(kerkesa.id), 'Kërkesa është tani e jotja.')
                }
              />
            )}

            {eMia && (kerkesa.statusi === 'ACCEPTED' || kerkesa.statusi === 'FOLLOW_UP') && (
              <Butoni
                titulli={kerkesa.statusi === 'FOLLOW_UP' ? 'Vazhdo punën' : 'Fillo asistencën'}
                duke={veprimi === 'fillo'}
                onPress={() =>
                  void kryej('fillo', () => filloKerkesen(kerkesa.id), 'Asistenca filloi.')
                }
              />
            )}

            {eMia && kerkesa.statusi === 'IN_PROGRESS' && !eskalim && (
              <>
                <Butoni
                  titulli="Përfundo kërkesën"
                  duke={veprimi === 'perfundo'}
                  onPress={() =>
                    Alert.alert('Përfundo kërkesën?', 'Konfirmo që asistenca është kryer.', [
                      { text: 'Jo', style: 'cancel' },
                      {
                        text: 'Po, përfundo',
                        onPress: () =>
                          void kryej(
                            'perfundo',
                            () => perfundoKerkesen(kerkesa.id),
                            'Kërkesa u përfundua.'
                          ),
                      },
                    ])
                  }
                />
                <Butoni
                  titulli="Eskalo te mjeku"
                  lloji="rrezik"
                  onPress={() => void hapEskalimin()}
                />
              </>
            )}

            {eMia && kerkesa.statusi === 'IN_PROGRESS' && eskalim && (
              <Seksioni titulli="ESKALO TE MJEKU">
                <Text style={stilet.label}>Mjeku</Text>
                {mjeket.length === 0 ? (
                  <Text style={stilet.muted}>Duke kërkuar mjekët...</Text>
                ) : (
                  <Zgjedhjet
                    vlera={mjeku}
                    opsionet={mjeket.map((m) => ({ value: m.id, label: m.emri }))}
                    onNdrysho={setMjeku}
                  />
                )}
                <Text style={stilet.label}>Arsyeja</Text>
                <TextInput
                  style={[stilet.input, stilet.textArea, { backgroundColor: c.background }]}
                  placeholder="Përshkruaj shkurt pse nevojitet rishikimi i mjekut"
                  placeholderTextColor={c.placeholder}
                  value={arsyeja}
                  onChangeText={setArsyeja}
                  multiline
                  maxLength={1000}
                />
                <View style={{ gap: 8, marginTop: 14 }}>
                  <Butoni titulli="Dërgo te mjeku" duke={veprimi === 'eskalo'} onPress={dergoEskalimin} />
                  <Butoni titulli="Anulo" lloji="dytesor" onPress={() => setEskalim(false)} />
                </View>
              </Seksioni>
            )}

            {eMia && kerkesa.statusi === 'DOCTOR_RESPONDED' && pergjigjjaPaKonfirmim && (
              <Butoni
                titulli="Konfirmo përgjigjen e mjekut"
                duke={veprimi === 'konfirmo'}
                onPress={() =>
                  void kryej(
                    'konfirmo',
                    () => infermieriKonfirmon(pergjigjjaPaKonfirmim.id),
                    'Përgjigjja u konfirmua. Vazhdo punën dhe përfundoje kur të jetë kryer.'
                  )
                }
              />
            )}

            {eMia && kerkesa.statusi === 'ESCALATED' && eskalimiAktiv && (
              <Text style={[stilet.muted, { textAlign: 'center' }]}>
                Në pritje të mjekut ({statusiEskalimit(c)[eskalimiAktiv.statusi].label.toLowerCase()}).
              </Text>
            )}
          </View>
        )}

        <Seksioni titulli="HISTORIKU">
          <Historiku historia={historia} emrat={emrat} />
        </Seksioni>
      </ScrollView>
    </SafeAreaView>
  );
}
