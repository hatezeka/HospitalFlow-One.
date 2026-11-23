
import { useState } from 'react';
import {
  ActivityIndicator,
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

import { supabase } from '../../lib/supabase';
import { HF, Radius } from '@/constants/theme';

type Prioriteti = 'ulet' | 'normal' | 'larte';

type Props = {
  onSuccess: () => void;
  onCancel: () => void;
  dhomatEFundit?: string[];
};

// Zgjedhje te shpejta: mbushin pershkrimin me nje prekje
const LLOJET = [
  { simboli: '✦', label: 'Pastrim', tekst: 'Pastrim i plotë i dhomës' },
  { simboli: '▭', label: 'Çarçafë', tekst: 'Ndërrim i çarçafëve' },
  { simboli: '◍', label: 'Derdhje', tekst: 'Pastrim i një derdhjeje në dysheme' },
  { simboli: '⌫', label: 'Mbeturina', tekst: 'Zbrazje e mbeturinave' },
] as const;

const PRIORITETET = [
  { value: 'ulet', label: 'I ulët' },
  { value: 'normal', label: 'Normal' },
  { value: 'larte', label: 'I lartë' },
] as const;

export default function NewRequestScreen({
  onSuccess,
  onCancel,
  dhomatEFundit = [],
}: Props) {
  const [dhoma, setDhoma] = useState('');
  const [pershkrimi, setPershkrimi] = useState('');
  const [prioriteti, setPrioriteti] =
    useState<Prioriteti>('normal');
  const [loading, setLoading] = useState(false);

  const dergoKerkesen = async () => {
    if (!dhoma.trim()) {
      Alert.alert('Gabim', 'Shkruaj numrin e dhomës.');
      return;
    }

    if (!pershkrimi.trim()) {
      Alert.alert('Gabim', 'Zgjidh llojin ose shkruaj përshkrimin e pastrimit.');
      return;
    }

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

      Alert.alert('Sukses', 'Kërkesa u regjistrua me sukses!');

      onSuccess();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Nuk u arrit të regjistrohej kërkesa.';

      Alert.alert('Gabim gjatë regjistrimit', message);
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
            hitSlop={8}
          >
            <Text style={styles.backText}>←</Text>
          </Pressable>
          <Text style={styles.title}>Kërkesë e re</Text>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.label}>Numri i dhomës</Text>
          <TextInput
            style={[styles.roomInput, dhoma.trim() !== '' && styles.roomInputActive]}
            placeholder="106"
            placeholderTextColor={HF.placeholder}
            value={dhoma}
            onChangeText={setDhoma}
            autoCapitalize="none"
            maxLength={30}
            editable={!loading}
          />

          {dhomatEFundit.length > 0 && (
            <View style={styles.chipsRow}>
              <Text style={styles.chipsHint}>Së fundi:</Text>
              {dhomatEFundit.map((d) => (
                <Pressable
                  key={d}
                  style={[styles.roomChip, dhoma === d && styles.roomChipActive]}
                  onPress={() => setDhoma(d)}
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

          <Text style={styles.label}>Çfarë duhet?</Text>
          <View style={styles.typeGrid}>
            {LLOJET.map((lloji) => {
              const aktiv = pershkrimi === lloji.tekst;
              return (
                <Pressable
                  key={lloji.label}
                  style={({ pressed }) => [
                    styles.typeButton,
                    aktiv && styles.typeButtonActive,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => setPershkrimi(lloji.tekst)}
                  disabled={loading}
                >
                  <Text style={[styles.typeSymbol, aktiv && styles.typeTextActive]}>
                    {lloji.simboli}
                  </Text>
                  <Text style={[styles.typeText, aktiv && styles.typeTextActive]}>
                    {lloji.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Përshkrimi</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Zgjidh më lart ose shkruaj vetë..."
            placeholderTextColor={HF.placeholder}
            value={pershkrimi}
            onChangeText={setPershkrimi}
            multiline
            textAlignVertical="top"
            maxLength={500}
            editable={!loading}
          />

          <Text style={styles.label}>Prioriteti</Text>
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
                    {item.label}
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
              <ActivityIndicator color={HF.onAccent} />
            ) : (
              <Text style={styles.submitText}>Dërgo kërkesën  ➤</Text>
            )}
          </Pressable>

          <Pressable
            style={styles.cancelButton}
            onPress={onCancel}
            disabled={loading}
          >
            <Text style={styles.cancelText}>Anulo</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: HF.background,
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
    backgroundColor: HF.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    fontSize: 20,
    color: HF.text,
    fontWeight: '700',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: HF.text,
  },
  content: {
    padding: 18,
    paddingBottom: 40,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: HF.textMuted,
    marginBottom: 8,
    marginTop: 6,
  },
  roomInput: {
    backgroundColor: HF.surface,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: HF.border,
    paddingVertical: 14,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    color: HF.text,
    marginBottom: 10,
  },
  roomInputActive: {
    borderColor: HF.accent,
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
    color: HF.textMuted,
    marginRight: 2,
  },
  roomChip: {
    backgroundColor: HF.accentSoft,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  roomChipActive: {
    backgroundColor: HF.accent,
  },
  roomChipText: {
    color: HF.accent,
    fontWeight: '600',
    fontSize: 14,
  },
  roomChipTextActive: {
    color: HF.onAccent,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: HF.surface,
    paddingVertical: 14,
    borderRadius: Radius.md,
  },
  typeButtonActive: {
    backgroundColor: HF.primary,
  },
  typeSymbol: {
    fontSize: 16,
    color: HF.accent,
  },
  typeText: {
    fontSize: 15,
    fontWeight: '600',
    color: HF.text,
  },
  typeTextActive: {
    color: '#FFFFFF',
  },
  input: {
    backgroundColor: HF.surface,
    borderRadius: Radius.md,
    padding: 14,
    fontSize: 16,
    marginBottom: 12,
    color: HF.text,
  },
  textArea: {
    minHeight: 90,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: HF.surface,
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
    backgroundColor: HF.accentSoft,
  },
  segmentUrgent: {
    backgroundColor: HF.dangerSoft,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: HF.textMuted,
  },
  segmentActiveText: {
    color: HF.accent,
  },
  segmentUrgentText: {
    color: HF.danger,
  },
  submitButton: {
    backgroundColor: HF.accent,
    paddingVertical: 17,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  submitText: {
    color: HF.onAccent,
    fontSize: 16,
    fontWeight: '700',
  },
  cancelButton: {
    padding: 16,
    alignItems: 'center',
  },
  cancelText: {
    color: HF.textMuted,
    fontSize: 15,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.6,
  },
});
