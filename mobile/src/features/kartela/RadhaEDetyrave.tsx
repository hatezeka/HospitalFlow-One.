import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { oraEData, useEtiketat } from '../kujdesi/etiketat';
import { Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto, useKontrolliILidhjes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { ricaktoDetyren } from '../kujdesi/api';
import { useRicaktimi } from '../kujdesi/Ricaktimi';
import { eshteVonuar, gjeneroKontrollet, mbyllDetyren, merrRadhen, pranoDetyren, renditRadhen, type DetyraNeRadhe } from './api';
import { ZgjedhesiIDisponueshmerise } from './Disponueshmeria';
import { useStiletEKarteles } from './stilet';

/**
 * Smart Task Queue e infermieres: detyrat e hapura te te gjithe pacienteve,
 * renditur sipas vonese, prioritetit dhe afatit te vendosur nga stafi.
 */
export default function RadhaEDetyrave({
  userId,
  onHapKartelen,
  onDorezimi,
  kryeinfermiere = false,
}: {
  userId: string;
  /** M17: kryeinfermierja mund ta ricaktoje nje detyre te hapur. */
  kryeinfermiere?: boolean;
  /** UX04: kartela hapet te vete detyra. */
  onHapKartelen: (hospitalizimiId: string, detyraId?: string) => void;
  onDorezimi: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const [lista, setLista] = useState<DetyraNeRadhe[]>([]);
  const [duke, setDuke] = useState(true);
  const [rifreskim, setRifreskim] = useState(false);
  const [gabim, setGabim] = useState<string | null>(null);
  const [vetemTeMiat, setVetemTeMiat] = useState(!kryeinfermiere); // kryeinfermierja e sheh gjithe radhen si parazgjedhje
  const [zene, setZene] = useState<string | null>(null);
  const [koha, setKoha] = useState(() => Date.now());
  const ricaktimi = useRicaktimi();
  // UX04: "Nuk u krye" edhe ketu, me arsye (serveri kerkon 3–300 shkronja).
  const [arsyejaPer, setArsyejaPer] = useState<string | null>(null);
  const [arsyeja, setArsyeja] = useState('');

  const ngarko = useCallback(
    async (heshtur = false) => {
      if (!heshtur) setGabim(null);
      try {
        // Smart Round: kontrollet e perseritura te radhes krijohen kur hapet radha (pa cron).
        await gjeneroKontrollet().catch(() => 0);
        setLista(await merrRadhen());
        setKoha(Date.now());
      } catch (e) {
        if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      } finally {
        setDuke(false);
        setRifreskim(false);
      }
    },
    [t]
  );

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive([{ tabela: 'detyrat_e_kujdesit' }], () => void ngarko(true));

  const kaLidhje = useKontrolliILidhjes();
  const veprim = async (id: string, fn: () => Promise<unknown>, sukses?: string) => {
    if (!kaLidhje()) return; // UX-S0 (R-03): pa internet veprimi nuk nis
    setZene(id);
    try {
      await fn();
      if (sukses) njofto(sukses);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
      await ngarko(true);
    }
  };

  const eMia = (d: DetyraNeRadhe) => d.caktuar_te === userId || d.pranuar_nga === userId;
  const shfaqura = renditRadhen(vetemTeMiat ? lista.filter(eMia) : lista, koha);

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m11_queue_title')} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={
            <RefreshControl
              refreshing={rifreskim}
              onRefresh={() => {
                setRifreskim(true);
                void ngarko(true);
              }}
            />
          }
        >
          <ZgjedhesiIDisponueshmerise />

          <Pressable style={[s.card, s.row]} onPress={onDorezimi} accessibilityRole="button">
            <View style={s.icon}>
              <Ikona emri="historia" ngjyra={c.accent} madhesia={20} />
            </View>
            <View style={s.flex}>
              <Text style={s.title}>{t('m11_handover')}</Text>
              <Text style={s.faint}>{t('m11_handover_hint')}</Text>
            </View>
            <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={16} />
          </Pressable>

          <Text style={s.muted}>{t('m11_queue_sub')}</Text>
          <View style={s.wrap}>
            {[true, false].map((v) => (
              <Pressable
                key={String(v)}
                style={[s.chip, vetemTeMiat === v && s.chipOn]}
                onPress={() => setVetemTeMiat(v)}
                accessibilityRole="button"
                accessibilityState={{ selected: vetemTeMiat === v }}
              >
                <Text style={[s.chipText, vetemTeMiat === v && s.chipTextOn]}>
                  {v ? `${t('m11_show_mine')} (${lista.filter(eMia).length})` : `${t('m11_show_all')} (${lista.length})`}
                </Text>
              </Pressable>
            ))}
          </View>

          {shfaqura.length === 0 ? <Text style={s.muted}>{t('m11_no_tasks')}</Text> : null}
          {shfaqura.map((d) => {
            const vonuar = eshteVonuar(d, koha);
            const mundPranoj = d.statusi === 'KRIJUAR' && (!d.caktuar_te || d.caktuar_te === userId);
            const mundKryej = d.statusi === 'PRANUAR' && d.pranuar_nga === userId;
            return (
              // Karta eshte View; vetem pjesa lart hap kartelen. Butonat nuk jane brenda
              // nje butoni tjeter (ne web <button> brenda <button> eshte HTML i pavlefshem).
              <View key={d.id} style={[s.card, vonuar && s.cardUrgent]}>
                <Pressable
                  onPress={() => onHapKartelen(d.hospitalizimi_id, d.id)}
                  accessibilityRole="button"
                  accessibilityHint={t('m11_open_chart')}
                  style={{ gap: 8 }}
                >
                <Text style={s.title}>
                  {t('m10_room_n', { n: d.dhoma })}
                  {d.shtrati ? ` · ${t('m10_bed_n', { n: d.shtrati })}` : ''} <Text style={s.faint}>{d.kodi}</Text>
                </Text>
                <Text style={s.body}>{d.pershkrimi}</Text>
                <View style={s.wrap}>
                  <Etiketa label={t(`m11_ts_${d.statusi}` as CelesiM5)} fg={c.accent} bg={c.accentSoft} />
                  <Etiketa label={t(`m11_kind_${d.lloji}` as CelesiM5)} fg={c.textMuted} bg={c.background} />
                  {d.prioriteti === 'larte' ? <Etiketa label={t('m11_prio_larte')} fg={c.danger} bg={c.dangerSoft} /> : null}
                  {vonuar ? <Etiketa label={t('m11_overdue')} fg={c.danger} bg={c.dangerSoft} /> : null}
                  {d.statusi === 'KRIJUAR' && d.caktuar_te && d.caktuar_te !== userId ? (
                    <Etiketa label={t('m5_assigned')} fg={c.info} bg={c.infoSoft} />
                  ) : null}
                  {d.afati ? <Etiketa label={t('m11_due_at', { ora: oraEData(d.afati) })} fg={c.textMuted} bg={c.background} /> : null}
                </View>
                <Text style={s.faint}>
                  {kohaMePare(d.krijuar_me)}
                  {d.krijuar_nga_emri ? ` · ${t('m11_by', { emri: d.krijuar_nga_emri })}` : ''}
                </Text>
                </Pressable>
                {arsyejaPer === d.id ? (
                  <>
                    <TextInput
                      style={s.input}
                      value={arsyeja}
                      onChangeText={setArsyeja}
                      placeholder={t('m11_reason_ph')}
                      placeholderTextColor={c.placeholder}
                      maxLength={300}
                      accessibilityLabel={t('m11_reason_ph')}
                    />
                    <View style={s.actions}>
                      <View style={s.flex}>
                        <Butoni titulli={t('m5_no')} lloji="dytesor" onPress={() => setArsyejaPer(null)} />
                      </View>
                      <View style={s.flex}>
                        <Butoni
                          titulli={t('m11_not_done')}
                          lloji="rrezik"
                          duke={zene === d.id}
                          onPress={() =>
                            void veprim(d.id, async () => {
                              await mbyllDetyren(d.id, false, arsyeja);
                              setArsyejaPer(null);
                              setArsyeja('');
                            })
                          }
                        />
                      </View>
                    </View>
                  </>
                ) : mundPranoj || mundKryej || kryeinfermiere ? (
                  <View style={s.actions}>
                    {kryeinfermiere ? (
                      <View style={s.flex}>
                        <Butoni
                          titulli={t('m17_reassign')}
                          lloji="dytesor" kerkonLidhje
                          duke={zene === d.id + ':r'}
                          onPress={async () => {
                            const id = await ricaktimi.zgjidh(d.caktuar_te ?? d.pranuar_nga);
                            if (id) void veprim(d.id + ':r', () => ricaktoDetyren(d.id, id), t('m17_reassigned'));
                          }}
                        />
                      </View>
                    ) : null}
                    {mundKryej ? (
                      <View style={s.flex}>
                        <Butoni titulli={t('m11_not_done')} lloji="dytesor" onPress={() => setArsyejaPer(d.id)} />
                      </View>
                    ) : null}
                    {mundPranoj || mundKryej ? (
                      <View style={s.flex}>
                        <Butoni
                          titulli={mundPranoj ? t('m11_accept') : t('m11_done')}
                          duke={zene === d.id}
                          onPress={() =>
                            void veprim(d.id, () => (mundPranoj ? pranoDetyren(d.id) : mbyllDetyren(d.id, true, null)))
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      )}
      {ricaktimi.dritarja}
    </SafeAreaView>
  );
}
