import { Pressable, Text, View } from 'react-native';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { usePressGuard } from '@/hooks/use-press-guard';
import type { Ngjyrat } from '@/tema/tema';

import { useStiletEKarteles } from '../kartela/stilet';
import type { KategoriaERadhes } from './api';

export type VeprimIShpejte = { celesi: string; label: string; ikona: EmriIkones; onPress: () => void };

function ButoniIVeprimit({ v }: { v: VeprimIShpejte }) {
  const { s, c } = useStiletEKarteles();
  const roja = usePressGuard(v.onPress, { cooldownMs: 600 });
  return (
    <Pressable
      onPress={roja.onPress}
      accessibilityRole="button"
      accessibilityLabel={v.label}
      style={({ pressed }) => [
        s.card,
        { flex: 1, minWidth: 72, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, gap: 6 },
        pressed && { opacity: 0.8 },
      ]}
    >
      <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft }}>
        <Ikona emri={v.ikona} ngjyra={c.accent} madhesia={17} />
      </View>
      <Text style={{ color: c.text, fontSize: 13, fontWeight: '600', textAlign: 'center' }} numberOfLines={2}>
        {v.label}
      </Text>
    </Pressable>
  );
}

/** Shiriti i veprimeve te shpejta: vetem veprime qe ekzistojne realisht ne aplikacion. */
export function VeprimetEShpejta({ veprimet }: { veprimet: readonly VeprimIShpejte[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: 16, marginTop: 6 }}>
      {veprimet.map((v) => (
        <ButoniIVeprimit key={v.celesi} v={v} />
      ))}
    </View>
  );
}

/** Ngjyra dhe ikona e kategorise; gjithmone shoqerohen me tekst (jo vetem ngjyre). */
export function pamjaEKategorise(k: KategoriaERadhes, c: Ngjyrat): { fg: string; bg: string; ikona: EmriIkones } {
  switch (k) {
    case 'URGJENTE':
      return { fg: c.danger, bg: c.dangerSoft, ikona: 'urgjent' };
    case 'PRET_KONFIRMIM':
      return { fg: c.success, bg: c.successSoft, ikona: 'pergjigje' };
    case 'PRIORITET_I_LARTE':
      return { fg: c.warning, bg: c.warningSoft, ikona: 'kohe' };
    case 'NE_PROGRES':
      return { fg: c.accent, bg: c.accentSoft, ikona: 'proces' };
    case 'TE_MJEKU':
      return { fg: c.info, bg: c.infoSoft, ikona: 'mjeku' };
    case 'RUTINE':
      return { fg: c.textMuted, bg: c.background, ikona: 'pritje' };
    default:
      return { fg: c.success, bg: c.successSoft, ikona: 'kryer' };
  }
}
