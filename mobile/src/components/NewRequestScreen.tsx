
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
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

import { supabase } from '../../lib/supabase';
import { Ikona, type EmriIkones } from '@/components/Ikona';
import { njofto } from '@/features/kujdesi/ui';
import { Radius } from '@/constants/theme';
import { useTema, type Ngjyrat } from '@/tema/tema';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiTekstit } from '@/i18n/teksti';

type Prioriteti = 'ulet' | 'normal' | 'larte';

type Props = {
  onSuccess: () => void;
  onCancel: () => void;
  dhomatEFundit?: string[];
  /** Lloji i zgjedhur nga butonat e shpejte te kryefaqes. */
  llojiFillestar?: string;
};

// Zgjedhje te shpejta: mbushin pershkrimin me nje prekje
const LLOJET: { id: EmriIkones; label: CelesiTekstit; tekst: CelesiTekstit }[] = [
  { id: 'pastrim', label: 'type_cleaning', tekst: 'desc_cleaning' },
  { id: 'carcafe', label: 'type_sheets', tekst: 'desc_sheets' },
  { id: 'derdhje', label: 'type_spill', tekst: 'desc_spill' },
  { id: 'mbeturina', label: 'type_trash', tekst: 'desc_trash' },
];

const PRIORITETET: { value: Prioriteti; label: CelesiTekstit }[] = [
  { value: 'ulet', label: 'prio_ulet' },
  { value: 'normal', label: 'prio_normal' },
  { value: 'larte', label: 'prio_larte' },
];

