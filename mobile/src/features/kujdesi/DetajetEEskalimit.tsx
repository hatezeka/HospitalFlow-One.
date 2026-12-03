import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTema } from '@/tema/tema';

import {
  merrDetajet,
  merrEmrat,
  merrEskalimet,
  mjekuPergjigjet,
  mjekuPranon,
  type DetajetEKerkeses,
  type Eskalimi,
} from './api';
import {
  KATEGORITE_E_PERGJIGJES,
  statusiEskalimit,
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

type KategoriaPergjigjes = (typeof KATEGORITE_E_PERGJIGJES)[number]['value'];

/** Rishikimi i eskalimit nga mjeku (DOC-13, DOC-14, DOC-16). */
export default function DetajetEEskalimit({
  eskalimiId,
  onKthehu,
}: {
  eskalimiId: string;
  onKthehu: () => void;
}) {
  const { c } = useTema();
  const stilet = useStilet();
  const [eskalimi, setEskalimi] = useState<Eskalimi | null>(null);
  const [detajet, setDetajet] = useState<DetajetEKerkeses | null>(null);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [veprimi, setVeprimi] = useState<string | null>(null);

  const [kategoria, setKategoria] = useState<KategoriaPergjigjes | null>(null);
  const [pergjigjja, setPergjigjja] = useState('');

  const ngarko = useCallback(async () => {
    setDuke(true);
    setGabim(null);
    try {
      const te = await merrEskalimet();
      const e = te.find((x) => x.id === eskalimiId);
      if (!e) throw new Error('Eskalimi nuk u gjet ose nuk është për ty.');
      setEskalimi(e);
      const d = await merrDetajet(e.kerkesa_id);
      setDetajet(d);
      setEmrat(await merrEmrat([e.infermieri_id, ...d.historia.map((h) => h.aktori_id)]));
    } catch (err) {
      setGabim(err instanceof Error ? err.message : 'Leximi dështoi.');
    } finally {
      setDuke(false);
    }
  }, [eskalimiId]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const kryej = async (emri: string, fn: () => Promise<unknown>, mesazhi: string) => {
    setVeprimi(emri);
    try {
      await fn();
      Alert.alert('U ruajt', mesazhi);
      await ngarko();
    } catch (err) {
      Alert.alert('Veprimi nuk u krye', err instanceof Error ? err.message : 'Provo përsëri.');
      await ngarko();
    } finally {
      setVeprimi(null);
    }
  };

  const dergoPergjigjen = () => {
    if (!kategoria) {
      Alert.alert('Zgjidh llojin', 'Zgjidh llojin e përgjigjes.');
      return;
    }
    if (pergjigjja.trim().length < 3) {
      Alert.alert('Shkruaj përgjigjen', 'Përgjigjja duhet të ketë të paktën 3 shkronja.');
      return;
    }
    Alert.alert(
      'Dërgo përgjigjen?',
      'Përgjigjja ruhet me emrin tënd dhe nuk mund të ndryshohet më vonë.',
      [
        { text: 'Jo', style: 'cancel' },
        {
          text: 'Po, dërgo',
          onPress: () =>
            void kryej(
              'pergjigju',
              () => mjekuPergjigjet(eskalimiId, kategoria, pergjigjja.trim()),
              'Përgjigjja iu dërgua infermierit.'
            ),
        },
      ]
    );
  };

  if (duke && !eskalimi) {
    return (
      <SafeAreaView style={stilet.container}>
        <KokaEDetajit titulli="Eskalimi" onKthehu={onKthehu} />
        <DukeNgarkuar />
      </SafeAreaView>
    );
  }

  if (gabim || !eskalimi || !detajet) {
    return (
      <SafeAreaView style={stilet.container}>
        <KokaEDetajit titulli="Eskalimi" onKthehu={onKthehu} />
        <Gabim mesazhi={gabim ?? 'Eskalimi nuk u gjet.'} onProvo={() => void ngarko()} />
      </SafeAreaView>
    );
  }

  const { kerkesa, historia, pergjigjet, konfirmimet } = detajet;
  const pe = statusiEskalimit(c)[eskalimi.statusi];
  const pergjigjetEKetij = pergjigjet.filter((p) => p.eskalimi_id === eskalimi.id);

  return (
    <SafeAreaView style={stilet.container}>
      <KokaEDetajit titulli={`Dhoma ${kerkesa.dhoma}`} onKthehu={onKthehu} />
      <ScrollView contentContainerStyle={stilet.scroll} keyboardShouldPersistTaps="handled">
        <Seksioni titulli="ESKALIMI">
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
            <Etiketa label={pe.label} fg={pe.fg} bg={pe.bg} />
            <Etiketa
              label={emriIPrioritetit(eskalimi.prioriteti)}
              fg={eskalimi.prioriteti === 'larte' ? c.danger : c.textMuted}
              bg={eskalimi.prioriteti === 'larte' ? c.dangerSoft : c.background}
            />
          </View>
          <Text style={stilet.muted}>Arsyeja e infermierit</Text>
          <Text style={stilet.body}>{eskalimi.arsyeja}</Text>
          <View style={stilet.gap} />
          <Rreshti label="Infermieri" vlera={emrat[eskalimi.infermieri_id] ?? 'Infermieri'} />
          <Rreshti label="Dërguar" vlera={oraEData(eskalimi.krijuar_me)} />
        </Seksioni>

        <Seksioni titulli="KËRKESA ORIGJINALE">
          <Text style={stilet.body}>{kerkesa.pershkrimi}</Text>
          <View style={stilet.gap} />
          <Rreshti label="Lloji" vlera={emriIKategorise(kerkesa.kategoria)} />
          <Rreshti label="Dhoma" vlera={kerkesa.dhoma} />
          {kerkesa.shtrati ? <Rreshti label="Shtrati" vlera={kerkesa.shtrati} /> : null}
          {kerkesa.pacienti_etiketa ? (
            <Rreshti label="Pacienti" vlera={kerkesa.pacienti_etiketa} />
          ) : null}
        </Seksioni>

        {pergjigjetEKetij.map((p) => {
          const k = konfirmimet.find((x) => x.pergjigjja_id === p.id);
          return (
            <Seksioni key={p.id} titulli="PËRGJIGJJA JOTE">
              <Text style={stilet.muted}>{emriIKategoriseSePergjigjes(p.kategoria)}</Text>
              <Text style={stilet.body}>{p.pergjigjja}</Text>
              <Text style={[stilet.muted, { fontSize: 12, marginTop: 6 }]}>
                {oraEData(p.krijuar_me)} ·{' '}
                {k ? `Infermieri e konfirmoi ${oraEData(k.konfirmuar_me)}` : 'Pret konfirmimin e infermierit'}
              </Text>
            </Seksioni>
          );
        })}

        {eskalimi.statusi === 'PENDING_REVIEW' && (
          <View style={{ marginBottom: 16 }}>
            <Butoni
              titulli="Prano rishikimin"
              duke={veprimi === 'prano'}
              onPress={() =>
                void kryej('prano', () => mjekuPranon(eskalimi.id), 'Rishikimi është tani nën përgjegjësinë tënde.')
              }
            />
          </View>
        )}

        {eskalimi.statusi === 'ACCEPTED' && (
          <Seksioni titulli="PËRGJIGJU INFERMIERIT">
            <Text style={stilet.label}>Lloji i përgjigjes</Text>
            <Zgjedhjet vlera={kategoria} opsionet={KATEGORITE_E_PERGJIGJES} onNdrysho={setKategoria} />
            <Text style={stilet.label}>Përgjigjja / udhëzimi</Text>
            <TextInput
              style={[stilet.input, stilet.textArea, { backgroundColor: c.background }]}
              placeholder="Shkruaj përgjigjen tënde profesionale"
              placeholderTextColor={c.placeholder}
              value={pergjigjja}
              onChangeText={setPergjigjja}
              multiline
              maxLength={2000}
            />
            <View style={{ marginTop: 14 }}>
              <Butoni titulli="Dërgo përgjigjen  ➤" duke={veprimi === 'pergjigju'} onPress={dergoPergjigjen} />
            </View>
          </Seksioni>
        )}

        <Seksioni titulli="HISTORIKU">
          <Historiku historia={historia} emrat={emrat} />
        </Seksioni>
      </ScrollView>
    </SafeAreaView>
  );
}
