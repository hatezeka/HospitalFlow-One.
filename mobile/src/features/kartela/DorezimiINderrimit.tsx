import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import type { StatusiKerkeses } from '../kujdesi/api';
import { oraEData, useEtiketat } from '../kujdesi/etiketat';
import { Butoni, DukeNgarkuar, Gabim, KokaEDetajit, njofto, useKonfirmim, useKontrolliILidhjes } from '../kujdesi/ui';
import {
  fillimiINderrimit,
  konfirmoDorezimin,
  merrDorezimet,
  merrDraftin,
  pranoDorezimin,
  type Dorezimi,
  type Permbledhja,
} from './api';
import { useStiletEKarteles } from './stilet';

/**
 * Smart Nursing Handover: permbledhja ndertohet nga serveri vetem nga te
 * dhenat e regjistruara; infermierja shton shenimin dhe e konfirmon, ndersa
 * infermierja e nderrimit tjeter e pranon (pacientet dhe detyrat kalojne te ajo).
 */
export default function DorezimiINderrimit({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { statusiKerkeses, emriIKategorise } = useEtiketat();
  const { pyet, dritarja } = useKonfirmim();
  const fillimi = useMemo(() => fillimiINderrimit(new Date()).toISOString(), []);

  const [draft, setDraft] = useState<Permbledhja | null>(null);
  const [dorezimet, setDorezimet] = useState<Dorezimi[]>([]);
  const [shenimi, setShenimi] = useState('');
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    setGabim(null);
    try {
      const [d, l] = await Promise.all([merrDraftin(fillimi), merrDorezimet()]);
      setDraft(d);
      setDorezimet(l);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [fillimi, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const kaLidhje = useKontrolliILidhjes();
  const veprim = async (id: string, fn: () => Promise<unknown>, sukses: string) => {
    if (!kaLidhje()) return; // UX-S0 (R-03): pa internet veprimi nuk nis
    setZene(id);
    try {
      await fn();
      njofto(sukses);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
      await ngarko();
    }
  };

  const statistikat = (p: Permbledhja) => (
    <View style={s.wrap}>
      {(
        [
          ['m11_handover_patients', p.pacientet.length],
          ['m11_handover_done_tasks', p.detyra_te_kryera],
          ['m11_handover_done_req', p.kerkesa_te_kryera],
          ['m11_handover_vitals', p.matje],
        ] as [CelesiM5, number][]
      ).map(([k, n]) => (
        <View key={k} style={s.stat}>
          <Text style={s.statNum}>{n}</Text>
          <Text style={s.faint}>{t(k)}</Text>
        </View>
      ))}
    </View>
  );

  const listat = (p: Permbledhja) => (
    <>
      <Text style={s.section}>{t('m11_handover_open_tasks')}</Text>
      {p.detyra_te_hapura.length === 0 ? <Text style={s.muted}>{t('m11_handover_none')}</Text> : null}
      {p.detyra_te_hapura.map((d) => (
        <Text key={d.id} style={s.body}>
          • {t('m10_room_n', { n: d.dhoma })}: {d.pershkrimi} ({t(`m11_ts_${d.statusi}` as CelesiM5)}
          {d.afati ? `, ${oraEData(d.afati)}` : ''})
        </Text>
      ))}
      <Text style={s.section}>{t('m11_handover_open_req')}</Text>
      {p.kerkesa_te_hapura.length === 0 ? <Text style={s.muted}>{t('m11_handover_none')}</Text> : null}
      {p.kerkesa_te_hapura.map((r) => (
        <Text key={r.id} style={s.body}>
          • {t('m10_room_n', { n: r.dhoma })}: {emriIKategorise(r.kategoria ?? '')} (
          {statusiKerkeses(c)[r.statusi as StatusiKerkeses]?.label ?? r.statusi})
        </Text>
      ))}
      <Text style={s.section}>{t('m11_handover_unacked')}</Text>
      {p.mesazhe_pa_konfirmuar.length === 0 ? <Text style={s.muted}>{t('m11_handover_none')}</Text> : null}
      {p.mesazhe_pa_konfirmuar.map((m) => (
        <Text key={m.id} style={s.body}>
          • {t('m10_room_n', { n: m.dhoma })} · {t(m.nga_mjeku ? 'm11_from_doctor' : 'm11_from_nurse')}: {m.teksti}
        </Text>
      ))}
    </>
  );

  const teHuaja = dorezimet.filter((d) => !d.eshte_imi);
  const iImi = dorezimet.find((d) => d.eshte_imi);

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m11_handover')} onKthehu={onKthehu} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim || !draft ? (
        <Gabim mesazhi={gabim ?? t('m5_load_failed')} onProvo={() => void ngarko()} />
      ) : (
        <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {teHuaja.length > 0 ? <Text style={s.section}>{t('m11_handover_incoming')}</Text> : null}
            {teHuaja.map((d) => (
              <View key={d.id} style={s.card}>
                <Text style={s.title}>{d.emri ?? '—'}</Text>
                <Text style={s.faint}>
                  {oraEData(d.fillimi)} – {oraEData(d.mbarimi)}
                </Text>
                {statistikat(d.permbledhja)}
                {d.shenimi ? <Text style={s.body}>{d.shenimi}</Text> : null}
                {listat(d.permbledhja)}
                <View style={s.gap} />
                <Butoni
                  titulli={t('m11_handover_accept')}
                  duke={zene === d.id}
                  onPress={async () => {
                    const po = await pyet({
                      titulli: t('m11_handover_accept'),
                      teksti: t('m11_handover_accept_body'),
                      po: t('m11_handover_accept'),
                      jo: t('m5_no'),
                    });
                    if (po) void veprim(d.id, () => pranoDorezimin(d.id), t('m11_handover_accepted'));
                  }}
                />
              </View>
            ))}

            <Text style={s.section}>{t('m11_handover')}</Text>
            <Text style={s.faint}>
              {t('m11_handover_from')} {oraEData(draft.fillimi)} · {t('m11_handover_hint')}
            </Text>
            {iImi ? <Text style={[s.muted, { color: c.warning }]}>{t('m11_handover_mine_open')}</Text> : null}
            {statistikat(draft)}
            {listat(draft)}
            <TextInput
              style={[s.input, s.textArea]}
              value={shenimi}
              onChangeText={setShenimi}
              placeholder={t('m11_handover_note_ph')}
              placeholderTextColor={c.placeholder}
              maxLength={1000}
              multiline
            />
            <Butoni
              titulli={t('m11_handover_confirm')}
              duke={zene === 'konfirmo'}
              onPress={() =>
                void veprim(
                  'konfirmo',
                  async () => {
                    await konfirmoDorezimin(fillimi, shenimi.trim() || null);
                    setShenimi('');
                  },
                  t('m11_handover_confirmed')
                )
              }
            />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      {dritarja}
    </SafeAreaView>
  );
}
