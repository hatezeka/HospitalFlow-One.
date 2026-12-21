import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { konfirmoVendinEUrgjences } from '../dokumentimi/api';
import { njofto } from '../kujdesi/ui';

/**
 * M32: pas "Kërko ndihmë tani", pacienti qe nuk eshte ne shtrat mund te konfirmoje me QR
 * ku ndodhet. Pa QR, stafi sheh dhomen e shtratit te shenuar "jo pozicion live".
 */
export function VendiIUrgjences() {
  const { c } = useTema();
  const { t } = useGjuha();
  const [kodi, setKodi] = useState('');
  const [konfirmuar, setKonfirmuar] = useState<string | null>(null);
  const [duke, setDuke] = useState(false);

  const konfirmo = async () => {
    if (!kodi.trim() || duke) return;
    setDuke(true);
    try {
      const r = await konfirmoVendinEUrgjences(kodi.trim());
      setKonfirmuar(r.emri);
      setKodi('');
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  if (konfirmuar) {
    return (
      <Text style={{ color: c.success, fontWeight: '700' }} accessibilityRole="alert">
        {t('m32_pat_confirmed', { emri: konfirmuar })}
      </Text>
    );
  }
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.textMuted, fontSize: 14 }}>{t('m32_pat_hint')}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          value={kodi}
          onChangeText={setKodi}
          onSubmitEditing={() => void konfirmo()}
          placeholder={t('m30_qr_ph')}
          placeholderTextColor={c.textFaint}
          accessibilityLabel={t('m32_pat_hint')}
          autoCapitalize="characters"
          style={{ flex: 1, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, color: c.text }}
        />
        <Pressable
          onPress={() => void konfirmo()}
          disabled={duke}
          accessibilityRole="button"
          style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', opacity: duke ? 0.6 : 1 }}
        >
          <Text style={{ color: c.text, fontWeight: '700' }}>{t('m32_pat_confirm')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
