import { Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { useLokacionet } from '../lokacionet/useLokacionet';
import type { Kerkesa } from './api';
import { Butoni, Etiketa } from './ui';

const ora = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * M32: vendi i kerkeses urgjente me burimin e vet. "Dhoma e caktuar" eshte dhoma e shtratit
 * nga pranimi, jo pozicion live; "QR" eshte vendi qe pacienti konfirmoi duke skanuar kodin,
 * me oren e konfirmimit. Asgje nuk vjen nga GPS dhe asgje nuk supozohet.
 */
export function VendiIKerkeses({ kerkesa, onHarta }: { kerkesa: Kerkesa; onHarta?: (dhoma: string) => void }) {
  const { c } = useTema();
  const { t } = useGjuha();
  const vendet = useLokacionet();
  if (!kerkesa.vendi_burimi) return null;
  const vendi = vendet.find((v) => v.id === kerkesa.vendi_lokacioni_id) ?? null;
  const eshteQR = kerkesa.vendi_burimi === 'QR';
  const emri = vendi?.emri ?? (eshteQR ? t('m32_unknown_place') : kerkesa.dhoma);
  const dhomaPerHarte = vendi?.lloji === 'DHOMA' ? vendi.kodi : !eshteQR ? kerkesa.dhoma : null;

  return (
    <View style={{ gap: 6, marginTop: 6 }} accessibilityRole="summary">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>{t('m32_place', { emri })}</Text>
        <Etiketa
          label={eshteQR ? t('m32_src_qr', { ora: ora(kerkesa.vendi_konfirmuar_me as string) }) : t('m32_src_room')}
          fg={eshteQR ? c.success : c.warning}
          bg={eshteQR ? c.successSoft : c.warningSoft}
        />
      </View>
      <Text style={{ color: c.textMuted, fontSize: 13 }}>{t(eshteQR ? 'm32_note_qr' : 'm32_note_room')}</Text>
      {onHarta && dhomaPerHarte ? (
        <Butoni titulli={t('m30_open_map')} lloji="dytesor" kerkonLidhje={false} onPress={() => onHarta(dhomaPerHarte)} />
      ) : null}
    </View>
  );
}
