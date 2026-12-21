import { Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema } from '@/tema/tema';

import type { StatusiIFurnizimit } from './api';

/** Ngjyra e statusit te furnizimit (e njejta te barnatorja, mjeku dhe infermierja). */
export function useNgjyraEFurnizimit() {
  const { c } = useTema();
  return (st: StatusiIFurnizimit): { fg: string; bg: string } =>
    st === 'KERKUAR'
      ? { fg: c.warning, bg: c.warningSoft }
      : st === 'NE_PERGATITJE' || st === 'GATI'
        ? { fg: c.info, bg: c.infoSoft }
        : st === 'DERGUAR'
          ? { fg: c.accent, bg: c.accentSoft }
          : st === 'MARRE'
            ? { fg: c.success, bg: c.successSoft }
            : st === 'NUK_KA'
              ? { fg: c.danger, bg: c.dangerSoft }
              : { fg: c.textMuted, bg: c.surfaceAlt };
}

export function StatusiIFurnizimitEtiketa({ statusi, meBarnatoren = false }: { statusi: StatusiIFurnizimit; meBarnatoren?: boolean }) {
  const { t } = useGjuha();
  const { fg, bg } = useNgjyraEFurnizimit()(statusi);
  const emri = t(`m35_st_${statusi}` as CelesiM5);
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{meBarnatoren ? t('m35_supply', { statusi: emri }) : emri}</Text>
    </View>
  );
}

/** Ora "HH:MM" sipas pajisjes. */
export function ora(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
