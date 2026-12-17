import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { useStiletEKarteles } from '../kartela/stilet';
import { merrMjeketSipasSpecialitetit, type MjekuMeSpecialitet } from '../kujdesi/api';
import { oraEData, useEtiketat } from '../kujdesi/etiketat';
import { Bosh, Butoni, DukeNgarkuar, Etiketa, Gabim, GabimIKartes, KokaEDetajit, Zgjedhjet, njofto, useKontrolliILidhjes } from '../kujdesi/ui';
import { merrPacientetEShtruar, type PacientiIShtruar } from '../pacienti/api';
import {
  iRadhes,
  kerkoKonsultim,
  konsultimetQePresin,
  merrKonsultimet,
  merrRaundin,
  merrRezultatet,
  shenjoViziten,
  shqyrtoRezultatin,
  veprimetEKonsultimit,
  veproKonsultimin,
  type Konsultimi,
  type PacientiIRaundit,
  type RezultatiPerShqyrtim,
  type VeprimiIKonsultimit,
} from './apiMjeku';

const vendiI = (t: ReturnType<typeof useGjuha>['t'], p: { kodi: string; dhoma: string; shtrati: string | null }) =>
  `${p.kodi} · ${t('m10_room_n', { n: p.dhoma })}${p.shtrati ? ` · ${t('m10_bed_n', { n: p.shtrati })}` : ''}`;

/** Veprim me server: pa lidhje nuk nis; suksesi shfaqet vetem pas pergjigjes. */
function useVeprimi(pas: () => Promise<void> | void) {
  const { t } = useGjuha();
  const kaLidhje = useKontrolliILidhjes();
  const [zene, setZene] = useState<string | null>(null);
  const kryej = async (id: string, fn: () => Promise<unknown>, sukses?: string) => {
    if (!kaLidhje()) return false;
    setZene(id);
    try {
      await fn();
      if (sukses) njofto(sukses);
      return true;
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
      return false;
    } finally {
      setZene(null);
      await pas();
    }
  };
  return { zene, kryej };
}

// ---------------------------------------------------------------------------
// SD-08: rezultatet per shqyrtim (karta ne Kreun e mjekut)
// ---------------------------------------------------------------------------

/**
 * Detyrat qe mjeku dergoi dhe qe infermierja i mbylli. Hapja e kartes nuk eshte shqyrtim:
 * mjeku shtyp "Shqyrtuar" vete. Kur nuk ka asgje te pashqyrtuar, karta nuk shfaqet.
 */
