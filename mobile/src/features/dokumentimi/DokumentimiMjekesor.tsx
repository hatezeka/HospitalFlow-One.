import { useCallback, useEffect, useState } from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { oraEData } from '../kujdesi/etiketat';
import { AdministrimetEUrdhrit } from './Administrimet';
import { htmlIDokumentit, printoDokumentin } from './printimi';
import { Butoni, DukeNgarkuar, Etiketa, Gabim, njofto, useKonfirmim, useKontrolliILidhjes } from '../kujdesi/ui';
import { useStiletEKarteles } from '../kartela/stilet';
import { kerkoPerseri, konfirmoMarrjen, merrFurnizimetEUrdhrave, veprimiIInfermieres, type FurnizimiIUrdhrit } from '../barnatorja/api';
import { StatusiIFurnizimitEtiketa } from '../barnatorja/pjeset';
import {
  fshiDraftin,
  INTERVALET_E_TERAPISE,
  konfirmoRaportin,
  merrRaportet,
  merrTerapite,
  ndajRaportin,
  ndajTerapine,
  nderpreTerapine,
  pershkrimiIUrdhrit,
  raportiEshteBosh,
  raportiMundKonfirmohet,
  ruajRaportin,
  urdheroTerapine,
  urdhriEshteIPlote,
  type HyrjaERaportit,
  type HyrjaEUrdhrit,
  type Raporti,
  type Urdhri,
} from './api';

const RAPORT_BOSH: HyrjaERaportit = { anamneza: '', ekzaminimi: '', diagnoza: '', plani: '' };
const URDHER_BOSH: HyrjaEUrdhrit = { preparati: '', doza: '', rruga: '', cdo_ore: null, udhezimet: '' };

const FUSHAT: { celesi: keyof HyrjaERaportit; emri: CelesiM5; max: number }[] = [
  { celesi: 'anamneza', emri: 'm15_history_f', max: 4000 },
  { celesi: 'ekzaminimi', emri: 'm15_exam_f', max: 4000 },
  { celesi: 'diagnoza', emri: 'm15_diag_f', max: 1000 },
  { celesi: 'plani', emri: 'm15_plan_f', max: 4000 },
];

/**
 * V-1: raporti mjekesor dhe urdhrat e terapise brenda kartelës. Mjeku i ekipit shkruan
 * (tekst i lire) dhe konfirmon; infermierja lexon dhe e kryen detyren qe krijon urdhri.
 * Asnje sugjerim, katalog barnash apo kontroll alergjish: demo, pa validim klinik.
 */
