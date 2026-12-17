import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { Bosh, DukeNgarkuar, Gabim, KokaEDetajit } from '../kujdesi/ui';
import { merrPacientetEShtruar, type PacientiIShtruar } from '../pacienti/api';

/**
 * UX-S0 (R-11): "Ndaj vendin" nga Kreu i mjekut. Mjeku zgjedh pacientin e ekipit
 * dhe pastaj hapet ftesa per ate pacient (me pare hapej gabimisht ftesa per koleg).
 * Shfaqen vetem pacientet e ekipit; serveri e kontrollon perseri qasjen kur dergohet ftesa.
 */
export function ZgjedhPacientin({
  onZgjidh,
  onKthehu,
}: {
  onZgjidh: (hospitalizimiId: string, etiketa: string) => void;
  onKthehu: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lista, setLista] = useState<PacientiIShtruar[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    setGabim(null);
    try {
      setLista((await merrPacientetEShtruar()).filter((p) => p.ne_ekip));
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const etiketa = (p: PacientiIShtruar) =>
    `${p.kodi} · ${t('m10_room_n', { n: p.dhoma })}${p.shtrati ? ` · ${t('m10_bed_n', { n: p.shtrati })}` : ''}`;

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m25_pick_patient')} onKthehu={onKthehu} />
      {gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : lista === null ? (
        <DukeNgarkuar />
      ) : lista.length === 0 ? (
        <Bosh titulli={t('m25_pick_patient')} teksti={t('m25_no_team_patients')} />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.muted}>{t('m25_pick_patient_hint')}</Text>
          {lista.map((p) => (
            <Pressable
              key={p.hospitalizimi_id}
              onPress={() => onZgjidh(p.hospitalizimi_id, etiketa(p))}
              accessibilityRole="button"
              accessibilityLabel={etiketa(p)}
              style={({ pressed }) => [s.card, s.row, { minHeight: 56 }, pressed && { opacity: 0.85 }]}
            >
              <Ikona emri="carcafe" ngjyra={c.accent} madhesia={20} />
              <View style={s.flex}>
                <Text style={s.title}>{etiketa(p)}</Text>
                {p.infermierja ? <Text style={s.faint}>{p.infermierja}</Text> : null}
              </View>
              <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={18} />
            </Pressable>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
