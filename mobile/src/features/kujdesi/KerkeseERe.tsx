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

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import { useTema, type Ngjyrat } from '@/tema/tema';

import { celesIRi, krijoKerkese, type Prioriteti } from './api';
import { useEtiketat } from './etiketat';
import type { SherbimiIZgjedhur } from './KujdesiApp';
import { Butoni, KokaEDetajit, njofto, useStilet } from './ui';

const CELESI_DHOMES = 'hf_dhoma_fundit';

function dhomaEFundit(): string {
  try {
    return localStorage.getItem(CELESI_DHOMES) ?? '';
  } catch {
    return '';
  }
}

/**
 * Kerkese e re per asistence (NU-02 / Workflow A), e krijuar nga stafi.
 * Nuk ruan te dhena pacienti: vetem dhome, shtrat, kategori, pershkrim dhe prioritet.
 */
export default function KerkeseERe({
  sherbimi,
  onAnulo,
  onSukses,
}: {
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
    <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
      <KeyboardAvoidingView
        style={stilet.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <KokaEDetajit
          titulli={sherbimi?.titulli ?? t('m5_new_title')}
          onKthehu={onAnulo}
        />
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {!sherbimi && (
            <View style={s.card}>
              <Text style={s.cardTitle}>{t('m5_what_needed')}</Text>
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
                      <View style={[s.tileIcon, aktiv && s.tileIconActive]}>
                        <SymbolView
                          name={k.ikona}
                          size={20}
                          tintColor={aktiv ? '#FFFFFF' : c.accent}
                          weight="medium"
                        />
                      </View>
                      <Text style={[s.tileText, aktiv && s.tileTextActive]} numberOfLines={2}>
                        {k.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          <View style={s.card}>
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
            </View>
            <View style={s.hintBox}>
              <Ikona emri="info" ngjyra={c.warning} madhesia={16} />
              <Text style={s.hint}>{t('m5_no_real_names')}</Text>
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>{t('m5_priority')}</Text>
            <View style={s.prioRow}>
              {prioritetet.map((o) => {
                const aktiv = o.value === prioriteti;
                const ngjyra =
                  o.value === 'larte' ? c.danger : o.value === 'ulet' ? c.textMuted : c.accent;
                return (
                  <Pressable
                    key={o.value}
                    style={({ pressed }) => [
                      s.prio,
                      aktiv && { backgroundColor: ngjyra, borderColor: ngjyra },
                      pressed && s.pressed,
                    ]}
                    onPress={() => setPrioriteti(o.value)}
                    disabled={duke}
                    accessibilityRole="button"
                    accessibilityState={{ selected: aktiv }}
                  >
                    <View style={[s.prioDot, { backgroundColor: aktiv ? '#FFFFFF' : ngjyra }]} />
                    <Text style={[s.prioText, aktiv && s.prioTextActive]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>{sherbimi ? t('m5_note_opt') : t('m5_desc_opt')}</Text>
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
            <Text style={s.counter}>{pershkrimi.length}/500</Text>
          </View>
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
    scroll: { padding: 16, paddingBottom: 24, gap: 12 },
    card: {
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      shadowColor: c.shadow,
      shadowOpacity: 0.05,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    cardTitle: { fontSize: 15, fontWeight: '700', color: c.text, marginBottom: 12 },
    label: { fontSize: 13, fontWeight: '600', color: c.textMuted, marginBottom: 6 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: {
      width: '31.5%',
      backgroundColor: c.surfaceAlt,
      borderWidth: 1.5,
      borderColor: c.borderSoft,
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: 6,
      alignItems: 'center',
      gap: 7,
    },
    tileActive: { backgroundColor: c.accentSoft, borderColor: c.accent },
    tileIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileIconActive: { backgroundColor: c.accent },
    tileText: { fontSize: 12.5, fontWeight: '600', color: c.text, textAlign: 'center' },
    tileTextActive: { color: c.accent },
    pressed: { opacity: 0.85 },
    row: { flexDirection: 'row', gap: 10 },
    col: { flex: 1 },
    input: { paddingVertical: 10 },
    big: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
    area: { minHeight: 90, textAlignVertical: 'top' },
    hintBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      marginTop: 12,
      padding: 10,
      borderRadius: 12,
      backgroundColor: c.warningSoft,
    },
    hint: { flex: 1, fontSize: 12.5, color: c.text, lineHeight: 18 },
    prioRow: { flexDirection: 'row', gap: 8 },
    prio: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingVertical: 11,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    prioDot: { width: 8, height: 8, borderRadius: 4 },
    prioText: { fontSize: 14, fontWeight: '600', color: c.text },
    prioTextActive: { color: '#FFFFFF' },
    counter: { alignSelf: 'flex-end', fontSize: 11, color: c.textFaint, marginTop: 6 },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 14,
      backgroundColor: c.background,
    },
  });
