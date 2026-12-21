import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema } from '@/tema/tema';

import {
  merrDetajet,
  merrEmrat,
  merrEskalimet,
  mjekuPergjigjet,
  mjekuPranon,
  mjekuRefuzon,
  type DetajetEKerkeses,
  type Eskalimi,
  type StatusiEskalimit,
} from './api';
import { PamjaESbar } from './Sbar';
import { useNdryshimeLive } from './useNdryshimeLive';
import { KATEGORITE_E_PERGJIGJES, oraEData, useEtiketat } from './etiketat';
import {
  Butoni,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  Historiku,
  KokaEDetajit,
  Rreshti,
  Rrjedha,
  Seksioni,
  Zgjedhjet,
  njofto,
  useKonfirmim,
  useStilet,
} from './ui';
import { VendiIKerkeses } from './VendiIKerkeses';

const HAPI_TJETER: Record<StatusiEskalimit, CelesiM5> = {
  PENDING_REVIEW: 'm5_nx_d_pending',
  ACCEPTED: 'm5_nx_d_accepted',
  RESPONDED: 'm5_nx_d_responded',
  ACKNOWLEDGED: 'm5_nx_d_ack',
  REFUZUAR: 'm17_nx_declined',
};

type KategoriaPergjigjes = (typeof KATEGORITE_E_PERGJIGJES)[number]['value'];

