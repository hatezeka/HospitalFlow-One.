import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { celesIRi, type StatusiKerkeses } from '../kujdesi/api';
import { mundTeKorrigjohet, pershkrimiIMatjes } from './matjet';
import { oraEData, useEtiketat } from '../kujdesi/etiketat';
import { Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto, useKonfirmim, useKontrolliILidhjes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import {
  anuloDetyren,
  disponueshmeriaAktuale,
  dergoMesazh,
  eshteVonuar,
  gjeneroKontrollet,
  INTERVALET_E_KONTROLLIT,
  kerkoAsistence,
  konfirmoMesazhin,
  krijoDetyren,
  krijoKontrollin,
  LLOJET_E_SHENIMIT,
  mbyllDetyren,
  merrDetyrat,
  merrHistorine,
  merrKartelen,
  merrKerkesat,
  merrKontrollet,
  merrMatjet,
  merrMesazhet,
  merrShenimet,
  ndaloKontrollin,
  pranoDetyren,
  korrigjoShenjat,
  regjistroShenjat,
  renditRadhen,
  shkruajShenimin,
  validoMatjen,
  type Detyra,
  type HyrjaEMatjes,
  type Kartela,
  type KerkesaEKarteles,
  type KontrolliIPerseritur,
  type LidhjaEMesazhit,
  type LlojiIDetyres,
  type LlojiIShenimit,
  type Matja,
  type Mesazhi,
  type NgjarjaEHistorise,
  type ShenimiInfermieror,
  eshteIZene,
} from './api';
import { useStiletEKarteles } from './stilet';
import { gjejDhomen, merrShoqerimin, repartiI, vendosShoqerimin } from '../lokacionet/api';
import { prefiksiIRepartit } from '../lokacionet/etiketat';
import { useLokacionet } from '../lokacionet/useLokacionet';
import DokumentimiMjekesor from '../dokumentimi/DokumentimiMjekesor';
import { kerkoPastrimin } from '../dokumentimi/api';
import { ZONA_E_PREKJES } from '@/tema/tema';

type Seksioni = 'detyrat' | 'dokumentimi' | 'shenimet' | 'komunikimi' | 'shenjat' | 'kerkesat' | 'historiku';
const SEKSIONET: { celesi: Seksioni; emri: CelesiM5 }[] = [
  { celesi: 'detyrat', emri: 'm11_sec_tasks' },
  { celesi: 'dokumentimi', emri: 'm15_sec_docs' },
  { celesi: 'shenimet', emri: 'm12_sec_notes' },
  { celesi: 'komunikimi', emri: 'm11_sec_chat' },
  { celesi: 'shenjat', emri: 'm11_sec_vitals' },
  { celesi: 'kerkesat', emri: 'm11_sec_requests' },
  { celesi: 'historiku', emri: 'm11_sec_history' },
];

const MATJA_BOSH: HyrjaEMatjes = { ta_sistolike: '', ta_diastolike: '', pulsi: '', temperatura: '', spo2: '', frymemarrja: '', shenimi: '' };

/**
 * Kartela e pacientit (Patient Workspace): nje vend per detyrat, komunikimin
 * mjek–infermier, shenjat vitale, kerkesat dhe historikun. Raporti dhe terapia
 * (M15) i shkruan vetem mjeku; aplikacioni nuk vlereson vlerat dhe nuk sugjeron.
 */
export default function KartelaEPacientit({
  hospitalizimiId,
  userId,
  eshteMjek,
  onKthehu,
  onFto,
  onHarta,
  seksioniFillestar,
  detyraFokus,
}: {
  /** Faza 8: hap dhomen e pacientit ne harte. */
  onHarta?: (dhoma: string) => void;
  /** UX04: detyra e hapur nga radha del e para dhe e theksuar. */
  detyraFokus?: string;
  /** UX04: "Vazhdo raportin" e hap kartelen direkt te dokumentimi. */
  seksioniFillestar?: Seksioni;
  hospitalizimiId: string;
  userId: string;
  eshteMjek: boolean;
  onKthehu: () => void;
  /** Hap ftesen e re per kete pacient (N1); etiketa eshte kodi dhe dhoma, pa emer. */
  onFto?: (etiketa: string) => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const lokacionet = useLokacionet();
  const { statusiKerkeses, emriIKategorise, kohaMePare, kategorite } = useEtiketat();
  const { pyet, dritarja } = useKonfirmim();

  const [kartela, setKartela] = useState<Kartela | null>(null);
  const [detyrat, setDetyrat] = useState<Detyra[]>([]);
  const [mesazhet, setMesazhet] = useState<Mesazhi[]>([]);
  const [matjet, setMatjet] = useState<Matja[]>([]);
  const [kerkesat, setKerkesat] = useState<KerkesaEKarteles[]>([]);
  const [historia, setHistoria] = useState<NgjarjaEHistorise[]>([]);
  const [shenimet, setShenimet] = useState<ShenimiInfermieror[]>([]);
  const [kontrollet, setKontrollet] = useState<KontrolliIPerseritur[]>([]);
  const [shoqerim, setShoqerim] = useState(false);
  const [duke, setDuke] = useState(true);
  const [rifreskim, setRifreskim] = useState(false);
  const [gabim, setGabim] = useState<string | null>(null);
  const [seksioni, setSeksioni] = useState<Seksioni>(seksioniFillestar ?? 'detyrat');
  const [zene, setZene] = useState<string | null>(null);
  const [koha, setKoha] = useState(() => Date.now());

  // Formularet
  const [pershkrimi, setPershkrimi] = useState('');
  const [lloji, setLloji] = useState<LlojiIDetyres>('DETYRE');
  const [eLarte, setELarte] = useState(false);
  const [afatiOre, setAfatiOre] = useState<number | null>(null);
  const [arsyejaPer, setArsyejaPer] = useState<string | null>(null);
  const [arsyeja, setArsyeja] = useState('');
  const [mesazhi, setMesazhi] = useState('');
  const [mesazhRendesishem, setMesazhRendesishem] = useState(false);
  const [matja, setMatja] = useState<HyrjaEMatjes>(MATJA_BOSH);
  // M26: korrigjimi krijon matje te re; e para mbetet ne histori.
  const [korrigjonMatjen, setKorrigjonMatjen] = useState<Matja | null>(null);
  const [arsyejaK, setArsyejaK] = useState('');
  const [perseritje, setPerseritje] = useState<number | null>(null);
  const [shenimi, setShenimi] = useState('');
  const [llojiIShenimit, setLlojiIShenimit] = useState<LlojiIShenimit>('VEZHGIM');
  const [korrigjon, setKorrigjon] = useState<ShenimiInfermieror | null>(null);
  const [lidhja, setLidhja] = useState<(LidhjaEMesazhit & { teksti: string }) | null>(null);
  const [asistenca, setAsistenca] = useState(false);
  const [kategoriaA, setKategoriaA] = useState('asistence');
  const [pershkrimiA, setPershkrimiA] = useState('');
  const [aRendesishem, setARendesishem] = useState(false);
  // Celesi mbetet i njejte derisa serveri ta pranoje kerkesen (pa dyfishim pas gabimi rrjeti).
  const celesiA = useRef<string | null>(null);
  // UX-S0 (R-08): vetem pergjigjja e leximit te fundit vendoset ne ekran.
  const leximiIFundit = useRef(0);

  const ngarko = useCallback(
    async (heshtur = false) => {
      const nr = ++leximiIFundit.current;
      if (!heshtur) setGabim(null);
      try {
        // Smart Round: detyra e radhes e kontrolleve te perseritura krijohet ketu, pa cron.
        await gjeneroKontrollet().catch(() => 0);
        const [k, d, m, v, r, h, sh, ko] = await Promise.all([
          merrKartelen(hospitalizimiId),
          merrDetyrat(hospitalizimiId),
          merrMesazhet(hospitalizimiId),
          merrMatjet(hospitalizimiId),
          merrKerkesat(hospitalizimiId),
          merrHistorine(hospitalizimiId),
          merrShenimet(hospitalizimiId),
          merrKontrollet(hospitalizimiId),
        ]);
        if (nr !== leximiIFundit.current) return; // pergjigje e vonuar e nje leximi te meparshem
        setKartela(k);
        setDetyrat(d);
        setMesazhet(m);
        setMatjet(v);
        setKerkesat(r);
        setHistoria(h);
        setShenimet(sh);
        setKontrollet(ko);
        setShoqerim(await merrShoqerimin(hospitalizimiId).catch(() => false));
        setKoha(Date.now());
      } catch (e) {
        if (!heshtur && nr === leximiIFundit.current) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      } finally {
        if (nr === leximiIFundit.current) {
          setDuke(false);
          setRifreskim(false);
        }
      }
    },
    [hospitalizimiId, t]
  );

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const filtri = `hospitalizimi_id=eq.${hospitalizimiId}`;
  useNdryshimeLive(
    [
      { tabela: 'detyrat_e_kujdesit', filtri },
      { tabela: 'mesazhet_e_kujdesit', filtri },
      { tabela: 'shenjat_vitale', filtri },
      { tabela: 'service_requests', filtri },
      { tabela: 'shenimet_infermierore', filtri },
    ],
    () => void ngarko(true)
  );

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

  const emriI = (id: string | null) => kartela?.ekipi.find((e) => e.stafi_id === id)?.emri ?? null;
  const aktive = kartela?.statusi === 'AKTIV';

  if (duke) {
    // UX-S0: edhe gjate ngarkimit ka koke dhe "prapa".
    return (
      <SafeAreaView edges={['bottom']} style={s.screen}>
        <KokaEDetajit titulli={t('m11_chart')} onKthehu={onKthehu} />
        <DukeNgarkuar />
      </SafeAreaView>
    );
  }
  if (gabim || !kartela) {
    return (
      <SafeAreaView edges={['bottom']} style={s.screen}>
        <KokaEDetajit titulli={t('m11_chart')} onKthehu={onKthehu} />
        <Gabim mesazhi={gabim ?? t('m5_load_failed')} onProvo={() => void ngarko()} />
      </SafeAreaView>
    );
  }

  const vendi = `${prefiksiIRepartit(repartiI(lokacionet, gjejDhomen(lokacionet, kartela.dhoma)))}${t('m10_room_n', { n: kartela.dhoma })}${kartela.shtrati ? ` · ${t('m10_bed_n', { n: kartela.shtrati })}` : ''}`;

  // ---------------- Detyrat ----------------
  const hapura = renditRadhen(
    detyrat.filter((d) => d.statusi === 'KRIJUAR' || d.statusi === 'PRANUAR'),
    koha
  );
  const mbyllura = detyrat.filter((d) => d.statusi !== 'KRIJUAR' && d.statusi !== 'PRANUAR');

  const ePerseritur = lloji === 'KONTROLL' && perseritje !== null;
  const krijo = () =>
    veprim(
      'krijo',
      async () => {
        if (ePerseritur) {
          await krijoKontrollin(hospitalizimiId, pershkrimi, perseritje, eLarte ? 'larte' : 'normal');
        } else {
          await krijoDetyren({
            hospitalizimi: hospitalizimiId,
            pershkrimi,
            prioriteti: eLarte ? 'larte' : 'normal',
            afati: afatiOre ? new Date(Date.now() + afatiOre * 3600000).toISOString() : null,
            lloji,
          });
        }
        setPershkrimi('');
        setAfatiOre(null);
        setPerseritje(null);
        setELarte(false);
      },
      ePerseritur ? t('m12_check_created', { n: perseritje }) : t('m11_task_created')
    );

  const shkruajPer = (l: LidhjaEMesazhit & { teksti: string }) => {
    setLidhja(l);
    setSeksioni('komunikimi');
  };
  const lidhjaPer = (shkruaj: () => void) =>
    aktive ? (
      <Pressable onPress={shkruaj} accessibilityRole="button" hitSlop={12} style={s.lidhja}>
        <Text style={s.link}>{t('m12_write_about')}</Text>
      </Pressable>
    ) : null;

  const kartaEDetyres = (d: Detyra) => {
    const eHapur = d.statusi === 'KRIJUAR' || d.statusi === 'PRANUAR';
    const vonuar = eshteVonuar(d, koha);
    const mundPranoj = !eshteMjek && d.statusi === 'KRIJUAR' && (!d.caktuar_te || d.caktuar_te === userId);
    const mundMbyll = !eshteMjek && d.statusi === 'PRANUAR' && d.pranuar_nga === userId;
    const mundAnuloj = eHapur && d.krijuar_nga === userId;
    return (
      <View
        key={d.id}
        style={[
          s.card,
          !eHapur && s.cardDone,
          vonuar && s.cardUrgent,
          d.id === detyraFokus && { borderColor: c.accent, borderWidth: 2 },
        ]}
      >
        {d.id === detyraFokus ? <Text style={[s.label, { color: c.accent }]}>{t('m25_opened_task')}</Text> : null}
        <Text style={s.body}>{d.pershkrimi}</Text>
        <View style={s.wrap}>
          <Etiketa label={t(`m11_ts_${d.statusi}` as CelesiM5)} fg={c.accent} bg={c.accentSoft} />
          <Etiketa label={t(`m11_kind_${d.lloji}` as CelesiM5)} fg={c.textMuted} bg={c.background} />
          {d.prioriteti === 'larte' ? <Etiketa label={t('m11_prio_larte')} fg={c.danger} bg={c.dangerSoft} /> : null}
          {vonuar ? <Etiketa label={t('m11_overdue')} fg={c.danger} bg={c.dangerSoft} /> : null}
          {d.afati && eHapur ? <Etiketa label={t('m11_due_at', { ora: oraEData(d.afati) })} fg={c.textMuted} bg={c.background} /> : null}
        </View>
        <Text style={s.faint}>
          {kohaMePare(d.krijuar_me)}
          {emriI(d.krijuar_nga) ? ` · ${t('m11_by', { emri: emriI(d.krijuar_nga) ?? '' })}` : ''}
        </Text>
        {d.shenimi_i_mbylljes ? <Text style={s.muted}>{d.shenimi_i_mbylljes}</Text> : null}
        {arsyejaPer === d.id ? (
          <>
            <TextInput
              style={s.input}
              value={arsyeja}
              onChangeText={setArsyeja}
              placeholder={t('m11_reason_ph')}
              placeholderTextColor={c.placeholder}
              maxLength={300}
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
        ) : mundPranoj || mundMbyll ? (
          <View style={s.actions}>
            {mundPranoj ? (
              <View style={s.flex}>
                <Butoni titulli={t('m11_accept')} duke={zene === d.id} onPress={() => void veprim(d.id, () => pranoDetyren(d.id))} />
              </View>
            ) : null}
            {mundMbyll ? (
              <>
                <View style={s.flex}>
                  <Butoni titulli={t('m11_not_done')} lloji="dytesor" onPress={() => setArsyejaPer(d.id)} />
                </View>
                <View style={s.flex}>
                  <Butoni titulli={t('m11_done')} duke={zene === d.id} onPress={() => void veprim(d.id, () => mbyllDetyren(d.id, true, null))} />
                </View>
              </>
            ) : null}
          </View>
        ) : null}
        {mundAnuloj && arsyejaPer !== d.id ? (
          <Pressable
            onPress={async () => {
              const po = await pyet({ titulli: t('m11_cancel'), teksti: d.pershkrimi, po: t('m6_cx_confirm'), jo: t('m6_cx_keep') });
              if (po) void veprim(d.id, () => anuloDetyren(d.id));
            }}
            accessibilityRole="button"
            hitSlop={12} style={ZONA_E_PREKJES}>
            <Text style={s.danger}>{t('m11_cancel')}</Text>
          </Pressable>
        ) : null}
        {eHapur && arsyejaPer !== d.id ? lidhjaPer(() => shkruajPer({ detyra: d.id, teksti: d.pershkrimi })) : null}
      </View>
    );
  };

  const chip = (aktiv: boolean, teksti: string, onPress: () => void, key?: string) => (
    <Pressable
      key={key ?? teksti}
      style={[s.chip, aktiv && s.chipOn]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: aktiv }}
    >
      <Text style={[s.chipText, aktiv && s.chipTextOn]}>{teksti}</Text>
    </Pressable>
  );

  const fokusi = detyraFokus ? detyrat.find((d) => d.id === detyraFokus) : undefined;
  const seksioniDetyrave = (
    <>
      {fokusi ? kartaEDetyres(fokusi) : null}
      {aktive ? (
        <View style={s.card}>
          <Text style={s.title}>{t('m11_new_task')}</Text>
          <TextInput
            style={[s.input, s.textArea]}
            value={pershkrimi}
            onChangeText={setPershkrimi}
            placeholder={t('m11_task_ph')}
            placeholderTextColor={c.placeholder}
            maxLength={500}
            multiline
          />
          <View style={s.wrap}>
            {(['DETYRE', 'KONTROLL'] as const).map((l) =>
              chip(
                lloji === l,
                t(`m11_kind_${l}`),
                () => {
                  setLloji(l);
                  if (l === 'DETYRE') setPerseritje(null);
                },
                l
              )
            )}
          </View>
          <View style={s.wrap}>
            {chip(!eLarte, t('m11_prio_normal'), () => setELarte(false))}
            {chip(eLarte, t('m11_prio_larte'), () => setELarte(true))}
          </View>
          {lloji === 'KONTROLL' ? (
            <>
              <Text style={s.label}>{t('m12_repeat')}</Text>
              <View style={s.wrap}>
                {[null, ...INTERVALET_E_KONTROLLIT].map((h) =>
                  chip(perseritje === h, h ? t('m12_every_h', { n: h }) : t('m12_repeat_no'), () => setPerseritje(h), `p${h}`)
                )}
              </View>
            </>
          ) : null}
          {!ePerseritur ? (
            <>
              <Text style={s.label}>{t('m11_due')}</Text>
              <View style={s.wrap}>
                {[null, 1, 4, 8].map((h) =>
                  chip(afatiOre === h, h ? t('m11_due_h', { n: h }) : t('m11_due_none'), () => setAfatiOre(h), String(h))
                )}
              </View>
            </>
          ) : null}
          <Butoni titulli={t('m11_create_task')} duke={zene === 'krijo'} onPress={() => void krijo()} />
        </View>
      ) : null}
      {kontrollet.some((k) => k.aktiv) ? (
        <View style={s.card}>
          <Text style={s.title}>{t('m12_checks_active')}</Text>
          {kontrollet
            .filter((k) => k.aktiv)
            .map((k) => (
              <View key={k.id} style={s.row}>
                <View style={s.flex}>
                  <Text style={s.body}>{k.pershkrimi}</Text>
                  <Text style={s.faint}>{t('m12_every_h', { n: k.cdo_ore })}</Text>
                </View>
                <Pressable
                  onPress={async () => {
                    const po = await pyet({
                      titulli: t('m12_check_stop'),
                      teksti: `${k.pershkrimi}\n${t('m12_check_stop_body')}`,
                      po: t('m12_check_stop'),
                      jo: t('m6_cx_keep'),
                    });
                    if (po) void veprim(k.id, () => ndaloKontrollin(k.id), t('m12_check_stopped'));
                  }}
                  accessibilityRole="button"
                  hitSlop={12} style={ZONA_E_PREKJES}>
                  <Text style={s.danger}>{t('m12_check_stop')}</Text>
                </Pressable>
              </View>
            ))}
        </View>
      ) : null}
      {hapura.length === 0 ? (
        <Text style={s.muted}>{t('m11_no_tasks')}</Text>
      ) : (
        hapura.filter((d) => d.id !== fokusi?.id).map(kartaEDetyres)
      )}
      {mbyllura.filter((d) => d.id !== fokusi?.id).map(kartaEDetyres)}
    </>
  );

  // ---------------- Komunikimi ----------------
  const teksiILidhjes = (m: Mesazhi) => {
    if (m.detyra_id) return detyrat.find((d) => d.id === m.detyra_id)?.pershkrimi ?? null;
    if (m.kerkesa_id) {
      const r = kerkesat.find((k) => k.id === m.kerkesa_id);
      return r ? emriIKategorise(r.kategoria) : null;
    }
    return null;
  };
  const seksioniIKomunikimit = (
    <>
      {mesazhet.length === 0 ? <Text style={s.muted}>{t('m11_msg_none')}</Text> : null}
      {mesazhet.map((m) => {
        const imi = m.derguesi_id === userId;
        const mundKonfirmoj = !imi && !m.konfirmuar_me && m.nga_mjeku !== eshteMjek;
        return (
          <View key={m.id} style={[s.bubble, imi ? s.bubbleMine : s.bubbleOther]}>
            <Text style={s.faint}>
              {(emriI(m.derguesi_id) ?? t(m.nga_mjeku ? 'm11_from_doctor' : 'm11_from_nurse'))} · {oraEData(m.krijuar_me)}
            </Text>
            {m.prioriteti === 'larte' ? <Etiketa label={t('m11_msg_important')} fg={c.danger} bg={c.dangerSoft} /> : null}
            {teksiILidhjes(m) ? <Text style={s.faint}>↳ {t('m12_msg_about', { teksti: teksiILidhjes(m) ?? '' })}</Text> : null}
            <Text style={s.body}>{m.teksti}</Text>
            {m.konfirmuar_me ? (
              <Text style={s.faint}>
                ✓ {t('m11_msg_acked', { emri: emriI(m.konfirmuar_nga) ?? '', ora: oraEData(m.konfirmuar_me) })}
              </Text>
            ) : mundKonfirmoj ? (
              <Butoni titulli={t('m11_msg_ack')} duke={zene === m.id} onPress={() => void veprim(m.id, () => konfirmoMesazhin(m.id))} />
            ) : (
              <Text style={s.faint}>{t('m11_msg_waiting')}</Text>
            )}
          </View>
        );
      })}
      {aktive ? (
        <View style={s.card}>
          {lidhja ? (
            <View style={s.row}>
              <Text style={[s.muted, s.flex]} numberOfLines={2}>
                ↳ {t('m12_msg_about', { teksti: lidhja.teksti })}
              </Text>
              <Pressable onPress={() => setLidhja(null)} accessibilityRole="button" accessibilityLabel={t('m5_no')} hitSlop={12} style={ZONA_E_PREKJES}>
                <Text style={s.danger}>✕</Text>
              </Pressable>
            </View>
          ) : null}
          <TextInput
            style={[s.input, s.textArea]}
            value={mesazhi}
            onChangeText={setMesazhi}
            placeholder={t('m11_msg_ph')}
            placeholderTextColor={c.placeholder}
            maxLength={1000}
            multiline
          />
          <View style={s.row}>
            {chip(mesazhRendesishem, t('m11_msg_important'), () => setMesazhRendesishem((v) => !v))}
            <View style={s.flex}>
              <Butoni
                titulli={t('m11_msg_send')}
                duke={zene === 'mesazh'}
                onPress={() =>
                  void veprim('mesazh', async () => {
                    await dergoMesazh(hospitalizimiId, mesazhi, mesazhRendesishem, {
                      detyra: lidhja?.detyra,
                      kerkesa: lidhja?.kerkesa,
                    });
                    setMesazhi('');
                    setMesazhRendesishem(false);
                    setLidhja(null);
                  })
                }
              />
            </View>
          </View>
        </View>
      ) : null}
    </>
  );

  // ---------------- Shenjat vitale ----------------
  const ruajMatjen = () => {
    const r = validoMatjen(matja);
    if (!r.ok) {
      const g = r.gabimi;
      const fushat: Record<string, CelesiM5> = {
        ta_sistolike: 'm11_bp',
        ta_diastolike: 'm11_bp',
        pulsi: 'm11_pulse',
        temperatura: 'm11_temp',
        spo2: 'm11_spo2',
        frymemarrja: 'm11_resp',
      };
      njofto(g.lloji === 'err_number' ? t('m11_err_number', { fusha: t(fushat[g.fusha] ?? 'm11_note') }) : t(`m11_${g.lloji}`));
      return;
    }
    if (korrigjonMatjen) {
      if (arsyejaK.trim().length < 5) {
        njofto(t('m26_correct_need_reason'));
        return;
      }
      const id = korrigjonMatjen.id;
      void veprim(
        'matja',
        async () => {
          await korrigjoShenjat(id, arsyejaK, r.vlerat);
          anuloKorrigjimin();
        },
        t('m11_saved')
      );
      return;
    }
    void veprim(
      'matja',
      async () => {
        await regjistroShenjat(hospitalizimiId, r.vlerat);
        setMatja(MATJA_BOSH);
      },
      t('m11_saved')
    );
  };

  const nisKorrigjimin = (m: Matja) => {
    const tekst = (v: number | null) => (v === null ? '' : String(v));
    setKorrigjonMatjen(m);
    setArsyejaK('');
    setMatja({
      ta_sistolike: tekst(m.ta_sistolike),
      ta_diastolike: tekst(m.ta_diastolike),
      pulsi: tekst(m.pulsi),
      temperatura: tekst(m.temperatura),
      spo2: tekst(m.spo2),
      frymemarrja: tekst(m.frymemarrja),
      shenimi: m.shenimi ?? '',
    });
  };
  const anuloKorrigjimin = () => {
    setKorrigjonMatjen(null);
    setArsyejaK('');
    setMatja(MATJA_BOSH);
  };

  const fusha = (k: keyof HyrjaEMatjes, label: CelesiM5, dhjetore = false) => (
    <View style={s.flex}>
      <Text style={s.label}>{t(label)}</Text>
      <TextInput
        style={s.input}
        value={matja[k]}
        onChangeText={(v) => setMatja((m) => ({ ...m, [k]: v }))}
        keyboardType={dhjetore ? 'decimal-pad' : 'number-pad'}
        maxLength={5}
      />
    </View>
  );

  // M26: cila matje eshte korrigjuar (per etiketen "U korrigjua").
  const teKorrigjuara = new Set(matjet.map((m) => m.korrigjon_id).filter(Boolean));
  const matjaSipasId = new Map(matjet.map((m) => [m.id, m]));

  const seksioniIShenjave = (
    <>
      <Text style={s.faint}>{t('m11_vitals_hint')}</Text>
      {aktive && !eshteMjek ? (
        <View style={s.card}>
          <Text style={s.title}>
            {korrigjonMatjen ? t('m26_correct_title', { ora: oraEData(korrigjonMatjen.matur_me) }) : t('m11_vitals_new')}
          </Text>
          {korrigjonMatjen ? <Text style={s.faint}>{t('m26_correct_hint')}</Text> : null}
          <Text style={s.label}>{t('m11_bp')}</Text>
          <View style={s.row}>
            <TextInput
              // minWidth 0: ne web fusha ka gjeresi minimale dhe dilte jashte ekranit.
              style={[s.input, s.flex, { minWidth: 0 }]}
              value={matja.ta_sistolike}
              onChangeText={(v) => setMatja((m) => ({ ...m, ta_sistolike: v }))}
              keyboardType="number-pad"
              maxLength={3}
              accessibilityLabel={`${t('m11_bp')} 1`}
            />
            <Text style={s.title}>/</Text>
            <TextInput
              style={[s.input, s.flex, { minWidth: 0 }]}
              value={matja.ta_diastolike}
              onChangeText={(v) => setMatja((m) => ({ ...m, ta_diastolike: v }))}
              keyboardType="number-pad"
              maxLength={3}
              accessibilityLabel={`${t('m11_bp')} 2`}
            />
          </View>
          <View style={s.row}>
            {fusha('pulsi', 'm11_pulse')}
            {fusha('temperatura', 'm11_temp', true)}
          </View>
          <View style={s.row}>
            {fusha('spo2', 'm11_spo2')}
            {fusha('frymemarrja', 'm11_resp')}
          </View>
          <Text style={s.label}>{t('m11_note')}</Text>
          <TextInput
            style={s.input}
            value={matja.shenimi}
            onChangeText={(v) => setMatja((m) => ({ ...m, shenimi: v }))}
            maxLength={300}
          />
          {korrigjonMatjen ? (
            <>
              <Text style={s.label}>{t('m26_correct_reason')}</Text>
              <TextInput
                style={s.input}
                value={arsyejaK}
                onChangeText={setArsyejaK}
                placeholder={t('m26_correct_reason_ph')}
                placeholderTextColor={c.placeholder}
                maxLength={300}
                accessibilityLabel={t('m26_correct_reason')}
              />
            </>
          ) : null}
          <View style={s.gap} />
          <Butoni
            titulli={korrigjonMatjen ? t('m26_correct_save') : t('m11_save')}
            duke={zene === 'matja'}
            onPress={ruajMatjen}
          />
          {korrigjonMatjen ? <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={anuloKorrigjimin} /> : null}
        </View>
      ) : null}
      {matjet.length === 0 ? <Text style={s.muted}>{t('m11_vitals_none')}</Text> : null}
      {matjet.map((m) => {
        const eKorrigjuar = teKorrigjuara.has(m.id);
        const ePara = m.korrigjon_id ? matjaSipasId.get(m.korrigjon_id) : undefined;
        return (
          <View key={m.id} style={[s.card, eKorrigjuar && { opacity: 0.75 }]}>
            {eKorrigjuar || m.korrigjon_id ? (
              <View style={s.row}>
                {eKorrigjuar ? <Etiketa label={t('m26_corrected')} fg={c.warning} bg={c.warningSoft} /> : null}
                {m.korrigjon_id ? (
                  <Etiketa
                    label={t('m26_correction_of', { ora: oraEData(ePara?.matur_me ?? m.matur_me) })}
                    fg={c.accent}
                    bg={c.accentSoft}
                  />
                ) : null}
              </View>
            ) : null}
            <Text style={[s.title, eKorrigjuar && { textDecorationLine: 'line-through' }]}>{pershkrimiIMatjes(m)}</Text>
            <Text style={s.faint}>
              {oraEData(m.matur_me)}
              {emriI(m.matur_nga) ? ` · ${emriI(m.matur_nga)}` : ''}
              {m.burimi === 'MANUAL' ? ` · ${t('m26_source_manual')}` : ''}
            </Text>
            {m.shenimi ? <Text style={s.muted}>{m.shenimi}</Text> : null}
            {m.arsyeja_e_korrigjimit ? (
              <Text style={s.muted}>
                {t('m26_correct_reason')}: {m.arsyeja_e_korrigjimit}
              </Text>
            ) : null}
            {/* Serveri e refuzon korrigjimin pas 24 oresh; lidhja fshihet qe te mos premtoje dicka qe nuk lejohet. */}
            {aktive && !eshteMjek && !eKorrigjuar && !korrigjonMatjen && mundTeKorrigjohet(m) ? (
              <Pressable
                onPress={() => nisKorrigjimin(m)}
                style={ZONA_E_PREKJES}
                accessibilityRole="button"
                accessibilityLabel={`${t('m26_correct')}: ${pershkrimiIMatjes(m)}`}
              >
                <Text style={s.lidhja}>{t('m26_correct')}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </>
  );

  // ---------------- Kerkesat ----------------
  const etiketaEStatusit = (statusi: string) => statusiKerkeses(c)[statusi as StatusiKerkeses];
  const dergoAsistencen = () =>
    veprim(
      'asistenca',
      async () => {
        celesiA.current ??= celesIRi();
        await kerkoAsistence({
          hospitalizimi: hospitalizimiId,
          kategoria: kategoriaA,
          pershkrimi: pershkrimiA,
          iRendesishem: aRendesishem,
          celesi: celesiA.current,
        });
        celesiA.current = null;
        setPershkrimiA('');
        setARendesishem(false);
        setAsistenca(false);
      },
      t('m12_ask_help_sent')
    );

  const kerkoPastrim = () =>
    veprim('pastrim', async () => {
      const r = await kerkoPastrimin({ hospitalizimi: hospitalizimiId });
      njofto(r.ekzistonte ? t('m15_cleaning_exists') : t('m15_cleaning_sent'));
    });

  const seksioniIKerkesave = (
    <>
      {aktive ? (
        <Butoni titulli={t('m15_request_cleaning')} lloji="dytesor" kerkonLidhje duke={zene === 'pastrim'} onPress={() => void kerkoPastrim()} />
      ) : null}
      {aktive && !asistenca ? (
        <Butoni titulli={t('m12_ask_help')} lloji="dytesor" onPress={() => setAsistenca(true)} />
      ) : null}
      {aktive && asistenca ? (
        <View style={s.card}>
          <Text style={s.title}>{t('m12_ask_help')}</Text>
          <View style={s.wrap}>
            {kategorite.map((k) => chip(kategoriaA === k.value, k.label, () => setKategoriaA(k.value), k.value))}
          </View>
          <TextInput
            style={[s.input, s.textArea]}
            value={pershkrimiA}
            onChangeText={setPershkrimiA}
            placeholder={t('m12_ask_help_ph')}
            placeholderTextColor={c.placeholder}
            maxLength={500}
            multiline
          />
          <View style={s.wrap}>
            {chip(!aRendesishem, t('m11_prio_normal'), () => setARendesishem(false))}
            {chip(aRendesishem, t('m11_prio_larte'), () => setARendesishem(true))}
          </View>
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni titulli={t('m5_no')} lloji="dytesor" onPress={() => setAsistenca(false)} />
            </View>
            <View style={s.flex}>
              <Butoni titulli={t('m11_msg_send')} duke={zene === 'asistenca'} onPress={() => void dergoAsistencen()} />
            </View>
          </View>
        </View>
      ) : null}
      {kerkesat.length === 0 ? <Text style={s.muted}>{t('m11_no_requests')}</Text> : null}
      {kerkesat.map((r) => {
        const p = etiketaEStatusit(r.statusi);
        return (
          <View key={r.id} style={s.card}>
            <Text style={s.title}>{emriIKategorise(r.kategoria)}</Text>
            <Text style={s.muted} numberOfLines={3}>
              {r.pershkrimi}
            </Text>
            <View style={s.wrap}>
              {p ? <Etiketa label={p.label} fg={p.fg} bg={p.bg} /> : null}
              {r.burimi === 'PACIENT' ? <Etiketa label={t('m10_from_patient')} fg={c.info} bg={c.infoSoft} /> : null}
            </View>
            <Text style={s.faint}>{kohaMePare(r.krijuar_me)}</Text>
            {!['COMPLETED', 'CANCELLED'].includes(r.statusi)
              ? lidhjaPer(() => shkruajPer({ kerkesa: r.id, teksti: emriIKategorise(r.kategoria) }))
              : null}
          </View>
        );
      })}
    </>
  );

  // ---------------- Shenimet infermierore ----------------
  const ruajShenimin = () =>
    veprim(
      'shenimi',
      async () => {
        await shkruajShenimin(hospitalizimiId, shenimi, llojiIShenimit, korrigjon?.id ?? null);
        setShenimi('');
        setKorrigjon(null);
        setLlojiIShenimit('VEZHGIM');
      },
      t('m12_note_saved')
    );
  const korrigjuar = new Set(shenimet.map((n) => n.korrigjon_id).filter(Boolean));
  const seksioniIShenimeve = (
    <>
      <Text style={s.faint}>{t('m12_notes_hint')}</Text>
      {aktive && !eshteMjek ? (
        <View style={s.card}>
          <Text style={s.title}>{t('m12_note_new')}</Text>
          {korrigjon ? (
            <View style={s.row}>
              <Text style={[s.muted, s.flex]}>{t('m12_note_correcting', { ora: oraEData(korrigjon.krijuar_me) })}</Text>
              <Pressable onPress={() => setKorrigjon(null)} accessibilityRole="button" accessibilityLabel={t('m5_no')} hitSlop={12} style={ZONA_E_PREKJES}>
                <Text style={s.danger}>✕</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={s.wrap}>
            {LLOJET_E_SHENIMIT.map((l) =>
              chip(llojiIShenimit === l, t(`m12_nk_${l}`), () => setLlojiIShenimit(l), l)
            )}
          </View>
          <TextInput
            style={[s.input, s.textArea]}
            value={shenimi}
            onChangeText={setShenimi}
            placeholder={t('m12_note_ph')}
            placeholderTextColor={c.placeholder}
            maxLength={2000}
            multiline
          />
          <Butoni titulli={t('m12_note_save')} duke={zene === 'shenimi'} onPress={() => void ruajShenimin()} />
        </View>
      ) : null}
      {shenimet.length === 0 ? <Text style={s.muted}>{t('m12_notes_none')}</Text> : null}
      {shenimet.map((n) => {
        const iKorrigjuari = n.korrigjon_id ? shenimet.find((x) => x.id === n.korrigjon_id) : undefined;
        return (
          <View key={n.id} style={[s.card, korrigjuar.has(n.id) && s.cardDone]}>
            <View style={s.wrap}>
              <Etiketa label={t(`m12_nk_${n.lloji}`)} fg={n.lloji === 'NDRYSHIM' ? c.warning : c.accent} bg={n.lloji === 'NDRYSHIM' ? c.warningSoft : c.accentSoft} />
              {korrigjuar.has(n.id) ? <Etiketa label={t('m12_note_corrected')} fg={c.textMuted} bg={c.background} /> : null}
            </View>
            {iKorrigjuari ? (
              <Text style={s.faint}>↳ {t('m12_note_corrects', { ora: oraEData(iKorrigjuari.krijuar_me) })}</Text>
            ) : null}
            <Text style={s.body}>{n.teksti}</Text>
            <Text style={s.faint}>
              {oraEData(n.krijuar_me)}
              {emriI(n.autori_id) ? ` · ${emriI(n.autori_id)}` : ''}
            </Text>
            {aktive && !eshteMjek && korrigjon?.id !== n.id ? (
              <Pressable onPress={() => setKorrigjon(n)} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
                <Text style={s.link}>{t('m12_note_correct')}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </>
  );

  // ---------------- Historiku ----------------
  const detajiIHistorise = (h: NgjarjaEHistorise) => {
    switch (h.lloji) {
      case 'KERKESE':
        return `${emriIKategorise(h.teksti ?? '')} · ${etiketaEStatusit(h.statusi ?? '')?.label ?? h.statusi ?? ''}`;
      case 'DETYRE':
        return `${h.teksti ?? ''} · ${t(`m11_ts_${h.statusi}` as CelesiM5)}`;
      case 'MESAZH':
        return `${t(h.statusi === 'MJEKU' ? 'm11_from_doctor' : 'm11_from_nurse')}: ${h.teksti ?? ''}`;
      case 'EKIPI':
        return t(h.statusi === 'MJEK' ? 'm10_doctor' : 'm10_nurse');
      default:
        return h.teksti ?? '';
    }
  };
  const seksioniIHistorise = (
    <>
      {historia.length === 0 ? <Text style={s.muted}>{t('m11_no_history')}</Text> : null}
      {historia.map((h, i) => (
        <View key={`${h.koha}-${i}`} style={s.row}>
          <Text style={[s.faint, { width: 78 }]}>{oraEData(h.koha)}</Text>
          <View style={s.flex}>
            <Text style={s.title}>{t(`m11_h_${h.lloji}` as CelesiM5)}</Text>
            {detajiIHistorise(h) ? <Text style={s.muted}>{detajiIHistorise(h)}</Text> : null}
            {h.aktori ? <Text style={s.faint}>{h.aktori}</Text> : null}
          </View>
        </View>
      ))}
    </>
  );

  const permbajtja = {
    detyrat: seksioniDetyrave,
    dokumentimi: (
      <DokumentimiMjekesor hospitalizimiId={hospitalizimiId} eshteMjek={eshteMjek} aktive={aktive} versioni={koha} />
    ),
    shenimet: seksioniIShenimeve,
    komunikimi: seksioniIKomunikimit,
    shenjat: seksioniIShenjave,
    kerkesat: seksioniIKerkesave,
    historiku: seksioniIHistorise,
  }[seksioni];

  const numri: Partial<Record<Seksioni, number>> = {
    detyrat: kartela.detyra_te_hapura,
    komunikimi: kartela.mesazhe_pa_konfirmuar,
    kerkesat: kartela.kerkesa_te_hapura,
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={`${t('m11_chart')} · ${vendi}`} onKthehu={onKthehu} />
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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
          <View style={s.card}>
            <View style={s.row}>
              <View style={s.icon}>
                <Ikona emri="carcafe" ngjyra={c.accent} madhesia={20} />
              </View>
              <View style={s.flex}>
                <Text style={s.bigTitle}>{vendi}</Text>
                <Text style={s.muted}>
                  {kartela.kodi} · {kohaMePare(kartela.hapur_me)}
                  {aktive ? '' : ` · ${t('m11_h_SHKARKIM')}`}
                </Text>
              </View>
              {aktive && onHarta && kartela.dhoma ? (
                <Pressable
                  onPress={() => onHarta(kartela.dhoma)}
                  accessibilityRole="button"
                  accessibilityLabel={t('m30_open_map')}
                  style={[s.chip, { minHeight: 44, justifyContent: 'center', flexDirection: 'row', gap: 6, alignItems: 'center' }]}
                >
                  <Ikona emri="harta" ngjyra={c.accent} madhesia={16} />
                  <Text style={s.chipText}>{t('m30_open_map')}</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={s.label}>{t('m11_team')}</Text>
            {kartela.ekipi.map((e) => {
              const d = disponueshmeriaAktuale(e.disponueshmeria, e.perditesuar_me, koha);
              return (
                <View key={e.stafi_id} style={s.row}>
                  <Ikona emri={e.lloji === 'INFERMIERE' ? 'infermiere' : 'mjeku'} ngjyra={c.textMuted} madhesia={16} />
                  <Text style={[s.body, s.flex]}>{e.emri ?? '—'}</Text>
                  {e.lloji === 'KONSULENT' ? <Etiketa label={t('m27_consultant')} fg={c.info} bg={c.infoSoft} /> : null}
                  <Etiketa
                    label={d ? t(`m11_av_${d}` as CelesiM5) : t('m11_av_unknown')}
                    fg={d === 'I_LIRE' ? c.success : eshteIZene(d) ? c.warning : c.textMuted}
                    bg={d === 'I_LIRE' ? c.successSoft : eshteIZene(d) ? c.warningSoft : c.background}
                  />
                </View>
              );
            })}
            {aktive && onFto ? (
              <Butoni titulli={t('m13_invite_patient')} lloji="dytesor" onPress={() => onFto(`${kartela.kodi} · ${vendi}`)} />
            ) : null}
            {aktive && !eshteMjek ? (
              <View style={s.row}>
                <View style={s.flex}>
                  <Text style={s.body}>{t('m13_escort_on')}</Text>
                  <Text style={s.faint}>{t('m13_escort_hint')}</Text>
                </View>
                <Switch
                  value={shoqerim}
                  onValueChange={(v) =>
                    void veprim('shoqerim', async () => {
                      setShoqerim(await vendosShoqerimin(hospitalizimiId, v));
                    })
                  }
                  disabled={zene === 'shoqerim'}
                  accessibilityLabel={t('m13_escort_on')}
                  trackColor={{ true: c.accent, false: c.border }}
                />
              </View>
            ) : eshteMjek && shoqerim ? (
              <Etiketa label={t('m13_escort_on')} fg={c.info} bg={c.infoSoft} />
            ) : null}
          </View>

          <View style={s.wrap}>
            {SEKSIONET.map((x) =>
              chip(
                seksioni === x.celesi,
                `${t(x.emri)}${numri[x.celesi] ? ` (${numri[x.celesi]})` : ''}`,
                () => setSeksioni(x.celesi),
                x.celesi
              )
            )}
          </View>

          {permbajtja}
        </ScrollView>
      </KeyboardAvoidingView>
      {dritarja}
    </SafeAreaView>
  );

}
