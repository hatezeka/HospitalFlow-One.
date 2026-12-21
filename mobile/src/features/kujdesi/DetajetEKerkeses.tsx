import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema } from '@/tema/tema';

import { merrMatjet } from '../kartela/api';
import { pershkrimiIMatjes } from '../kartela/matjet';
import { mundTeAnulojeKerkesen } from './anulimi';
import { PamjaESbar } from './Sbar';
import { PergjigjjaPerPacientin } from './PergjigjjaPerPacientin';
import { useNdryshimeLive } from './useNdryshimeLive';
import {
  anuloKerkesen,
  eskaloMeSbar,
  filloKerkesen,
  infermieriKonfirmon,
  merrDetajet,
  merrEmrat,
  merrMjeket,
  mundTeRicaktohet,
  perfundoKerkesen,
  pranoKerkesen,
  ricaktoKerkesen,
  type DetajetEKerkeses as Detajet,
  type Roli,
  type StatusiKerkeses,
} from './api';
import { useRicaktimi } from './Ricaktimi';
import { oraEData, useEtiketat } from './etiketat';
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

/**
 * Detajet e kerkeses per infermierin (NU-03, NU-05..NU-09) dhe per
 * pacientin (vetem lexim). Butonat shfaqen sipas statusit, por vendimi
 * perfundimtar merret gjithmone nga serveri (RPC).
 */
const HAPI_TJETER: Record<StatusiKerkeses, CelesiM5> = {
  PENDING: 'm5_nx_pending_n',
  ACCEPTED: 'm5_nx_accepted',
  IN_PROGRESS: 'm5_nx_progress',
  ESCALATED: 'm5_nx_escalated',
  DOCTOR_RESPONDED: 'm5_nx_responded',
  FOLLOW_UP: 'm5_nx_follow',
  COMPLETED: 'm5_nx_done',
  CANCELLED: 'm5_nx_done',
};

