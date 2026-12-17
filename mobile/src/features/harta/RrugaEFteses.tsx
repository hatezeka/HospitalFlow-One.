import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { Butoni, njofto } from '../kujdesi/ui';
import { celesiIGjendjes, konfirmoVendndodhjen, rrugaEFteses, type MenyraERruges, type Rruga } from './api';
import { HapatERruges } from './RrugaNeHarte';
import { UdhezimiGps } from './UdhezimiGps';

/**
 * M30 (S5): pacienti sheh rrugen deri te destinacioni i fteses se vet, vetem si hapa me tekst
 * (serveri nuk i dergon koordinata dhe nuk i lejon destinacione te tjera). Pikenisja eshte
 * dhoma e tij ose kodi QR qe konfirmon; kur duhet shoqerim, nuk jepen udhezime per te shkuar vete.
 */
export function RrugaEFteses({ ftesa }: { ftesa: string }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [menyra, setMenyra] = useState<MenyraERruges>('MESHE');
  const [rruga, setRruga] = useState<Rruga | null>(null);
  const [kodi, setKodi] = useState('');
  const [duke, setDuke] = useState(false);

  const llogarit = async (m: MenyraERruges = menyra) => {
    setDuke(true);
    try {
      setRruga(await rrugaEFteses(ftesa, m));
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  const konfirmo = async () => {
    if (!kodi.trim()) return;
    try {
      await konfirmoVendndodhjen('QR', { kodi: kodi.trim() });
      setKodi('');
      await llogarit();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    }
  };

  if (!rruga) {
    return <Butoni titulli={t('m30_pat_route')} lloji="dytesor" kerkonLidhje duke={duke} onPress={() => void llogarit()} />;
  }

  return (
    <View style={[s.card, { gap: 8 }]}>
      <View style={s.wrap}>
        {(['MESHE', 'AKSESUESHME'] as const).map((m) => (
          <Pressable
            key={m}
            onPress={() => {
              setMenyra(m);
              void llogarit(m);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: m === menyra }}
            style={[s.chip, m === menyra && s.chipOn]}
          >
            <Text style={[s.chipText, m === menyra && s.chipTextOn]}>{t(`m30_m_${m}`)}</Text>
          </Pressable>
        ))}
      </View>
      {rruga.gjendja === 'OK' ? <HapatERruges rruga={rruga} /> : null}
      {rruga.gjendja === 'KERKOHET_PIKENISJA' ? (
        <>
          <Text style={s.body}>{t('m30_r_need_start_patient')}</Text>
          <View style={[s.row, { gap: 8 }]}>
            <TextInput
              value={kodi}
              onChangeText={setKodi}
              onSubmitEditing={() => void konfirmo()}
              placeholder={t('m30_qr_ph')}
              placeholderTextColor={c.textFaint}
              accessibilityLabel={t('m30_qr_ph')}
              autoCapitalize="characters"
              style={[s.input, s.flex]}
            />
            <Pressable onPress={() => void konfirmo()} accessibilityRole="button" style={[s.chip, { minHeight: 44, justifyContent: 'center' }]}>
              <Text style={s.chipText}>{t('m30_qr_confirm')}</Text>
            </Pressable>
          </View>
        </>
      ) : rruga.gjendja !== 'OK' ? (
        <Text style={s.body}>{t(celesiIGjendjes(rruga.gjendja))}</Text>
      ) : null}
      <Text style={s.faint}>{t('m30_route_note')}</Text>
      {/* M31: kur pacienti vjen nga jashte, GPS-i e con deri te hyrja; brenda, hapat me lart. */}
      {rruga.gjendja !== 'SHOQERIM' ? <UdhezimiGps aksesueshme={menyra === 'AKSESUESHME'} /> : null}
      <Pressable onPress={() => setRruga(null)} accessibilityRole="button">
        <Text style={s.link}>{t('m30_pat_hide')}</Text>
      </Pressable>
    </View>
  );
}
