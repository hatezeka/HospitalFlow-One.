import { useMemo, useState } from 'react';
import {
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
import { SymbolView } from 'expo-symbols';

import { Radius } from '@/constants/theme';
import { useGjuha } from '@/i18n/gjuha';
import { useTema, type Ngjyrat } from '@/tema/tema';

import { celesIRi, krijoKerkese, type Prioriteti } from './api';
import { useEtiketat } from './etiketat';
import { Butoni, KokaEDetajit, Zgjedhjet, njofto, useStilet } from './ui';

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
  const { t } = useGjuha();
  const { kategorite, prioritetet } = useEtiketat();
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
      njofto(t('m5_missing_type'), t('m5_pick_help'));
      return;
    }
    if (!dhoma.trim()) {
      njofto(t('m5_missing_room'), t('m5_write_room'));
      return;
    }
    const teksti =
      pershkrimi.trim() || kategorite.find((k) => k.value === kategoria)?.label || '';
    if (teksti.length < 3) {
      njofto(t('m5_missing_desc'), t('m5_write_desc'));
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
      njofto(t('m5_req_sent'), t('m5_req_sent_body'));
      onSukses();
    } catch (e) {
      njofto(t('m5_req_failed'), e instanceof Error ? e.message : t('m5_try_again'));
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
          titulli={ngaStafi ? t('m5_new_title') : t('m5_ask_help_title')}
          onKthehu={onAnulo}
        />
        <ScrollView contentContainerStyle={stilet.scroll} keyboardShouldPersistTaps="handled">
          <Text style={stilet.label}>{t('m5_what_needed')}</Text>
          <View style={s.grid}>
            {kategorite.map((k) => {
              const aktiv = k.value === kategoria;
              return (
                <Pressable
                  key={k.value}
                  style={({ pressed }) => [s.tile, aktiv && s.tileActive, pressed && s.pressed]}
                  onPress={() => setKategoria(k.value)}
                  disabled={duke}
                >
                  <View style={[s.tileIcon, aktiv && s.tileIconActive]}>
                    <SymbolView
                      name={k.ikona}
                      size={18}
                      tintColor={aktiv ? '#FFFFFF' : c.accent}
                      weight="medium"
                    />
                  </View>
                  <Text style={[s.tileText, aktiv && s.tileTextActive]}>{k.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={s.row}>
            <View style={s.col}>
              <Text style={stilet.label}>{t('m5_room')}</Text>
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
              <Text style={stilet.label}>{t('m5_bed_opt')}</Text>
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
              <Text style={stilet.label}>{t('m5_patient_label')}</Text>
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
              <Text style={s.hint}>{t('m5_no_real_names')}</Text>
            </>
          )}

          <Text style={stilet.label}>{t('m5_desc_opt')}</Text>
          <TextInput
            style={[stilet.input, stilet.textArea]}
            placeholder={t('m5_desc_ph')}
            placeholderTextColor={c.placeholder}
            value={pershkrimi}
            onChangeText={setPershkrimi}
            multiline
            maxLength={500}
            editable={!duke}
          />

          <Text style={stilet.label}>{t('m5_priority')}</Text>
          <Zgjedhjet vlera={prioriteti} opsionet={prioritetet} onNdrysho={setPrioriteti} />

          <View style={s.submit}>
            <Butoni titulli={t('m5_send_request')} onPress={() => void dergo()} duke={duke} />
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
    minHeight: 92,
    backgroundColor: c.surface,
    borderRadius: Radius.md,
    padding: 12,
    alignItems: 'flex-start',
    gap: 10,
  },
  tileActive: { backgroundColor: c.primary },
  tileIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: c.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileIconActive: { backgroundColor: 'rgba(255,255,255,0.16)' },
  tileText: { alignSelf: 'stretch', fontSize: 14, fontWeight: '600', color: c.text },
  tileTextActive: { color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
  row: { flexDirection: 'row', gap: 10 },
  col: { flex: 1 },
  big: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  hint: { fontSize: 12, color: c.textMuted, marginTop: 6 },
  submit: { marginTop: 24 },
});