export function KartaERezultateve({ onHap }: { onHap: (hospitalizimiId: string, detyraId: string) => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const [lista, setLista] = useState<RezultatiPerShqyrtim[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrRezultatet());
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : null);
    }
  }, []);
  const { zene, kryej } = useVeprimi(ngarko);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  if (gabim && !lista) {
    return (
      <View style={{ marginHorizontal: 16, marginTop: 10 }}>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  const pa = (lista ?? []).filter((r) => !r.shqyrtuar_me);
  if (pa.length === 0) return null;

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 10 }]}>
      <View style={s.row}>
        <Ikona emri="kryer" ngjyra={c.accent} madhesia={18} />
        <Text style={[s.title, s.flex]}>{t('m27_results_title', { n: pa.length })}</Text>
      </View>
      <Text style={s.faint}>{t('m27_results_hint')}</Text>
      {pa.slice(0, 5).map((r) => {
        const kryer = r.statusi === 'KRYER';
        return (
          <View key={r.detyra_id} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8, gap: 4 }}>
            <Pressable
              onPress={() => onHap(r.hospitalizimi_id, r.detyra_id)}
              accessibilityRole="button"
              accessibilityLabel={`${vendiI(t, r)}: ${r.pershkrimi}`}
              style={({ pressed }) => [{ minHeight: 44, gap: 4 }, pressed && { opacity: 0.7 }]}
            >
              <Text style={s.body}>{r.pershkrimi}</Text>
              <View style={s.wrap}>
                <Etiketa
                  label={kryer ? t('m27_result_done') : t('m27_result_not_done')}
                  fg={kryer ? c.success : c.danger}
                  bg={kryer ? c.successSoft : c.dangerSoft}
                />
                {r.nga_urdhri ? <Etiketa label={t('m27_result_from_order')} fg={c.accent} bg={c.accentSoft} /> : null}
              </View>
              {r.arsyeja ? <Text style={s.muted}>{r.arsyeja}</Text> : null}
              <Text style={s.faint}>
                {vendiI(t, r)} · {r.mbyllur_nga ? `${r.mbyllur_nga} · ` : ''}
                {kohaMePare(r.mbyllur_me)}
              </Text>
            </Pressable>
            <Butoni
              titulli={t('m27_mark_reviewed')}
              lloji="dytesor"
              kerkonLidhje
              duke={zene === r.detyra_id}
              onPress={() => void kryej(r.detyra_id, () => shqyrtoRezultatin(r.detyra_id), t('m27_reviewed_ok'))}
            />
          </View>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------
// SD-07: karta e konsultimeve qe presin mjekun
// ---------------------------------------------------------------------------

export function KartaEKonsultimeve({ onHap }: { onHap: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [n, setN] = useState(0);

  useEffect(() => {
    let aktiv = true;
    merrKonsultimet()
      .then((l) => aktiv && setN(konsultimetQePresin(l)))
      .catch(() => undefined); // karta eshte vetem njoftim; ekrani i konsultimeve e shfaq gabimin
    return () => {
      aktiv = false;
    };
  }, []);

  if (n === 0) return null;
  return (
    <Pressable
      onPress={onHap}
      accessibilityRole="button"
      style={({ pressed }) => [s.card, s.row, { marginHorizontal: 16, marginTop: 10, minHeight: 56 }, pressed && { opacity: 0.85 }]}
    >
      <Ikona emri="mjeku" ngjyra={c.accent} madhesia={20} />
      <Text style={[s.title, s.flex]}>{t('m27_cons_waiting_you', { n })}</Text>
      <Ikona emri="perpara" ngjyra={c.accent} madhesia={16} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// SD-06: Raundi i vizitave
// ---------------------------------------------------------------------------

export function RaundiIMjekut({
  onKthehu,
  onHapKartelen,
}: {
  onKthehu: () => void;
  onHapKartelen: (hospitalizimiId: string) => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lista, setLista] = useState<PacientiIRaundit[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrRaundin());
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);
  const { zene, kryej } = useVeprimi(ngarko);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const radhes = lista ? iRadhes(lista) : null;
  const vizituar = (lista ?? []).filter((p) => p.vizituar_sot).length;

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m27_round_title')} onKthehu={onKthehu} />
      {gabim && !lista ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : lista === null ? (
        <DukeNgarkuar />
      ) : lista.length === 0 ? (
        <Bosh titulli={t('m27_round_title')} teksti={t('m25_no_team_patients')} />
      ) : (
        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={
            <RefreshControl
              refreshing={rifreskim}
              onRefresh={async () => {
                setRifreskim(true);
                await ngarko();
                setRifreskim(false);
              }}
            />
          }
        >
          <Text style={s.muted}>{t('m27_round_hint')}</Text>
          <Text style={s.title}>{t('m27_round_progress', { n: vizituar, gjithsej: lista.length })}</Text>
          <Text style={s.faint}>{t('m27_round_since')}</Text>
          {lista.map((p) => {
            const eRadhes = radhes?.hospitalizimi_id === p.hospitalizimi_id;
            return (
              <View key={p.hospitalizimi_id} style={[s.card, eRadhes && { borderColor: c.accent, borderWidth: 2 }, p.vizituar_sot && s.cardDone]}>
                <View style={s.row}>
                  <Ikona emri="carcafe" ngjyra={c.accent} madhesia={20} />
                  <Text style={[s.title, s.flex]}>{vendiI(t, p)}</Text>
                </View>
                <View style={s.wrap}>
                  {eRadhes ? <Etiketa label={t('m27_round_next')} fg={c.accent} bg={c.accentSoft} /> : null}
                  <Etiketa
                    label={p.vizituar_sot ? t('m27_round_visited') : t('m27_round_not_visited')}
                    fg={p.vizituar_sot ? c.success : c.textMuted}
                    bg={p.vizituar_sot ? c.successSoft : c.background}
                  />
                  {p.roli_ne_ekip === 'KONSULENT' ? <Etiketa label={t('m27_consultant')} fg={c.info} bg={c.infoSoft} /> : null}
                  {p.te_pakryera_te_reja > 0 ? (
                    <Etiketa label={t('m27_round_not_done', { n: p.te_pakryera_te_reja })} fg={c.danger} bg={c.dangerSoft} />
                  ) : null}
                </View>
                <Text style={s.faint}>
                  {p.raporti_i_fundit ? t('m27_round_last_report', { koha: oraEData(p.raporti_i_fundit) }) : t('m27_round_no_report')}
                </Text>
                <Text style={s.body}>
                  {t('m27_round_new_notes', { n: p.shenime_te_reja })} · {t('m27_round_new_vitals', { n: p.matje_te_reja })} ·{' '}
                  {t('m27_round_open_tasks', { n: p.detyra_te_hapura })}
                </Text>
                <View style={s.actions}>
                  <View style={s.flex}>
                    <Butoni titulli={t('m25_open_patient')} lloji="dytesor" onPress={() => onHapKartelen(p.hospitalizimi_id)} />
                  </View>
                  {!p.vizituar_sot ? (
                    <View style={s.flex}>
                      <Butoni
                        titulli={t('m27_round_mark')}
                        duke={zene === p.hospitalizimi_id}
                        onPress={() => void kryej(p.hospitalizimi_id, () => shenjoViziten(p.hospitalizimi_id), t('m27_round_marked'))}
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// SD-07: Konsultimet
// ---------------------------------------------------------------------------

const STATUSI: Record<Konsultimi['statusi'], CelesiM5> = {
  KERKUAR: 'm27_cons_st_KERKUAR',
  PRANUAR: 'm27_cons_st_PRANUAR',
  PERGJIGJUR: 'm27_cons_st_PERGJIGJUR',
  MBYLLUR: 'm27_cons_st_MBYLLUR',
  REFUZUAR: 'm27_cons_st_REFUZUAR',
  ANULUAR: 'm27_cons_st_ANULUAR',
};

const VEPRIMI: Record<VeprimiIKonsultimit, CelesiM5> = {
  PRANO: 'm27_cons_accept',
  REFUZO: 'm27_cons_decline',
  PERGJIGJU: 'm27_cons_answer',
  MBYLL: 'm27_cons_confirm',
  ANULO: 'm27_cons_cancel',
};

export function Konsultimet({
  userId,
  onKthehu,
  onHapKartelen,
}: {
  userId: string;
  onKthehu: () => void;
  onHapKartelen: (hospitalizimiId: string) => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lista, setLista] = useState<Konsultimi[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [drejtimi, setDrejtimi] = useState<Konsultimi['drejtimi']>('HYRESE');
  const [forma, setForma] = useState(false);
  // Teksti per refuzim / pergjigje, sipas konsultimit qe po plotesohet.
  const [teksti, setTeksti] = useState<{ id: string; veprimi: VeprimiIKonsultimit; vlera: string } | null>(null);

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrKonsultimet());
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);
  const { zene, kryej } = useVeprimi(ngarko);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const hyrese = (lista ?? []).filter((k) => k.drejtimi === 'HYRESE');
  const dalese = (lista ?? []).filter((k) => k.drejtimi === 'DALESE');
  const shfaqur = drejtimi === 'HYRESE' ? hyrese : dalese;

  const vepro = (k: Konsultimi, v: VeprimiIKonsultimit) => {
    if (v === 'REFUZO' || v === 'PERGJIGJU') {
      if (!teksti || teksti.id !== k.id || teksti.veprimi !== v) {
        setTeksti({ id: k.id, veprimi: v, vlera: '' });
        return;
      }
      void kryej(k.id, () => veproKonsultimin(k.id, v, teksti.vlera), t('m5_saved')).then((ok) => ok && setTeksti(null));
      return;
    }
    void kryej(k.id, () => veproKonsultimin(k.id, v), t('m5_saved'));
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m27_cons_title')} onKthehu={onKthehu} />
      {gabim && !lista ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : lista === null ? (
        <DukeNgarkuar />
      ) : (
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {forma ? (
            <FormaEKonsultimit userId={userId} onMbyll={() => setForma(false)} onDerguar={() => void ngarko().then(() => setDrejtimi('DALESE'))} />
          ) : (
            <Butoni titulli={t('m27_cons_new')} onPress={() => setForma(true)} kerkonLidhje={false} />
          )}
          <Zgjedhjet
            vlera={drejtimi}
            opsionet={[
              { value: 'HYRESE', label: t('m27_cons_in', { n: hyrese.length }) },
              { value: 'DALESE', label: t('m27_cons_out', { n: dalese.length }) },
            ]}
            onNdrysho={setDrejtimi}
          />
          {shfaqur.length === 0 ? <Text style={s.muted}>{t('m27_cons_empty')}</Text> : null}
          {shfaqur.map((k) => {
            const veprimet = veprimetEKonsultimit(k);
            const hapur = k.statusi === 'KERKUAR' || k.statusi === 'PRANUAR' || k.statusi === 'PERGJIGJUR';
            return (
              <View key={k.id} style={[s.card, !hapur && s.cardDone]}>
                <Text style={s.title}>{vendiI(t, k)}</Text>
                <View style={s.wrap}>
                  <Etiketa label={t(STATUSI[k.statusi])} fg={hapur ? c.accent : c.textMuted} bg={hapur ? c.accentSoft : c.background} />
                  {k.prioriteti === 'larte' ? <Etiketa label={t('m24_cat_PRIORITET_I_LARTE')} fg={c.warning} bg={c.warningSoft} /> : null}
                  {k.specialiteti ? (
                    <Etiketa label={t(`m6_sp_${k.specialiteti}` as CelesiM5)} fg={c.textMuted} bg={c.background} />
                  ) : null}
                </View>
                <Text style={s.faint}>
                  {k.drejtimi === 'HYRESE' ? t('m27_cons_from', { emri: k.kerkuesi ?? '—' }) : t('m27_cons_to', { emri: k.konsulenti ?? '—' })} ·{' '}
                  {oraEData(k.kerkuar_me)}
                </Text>
                <Text style={s.body}>{k.arsyeja}</Text>
                {k.pergjigjja ? (
                  <View style={{ gap: 2 }}>
                    <Text style={s.muted}>{t('m27_cons_response')}</Text>
                    <Text style={s.body}>{k.pergjigjja}</Text>
                  </View>
                ) : null}
                {k.arsyeja_e_refuzimit ? <Text style={s.muted}>{k.arsyeja_e_refuzimit}</Text> : null}
                {teksti?.id === k.id ? (
                  <TextInput
                    style={[s.input, s.textArea]}
                    value={teksti.vlera}
                    onChangeText={(v) => setTeksti({ ...teksti, vlera: v })}
                    placeholder={t(teksti.veprimi === 'REFUZO' ? 'm27_cons_decline_ph' : 'm27_cons_answer_ph')}
                    placeholderTextColor={c.placeholder}
                    multiline
                    maxLength={teksti.veprimi === 'REFUZO' ? 300 : 2000}
                    accessibilityLabel={t(teksti.veprimi === 'REFUZO' ? 'm27_cons_decline_ph' : 'm27_cons_answer_ph')}
                  />
                ) : null}
                <View style={[s.actions, { flexWrap: 'wrap' }]}>
                  {k.drejtimi === 'HYRESE' && k.statusi === 'PRANUAR' ? (
                    <View style={s.flex}>
                      <Butoni titulli={t('m25_open_patient')} lloji="dytesor" onPress={() => onHapKartelen(k.hospitalizimi_id)} />
                    </View>
                  ) : null}
                  {veprimet.map((v) => (
                    <View key={v} style={s.flex}>
                      <Butoni
                        titulli={t(VEPRIMI[v])}
                        lloji={v === 'REFUZO' || v === 'ANULO' ? 'rrezik' : 'kryesor'}
                        duke={zene === k.id}
                        onPress={() => vepro(k, v)}
                      />
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function FormaEKonsultimit({ userId, onMbyll, onDerguar }: { userId: string; onMbyll: () => void; onDerguar: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [pacientet, setPacientet] = useState<PacientiIShtruar[]>([]);
  const [mjeket, setMjeket] = useState<MjekuMeSpecialitet[]>([]);
  const [gabim, setGabim] = useState<string | null>(null);
  const [pacienti, setPacienti] = useState<string | null>(null);
  const [mjeku, setMjeku] = useState<string | null>(null);
  const [arsyeja, setArsyeja] = useState('');
  const [iLarte, setILarte] = useState(false);
  const { zene, kryej } = useVeprimi(() => undefined);

  const ngarko = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([merrPacientetEShtruar(), merrMjeketSipasSpecialitetit()]);
      setPacientet(p.filter((x) => x.ne_ekip));
      setMjeket(m.filter((x) => x.id !== userId));
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t, userId]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const dergo = () => {
    if (!pacienti) return njofto(t('m27_cons_need_patient'));
    if (!mjeku) return njofto(t('m27_cons_need_doctor'));
    if (arsyeja.trim().length < 5) return njofto(t('m27_cons_need_reason'));
    void kryej('dergo', () => kerkoKonsultim(pacienti, mjeku, arsyeja, iLarte), t('m27_cons_sent')).then((ok) => {
      if (ok) {
        onMbyll();
        onDerguar();
      }
    });
  };

  if (gabim) return <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />;
  return (
    <View style={s.card}>
      <Text style={s.title}>{t('m27_cons_new')}</Text>
      <Text style={s.faint}>{t('m27_cons_access_note')}</Text>
      <Text style={s.label}>{t('m27_cons_patient')}</Text>
      {pacientet.length === 0 ? <Text style={s.muted}>{t('m25_no_team_patients')}</Text> : null}
      <Zgjedhjet
        vlera={pacienti}
        opsionet={pacientet.map((p) => ({ value: p.hospitalizimi_id, label: vendiI(t, p) }))}
        onNdrysho={setPacienti}
      />
      <Text style={s.label}>{t('m27_cons_doctor')}</Text>
      {mjeket.length === 0 ? <Text style={s.muted}>{t('m27_cons_no_doctors')}</Text> : null}
      <Zgjedhjet
        vlera={mjeku}
        opsionet={mjeket.map((m) => ({ value: m.id, label: `Dr. ${m.emri} ${m.mbiemri} · ${t(`m6_sp_${m.specialiteti}` as CelesiM5)}` }))}
        onNdrysho={setMjeku}
      />
      <Text style={s.label}>{t('m27_cons_reason')}</Text>
      <TextInput
        style={[s.input, s.textArea]}
        value={arsyeja}
        onChangeText={setArsyeja}
        placeholder={t('m27_cons_reason_ph')}
        placeholderTextColor={c.placeholder}
        multiline
        maxLength={500}
        accessibilityLabel={t('m27_cons_reason')}
      />
      <View style={s.row}>
        <Text style={[s.body, s.flex]}>{t('m27_cons_urgent')}</Text>
        <Switch value={iLarte} onValueChange={setILarte} accessibilityLabel={t('m27_cons_urgent')} trackColor={{ true: c.accent, false: c.border }} />
      </View>
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={onMbyll} />
        </View>
        <View style={s.flex}>
          <Butoni titulli={t('m27_cons_send')} duke={zene === 'dergo'} onPress={dergo} />
        </View>
      </View>
    </View>
  );
}
