import { useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Radius } from '@/constants/theme';
import { useTema, type Ngjyrat } from '@/tema/tema';

import { celesIRi, krijoKerkese, type Prioriteti } from './api';
import { KATEGORITE, PRIORITETET } from './etiketat';
import { Butoni, KokaEDetajit, Zgjedhjet, useStilet } from './ui';

/**
 * Kerkese e re per asistence (NU-02 / Workflow A).
 * Perdoret nga pacienti (One Click) dhe nga stafi ne emer te pacientit.
 */
export default function KerkeseERe({
  ngaStafi,
  onAnulo,
  onSukses,
}: {
  ngaStafi: boolean;
  onAnulo: () => void;
  onSukses: () => void;
}) {
  const { c } = useTema();
  const stilet = useStilet();
  const s = useMemo(() => krijoS(c), [c]);
  const [kategoria, setKategoria] = useState<string | null>(null);
  const [dhoma, setDhoma] = useState('');
  const [shtrati, setShtrati] = useState('');
  const [pacienti, setPacienti] = useState('');
  const [pershkrimi, setPershkrimi] = useState('');
  const [prioriteti, setPrioriteti] = useState<Prioriteti>('normal');
  const [duke, setDuke] = useState(false);
  // I njejti celes ruhet per kete formular: nese dergimi perseritet pas
  // nje gabimi rrjeti, serveri nuk krijon kerkese te dyfishte.
  const [celesi] = useState(celesIRi);

  const dergo = async () => {
    if (!kategoria) {
      Alert.alert('Mungon lloji', 'Zgjidh llojin e ndihmës.');
      return;
    }
    if (!dhoma.trim()) {
      Alert.alert('Mungon dhoma', 'Shkruaj numrin e dhomës.');
      return;
    }
    const teksti =
      pershkrimi.trim() || KATEGORITE.find((k) => k.value === kategoria)?.label || '';
    if (teksti.length < 3) {
      Alert.alert('Mungon përshkrimi', 'Shkruaj një përshkrim të shkurtër.');
      return;
    }

    setDuke(true);
    try {
      await krijoKerkese({
        kategoria,
        dhoma: dhoma.trim(),
        pershkrimi: teksti,
        prioriteti,
        shtrati: shtrati.trim() || undefined,
        pacienti: ngaStafi ? pacienti.trim() || undefined : undefined,
        idempotence: celesi,
      });
      Alert.alert('Kërkesa u dërgua', 'Infermierët e shohin tani në listë.');
      onSukses();
    } catch (e) {
      Alert.alert('Kërkesa nuk u dërgua', e instanceof Error ? e.message : 'Provo përsëri.');
    } finally {
      setDuke(false);
    }
  };

  return (
    <SafeAreaView style={stilet.container}>
      <KeyboardAvoidingView
        style={stilet.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <KokaEDetajit
          titulli={ngaStafi ? 'Kërkesë e re' : 'Kërko ndihmë'}
          onKthehu={onAnulo}
        />
        <ScrollView contentContainerStyle={stilet.scroll} keyboardShouldPersistTaps="handled">
          <Text style={stilet.label}>Çfarë nevojitet?</Text>
          <View style={s.grid}>
            {KATEGORITE.map((k) => {
              const aktiv = k.value === kategoria;
              return (
                <Pressable
                  key={k.value}
                  style={({ pressed }) => [s.tile, aktiv && s.tileActive, pressed && s.pressed]}
                  onPress={() => setKategoria(k.value)}
                  disabled={duke}
                >
                  <Text style={[s.tileSymbol, aktiv && s.tileTextActive]}>{k.simboli}</Text>
                  <Text style={[s.tileText, aktiv && s.tileTextActive]}>{k.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={s.row}>
            <View style={s.col}>
              <Text style={stilet.label}>Dhoma</Text>
              <TextInput
                style={[stilet.input, s.big]}
                placeholder="106"
                placeholderTextColor={c.placeholder}
                value={dhoma}
                onChangeText={setDhoma}
                maxLength={30}
                editable={!duke}
              />
            </View>
            <View style={s.col}>
              <Text style={stilet.label}>Shtrati (opsional)</Text>
              <TextInput
                style={[stilet.input, s.big]}
                placeholder="B"
                placeholderTextColor={c.placeholder}
                value={shtrati}
                onChangeText={setShtrati}
                maxLength={20}
                editable={!duke}
              />
            </View>
          </View>

          {ngaStafi && (
            <>
              <Text style={stilet.label}>Pacienti (vetëm etiketë testuese)</Text>
              <TextInput
                style={stilet.input}
                placeholder="P-104"
                placeholderTextColor={c.placeholder}
                value={pacienti}
                onChangeText={setPacienti}
                maxLength={60}
                autoCapitalize="characters"
                editable={!duke}
              />
              <Text style={s.hint}>Mos shkruaj emra realë pacientësh.</Text>
            </>
          )}

          <Text style={stilet.label}>Përshkrimi (opsional)</Text>
          <TextInput
            style={[stilet.input, stilet.textArea]}
            placeholder="P.sh. Pacienti kërkon ndihmë për t'u ngritur"
            placeholderTextColor={c.placeholder}
            value={pershkrimi}
            onChangeText={setPershkrimi}
            multiline
            maxLength={500}
            editable={!duke}
          />

          <Text style={stilet.label}>Prioriteti</Text>
          <Zgjedhjet vlera={prioriteti} opsionet={PRIORITETET} onNdrysho={setPrioriteti} />

          <View style={s.submit}>
            <Butoni titulli="Dërgo kërkesën  ➤" onPress={() => void dergo()} duke={duke} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const krijoS = (c: Ngjyrat) =>
  StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: c.surface,
    borderRadius: Radius.md,
    paddingVertical: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tileActive: { backgroundColor: c.primary },
  tileSymbol: { fontSize: 16, color: c.accent, width: 20, textAlign: 'center' },
  tileText: { fontSize: 14, fontWeight: '600', color: c.text, flexShrink: 1 },
  tileTextActive: { color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
  row: { flexDirection: 'row', gap: 10 },
  col: { flex: 1 },
  big: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  hint: { fontSize: 12, color: c.textMuted, marginTop: 6 },
  submit: { marginTop: 24 },
});
