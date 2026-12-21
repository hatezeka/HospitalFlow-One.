import { Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import type { Eskalimi } from './api';
import { useStilet } from './ui';

/**
 * M26: pamja e eskalimit. Kur ka SBAR, fushat shfaqen vec e vec;
 * eskalimet e vjetra me arsye te lire shfaqen si me pare.
 */
export function PamjaESbar({
  e,
  meEtikete = true,
}: {
  e: Pick<Eskalimi, 'arsyeja' | 'sbar_situata' | 'sbar_sfondi' | 'sbar_vleresimi' | 'sbar_kerkesa'>;
  /** false kur ekrani e ka vete titullin e arsyes. */
  meEtikete?: boolean;
}) {
  const stilet = useStilet();
  const { t } = useGjuha();
  if (!e.sbar_situata) {
    return (
      <>
        {meEtikete ? <Text style={[stilet.muted, { marginTop: 8 }]}>{t('m5_reason')}</Text> : null}
        <Text style={stilet.body}>{e.arsyeja}</Text>
      </>
    );
  }
  const fushat: [CelesiM5, string | null | undefined][] = [
    ['m26_sbar_s_short', e.sbar_situata],
    ['m26_sbar_b_short', e.sbar_sfondi],
    ['m26_sbar_a_short', e.sbar_vleresimi],
    ['m26_sbar_r_short', e.sbar_kerkesa],
  ];
  return (
    <View style={{ marginTop: 8, gap: 6 }}>
      {fushat
        .filter(([, v]) => !!v)
        .map(([k, v]) => (
          <View key={k}>
            <Text style={stilet.muted}>{t(k)}</Text>
            <Text style={stilet.body}>{v}</Text>
          </View>
        ))}
    </View>
  );
}

/** Teksti qe shfaqet ne liste: situata kur ka SBAR, ndryshe arsyeja. */
export const permbledhjaEEskalimit = (e: Pick<Eskalimi, 'arsyeja' | 'sbar_situata'>) => e.sbar_situata || e.arsyeja;
