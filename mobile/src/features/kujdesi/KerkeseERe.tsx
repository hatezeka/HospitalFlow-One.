import { useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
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
import type { SherbimiIZgjedhur } from './KujdesiApp';
import { Butoni, KokaEDetajit, Zgjedhjet, njofto, useStilet } from './ui';

const CELESI_DHOMES = 'hf_dhoma_fundit';

function dhomaEFundit(): string {
  try {
    return localStorage.getItem(CELESI_DHOMES) ?? '';
  } catch {
    return '';
  }
}

/**
 * Kerkese e re per asistence (NU-02 / Workflow A).
 * Perdoret nga pacienti (One Click) dhe nga stafi ne emer te pacientit.
 */
export default function KerkeseERe({
  ngaStafi,
  sherbimi,
  onAnulo,
  onSukses,
}: {
  ngaStafi: boolean;
  sherbimi?: SherbimiIZgjedhur;
  onAnulo: () => void;
  onSukses: () => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { kategorite, prioritetet } = useEtiketat();
  const stilet = useStilet();
  const s = useMemo(() => krijoS(c), [c]);
  const [kategoria, setKategoria] = useState<string | null>(sherbimi?.kategoria ?? null);
  const [dhoma, setDhoma] = useState(dhomaEFundit);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Kur hapet tastiera, fusha e pershkrimit shtyhet lart qe teksti te duket.
  const shfaqFushen = () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250);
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
    const shenimi = pershkrimi.trim();
    const baza = sherbimi?.pershkrimi ?? '';
    const teksti =
      (baza && shenimi ? `${baza} — ${shenimi}` : baza || shenimi) ||
      kategorite.find((k) => k.value === kategoria)?.label ||
      '';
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
      try {
        localStorage.setItem(CELESI_DHOMES, dhoma.trim());
      } catch {
        // Dhoma thjesht nuk mbahet mend.
      }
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
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <KokaEDetajit
          titulli={sherbimi?.titulli ?? (ngaStafi ? t('m5_new_title') : t('m5_ask_help_title'))}
          onKthehu={onAnulo}
        />
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {!sherbimi && (
            <>
              <Text style={s.label}>{t('m5_what_needed')}</Text>
              <View style={s.grid}>
                {kategorite.map((k) => {
                  const aktiv = k.value === kategoria;
                  return (
                    <Pressable
                      key={k.value}
                      style={({ pressed }) => [s.tile, aktiv && s.tileActive, pressed && s.pressed]}
                      onPress={() => setKategoria(k.value)}
                      disabled={duke}
                      accessibilityRole="button"
                      accessibilityState={{ selected: aktiv }}
                    >
                      <SymbolView
                        name={k.ikona}
                        size={18}
                        tintColor={aktiv ? '#FFFFFF' : c.accent}
                        weight="medium"
                      />
                      <Text style={[s.tileText, aktiv && s.tileTextActive]}>{k.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          <View style={s.row}>
            <View style={s.col}>
              <Text style={s.label} numberOfLines={1}>{t('m5_room')}</Text>
              <TextInput
                style={[stilet.input, s.input, s.big]}
                placeholder="106"
                placeholderTextColor={c.placeholder}
                value={dhoma}
                onChangeText={setDhoma}
                maxLength={30}
                editable={!duke}
              />
            </View>
            <View style={s.col}>
              <Text style={s.label} numberOfLines={1}>{t('m5_bed_opt')}</Text>
              <TextInput
                style={[stilet.input, s.input, s.big]}
                placeholder="B"
                placeholderTextColor={c.placeholder}
                value={shtrati}
                onChangeText={setShtrati}
                maxLength={20}
                editable={!duke}
              />
            </View>
            {ngaStafi && (
              <View style={s.col}>
                <Text style={s.label} numberOfLines={1}>{t('m5_patient_label')}</Text>
                <TextInput
                  style={[stilet.input, s.input, s.big]}
                  placeholder="P-104"
                  placeholderTextColor={c.placeholder}
                  value={pacienti}
                  onChangeText={setPacienti}
                  maxLength={60}
                  autoCapitalize="characters"
                  editable={!duke}
                />
              </View>
            )}
          </View>
          {ngaStafi && <Text style={s.hint}>{t('m5_no_real_names')}</Text>}

          {ngaStafi && (
            <>
              <Text style={s.label}>{t('m5_priority')}</Text>
              <Zgjedhjet vlera={prioriteti} opsionet={prioritetet} onNdrysho={setPrioriteti} />
            </>
          )}

          <Text style={s.label}>{sherbimi ? t('m5_note_opt') : t('m5_desc_opt')}</Text>
          <TextInput
            style={[stilet.input, s.input, s.area]}
            placeholder={t('m5_desc_ph')}
            placeholderTextColor={c.placeholder}
            value={pershkrimi}
            onChangeText={setPershkrimi}
            onFocus={shfaqFushen}
            multiline
            maxLength={500}
            editable={!duke}
          />
        </ScrollView>

        <View style={s.footer}>
          <Butoni titulli={t('m5_send_request')} onPress={() => void dergo()} duke={duke} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const krijoS = (c: Ngjyrat) =>
  StyleSheet.create({
    scroll: { padding: 16, paddingBottom: 24 },
    label: { fontSize: 13, fontWeight: '600', color: c.textMuted, marginBottom: 6, marginTop: 12 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tile: {
      flexBasis: '30%',
      flexGrow: 1,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: Radius.md,
      paddingVertical: 9,
      paddingHorizontal: 10,
      alignItems: 'flex-start',
      gap: 6,
    },
    tileActive: { backgroundColor: c.primary, borderColor: c.primary },
    tileText: { alignSelf: 'stretch', fontSize: 13, fontWeight: '600', color: c.text },
    tileTextActive: { color: '#FFFFFF' },
    pressed: { opacity: 0.85 },
    row: { flexDirection: 'row', gap: 8 },
    col: { flex: 1 },
    input: { paddingVertical: 10 },
    big: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
    area: { minHeight: 72, textAlignVertical: 'top' },
    hint: { fontSize: 12, color: c.textMuted, marginTop: 6 },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 14,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.background,
    },
  });