export default function DokumentimiMjekesor({
  hospitalizimiId,
  eshteMjek,
  aktive,
  versioni,
}: {
  hospitalizimiId: string;
  eshteMjek: boolean;
  aktive: boolean;
  /** Ndryshon kur kartela rifreskohet (p.sh. nga Realtime i detyrave). */
  versioni: number;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { pyet, dritarja } = useKonfirmim();

  const [raportet, setRaportet] = useState<Raporti[]>([]);
  const [urdhrat, setUrdhrat] = useState<Urdhri[]>([]);
  // M35: statusi te barnatorja; null kur serveri nuk e ka ende barnatoren.
  const [furnizimet, setFurnizimet] = useState<FurnizimiIUrdhrit[] | null>(null);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);
  const [forma, setForma] = useState<{ id: string | null; korrigjon: string | null; r: HyrjaERaportit } | null>(null);
  const [urdhri, setUrdhri] = useState<HyrjaEUrdhrit | null>(null);
  const [ndalPer, setNdalPer] = useState<string | null>(null);
  const [arsyeja, setArsyeja] = useState('');

  const ngarko = useCallback(async () => {
    try {
      const [r, u, f] = await Promise.all([
        merrRaportet(hospitalizimiId),
        merrTerapite(hospitalizimiId),
        merrFurnizimetEUrdhrave(hospitalizimiId).catch(() => null),
      ]);
      setRaportet(r);
      setUrdhrat(u);
      setFurnizimet(f);
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [hospitalizimiId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko, versioni]);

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
      await ngarko();
    }
  };

  const chip = (aktiv: boolean, teksti: string, onPress: () => void, key: string) => (
    <Pressable
      key={key}
      style={[s.chip, aktiv && s.chipOn]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: aktiv }}
    >
      <Text style={[s.chipText, aktiv && s.chipTextOn]}>{teksti}</Text>
    </Pressable>
  );

  if (duke) return <DukeNgarkuar />;
  if (gabim) return <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />;

  // ---------------- Raporti ----------------
  const ruaj = (konfirmo: boolean) => {
    if (!forma) return;
    if (konfirmo && !raportiMundKonfirmohet(forma.r)) {
      njofto(t('m15_need_diag_or_plan'));
      return;
    }
    void (async () => {
      if (konfirmo) {
        const po = await pyet({ titulli: t('m15_confirm_q'), teksti: t('m15_confirm_body'), po: t('m15_confirm_report'), jo: t('m5_no') });
        if (!po) return;
      }
      await veprim(
        'raporti',
        async () => {
          const { id } = await ruajRaportin(hospitalizimiId, forma.id, forma.r, forma.korrigjon);
          // UX-S0 (R-04): formulari e mban id-ne e draftit te ruajtur. Nese konfirmimi deshton,
          // ripërpjekja perditeson te njejtin draft dhe nuk krijon nje te dyte.
          setForma((f) => (f ? { ...f, id } : f));
          if (konfirmo) await konfirmoRaportin(id);
          setForma(null);
        },
        konfirmo ? t('m15_confirmed') : t('m15_draft_saved')
      );
    })();
  };

  const formaERaportit = forma ? (
    <View style={s.card}>
      <Text style={s.title}>{forma.korrigjon ? t('m15_correction_of') : t('m15_new_report')}</Text>
      {FUSHAT.map((f) => (
        <View key={f.celesi}>
          <Text style={s.label}>{t(f.emri)}</Text>
          <TextInput
            style={[s.input, s.textArea]}
            value={forma.r[f.celesi]}
            onChangeText={(v) => setForma({ ...forma, r: { ...forma.r, [f.celesi]: v } })}
            placeholderTextColor={c.placeholder}
            maxLength={f.max}
            multiline
            accessibilityLabel={t(f.emri)}
          />
        </View>
      ))}
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni titulli={t('m5_no')} lloji="dytesor" onPress={() => setForma(null)} />
        </View>
        <View style={s.flex}>
          <Butoni
            titulli={t('m15_save_draft')}
            lloji="dytesor" kerkonLidhje
            duke={zene === 'raporti'}
            onPress={() => (raportiEshteBosh(forma.r) ? undefined : ruaj(false))}
          />
        </View>
      </View>
      <Butoni titulli={t('m15_confirm_report')} duke={zene === 'raporti'} onPress={() => ruaj(true)} />
    </View>
  ) : null;

  const kartaERaportit = (r: Raporti) => {
    const draft = r.statusi === 'DRAFT';
    return (
      <View key={r.id} style={[s.card, draft && { borderStyle: 'dashed' }]}>
        <View style={s.wrap}>
          <Etiketa
            label={t(`m15_st_${r.statusi}` as CelesiM5)}
            fg={draft ? c.warning : c.success}
            bg={draft ? c.warningSoft : c.successSoft}
          />
          {r.korrigjon_id ? <Etiketa label={t('m15_correction_of')} fg={c.info} bg={c.infoSoft} /> : null}
          {r.ndare_me_pacientin ? <Etiketa label={t('m15_share_patient')} fg={c.accent} bg={c.accentSoft} /> : null}
        </View>
        {FUSHAT.filter((f) => r[f.celesi].trim()).map((f) => (
          <View key={f.celesi}>
            <Text style={s.label}>{t(f.emri)}</Text>
            <Text style={s.body}>{r[f.celesi]}</Text>
          </View>
        ))}
        <Text style={s.faint}>
          {r.konfirmuar_me
            ? t('m15_signed_by', { emri: r.mjeku ?? '—', ora: oraEData(r.konfirmuar_me) })
            : `${r.mjeku ?? ''} · ${oraEData(r.perditesuar_me)}`}
        </Text>
        {eshteMjek && r.eshte_imi && aktive && draft && !forma ? (
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni
                titulli={t('m15_delete_draft')}
                lloji="rrezik"
                duke={zene === r.id}
                onPress={() => void veprim(r.id, () => fshiDraftin(r.id))}
              />
            </View>
            <View style={s.flex}>
              <Butoni
                titulli={t('m15_edit')}
                onPress={() => setForma({ id: r.id, korrigjon: r.korrigjon_id, r: { anamneza: r.anamneza, ekzaminimi: r.ekzaminimi, diagnoza: r.diagnoza, plani: r.plani } })}
              />
            </View>
          </View>
        ) : null}
        {!draft ? (
          <Butoni
            titulli={t('m20_print')}
            lloji="dytesor"
            onPress={() =>
              printoDokumentin(
                htmlIDokumentit({
                  titulli: t('m15_reports'),
                  fushat: FUSHAT.map((f) => ({ emri: t(f.emri), vlera: r[f.celesi] })),
                  nenshkrimi: r.konfirmuar_me ? t('m15_signed_by', { emri: r.mjeku ?? '—', ora: oraEData(r.konfirmuar_me) }) : '',
                  shenimi: t('m20_print_demo'),
                }),
              ).catch((e: unknown) => njofto(t('m5_something_wrong'), e instanceof Error ? e.message : ''))
            }
          />
        ) : null}
        {eshteMjek && r.eshte_imi && !draft ? (
          <View style={s.row}>
            <Text style={[s.body, s.flex]}>{t('m15_share_patient')}</Text>
            <Switch
              value={r.ndare_me_pacientin}
              onValueChange={(v) => void veprim(r.id, () => ndajRaportin(r.id, v))}
              disabled={zene === r.id}
              accessibilityLabel={t('m15_share_patient')}
              trackColor={{ true: c.accent, false: c.border }}
            />
          </View>
        ) : null}
        {eshteMjek && aktive && !draft && !forma ? (
          <Butoni
            titulli={t('m15_correct')}
            lloji="dytesor"
            onPress={() => setForma({ id: null, korrigjon: r.id, r: { anamneza: r.anamneza, ekzaminimi: r.ekzaminimi, diagnoza: r.diagnoza, plani: r.plani } })}
          />
        ) : null}
      </View>
    );
  };

  // ---------------- Terapia ----------------
  const urdhero = () => {
    if (!urdhri) return;
    if (!urdhriEshteIPlote(urdhri)) {
      njofto(t('m15_order_invalid'));
      return;
    }
    void (async () => {
      const po = await pyet({ titulli: t('m15_order_q'), teksti: t('m15_order_body'), po: t('m15_order_btn'), jo: t('m5_no') });
      if (!po) return;
      await veprim(
        'urdhri',
        async () => {
          await urdheroTerapine(hospitalizimiId, urdhri);
          setUrdhri(null);
        },
        t('m15_order_sent')
      );
    })();
  };

  const fushaEUrdhrit = (celesi: 'preparati' | 'doza' | 'rruga' | 'udhezimet', emri: CelesiM5, max: number) =>
    urdhri ? (
      <View>
        <Text style={s.label}>{t(emri)}</Text>
        <TextInput
          style={s.input}
          value={urdhri[celesi]}
          onChangeText={(v) => setUrdhri({ ...urdhri, [celesi]: v })}
          maxLength={max}
          autoCorrect={false}
          accessibilityLabel={t(emri)}
        />
      </View>
    ) : null;

  const formaEUrdhrit = urdhri ? (
    <View style={s.card}>
      <Text style={s.title}>{t('m15_new_order')}</Text>
      {fushaEUrdhrit('preparati', 'm15_drug_f', 120)}
      <View style={s.row}>
        <View style={s.flex}>{fushaEUrdhrit('doza', 'm15_dose_f', 60)}</View>
        <View style={s.flex}>{fushaEUrdhrit('rruga', 'm15_route_f', 40)}</View>
      </View>
      <Text style={s.label}>{t('m15_every_f')}</Text>
      <View style={s.wrap}>
        {INTERVALET_E_TERAPISE.map((n) =>
          chip(
            urdhri.cdo_ore === n,
            n === null ? t('m15_once') : t('m15_every_n', { n }),
            () => setUrdhri({ ...urdhri, cdo_ore: n }),
            String(n)
          )
        )}
      </View>
      {fushaEUrdhrit('udhezimet', 'm15_instr_f', 300)}
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni titulli={t('m5_no')} lloji="dytesor" onPress={() => setUrdhri(null)} />
        </View>
        <View style={s.flex}>
          <Butoni titulli={t('m15_order_btn')} duke={zene === 'urdhri'} onPress={urdhero} />
        </View>
      </View>
    </View>
  ) : null;

  /** M35: ku eshte urdhri te barnatorja; infermierja konfirmon marrjen, mjeku ose infermierja kerkon perseri. */
  const furnizimi = (u: Urdhri, f: FurnizimiIUrdhrit | undefined) => {
    const v = veprimiIInfermieres(f, u.statusi === 'AKTIV' && aktive);
    const celesi = `furnizim-${u.id}`;
    return (
      <View style={{ gap: 6 }}>
        {f ? (
          <View style={s.wrap}>
            <StatusiIFurnizimitEtiketa statusi={f.statusi} meBarnatoren />
            <Text style={s.faint}>{oraEData(f.perditesuar_me)}</Text>
          </View>
        ) : null}
        {f?.statusi === 'NUK_KA' && f.arsyeja ? <Text style={[s.muted, { color: c.danger }]}>{f.arsyeja}</Text> : null}
        {v === 'MARRE' && f && !eshteMjek ? (
          <Butoni
            titulli={t('m35_received')}
            duke={zene === celesi}
            onPress={() => void veprim(celesi, () => konfirmoMarrjen(f.id), t('m35_received_ok'))}
          />
        ) : v === 'KERKO' ? (
          <Butoni
            titulli={t('m35_request')}
            lloji="dytesor"
            duke={zene === celesi}
            onPress={() => void veprim(celesi, () => kerkoPerseri(u.id), t('m35_requested'))}
          />
        ) : null}
      </View>
    );
  };

  const kartaEUrdhrit = (u: Urdhri) => {
    const aktiv = u.statusi === 'AKTIV';
    return (
      <View key={u.id} style={[s.card, !aktiv && s.cardDone]}>
        <Text style={s.title}>{pershkrimiIUrdhrit(u)}</Text>
        {u.udhezimet ? <Text style={s.muted}>{u.udhezimet}</Text> : null}
        <View style={s.wrap}>
          <Etiketa
            label={aktiv ? t('m15_active') : t('m15_stopped')}
            fg={aktiv ? c.success : c.textMuted}
            bg={aktiv ? c.successSoft : c.background}
          />
          <Etiketa
            label={u.cdo_ore ? t('m15_every_n', { n: u.cdo_ore }) : t('m15_once')}
            fg={c.textMuted}
            bg={c.background}
          />
          <Etiketa label={t('m15_given', { n: u.dhene })} fg={c.accent} bg={c.accentSoft} />
          {u.pa_dhene > 0 ? <Etiketa label={t('m15_not_given', { n: u.pa_dhene })} fg={c.danger} bg={c.dangerSoft} /> : null}
          {aktiv && u.e_radhes ? <Etiketa label={t('m15_next_at', { ora: oraEData(u.e_radhes) })} fg={c.textMuted} bg={c.background} /> : null}
        </View>
        <Text style={s.faint}>
          {t('m15_by_doctor', { emri: u.mjeku ?? '—' })} · {oraEData(u.krijuar_me)}
          {u.arsyeja_e_nderprerjes ? ` · ${u.arsyeja_e_nderprerjes}` : ''}
        </Text>
        {furnizimet ? furnizimi(u, furnizimet.find((x) => x.urdhri_id === u.id)) : null}
        <AdministrimetEUrdhrit urdhriId={u.id} numri={u.dhene + u.pa_dhene} />
        {eshteMjek && u.eshte_imi ? (
          <View style={s.row}>
            <Text style={[s.body, s.flex]}>{t('m15_share_patient')}</Text>
            <Switch
              value={u.ndare_me_pacientin}
              onValueChange={(v) => void veprim(u.id, () => ndajTerapine(u.id, v))}
              disabled={zene === u.id}
              accessibilityLabel={t('m15_share_patient')}
              trackColor={{ true: c.accent, false: c.border }}
            />
          </View>
        ) : null}
        {eshteMjek && aktiv && ndalPer === u.id ? (
          <>
            <TextInput
              style={s.input}
              value={arsyeja}
              onChangeText={setArsyeja}
              placeholder={t('m15_stop_reason')}
              placeholderTextColor={c.placeholder}
              maxLength={300}
            />
            <View style={s.actions}>
              <View style={s.flex}>
                <Butoni titulli={t('m5_no')} lloji="dytesor" onPress={() => setNdalPer(null)} />
              </View>
              <View style={s.flex}>
                <Butoni
                  titulli={t('m15_stop')}
                  lloji="rrezik"
                  duke={zene === u.id}
                  onPress={() =>
                    void veprim(u.id, async () => {
                      await nderpreTerapine(u.id, arsyeja);
                      setNdalPer(null);
                      setArsyeja('');
                    })
                  }
                />
              </View>
            </View>
          </>
        ) : eshteMjek && aktiv ? (
          <Butoni titulli={t('m15_stop')} lloji="dytesor" onPress={() => setNdalPer(u.id)} />
        ) : null}
      </View>
    );
  };

  return (
    <>
      <View style={[s.card, { backgroundColor: c.warningSoft, borderColor: c.warning }]}>
        <Text style={s.muted}>{t('m15_demo_banner')}</Text>
      </View>

      <Text style={s.section}>{t('m15_reports')}</Text>
      {eshteMjek && aktive && !forma ? (
        <Butoni titulli={t('m15_new_report')} lloji="dytesor" onPress={() => setForma({ id: null, korrigjon: null, r: RAPORT_BOSH })} />
      ) : null}
      {formaERaportit}
      {raportet.length === 0 ? <Text style={s.muted}>{t('m15_no_reports')}</Text> : null}
      {raportet.map(kartaERaportit)}

      <Text style={s.section}>{t('m15_therapy')}</Text>
      {eshteMjek && aktive && !urdhri ? (
        <Butoni titulli={t('m15_new_order')} lloji="dytesor" onPress={() => setUrdhri(URDHER_BOSH)} />
      ) : null}
      {formaEUrdhrit}
      {!eshteMjek ? <Text style={s.faint}>{t('m15_admin_hint')}</Text> : null}
      {urdhrat.length === 0 ? <Text style={s.muted}>{t('m15_no_orders')}</Text> : null}
      {urdhrat.map(kartaEUrdhrit)}
      {dritarja}
    </>
  );
}