export default function DetajetEKerkeses({
  kerkesaId,
  userId,
  roli,
  onKthehu,
  onHarta,
}: {
  kerkesaId: string;
  userId: string;
  roli: Roli;
  onKthehu: () => void;
  /** M30: hap harten me dhomen e kerkeses si destinacion. */
  onHarta?: (dhoma: string) => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const {
    statusiEskalimit,
    statusiKerkeses,
    emriIKategorise,
    emriIKategoriseSePergjigjes,
    emriIPrioritetit,
  } = useEtiketat();
  const { pyet, dritarja } = useKonfirmim();
  const ricaktimi = useRicaktimi();
  const stilet = useStilet();
  const [detajet, setDetajet] = useState<Detajet | null>(null);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [veprimi, setVeprimi] = useState<string | null>(null);

  // Formulari i eskalimit
  const [eskalim, setEskalim] = useState(false);
  const [mjeket, setMjeket] = useState<{ id: string; emri: string }[]>([]);
  const [mjeku, setMjeku] = useState<string | null>(null);
  // M26: SBAR ne vend te arsyes se lire. Asgje nuk plotesohet vete pa prekjen e infermieres.
  const [sbar, setSbar] = useState({ situata: '', sfondi: '', vleresimi: '', kerkesa: '' });
  const [dukeMatja, setDukeMatja] = useState(false);

  // Formulari i anulimit (M8): nje prekje per arsyen, pastaj konfirmimi.
  const [anulim, setAnulim] = useState(false);
  const [arsyejaEAnulimit, setArsyejaEAnulimit] = useState<CelesiM5 | null>(null);
  const [arsyeTjeter, setArsyeTjeter] = useState('');

  const eshteInfermier = roli === 'NURSE' || roli === 'HEAD_NURSE';

  const ngarko = useCallback(async (heshtur = false) => {
    // Rifreskimi live (heshtur) nuk e fsheh ekranin pas ngarkimit dhe nuk e zevendeson me gabim.
    if (!heshtur) setDuke(true);
    setGabim(null);
    try {
      const d = await merrDetajet(kerkesaId);
      setDetajet(d);
      setEmrat(
        await merrEmrat([
          d.kerkesa.infermieri_id ?? '',
          ...d.historia.map((h) => h.aktori_id),
          ...d.eskalimet.map((e) => e.mjeku_id),
        ])
      );
    } catch (e) {
      if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [kerkesaId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  // Mjeku pranon / pergjigjet, ose nje infermier tjeter e merr kerkesen: ekrani rifreskohet vete.
  useNdryshimeLive(
    [
      { tabela: 'service_requests', filtri: `id=eq.${kerkesaId}` },
      { tabela: 'task_escalations', filtri: `kerkesa_id=eq.${kerkesaId}` },
    ],
    () => void ngarko(true)
  );

  const kryej = async (emri: string, fn: () => Promise<unknown>, mesazhi: string) => {
    setVeprimi(emri);
    try {
      await fn();
      njofto(t('m5_saved'), mesazhi);
      setEskalim(false);
      setAnulim(false);
      await ngarko();
    } catch (e) {
      // Asnje sukses i rreme: tregojme gabimin dhe rifreskojme gjendjen reale.
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : t('m5_try_again'));
      await ngarko();
    } finally {
      setVeprimi(null);
    }
  };

  const hapEskalimin = async () => {
    setEskalim(true);
    try {
      const lista = await merrMjeket();
      setMjeket(lista);
      // Kur ka vetem nje mjek, zgjidhet vete: nuk ka asgje per te zgjedhur.
      if (lista.length === 1) setMjeku(lista[0].id);
    } catch (e) {
      njofto(t('m5_doctors_failed'), e instanceof Error ? e.message : t('m5_try_again'));
    }
  };

  const dergoEskalimin = () => {
    if (!mjeku) {
      njofto(t('m5_pick_doctor'), t('m5_pick_doctor_body'));
      return;
    }
    if (sbar.situata.trim().length < 5) {
      njofto(t('m5_write_reason'), t('m26_sbar_need_s'));
      return;
    }
    if (sbar.kerkesa.trim().length < 5) {
      njofto(t('m5_write_reason'), t('m26_sbar_need_r'));
      return;
    }
    void kryej('eskalo', () => eskaloMeSbar(kerkesaId, mjeku, sbar), t('m5_sent_doctor_ok'));
  };

  /** Shton matjen e fundit te dokumentuar ne "Sfondi"; infermierja e rishikon para dergimit. */
  const shtoMatjenEFundit = async (hospitalizimiId: string) => {
    setDukeMatja(true);
    try {
      const [m] = await merrMatjet(hospitalizimiId);
      if (!m) {
        njofto(t('m26_sbar_no_vitals'));
        return;
      }
      const rreshti = t('m26_sbar_vitals_line', { ora: oraEData(m.matur_me), vlerat: pershkrimiIMatjes(m) });
      setSbar((x) => ({ ...x, sfondi: [x.sfondi.trim(), rreshti].filter(Boolean).join('\n').slice(0, 250) }));
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : t('m5_try_again'));
    } finally {
      setDukeMatja(false);
    }
  };

  const dergoAnulimin = async () => {
    const teksti = arsyeTjeter.trim() || (arsyejaEAnulimit ? t(arsyejaEAnulimit) : '');
    if (teksti.length < 3) {
      njofto(t('m6_cx_title'), t('m6_cx_reason_needed'));
      return;
    }
    const po = await pyet({
      titulli: t('m6_cx_title'),
      teksti,
      po: t('m6_cx_confirm'),
      jo: t('m6_cx_keep'),
    });
    if (po) {
      void kryej('anulo', () => anuloKerkesen(kerkesaId, teksti), t('m6_cx_done'));
    }
  };

  if (duke && !detajet) {
    return (
      <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
        <KokaEDetajit titulli={t('m5_request_title')} onKthehu={onKthehu} />
        <DukeNgarkuar />
      </SafeAreaView>
    );
  }

  if (gabim || !detajet) {
    return (
      <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
        <KokaEDetajit titulli={t('m5_request_title')} onKthehu={onKthehu} />
        <Gabim mesazhi={gabim ?? t('m5_not_found')} onProvo={() => void ngarko()} />
      </SafeAreaView>
    );
  }

  const { kerkesa, historia, eskalimet, pergjigjet, konfirmimet } = detajet;
  const p = statusiKerkeses(c)[kerkesa.statusi];
  const eMia = kerkesa.infermieri_id === userId;
  const eskalimiAktiv = eskalimet[eskalimet.length - 1];
  const pergjigjjaPaKonfirmim = pergjigjet.find(
    (pg) => !konfirmimet.some((k) => k.pergjigjja_id === pg.id)
  );
  const mundAnulon = eshteInfermier && mundTeAnulojeKerkesen({ kerkesa, eskalimet, userId, roli });

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={stilet.container}>
      <KokaEDetajit titulli={t('m5_room_n', { n: kerkesa.dhoma })} onKthehu={onKthehu} />
      <ScrollView contentContainerStyle={stilet.scroll}>
        {eshteInfermier && (
          <Rrjedha
            statusi={kerkesa.statusi}
            uEskalua={eskalimet.length > 0}
            hapiTjeter={t(HAPI_TJETER[kerkesa.statusi])}
          />
        )}
        <Seksioni titulli={t('m5_sec_request')}>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
            <Etiketa label={p.label} fg={p.fg} bg={p.bg} />
            <Etiketa
              label={emriIPrioritetit(kerkesa.prioriteti)}
              fg={kerkesa.prioriteti === 'larte' ? c.danger : c.textMuted}
              bg={kerkesa.prioriteti === 'larte' ? c.dangerSoft : c.background}
            />
          </View>
          <Text style={stilet.body}>{kerkesa.pershkrimi}</Text>
          <View style={stilet.gap} />
          <Rreshti label={t('m5_type')} vlera={emriIKategorise(kerkesa.kategoria)} />
          <Rreshti label={t('m5_room')} vlera={kerkesa.dhoma} />
          {kerkesa.vendi_burimi ? (
            <VendiIKerkeses kerkesa={kerkesa} onHarta={onHarta} />
          ) : onHarta ? (
            <Butoni titulli={t('m30_open_map')} lloji="dytesor" onPress={() => onHarta(kerkesa.dhoma)} />
          ) : null}
          {kerkesa.shtrati ? <Rreshti label={t('m5_bed')} vlera={kerkesa.shtrati} /> : null}
          <Rreshti label={t('m5_created')} vlera={oraEData(kerkesa.krijuar_me)} />
          <Rreshti
            label={t('m5_nurse')}
            vlera={
              kerkesa.infermieri_id
                ? eMia
                  ? t('m5_you')
                  : emrat[kerkesa.infermieri_id] ?? t('m5_assigned')
                : t('m5_unassigned')
            }
          />
        </Seksioni>

        {kerkesa.lloji_pacientit ? (
          <PergjigjjaPerPacientin
            kerkesaId={kerkesa.id}
            pergjigjja={kerkesa.pergjigjja_per_pacientin}
            pergjigjurMe={kerkesa.pergjigjur_pacientit_me}
            mundTePergjigjet={eshteInfermier && kerkesa.statusi !== 'CANCELLED'}
            onNdryshim={() => void ngarko(true)}
          />
        ) : null}

        {eskalimet.map((e) => {
          const pe = statusiEskalimit(c)[e.statusi];
          const pg = pergjigjet.filter((x) => x.eskalimi_id === e.id);
          return (
            <Seksioni key={e.id} titulli={t('m5_sec_escalation')}>
              <View style={{ flexDirection: 'row', marginBottom: 8 }}>
                <Etiketa label={pe.label} fg={pe.fg} bg={pe.bg} />
              </View>
              <Rreshti label={t('m5_doctor')} vlera={emrat[e.mjeku_id] ?? t('m5_doctor')} />
              <Rreshti label={t('m5_sent')} vlera={oraEData(e.krijuar_me)} />
              <PamjaESbar e={e} />
              {e.statusi === 'REFUZUAR' && e.arsyeja_e_refuzimit ? (
                <View style={{ marginTop: 12 }}>
                  <Text style={stilet.muted}>{t('m17_declined_title')}</Text>
                  <Text style={stilet.body}>{e.arsyeja_e_refuzimit}</Text>
                </View>
              ) : null}
              {pg.map((x) => {
                const konfirmuar = konfirmimet.find((k) => k.pergjigjja_id === x.id);
                return (
                  <View key={x.id} style={{ marginTop: 12 }}>
                    <Text style={[stilet.muted]}>
                      {t('m5_doctor_reply')} · {emriIKategoriseSePergjigjes(x.kategoria)}
                    </Text>
                    <Text style={stilet.body}>{x.pergjigjja}</Text>
                    <Text style={[stilet.muted, { fontSize: 12, marginTop: 4 }]}>
                      {oraEData(x.krijuar_me)}
                      {konfirmuar ? ` · ${t('m5_acknowledged_at', { ora: oraEData(konfirmuar.konfirmuar_me) })}` : ''}
                    </Text>
                  </View>
                );
              })}
            </Seksioni>
          );
        })}

        {eshteInfermier && (
          <View style={{ gap: 10, marginBottom: 16 }}>
            {kerkesa.statusi === 'PENDING' && (
              <Butoni
                titulli={t('m5_accept')}
                duke={veprimi === 'prano'}
                onPress={() =>
                  void kryej('prano', () => pranoKerkesen(kerkesa.id), t('m5_accept_ok'))
                }
              />
            )}

            {eMia && (kerkesa.statusi === 'ACCEPTED' || kerkesa.statusi === 'FOLLOW_UP') && (
              <Butoni
                titulli={kerkesa.statusi === 'FOLLOW_UP' ? t('m5_continue') : t('m5_start')}
                duke={veprimi === 'fillo'}
                onPress={() =>
                  void kryej('fillo', () => filloKerkesen(kerkesa.id), t('m5_started'))
                }
              />
            )}

            {eMia && kerkesa.statusi === 'IN_PROGRESS' && !eskalim && (
              <>
                <Butoni
                  titulli={t('m5_complete')}
                  duke={veprimi === 'perfundo'}
                  onPress={async () => {
                    const po = await pyet({
                      titulli: t('m5_complete_q'),
                      teksti: t('m5_complete_body'),
                      po: t('m5_yes_complete'),
                      jo: t('m5_no'),
                    });
                    if (po) {
                      void kryej('perfundo', () => perfundoKerkesen(kerkesa.id), t('m5_completed_ok'));
                    }
                  }}
                />
                <Butoni
                  titulli={t('m5_escalate')}
                  lloji="rrezik"
                  onPress={() => void hapEskalimin()}
                />
              </>
            )}

            {eMia && kerkesa.statusi === 'IN_PROGRESS' && eskalim && (
              <Seksioni titulli={t('m5_sec_escalate')}>
                <Text style={stilet.label}>{t('m5_doctor')}</Text>
                {mjeket.length === 0 ? (
                  <Text style={stilet.muted}>{t('m5_loading_doctors')}</Text>
                ) : (
                  <Zgjedhjet
                    vlera={mjeku}
                    opsionet={mjeket.map((m) => ({ value: m.id, label: m.emri }))}
                    onNdrysho={setMjeku}
                  />
                )}
                <Text style={[stilet.label, { marginTop: 12 }]}>{t('m26_sbar_title')}</Text>
                <Text style={stilet.muted}>{t('m26_sbar_hint')}</Text>
                {(
                  [
                    ['situata', 'm26_sbar_s', 'm26_sbar_s_ph', 250],
                    ['sfondi', 'm26_sbar_b', 'm26_sbar_b_ph', 250],
                    ['vleresimi', 'm26_sbar_a', 'm26_sbar_a_ph', 250],
                    ['kerkesa', 'm26_sbar_r', 'm26_sbar_r_ph', 200],
                  ] as const
                ).map(([fusha, label, ph, max]) => (
                  <View key={fusha}>
                    <Text style={stilet.label}>{t(label)}</Text>
                    <TextInput
                      style={[stilet.input, stilet.textArea, { backgroundColor: c.background, minHeight: 64 }]}
                      placeholder={t(ph)}
                      placeholderTextColor={c.placeholder}
                      value={sbar[fusha]}
                      onChangeText={(v) => setSbar((x) => ({ ...x, [fusha]: v }))}
                      multiline
                      maxLength={max}
                      accessibilityLabel={t(label)}
                    />
                    {fusha === 'sfondi' && kerkesa.hospitalizimi_id ? (
                      <Butoni
                        titulli={t('m26_sbar_add_vitals')}
                        lloji="dytesor"
                        duke={dukeMatja}
                        onPress={() => void shtoMatjenEFundit(kerkesa.hospitalizimi_id as string)}
                      />
                    ) : null}
                  </View>
                ))}
                <View style={{ gap: 8, marginTop: 14 }}>
                  <Butoni titulli={t('m5_send_doctor')} duke={veprimi === 'eskalo'} onPress={dergoEskalimin} />
                  <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setEskalim(false)} />
                </View>
              </Seksioni>
            )}

            {eMia && kerkesa.statusi === 'DOCTOR_RESPONDED' && pergjigjjaPaKonfirmim && (
              <Butoni
                titulli={t('m5_ack_btn')}
                duke={veprimi === 'konfirmo'}
                onPress={() =>
                  void kryej(
                    'konfirmo',
                    () => infermieriKonfirmon(pergjigjjaPaKonfirmim.id),
                    t('m5_ack_ok')
                  )
                }
              />
            )}

            {eMia && kerkesa.statusi === 'ESCALATED' && eskalimiAktiv && (
              <Text style={[stilet.muted, { textAlign: 'center' }]}>
                {t('m5_waiting_doctor', {
                  statusi: statusiEskalimit(c)[eskalimiAktiv.statusi].label.toLowerCase(),
                })}
              </Text>
            )}

            {roli === 'HEAD_NURSE' && mundTeRicaktohet(kerkesa.statusi) && !eskalim && !anulim ? (
              <Butoni
                titulli={t('m17_reassign')}
                lloji="dytesor" kerkonLidhje
                duke={veprimi === 'ricakto'}
                onPress={async () => {
                  const id = await ricaktimi.zgjidh(kerkesa.infermieri_id);
                  if (id) void kryej('ricakto', () => ricaktoKerkesen(kerkesa.id, id), t('m17_reassigned'));
                }}
              />
            ) : null}

            {mundAnulon && !eskalim && !anulim && (
              <Butoni titulli={t('m6_cx_request')} lloji="dytesor" onPress={() => setAnulim(true)} />
            )}

            {mundAnulon && anulim && (
              <Seksioni titulli={t('m6_cx_title')}>
                <Text style={stilet.label}>{t('m6_cx_pick')}</Text>
                <Zgjedhjet
                  vlera={arsyejaEAnulimit}
                  opsionet={(['m6_cx_mistake', 'm6_cx_not_needed', 'm6_cx_duplicate'] as const).map((k) => ({
                    value: k,
                    label: t(k),
                  }))}
                  onNdrysho={setArsyejaEAnulimit}
                />
                <TextInput
                  style={[stilet.input, { backgroundColor: c.background, marginTop: 10 }]}
                  placeholder={t('m6_cx_other_ph')}
                  placeholderTextColor={c.placeholder}
                  value={arsyeTjeter}
                  onChangeText={setArsyeTjeter}
                  maxLength={300}
                />
                <Text style={[stilet.muted, { fontSize: 12, marginTop: 6 }]}>{t('m5_no_real_names')}</Text>
                <View style={{ gap: 8, marginTop: 14 }}>
                  <Butoni
                    titulli={t('m6_cx_confirm')}
                    lloji="rrezik"
                    duke={veprimi === 'anulo'}
                    onPress={() => void dergoAnulimin()}
                  />
                  <Butoni titulli={t('m6_cx_keep')} lloji="dytesor" onPress={() => setAnulim(false)} />
                </View>
              </Seksioni>
            )}
          </View>
        )}

        <Seksioni titulli={t('m5_history')}>
          <Historiku historia={historia} emrat={emrat} />
        </Seksioni>
      </ScrollView>
      {dritarja}
      {ricaktimi.dritarja}
    </SafeAreaView>
  );
}
