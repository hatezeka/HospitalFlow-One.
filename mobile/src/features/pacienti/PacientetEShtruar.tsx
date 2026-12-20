import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema, type Ngjyrat } from '@/tema/tema';

import { merrMjeket, SPECIALITETET } from '../kujdesi/api';
import { useEtiketat } from '../kujdesi/etiketat';
import { gjejDhomen, repartiI } from '../lokacionet/api';
import { prefiksiIRepartit } from '../lokacionet/etiketat';
import { useLokacionet } from '../lokacionet/useLokacionet';
import { Bosh, Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto, useKonfirmim, Zgjedhjet, useKontrolliILidhjes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { ZgjedhesiIDisponueshmerise } from '../kartela/Disponueshmeria';
import {
  caktoFushen,
  caktoMjekun,
  kodiIPacientitIVlefshem,
  krijoKodinELidhjes,
  merrPacientetEShtruar,
  pranoPacientin,
  shkarkoPacientin,
  type KodiILidhjes,
  type PacientiIShtruar,
} from './api';

const oraE = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Pacientet e shtruar (M10). Infermierja pranon pacientin ne shtrat (vetem me
 * kod regjistri, pa emer), cakton mjekun, krijon kodin per telefonin e
 * pacientit dhe e shkarkon. Mjeku sheh vetem pacientet ku eshte pergjegjes.
 */
export default function PacientetEShtruar({
  eshteMjek,
  onHap,
  onFtesat,
  onHarta,
}: {
  eshteMjek: boolean;
  onHap: (hospitalizimiId: string) => void;
  /** Faza 8: hap dhomen e pacientit ne harte, pa kaluar nga kartela. */
  onHarta?: (dhoma: string) => void;
  /** Ekrani i ftesave te lokacionit (N1). */
  onFtesat?: () => void;
}) {
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c), [c]);
  const { t } = useGjuha();
  // Reparti del nga struktura e spitalit kur dhoma perputhet (N1); perndryshe vetem dhoma.
  const lokacionet = useLokacionet();
  const { pyet, dritarja } = useKonfirmim();
  const { kohaMePare } = useEtiketat();

  const [lista, setLista] = useState<PacientiIShtruar[]>([]);
  const [duke, setDuke] = useState(true);
  const [rifreskim, setRifreskim] = useState(false);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);
  const [mjeket, setMjeket] = useState<{ id: string; emri: string }[]>([]);
  const [hapurMjekun, setHapurMjekun] = useState<string | null>(null);
  const [hapurFushen, setHapurFushen] = useState<string | null>(null);
  const [kodi, setKodi] = useState<KodiILidhjes | null>(null);

  // Formulari i pranimit
  const [kodiPacientit, setKodiPacientit] = useState('');
  const [dhoma, setDhoma] = useState('');
  const [shtrati, setShtrati] = useState('');
  const [dukePranuar, setDukePranuar] = useState(false);

  const ngarko = useCallback(
    async (heshtur = false) => {
      if (!heshtur) setGabim(null);
      try {
        setLista(await merrPacientetEShtruar());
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

  useEffect(() => {
    if (eshteMjek) return;
    let aktiv = true;
    merrMjeket()
      .then((m) => {
        if (aktiv) setMjeket(m ?? []);
      })
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, [eshteMjek]);

  // Kerkesat e pacienteve ndryshojne numrin e kerkesave te hapura.
  useNdryshimeLive([{ tabela: 'service_requests' }], () => void ngarko(true));

  const prano = async () => {
    const k = kodiPacientit.trim().toUpperCase();
    if (!k || !dhoma.trim()) {
      njofto(t('m10_fill_admit'));
      return;
    }
    if (!kodiIPacientitIVlefshem(k)) {
      njofto(t('m10_patient_code'), t('m10_patient_code_ph'));
      return;
    }
    setDukePranuar(true);
    try {
      await pranoPacientin(k, dhoma.trim(), shtrati.trim() || null);
      setKodiPacientit('');
      setDhoma('');
      setShtrati('');
      njofto(t('m10_admitted'));
      await ngarko(true);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDukePranuar(false);
    }
  };

  const kaLidhje = useKontrolliILidhjes();
  const veprim = async (id: string, fn: () => Promise<void>) => {
    if (!kaLidhje()) return; // UX-S0 (R-03): pa internet veprimi nuk nis
    setZene(id);
    try {
      await fn();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
      await ngarko(true);
    }
  };

  const shkarko = async (p: PacientiIShtruar) => {
    const po = await pyet({
      titulli: t('m10_discharge_q'),
      teksti: t('m10_discharge_body'),
      po: t('m10_discharge_yes'),
      jo: t('m5_no'),
    });
    if (!po) return;
    await veprim(p.hospitalizimi_id, async () => {
      await shkarkoPacientin(p.hospitalizimi_id);
      njofto(t('m10_discharged'));
    });
  };

  const emriIFushes = (f: string) => t(`m6_sp_${f}` as CelesiM5);

  const vendi = (p: PacientiIShtruar) =>
    `${prefiksiIRepartit(repartiI(lokacionet, gjejDhomen(lokacionet, p.dhoma)))}${t('m10_room_n', { n: p.dhoma })}${p.shtrati ? ` · ${t('m10_bed_n', { n: p.shtrati })}` : ''}`;

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m10_patients_title')} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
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
          <Text style={s.muted}>{eshteMjek ? t('m10_patients_sub_doctor') : t('m10_patients_sub_nurse')}</Text>
          {eshteMjek ? <ZgjedhesiIDisponueshmerise /> : null}
          {onFtesat ? <Butoni titulli={t('m13_invitations')} lloji="dytesor" onPress={onFtesat} /> : null}

          {!eshteMjek ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>{t('m10_admit')}</Text>
              <Text style={s.label}>{t('m10_patient_code')}</Text>
              <TextInput
                style={s.input}
                value={kodiPacientit}
                onChangeText={(v) => setKodiPacientit(v.toUpperCase())}
                placeholder={t('m10_patient_code_ph')}
                placeholderTextColor={c.placeholder}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={32}
              />
              <View style={s.row}>
                <View style={s.flex}>
                  <Text style={s.label}>{t('m10_room')}</Text>
                  <TextInput style={s.input} value={dhoma} onChangeText={setDhoma} maxLength={30} />
                </View>
                <View style={s.flex}>
                  <Text style={s.label}>{t('m10_bed')}</Text>
                  <TextInput
                    style={s.input}
                    value={shtrati}
                    onChangeText={setShtrati}
                    placeholder={t('m10_bed_ph')}
                    placeholderTextColor={c.placeholder}
                    maxLength={20}
                  />
                </View>
              </View>
              <View style={s.gap} />
              <Butoni titulli={t('m10_admit_btn')} duke={dukePranuar} onPress={() => void prano()} />
            </View>
          ) : null}

          {lista.length === 0 ? (
            <Bosh
              titulli={t('m10_no_patients')}
              teksti={eshteMjek ? t('m10_no_patients_body_doctor') : t('m10_no_patients_body_nurse')}
            />
          ) : (
            lista.map((p) => (
              <View key={p.hospitalizimi_id} style={s.card}>
                <View style={s.head}>
                  <View style={[s.icon, { backgroundColor: c.accentSoft }]}>
                    <Ikona emri="carcafe" ngjyra={c.accent} madhesia={18} />
                  </View>
                  <View style={s.flex}>
                    <Text style={s.cardTitle}>{vendi(p)}</Text>
                    <Text style={s.muted}>
                      {p.kodi} · {kohaMePare(p.hapur_me)}
                    </Text>
                  </View>
                </View>
                <View style={s.badges}>
                  <Etiketa
                    label={p.mjeku ? `${t('m10_doctor')}: ${p.mjeku}` : t('m10_no_doctor')}
                    fg={p.mjeku ? c.text : c.warning}
                    bg={p.mjeku ? c.background : c.warningSoft}
                  />
                  {p.fusha ? (
                    <Etiketa
                      label={`${t('m34_field')}: ${p.fusha_e_caktuar ? emriIFushes(p.fusha) : t('m34_field_from_doctor', { fusha: emriIFushes(p.fusha) })}`}
                      fg={c.accent}
                      bg={c.accentSoft}
                    />
                  ) : null}
                  <Etiketa
                    label={p.pajisja_e_lidhur ? t('m10_phone_linked') : t('m10_phone_not_linked')}
                    fg={p.pajisja_e_lidhur ? c.success : c.textMuted}
                    bg={p.pajisja_e_lidhur ? c.successSoft : c.background}
                  />
                  {p.kerkesa_te_hapura > 0 ? (
                    <Etiketa label={t('m10_open_requests', { n: p.kerkesa_te_hapura })} fg={c.info} bg={c.infoSoft} />
                  ) : null}
                  {p.ne_ekip && !eshteMjek ? <Etiketa label={t('m10_in_team')} fg={c.accent} bg={c.accentSoft} /> : null}
                </View>
                {p.infermierja ? <Text style={s.muted}>{`${t('m10_nurse')}: ${p.infermierja}`}</Text> : null}
                <View style={s.row}>
                  <View style={s.flex}>
                    <Butoni titulli={t('m11_open_chart')} lloji="dytesor" onPress={() => onHap(p.hospitalizimi_id)} />
                  </View>
                  {onHarta && p.dhoma ? (
                    <View style={s.flex}>
                      <Butoni titulli={t('m30_open_map')} lloji="dytesor" onPress={() => onHarta(p.dhoma)} />
                    </View>
                  ) : null}
                </View>

                {!eshteMjek ? (
                  <>
                    <View style={[s.actions, { flexWrap: 'wrap' }]}>
                      <View style={{ flexGrow: 1, flexBasis: 150 }}>
                        <Butoni
                          titulli={t('m10_code_btn')}
                          duke={zene === p.hospitalizimi_id}
                          onPress={() =>
                            void veprim(p.hospitalizimi_id, async () => setKodi(await krijoKodinELidhjes(p.hospitalizimi_id)))
                          }
                        />
                      </View>
                      <View style={{ flexGrow: 1, flexBasis: 150 }}>
                        <Butoni
                          titulli={t('m10_assign_doctor')}
                          lloji="dytesor"
                          onPress={() => {
                            setHapurFushen(null);
                            setHapurMjekun((h) => (h === p.hospitalizimi_id ? null : p.hospitalizimi_id));
                          }}
                        />
                      </View>
                      {/* M34: fusha vendos kujt i shkojne kerkesat kur pacienti nuk ka infermiere ose mjek. */}
                      {p.fusha_e_caktuar !== undefined ? (
                        <View style={{ flexGrow: 1, flexBasis: 150 }}>
                          <Butoni
                            titulli={t('m34_field_btn')}
                            lloji="dytesor"
                            onPress={() => {
                              setHapurMjekun(null);
                              setHapurFushen((h) => (h === p.hospitalizimi_id ? null : p.hospitalizimi_id));
                            }}
                          />
                        </View>
                      ) : null}
                    </View>
                    {hapurFushen === p.hospitalizimi_id ? (
                      <Zgjedhjet
                        vlera={p.fusha_e_caktuar ? (p.fusha ?? '') : ''}
                        opsionet={[
                          { value: '', label: t('m34_field_none') },
                          ...SPECIALITETET.map((f) => ({ value: f as string, label: emriIFushes(f) })),
                        ]}
                        onNdrysho={(f) =>
                          void veprim(p.hospitalizimi_id, async () => {
                            await caktoFushen(p.hospitalizimi_id, f || null);
                            setHapurFushen(null);
                            njofto(t('m34_field_saved'));
                          })
                        }
                      />
                    ) : null}
                    {hapurMjekun === p.hospitalizimi_id ? (
                      <Zgjedhjet
                        vlera={p.mjeku_id}
                        opsionet={mjeket.map((m) => ({ value: m.id, label: m.emri }))}
                        onNdrysho={(id) =>
                          void veprim(p.hospitalizimi_id, async () => {
                            await caktoMjekun(p.hospitalizimi_id, id);
                            setHapurMjekun(null);
                            njofto(t('m10_assigned'));
                          })
                        }
                      />
                    ) : null}
                    <View style={s.gap} />
                    <Butoni titulli={t('m10_discharge')} lloji="rrezik" onPress={() => void shkarko(p)} />
                  </>
                ) : null}
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* Kodi tregohet vetem ketu, nje here; ne server ruhet vetem hash-i. */}
      <Modal visible={kodi !== null} transparent animationType="fade" onRequestClose={() => setKodi(null)}>
        <View style={s.modalBg}>
          <View style={s.modalCard}>
            <Text style={s.cardTitle}>{t('m10_code_title')}</Text>
            <Text style={s.code} selectable accessibilityLabel={kodi?.kodi.split('').join(' ')}>
              {kodi?.kodi}
            </Text>
            <Text style={s.muted}>{kodi ? t('m10_code_valid', { ora: oraE(kodi.skadon_me) }) : ''}</Text>
            <View style={s.gap} />
            <Butoni titulli={t('m10_close')} onPress={() => setKodi(null)} />
          </View>
        </View>
      </Modal>
      {dritarja}
    </SafeAreaView>
  );
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, paddingBottom: 110, gap: 12 },
    flex: { flex: 1 },
    row: { flexDirection: 'row', gap: 10 },
    gap: { height: 10 },
    muted: { color: c.textMuted, fontSize: 14, lineHeight: 19 },
    card: {
      backgroundColor: c.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      gap: 8,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    cardTitle: { color: c.text, fontSize: 16, fontWeight: '700' },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
    label: { fontSize: 13, fontWeight: '600', color: c.textMuted, marginBottom: 6, marginTop: 8 },
    input: {
      backgroundColor: c.background,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      padding: 12,
      fontSize: 16,
      color: c.text,
    },
    modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
    modalCard: { backgroundColor: c.surface, borderRadius: 20, padding: 22, width: '100%', maxWidth: 380, gap: 8 },
    code: {
      color: c.text,
      fontSize: 38,
      fontWeight: '800',
      letterSpacing: 4,
      textAlign: 'center',
      paddingVertical: 14,
      fontVariant: ['tabular-nums'],
    },
  });
