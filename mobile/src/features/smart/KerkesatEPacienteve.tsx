import { useCallback, useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { useEtiketat } from '../kujdesi/etiketat';
import { Butoni, Etiketa, GabimIKartes, njofto } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { merrKerkesatEPacienteve, veproKerkesenPerMjekun, type KerkesaEPacientitPerMua } from '../pacienti/apiMjeket';

/**
 * M34: pacientet qe e kane kerkuar kete mjek, ose nje mjek te fushes se tij.
 * I pari qe e merr e mban; kartela hapet vetem kur mjeku eshte ne ekipin e pacientit.
 */
export function KartaEKerkesaveTePacienteve({ onHapKartelen }: { onHapKartelen: (hospitalizimiId: string) => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const [lista, setLista] = useState<KerkesaEPacientitPerMua[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);
  // Mbyllja kerkon nje hap: pergjigjja (opsionale) ose arsyeja e refuzimit (e detyrueshme).
  const [hapur, setHapur] = useState<{ id: string; veprimi: 'PERFUNDO' | 'REFUZO' } | null>(null);
  const [teksti, setTeksti] = useState('');

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrKerkesatEPacienteve());
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : '');
    }
  }, []);
  useEffect(() => {
    void ngarko();
  }, [ngarko]);
  useNdryshimeLive([{ tabela: 'kerkesat_per_mjekun' }], () => void ngarko());

  const bej = async (id: string, veprimi: 'PRANO' | 'PERFUNDO' | 'REFUZO', shenimi?: string) => {
    setZene(id);
    try {
      await veproKerkesenPerMjekun(id, veprimi, shenimi);
      setHapur(null);
      setTeksti('');
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
      await ngarko();
    }
  };
  const hap = (id: string, veprimi: 'PERFUNDO' | 'REFUZO') => {
    setTeksti('');
    setHapur({ id, veprimi });
  };

  if (gabim !== null && !lista) {
    return (
      <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
        <Text style={s.title}>{t('m34_doc_title')}</Text>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (!lista || lista.length === 0) return null;

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
      <View style={s.row}>
        <Ikona emri="pacient" ngjyra={c.accent} madhesia={20} />
        <Text style={[s.title, s.flex]}>{t('m34_doc_title')}</Text>
        <Etiketa label={String(lista.length)} fg={c.accent} bg={c.accentSoft} />
      </View>
      {lista.map((k, i) => {
        const eHapur = hapur?.id === k.id ? hapur.veprimi : null;
        const imja = k.statusi === 'PRANUAR';
        return (
          <View key={k.id} style={{ gap: 8, paddingTop: i ? 10 : 2, borderTopWidth: i ? 1 : 0, borderTopColor: c.borderSoft }}>
            <View style={s.row}>
              <Text style={[s.title, s.flex]}>
                {[t('m5_room_n', { n: k.dhoma }), k.shtrati ? t('m10_bed_n', { n: k.shtrati }) : null, k.kodi].filter(Boolean).join(' · ')}
              </Text>
              <Text style={s.faint}>{kohaMePare(k.krijuar_me)}</Text>
            </View>
            <Text style={s.body}>{k.arsyeja}</Text>
            <View style={s.wrap}>
              <Etiketa
                label={t(k.per_fushen ? 'm34_for_field' : 'm34_for_you')}
                fg={k.per_fushen ? c.textMuted : c.accent}
                bg={k.per_fushen ? c.background : c.accentSoft}
              />
              {imja ? <Etiketa label={t('m34_taken')} fg={c.success} bg={c.successSoft} /> : null}
            </View>
            {eHapur ? (
              <>
                <TextInput
                  value={teksti}
                  onChangeText={setTeksti}
                  placeholder={t(eHapur === 'REFUZO' ? 'm34_refuse_ph' : 'm34_reply_ph')}
                  accessibilityLabel={t(eHapur === 'REFUZO' ? 'm34_refuse_ph' : 'm34_reply_ph')}
                  placeholderTextColor={c.placeholder}
                  maxLength={300}
                  multiline
                  style={[s.input, s.textArea]}
                />
                <View style={s.actions}>
                  <View style={s.flex}>
                    <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setHapur(null)} />
                  </View>
                  <View style={s.flex}>
                    <Butoni
                      titulli={t(eHapur === 'REFUZO' ? 'm34_refuse_send' : 'm34_done')}
                      lloji={eHapur === 'REFUZO' ? 'rrezik' : 'kryesor'}
                      duke={zene === k.id}
                      onPress={() => bej(k.id, eHapur, teksti)}
                    />
                  </View>
                </View>
              </>
            ) : (
              <View style={s.actions}>
                {imja ? (
                  <View style={s.flex}>
                    <Butoni titulli={t('m34_done')} onPress={() => hap(k.id, 'PERFUNDO')} />
                  </View>
                ) : (
                  <View style={s.flex}>
                    <Butoni titulli={t('m34_take')} duke={zene === k.id} onPress={() => bej(k.id, 'PRANO')} />
                  </View>
                )}
                {/* Kerkesa e fushes: pa e marre, thjesht lihet; pasi merret, mund te kthehet te kolegët. */}
                {!k.per_fushen ? (
                  <View style={s.flex}>
                    <Butoni titulli={t('m34_refuse')} lloji="dytesor" onPress={() => hap(k.id, 'REFUZO')} />
                  </View>
                ) : imja ? (
                  <View style={s.flex}>
                    <Butoni titulli={t('m34_return')} lloji="dytesor" kerkonLidhje duke={zene === k.id} onPress={() => bej(k.id, 'REFUZO')} />
                  </View>
                ) : null}
                {k.hospitalizimi_id ? (
                  <View style={s.flex}>
                    <Butoni titulli={t('m11_open_chart')} lloji="dytesor" onPress={() => onHapKartelen(k.hospitalizimi_id as string)} />
                  </View>
                ) : null}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