export default function NewRequestScreen({
  onSuccess,
  onCancel,
  dhomatEFundit = [],
  llojiFillestar,
}: Props) {
  const { t } = useGjuha();
  const { c } = useTema();
  const styles = useMemo(() => krijoStilet(c), [c]);
  const [dhoma, setDhoma] = useState('');
  const [pershkrimi, setPershkrimi] = useState(() => {
    const l = LLOJET.find((x) => x.id === llojiFillestar);
    return l ? t(l.tekst) : '';
  });
  const [prioriteti, setPrioriteti] =
    useState<Prioriteti>('normal');
  const [loading, setLoading] = useState(false);
  // Gabimi i validimit shfaqet nen fushen (Alert i react-native nuk shfaq asgje ne web).
  const [gabimi, setGabimi] = useState<{ fusha: 'dhoma' | 'pershkrimi'; teksti: string } | null>(null);

  const dergoKerkesen = async () => {
    if (!dhoma.trim()) {
      setGabimi({ fusha: 'dhoma', teksti: t('err_room') });
      return;
    }

    if (!pershkrimi.trim()) {
      setGabimi({ fusha: 'pershkrimi', teksti: t('err_desc') });
      return;
    }
    setGabimi(null);

    setLoading(true);

    try {
      const { error } = await supabase
        .from('kerkesat_pastrimit')
        .insert({
          dhoma: dhoma.trim(),
          pershkrimi: pershkrimi.trim(),
          prioriteti,
          statusi: 'ne_pritje',
        });

      if (error) {
        throw error;
      }

      setDhoma('');
      setPershkrimi('');
      setPrioriteti('normal');

      njofto(t('sent_title'), t('sent_body'));

      onSuccess();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Nuk u arrit të regjistrohej kërkesa.';

      njofto(t('send_failed'), message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topBar}>
          <Pressable
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            onPress={onCancel}
            disabled={loading}
            hitSlop={12}
          >
            <Ikona emri="prapa" ngjyra={c.text} />
          </Pressable>
          <Text style={[styles.title, { flex: 1 }]}>{t('new_title')}</Text>
          <ButoniTemes />
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.label}>{t('room_number')}</Text>
          <TextInput
            style={[styles.roomInput, dhoma.trim() !== '' && styles.roomInputActive]}
            placeholder="106"
            placeholderTextColor={c.placeholder}
            value={dhoma}
            onChangeText={(v) => {
              setDhoma(v);
              if (gabimi?.fusha === 'dhoma') setGabimi(null);
            }}
            autoCapitalize="none"
            maxLength={30}
            editable={!loading}
          />
          {gabimi?.fusha === 'dhoma' ? (
            <Text style={styles.fieldError} accessibilityRole="alert">
              {gabimi.teksti}
            </Text>
          ) : null}

          {dhomatEFundit.length > 0 && (
            <View style={styles.chipsRow}>
              <Text style={styles.chipsHint}>{t('recent')}</Text>
              {dhomatEFundit.map((d) => (
                <Pressable
                  key={d}
                  style={[styles.roomChip, dhoma === d && styles.roomChipActive]}
                  onPress={() => {
                    setDhoma(d);
                    if (gabimi?.fusha === 'dhoma') setGabimi(null);
                  }}
                  disabled={loading}
                >
                  <Text
                    style={[
                      styles.roomChipText,
                      dhoma === d && styles.roomChipTextActive,
                    ]}
                  >
                    {d}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          <Text style={styles.label}>{t('what_needed')}</Text>
          <View style={styles.typeGrid}>
            {LLOJET.map((lloji) => {
              const aktiv = pershkrimi === t(lloji.tekst);
              return (
                <Pressable
                  key={lloji.id}
                  style={({ pressed }) => [
                    styles.typeButton,
                    aktiv && styles.typeButtonActive,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => {
                    setPershkrimi(t(lloji.tekst));
                    if (gabimi?.fusha === 'pershkrimi') setGabimi(null);
                  }}
                  disabled={loading}
                >
                  <View style={[styles.typeIcon, aktiv && styles.typeIconActive]}>
                    <Ikona emri={lloji.id} ngjyra={aktiv ? '#FFFFFF' : c.accent} />
                  </View>
                  <Text style={[styles.typeText, aktiv && styles.typeTextActive]}>
                    {t(lloji.label)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>{t('description')}</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder={t('desc_ph')}
            placeholderTextColor={c.placeholder}
            value={pershkrimi}
            onChangeText={(v) => {
              setPershkrimi(v);
              if (gabimi?.fusha === 'pershkrimi') setGabimi(null);
            }}
            multiline
            textAlignVertical="top"
            maxLength={500}
            editable={!loading}
          />
          {gabimi?.fusha === 'pershkrimi' ? (
            <Text style={styles.fieldError} accessibilityRole="alert">
              {gabimi.teksti}
            </Text>
          ) : null}

          <Text style={styles.label}>{t('priority')}</Text>
          <View style={styles.segment}>
            {PRIORITETET.map((item) => {
              const aktiv = prioriteti === item.value;
              const urgjent = item.value === 'larte';
              return (
                <Pressable
                  key={item.value}
                  style={[
                    styles.segmentItem,
                    aktiv && (urgjent ? styles.segmentUrgent : styles.segmentActive),
                  ]}
                  onPress={() => setPrioriteti(item.value)}
                  disabled={loading}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      aktiv &&
                        (urgjent ? styles.segmentUrgentText : styles.segmentActiveText),
                    ]}
                  >
                    {urgjent ? '! ' : ''}
                    {t(item.label)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.submitButton,
              pressed && styles.pressed,
              loading && styles.disabled,
            ]}
            onPress={() => void dergoKerkesen()}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={c.onAccent} />
            ) : (
              <Text style={styles.submitText}>{t('send')}</Text>
            )}
          </Pressable>

          <Pressable
            style={styles.cancelButton}
            onPress={onCancel}
            disabled={loading}
          >
            <Text style={styles.cancelText}>{t('cancel')}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
    fieldError: { color: c.danger, fontSize: 14, fontWeight: '600', marginTop: 6 },
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 6,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    fontSize: 20,
    color: c.text,
    fontWeight: '700',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: c.text,
  },
  content: {
    padding: 18,
    paddingBottom: 40,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: c.textMuted,
    marginBottom: 8,
    marginTop: 6,
  },
  roomInput: {
    backgroundColor: c.surface,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: c.border,
    paddingVertical: 14,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    color: c.text,
    marginBottom: 10,
  },
  roomInputActive: {
    borderColor: c.accent,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  chipsHint: {
    fontSize: 13,
    color: c.textMuted,
    marginRight: 2,
  },
  roomChip: {
    backgroundColor: c.accentSoft,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  roomChipActive: {
    backgroundColor: c.accent,
  },
  roomChipText: {
    color: c.accent,
    fontWeight: '600',
    fontSize: 14,
  },
  roomChipTextActive: {
    color: c.onAccent,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  typeButton: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 92,
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: c.surface,
    padding: 12,
    borderRadius: Radius.md,
  },
  typeButtonActive: {
    backgroundColor: c.primary,
  },
  typeIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: c.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeIconActive: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  typeText: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text,
  },
  typeTextActive: {
    color: '#FFFFFF',
  },
  input: {
    backgroundColor: c.surface,
    borderRadius: Radius.md,
    padding: 14,
    fontSize: 16,
    marginBottom: 12,
    color: c.text,
  },
  textArea: {
    minHeight: 90,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: c.surface,
    borderRadius: Radius.md,
    padding: 4,
    gap: 4,
    marginBottom: 26,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: Radius.sm,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: c.accentSoft,
  },
  segmentUrgent: {
    backgroundColor: c.dangerSoft,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: c.textMuted,
  },
  segmentActiveText: {
    color: c.accent,
  },
  segmentUrgentText: {
    color: c.danger,
  },
  submitButton: {
    backgroundColor: c.accent,
    paddingVertical: 17,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  submitText: {
    color: c.onAccent,
    fontSize: 16,
    fontWeight: '700',
  },
  cancelButton: {
    padding: 16,
    alignItems: 'center',
  },
  cancelText: {
    color: c.textMuted,
    fontSize: 15,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.6,
  },
});
