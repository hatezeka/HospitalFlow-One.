import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { pergjigjuPacientit } from './api';
import { oraEData } from './etiketat';
import { Butoni, Seksioni, njofto, useKontrolliILidhjes } from './ui';

/**
 * M29: pergjigjja qe pacienti e sheh ne telefon. Eshte e ndare nga shenimet e brendshme:
 * pacienti nuk sheh asgje tjeter nga stafi. Shkruaj vetem informacion jo klinik.
 */
export function PergjigjjaPerPacientin({
  kerkesaId,
  pergjigjja,
  pergjigjurMe,
  mundTePergjigjet,
  onNdryshim,
}: {
  kerkesaId: string;
  pergjigjja: string | null | undefined;
  pergjigjurMe: string | null | undefined;
  mundTePergjigjet: boolean;
  onNdryshim: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const kaLidhje = useKontrolliILidhjes();
  const [teksti, setTeksti] = useState('');
  const [hapur, setHapur] = useState(false);
  const [duke, setDuke] = useState(false);

  const dergo = async () => {
    if (teksti.trim().length < 3) return njofto(t('m29_reply_need_text'));
    if (!kaLidhje()) return;
    setDuke(true);
    try {
      await pergjigjuPacientit(kerkesaId, teksti);
      njofto(t('m29_reply_sent'));
      setTeksti('');
      setHapur(false);
      onNdryshim();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  };

  if (!pergjigjja && !mundTePergjigjet) return null;
  return (
    <Seksioni titulli={t('m29_reply_title')}>
      {pergjigjja ? (
        <View style={{ gap: 2, marginBottom: 8 }}>
          <Text style={s.body}>{pergjigjja}</Text>
          {pergjigjurMe ? <Text style={s.faint}>{oraEData(pergjigjurMe)}</Text> : null}
        </View>
      ) : (
        <Text style={[s.faint, { marginBottom: 8 }]}>{t('m29_reply_none')}</Text>
      )}
      {mundTePergjigjet && !hapur ? (
        <Butoni
          titulli={pergjigjja ? t('m29_reply_change') : t('m29_reply_write')}
          lloji="dytesor"
          kerkonLidhje={false}
          onPress={() => setHapur(true)}
        />
      ) : null}
      {mundTePergjigjet && hapur ? (
        <View style={{ gap: 8 }}>
          <Text style={s.faint}>{t('m29_reply_hint')}</Text>
          <TextInput
            style={[s.input, s.textArea]}
            value={teksti}
            onChangeText={setTeksti}
            placeholder={t('m29_reply_ph')}
            placeholderTextColor={c.placeholder}
            multiline
            maxLength={300}
            accessibilityLabel={t('m29_reply_ph')}
          />
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setHapur(false)} />
            </View>
            <View style={s.flex}>
              <Butoni titulli={t('m29_reply_send')} duke={duke} onPress={() => void dergo()} />
            </View>
          </View>
        </View>
      ) : null}
    </Seksioni>
  );
}
