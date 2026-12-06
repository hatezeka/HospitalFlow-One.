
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

import { getSupabase } from '../../lib/supabase';

type Prioriteti = 'ulet' | 'normal' | 'larte';

type Props = {
  onSuccess: () => void;
  onCancel: () => void;
};

export default function NewRequestScreen({
  onSuccess,
  onCancel,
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
      Alert.alert('Gabim', 'Shkruaj përshkrimin e pastrimit.');
      return;
    }

    setLoading(true);

    try {
      const { error } = await getSupabase()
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

      Alert.alert(
        'Sukses',
        'Kërkesa u regjistrua me sukses!'
      );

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
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>Kërkesë e re</Text>
          <Text style={styles.subtitle}>
            Regjistro një kërkesë për pastrimin e dhomës
          </Text>

          <Text style={styles.label}>Numri i dhomës</Text>
          <TextInput
            style={styles.input}
            placeholder="P.sh. 106"
            value={dhoma}
            onChangeText={setDhoma}
            autoCapitalize="none"
            maxLength={30}
          />

          <Text style={styles.label}>Përshkrimi</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="P.sh. Pastrim urgjent i dhomës"
            value={pershkrimi}
            onChangeText={setPershkrimi}
            multiline
            textAlignVertical="top"
            maxLength={500}
          />

          <Text style={styles.label}>Prioriteti</Text>

          <View style={styles.priorityRow}>
            {(
              [
                { value: 'ulet', label: 'I ulët' },
                { value: 'normal', label: 'Normal' },
                { value: 'larte', label: 'I lartë' },
              ] as const
            ).map((item) => (
              <Pressable
                key={item.value}
                style={[
                  styles.priorityButton,
                  prioriteti === item.value &&
                    styles.prioritySelected,
                ]}
                onPress={() => setPrioriteti(item.value)}
              >
                <Text
                  style={[
                    styles.priorityText,
                    prioriteti === item.value &&
                      styles.prioritySelectedText,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={[styles.submitButton, loading && styles.disabled]}
            onPress={() => void dergoKerkesen()}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitText}>
                Dërgo kërkesën
              </Text>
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
    backgroundColor: '#F4F7F6',
  },
  content: {
    padding: 24,
    paddingBottom: 40,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#087F5B',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    color: '#64748B',
    marginBottom: 28,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    marginBottom: 22,
    color: '#0F172A',
  },
  textArea: {
    minHeight: 120,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 30,
  },
  priorityButton: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  prioritySelected: {
    backgroundColor: '#087F5B',
    borderColor: '#087F5B',
  },
  priorityText: {
    fontSize: 14,
    color: '#334155',
    fontWeight: '600',
  },
  prioritySelectedText: {
    color: '#FFFFFF',
  },
  submitButton: {
    backgroundColor: '#087F5B',
    padding: 17,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  cancelButton: {
    padding: 18,
    alignItems: 'center',
  },
  cancelText: {
    color: '#64748B',
    fontSize: 15,
  },
  disabled: {
    opacity: 0.6,
  },
});