/** Rishikimi i eskalimit nga mjeku (DOC-13, DOC-14, DOC-16). */
export default function DetajetEEskalimit({
  eskalimiId,
  onKthehu,
  onHapPacientin,
  onHarta,
}: {
  eskalimiId: string;
  /** Faza 8: hap dhomen e kerkeses ne harte (rruga llogaritet ne server sipas rolit). */
  onHarta?: (dhoma: string) => void;
  onKthehu: () => void;
  /** UX04: hap kartelen e pacientit kur kerkesa lidhet me nje hospitalizim (serveri e kontrollon qasjen). */
  onHapPacientin?: (hospitalizimiId: string) => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const {
    statusiEskalimit,
    emriIKategorise,
    emriIKategoriseSePergjigjes,
    emriIPrioritetit,
    kategoriteEPergjigjes,
  } = useEtiketat();
  const { pyet, dritarja } = useKonfirmim();
  const stilet = useStilet();
  const [eskalimi, setEskalimi] = useState<Eskalimi | null>(null);
  const [detajet, setDetajet] = useState<DetajetEKerkeses | null>(null);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [veprimi, setVeprimi] = useState<string | null>(null);

  const [kategoria, setKategoria] = useState<KategoriaPergjigjes | null>(null);
  const [pergjigjja, setPergjigjja] = useState('');
  // M17: "Nuk mund ta marr" me arsye (p.sh. jashte turnit).
  const [refuzon, setRefuzon] = useState(false);
  const [arsyeja, setArsyeja] = useState('');

  const ngarko = useCallback(async (heshtur = false) => {
    // Rifreskimi live (heshtur) nuk e fsheh ekranin pas ngarkimit dhe nuk e zevendeson me gabim.
    if (!heshtur) setDuke(true);
    setGabim(null);
    try {
      const te = await merrEskalimet();
      const e = te.find((x) => x.id === eskalimiId);
      if (!e) throw new Error(t('m5_esc_not_found'));
      setEskalimi(e);
      const d = await merrDetajet(e.kerkesa_id);
      setDetajet(d);
      setEmrat(await merrEmrat([e.infermieri_id, ...d.historia.map((h) => h.aktori_id)]));
    } catch (err) {
      if (!heshtur) setGabim(err instanceof Error ? err.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [eskalimiId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  // Infermierja konfirmon pergjigjen ose kerkesa ndryshon: ekrani rifreskohet vete.
  useNdryshimeLive(
    [
      { tabela: 'task_escalations', filtri: `id=eq.${eskalimiId}` },
      ...(eskalimi ? [{ tabela: 'service_requests' as const, filtri: `id=eq.${eskalimi.kerkesa_id}` }] : []),
    ],
    () => void ngarko(true)
  );

  const kryej = async (emri: string, fn: () => Promise<unknown>, mesazhi: string) => {
    setVeprimi(emri);
    try {
      await fn();
      njofto(t('m5_saved'), mesazhi);
      await ngarko();
    } catch (err) {
      njofto(t('m5_action_failed'), err instanceof Error ? err.message : t('m5_try_again'));
      await ngarko();
    } finally {
      setVeprimi(null);
    }
  };

  const dergoPergjigjen = async () => {
    if (!kategoria) {
      njofto(t('m5_pick_type'), t('m5_pick_type_body'));
      return;
    }
    if (pergjigjja.trim().length < 3) {
      njofto(t('m5_write_reply'), t('m5_reply_min'));
      return;
    }
    const po = await pyet({
      titulli: t('m5_send_reply_q'),
      teksti: t('m5_send_reply_body'),
      po: t('m5_yes_send'),
      jo: t('m5_no'),
    });
    if (!po) return;
    void kryej(
      'pergjigju',
      () => mjekuPergjigjet(eskalimiId, kategoria, pergjigjja.trim()),
      t('m5_reply_sent')
    );
  };

  const dergoRefuzimin = async () => {
    if (arsyeja.trim().length < 5) {
      njofto(t('m17_decline_reason'), t('m17_decline_min'));
      return;
    }
    const po = await pyet({
      titulli: t('m17_decline_q'),
      teksti: t('m17_decline_q_body'),
      po: t('m17_decline_send'),
      jo: t('m5_no'),
    });
    if (!po) return;
    setRefuzon(false);
    void kryej('refuzo', () => mjekuRefuzon(eskalimiId, arsyeja.trim()), t('m17_declined_ok'));
  };

  if (duke && !eskalimi) {
    return (
      <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
        <KokaEDetajit titulli={t('m5_esc_title')} onKthehu={onKthehu} />
        <DukeNgarkuar />
      </SafeAreaView>
    );
  }

  if (gabim || !eskalimi || !detajet) {
    return (
      <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
        <KokaEDetajit titulli={t('m5_esc_title')} onKthehu={onKthehu} />
        <Gabim mesazhi={gabim ?? t('m5_esc_not_found_short')} onProvo={() => void ngarko()} />
      </SafeAreaView>
    );
  }

  const { kerkesa, historia, pergjigjet, konfirmimet } = detajet;
  const pe = statusiEskalimit(c)[eskalimi.statusi];
  const pergjigjetEKetij = pergjigjet.filter((p) => p.eskalimi_id === eskalimi.id);

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
      <KokaEDetajit titulli={t('m5_room_n', { n: kerkesa.dhoma })} onKthehu={onKthehu} />
      <ScrollView contentContainerStyle={stilet.scroll} keyboardShouldPersistTaps="handled">
        <Rrjedha
          statusi={kerkesa.statusi}
          uEskalua
          hapiTjeter={t(HAPI_TJETER[eskalimi.statusi])}
        />
        {onHapPacientin && kerkesa.hospitalizimi_id ? (
          <Butoni
            titulli={t('m25_open_patient')}
            lloji="dytesor"
            onPress={() => onHapPacientin(kerkesa.hospitalizimi_id as string)}
          />
        ) : null}
        <Seksioni titulli={t('m5_sec_esc')}>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
            <Etiketa label={pe.label} fg={pe.fg} bg={pe.bg} />
            <Etiketa
              label={emriIPrioritetit(eskalimi.prioriteti)}
              fg={eskalimi.prioriteti === 'larte' ? c.danger : c.textMuted}
              bg={eskalimi.prioriteti === 'larte' ? c.dangerSoft : c.background}
            />
          </View>
          <Text style={stilet.muted}>{t('m5_nurse_reason')}</Text>
          <PamjaESbar e={eskalimi} meEtikete={false} />
          <View style={stilet.gap} />
          <Rreshti label={t('m5_nurse')} vlera={emrat[eskalimi.infermieri_id] ?? t('m5_nurse')} />
          <Rreshti label={t('m5_sent')} vlera={oraEData(eskalimi.krijuar_me)} />
        </Seksioni>

        <Seksioni titulli={t('m5_sec_original')}>
          <Text style={stilet.body}>{kerkesa.pershkrimi}</Text>
          <View style={stilet.gap} />
          <Rreshti label={t('m5_type')} vlera={emriIKategorise(kerkesa.kategoria)} />
          <Rreshti label={t('m5_room')} vlera={kerkesa.dhoma} />
          {kerkesa.shtrati ? <Rreshti label={t('m5_bed')} vlera={kerkesa.shtrati} /> : null}
          {kerkesa.vendi_burimi ? (
            <VendiIKerkeses kerkesa={kerkesa} onHarta={onHarta} />
          ) : onHarta && kerkesa.dhoma ? (
            <Butoni titulli={t('m30_open_map')} lloji="dytesor" kerkonLidhje={false} onPress={() => onHarta(kerkesa.dhoma)} />
          ) : null}
        </Seksioni>

        {pergjigjetEKetij.map((p) => {
          const k = konfirmimet.find((x) => x.pergjigjja_id === p.id);
          return (
            <Seksioni key={p.id} titulli={t('m5_sec_your_reply')}>
              <Text style={stilet.muted}>{emriIKategoriseSePergjigjes(p.kategoria)}</Text>
              <Text style={stilet.body}>{p.pergjigjja}</Text>
              <Text style={[stilet.muted, { fontSize: 12, marginTop: 6 }]}>
                {oraEData(p.krijuar_me)} ·{' '}
                {k ? t('m5_ack_by_nurse', { ora: oraEData(k.konfirmuar_me) }) : t('m5_waiting_ack')}
              </Text>
            </Seksioni>
          );
        })}

        {eskalimi.statusi === 'PENDING_REVIEW' && (
          <View style={{ marginBottom: 16 }}>
            <Butoni
              titulli={t('m5_accept_review')}
              duke={veprimi === 'prano'}
              onPress={() =>
                void kryej('prano', () => mjekuPranon(eskalimi.id), t('m5_accept_review_ok'))
              }
            />
          </View>
        )}

        {eskalimi.statusi === 'ACCEPTED' && (
          <Seksioni titulli={t('m5_sec_reply')}>
            <Text style={stilet.label}>{t('m5_reply_type')}</Text>
            <Zgjedhjet vlera={kategoria} opsionet={kategoriteEPergjigjes} onNdrysho={setKategoria} />
            <Text style={stilet.label}>{t('m5_reply_text')}</Text>
            <TextInput
              style={[stilet.input, stilet.textArea, { backgroundColor: c.background }]}
              placeholder={t('m5_reply_ph')}
              placeholderTextColor={c.placeholder}
              value={pergjigjja}
              onChangeText={setPergjigjja}
              multiline
              maxLength={2000}
            />
            <View style={{ marginTop: 14 }}>
              <Butoni titulli={t('m5_send_reply')} duke={veprimi === 'pergjigju'} onPress={() => void dergoPergjigjen()} />
            </View>
          </Seksioni>
        )}

        {eskalimi.statusi === 'PENDING_REVIEW' || eskalimi.statusi === 'ACCEPTED' ? (
          refuzon ? (
            <Seksioni titulli={t('m17_decline_title')}>
              <Text style={stilet.muted}>{t('m17_decline_hint')}</Text>
              <TextInput
                style={[stilet.input, stilet.textArea, { backgroundColor: c.background }]}
                placeholder={t('m17_decline_ph')}
                placeholderTextColor={c.placeholder}
                value={arsyeja}
                onChangeText={setArsyeja}
                multiline
                maxLength={300}
              />
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <View style={{ flex: 1 }}>
                  <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setRefuzon(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Butoni titulli={t('m17_decline_send')} lloji="rrezik" duke={veprimi === 'refuzo'} onPress={() => void dergoRefuzimin()} />
                </View>
              </View>
            </Seksioni>
          ) : (
            <View style={{ marginBottom: 16 }}>
              <Butoni titulli={t('m17_decline')} lloji="dytesor" onPress={() => setRefuzon(true)} />
            </View>
          )
        ) : null}

        {eskalimi.statusi === 'REFUZUAR' && eskalimi.arsyeja_e_refuzimit ? (
          <Seksioni titulli={t('m17_declined_title')}>
            <Text style={stilet.body}>{eskalimi.arsyeja_e_refuzimit}</Text>
            {eskalimi.refuzuar_me ? <Text style={[stilet.muted, { fontSize: 12, marginTop: 6 }]}>{oraEData(eskalimi.refuzuar_me)}</Text> : null}
          </Seksioni>
        ) : null}

        <Seksioni titulli={t('m5_history')}>
          <Historiku historia={historia} emrat={emrat} />
        </Seksioni>
      </ScrollView>
      {dritarja}
    </SafeAreaView>
  );
}
