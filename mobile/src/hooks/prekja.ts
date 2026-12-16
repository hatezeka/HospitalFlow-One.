import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** MF-07: nje prekje e lehte kur shtypet nje veprim (vetem ne telefon; ne web s'ka). */
export function prekje() {
  if (Platform.OS === 'web') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}
