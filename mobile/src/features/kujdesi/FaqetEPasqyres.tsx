import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import type { CelesiM5 } from '@/i18n/tekstiM5';

import { GrafikuIKolonave, ListaEShiritave } from '../smart/Diagramet';
import { eskalimetSipasDites, kohaDeriNePranim, sipasStatusit } from '../smart/grafiket';
import { merrEmrat, merrEskalimet, type EskalimiMeKerkese, type StatusiEskalimit } from './api';
import { useNdryshimeLive } from './useNdryshimeLive';
import { useEtiketat } from './etiketat';
import { Aktiviteti, Hapat, HapatMeDetaje, Progresi, RreshtiIPasqyres, Seksion, kohezgjatja } from './Pasqyra';
import { useSesioni } from '@/providers/sesioni';

import { Butoni, DukeNgarkuar, Gabim, KokaEDetajit, Skedat, ZgjedhjetEPerdoruesit } from './ui';

/**
 * Faqet qe hapen nga shiriti poshte: Pasqyra, Aktiviteti dhe Ndihma.
 * Te dhenat lexohen nga Supabase (RLS i kthen mjekut vetem eskalimet e tij).
 */

function useEskalimetEMia(userId: string) {
  const { t } = useGjuha();
  const [eskalimet, setEskalimet] = useState<EskalimiMeKerkese[]>([]);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async (heshtur = false) => {
    // Rifreskimi live (heshtur) nuk e fsheh ekranin pas ngarkimit dhe nuk e zevendeson me gabim.
    if (!heshtur) setDuke(true);
    setGabim(null);
    try {
      const te = (await merrEskalimet()).filter((e) => e.mjeku_id === userId);
      setEskalimet(te);
      setEmrat(await merrEmrat(te.map((e) => e.infermieri_id)));
    } catch (e) {
      if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive([{ tabela: 'task_escalations', filtri: `mjeku_id=eq.${userId}` }], () => void ngarko(true));

  return { eskalimet, emrat, duke, gabim, ngarko };
}

function Faqja({
  titulli,
  nenKoke,
  children,
}: {
  titulli: string;
  nenKoke?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { c } = useTema();
  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: c.background }}>
      <KokaEDetajit titulli={titulli} />
      {nenKoke}
      {children}
    </SafeAreaView>
  );
}

/**
 * UX04: Pasqyra dhe Aktiviteti e lexojne te njejten liste eskalimesh; tani jane
 * nje skede e shiritit me nderrues lart, ne vend te dy skedave.
 */
export function PasqyraDheAktiviteti({ userId, onHap }: { userId: string; onHap: (eskalimiId: string) => void }) {
  const { t } = useGjuha();
  const [pamja, setPamja] = useState<'pasqyra' | 'aktiviteti'>('pasqyra');
  const nderruesi = (
    <Skedat
      vlera={pamja}
      onNdrysho={setPamja}
      opsionet={[
        { value: 'pasqyra', label: t('m6_tab_overview') },
        { value: 'aktiviteti', label: t('m6_tab_activity') },
      ]}
    />
  );
  return pamja === 'pasqyra' ? (
    <PasqyraEMjekut userId={userId} nenKoke={nderruesi} />
  ) : (
    <AktivitetiIMjekut userId={userId} onHap={onHap} nenKoke={nderruesi} />
  );
}

export function PasqyraEMjekut({ userId, nenKoke }: { userId: string; nenKoke?: React.ReactNode }) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiEskalimit } = useEtiketat();
  const { eskalimet, duke, gabim, ngarko } = useEskalimetEMia(userId);

  const urgjente = eskalimet.filter((e) => e.prioriteti === 'larte' && e.statusi === 'PENDING_REVIEW').length;
  const nePritje = eskalimet.filter((e) => e.statusi === 'PENDING_REVIEW').length;
  const mePergjigje = eskalimet.filter((e) => e.statusi === 'RESPONDED' || e.statusi === 'ACKNOWLEDGED').length;
  const kohet = eskalimet
    .filter((e) => e.pranuar_me)
    .map((e) => Date.parse(e.pranuar_me as string) - Date.parse(e.krijuar_me))
    .filter((ms) => ms >= 0);
  const mesatarja = kohet.length
    ? kohezgjatja(kohet.reduce((a, b) => a + b, 0) / kohet.length, {
        min: t('m5_u_min'),
        ore: t('m5_u_hours'),
        dite: t('m5_u_days'),
      })
    : '–';

  return (
    <Faqja titulli={t('m6_tab_overview')} nenKoke={nenKoke}>
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <Seksion titulli={t('m5_overview')} ikona="grafik">
            <RreshtiIPasqyres ikona="mjeku" label={t('m5_total_esc')} vlera={String(eskalimet.length)} ngjyra={c.primary} />
            <RreshtiIPasqyres ikona="pritje" label={t('m5_new')} vlera={String(nePritje)} ngjyra={c.warning} />
            <RreshtiIPasqyres ikona="urgjent" label={t('m5_urgent_active')} vlera={String(urgjente)} ngjyra={c.danger} />
            <RreshtiIPasqyres ikona="kohe" label={t('m5_avg_accept')} vlera={mesatarja} ngjyra={c.accent} />
            <Progresi label={t('m5_reply_rate')} vlera={eskalimet.length ? mePergjigje / eskalimet.length : 0} />
          </Seksion>
          {/* SMART-02: diagramet. Ne kohe → kolona; ku ndodhen tani (rendi i rrjedhes) dhe sa shpejt → shirita. */}
          <Seksion titulli={t('m24_chart_week_t')} ikona="grafik">
            <GrafikuIKolonave
              kolonat={eskalimetSipasDites(eskalimet, new Date())}
              udhezimi={t('m24_chart_hint')}
              pershkrimi={(k) => t('m24_chart_day_value', { dita: k.label, n: k.vlera })}
            />
          </Seksion>
          <Seksion titulli={t('m24_chart_status_t')} ikona="historia">
            {eskalimet.length === 0 ? (
              <Text style={{ color: c.textMuted }}>{t('m24_chart_empty')}</Text>
            ) : (
              <ListaEShiritave
                rreshtat={sipasStatusit(eskalimet).map((r) => ({
                  celesi: r.statusi,
                  label: statusiEskalimit(c)[r.statusi as StatusiEskalimit].label,
                  vlera: r.vlera,
                }))}
              />
            )}
          </Seksion>
          <Seksion titulli={t('m24_chart_time_t')} ikona="kohe">
            {kohet.length === 0 ? (
              <Text style={{ color: c.textMuted }}>{t('m24_chart_empty')}</Text>
            ) : (
              <ListaEShiritave
                rreshtat={kohaDeriNePranim(eskalimet).map((r) => ({
                  celesi: r.grupi,
                  label: t(`m24_b_${r.grupi}` as CelesiM5),
                  vlera: r.vlera,
                }))}
              />
            )}
            <Text style={{ color: c.textFaint, fontSize: 13 }}>{t('m24_chart_time_note')}</Text>
          </Seksion>
          <Seksion titulli={t('m5_how_it_works')} ikona="info">
            <HapatMeDetaje
              hapat={[
                { ikona: 'dergo', titulli: t('m21_doc_f1_t'), pershkrimi: t('m21_doc_f1_d'), etiketa: t('m21_doc_f1_tag'), ngjyra: 'danger' },
                { ikona: 'pranuar', titulli: t('m21_doc_f2_t'), pershkrimi: t('m21_doc_f2_d'), ngjyra: 'warning' },
                { ikona: 'pergjigje', titulli: t('m21_doc_f3_t'), pershkrimi: t('m21_doc_f3_d'), ngjyra: 'info' },
                { ikona: 'historia', titulli: t('m21_doc_f4_t'), pershkrimi: t('m21_doc_f4_d'), etiketa: t('m21_doc_f4_tag'), ngjyra: 'success' },
              ]}
              shenimi={t('m21_doc_note')}
            />
          </Seksion>
        </ScrollView>
      )}
    </Faqja>
  );
}

export function AktivitetiIMjekut({
  userId,
  onHap,
  nenKoke,
}: {
  userId: string;
  onHap: (eskalimiId: string) => void;
  nenKoke?: React.ReactNode;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiEskalimit, kohaMePare } = useEtiketat();
  const { eskalimet, emrat, duke, gabim, ngarko } = useEskalimetEMia(userId);

  const elementet = [...eskalimet]
    .sort((a, b) => b.krijuar_me.localeCompare(a.krijuar_me))
    .slice(0, 20)
    .map((e) => ({
      id: e.id,
      titulli: t('m5_sent_room', { emri: emrat[e.infermieri_id] ?? t('m5_nurse'), dhoma: e.kerkesa?.dhoma ?? '–' }),
      nentitulli: `${statusiEskalimit(c)[e.statusi].label} · ${e.arsyeja}`,
      koha: kohaMePare(e.krijuar_me),
      ngjyra: statusiEskalimit(c)[e.statusi].fg,
    }));

  return (
    <Faqja titulli={t('m6_tab_activity')} nenKoke={nenKoke}>
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <Seksion titulli={t('m5_recent_activity')} ikona="historia">
            <Aktiviteti elementet={elementet} bosh={t('m5_no_activity')} onHap={onHap} />
          </Seksion>
        </ScrollView>
      )}
    </Faqja>
  );
}

export function NdihmaEInfermieres() {
  const { c } = useTema();
  const { t } = useGjuha();
  return (
    <Faqja titulli={t('m6_tab_help')}>
      <ScrollView contentContainerStyle={s.content}>
        <Seksion titulli={t('m5_how_it_works')} ikona="info">
          <HapatMeDetaje
            hapat={[
              { ikona: 'shto', titulli: t('m21_nur_f1_t'), pershkrimi: t('m21_nur_f1_d'), ngjyra: 'primary' },
              { ikona: 'pranuar', titulli: t('m21_nur_f2_t'), pershkrimi: t('m21_nur_f2_d'), ngjyra: 'warning' },
              { ikona: 'proces', titulli: t('m21_nur_f3_t'), pershkrimi: t('m21_nur_f3_d'), ngjyra: 'info' },
              { ikona: 'mjeku', titulli: t('m21_nur_f4_t'), pershkrimi: t('m21_nur_f4_d'), etiketa: t('m21_doc_f4_tag'), ngjyra: 'danger' },
              { ikona: 'kalendar', titulli: t('m21_nur_f5_t'), pershkrimi: t('m21_nur_f5_d'), etiketa: t('m21_doc_f4_tag'), ngjyra: 'success' },
            ]}
          />
        </Seksion>
        <View style={[s.hint, { backgroundColor: c.warningSoft }]}>
          <Ikona emri="info" ngjyra={c.warning} madhesia={16} />
          <Text style={{ flex: 1, fontSize: 14, lineHeight: 19, color: c.text }}>{t('m5_no_real_names')}</Text>
        </View>
      </ScrollView>
    </Faqja>
  );
}

// ---------------------------------------------------------------
// Pasqyra e personelit te pastrimit (nga kerkesat_pastrimit)
// ---------------------------------------------------------------

export function PasqyraEPastrimit({
  numrat,
  dhomat,
}: {
  numrat: { aktive: number; urgjente: number; ne_pritje: number; kryer: number; te_gjitha: number };
  dhomat: { dhoma: string; n: number }[];
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const maks = Math.max(1, ...dhomat.map((d) => d.n));
  return (
    <Faqja titulli={t('m6_tab_overview')}>
      <ScrollView contentContainerStyle={s.content}>
        <Seksion titulli={t('m5_overview')} ikona="grafik">
          <RreshtiIPasqyres ikona="grafik" label={t('m6_cl_total')} vlera={String(numrat.te_gjitha)} ngjyra={c.primary} />
          <RreshtiIPasqyres ikona="pritje" label={t('filter_pending')} vlera={String(numrat.ne_pritje)} ngjyra={c.warning} />
          <RreshtiIPasqyres ikona="urgjent" label={t('filter_urgent')} vlera={String(numrat.urgjente)} ngjyra={c.danger} />
          <RreshtiIPasqyres ikona="kryer" label={t('filter_done')} vlera={String(numrat.kryer)} ngjyra={c.success} />
          <Progresi label={t('m6_cl_done_rate')} vlera={numrat.te_gjitha ? numrat.kryer / numrat.te_gjitha : 0} />
        </Seksion>
        <Seksion titulli={t('m6_cl_rooms')} ikona="carcafe">
          {dhomat.length === 0 ? (
            <Text style={{ color: c.textMuted, fontSize: 13 }}>{t('m6_cl_no_rooms')}</Text>
          ) : (
            <View style={{ gap: 10 }}>
              {dhomat.map((d) => (
                <View key={d.dhoma} style={{ gap: 5 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: c.text, fontWeight: '600' }}>{`${t('room')} ${d.dhoma}`}</Text>
                    <Text style={{ color: c.textMuted, fontSize: 13 }}>{t('m6_cl_n_requests', { n: d.n })}</Text>
                  </View>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: c.borderSoft, overflow: 'hidden' }}>
                    <View style={{ height: 6, borderRadius: 3, width: `${(d.n / maks) * 100}%`, backgroundColor: c.accent }} />
                  </View>
                </View>
              ))}
            </View>
          )}
        </Seksion>
        <Seksion titulli={t('m5_how_it_works')} ikona="info">
          <Hapat hapat={[t('m6_cl_step1'), t('m6_cl_step2'), t('m6_cl_step3')]} />
        </Seksion>
      </ScrollView>
    </Faqja>
  );
}

// ---------------------------------------------------------------
// Profili (te gjitha rolet)
// ---------------------------------------------------------------

export function FaqjaEProfilit({
  emri,
  roli,
  inicialet,
  specialiteti,
  onDil,
}: {
  emri: string;
  roli: string;
  inicialet: string;
  specialiteti?: string | null;
  onDil: () => void;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { session } = useSesioni();
  const rreshti = (label: string, vlera: string) => (
    <View style={[s.infoRow, { borderTopColor: c.borderSoft }]}>
      <Text style={{ color: c.textMuted, fontSize: 14 }}>{label}</Text>
      <Text style={{ color: c.text, fontSize: 14, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
        {vlera}
      </Text>
    </View>
  );
  return (
    <Faqja titulli={t('m6_tab_profile')}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={[s.profileCard, { backgroundColor: c.surface, borderColor: c.borderSoft }]}>
          <View style={[s.bigAvatar, { backgroundColor: c.accentSoft, borderColor: c.primary }]}>
            <Text style={{ color: c.primary, fontSize: 26, fontWeight: '800' }}>{inicialet}</Text>
          </View>
          <Text style={{ color: c.text, fontSize: 20, fontWeight: '800', marginTop: 12, textAlign: 'center' }}>{emri}</Text>
          <View style={[s.rolePill, { backgroundColor: c.accentSoft }]}>
            <Text style={{ color: c.primary, fontSize: 13, fontWeight: '700' }}>
              {specialiteti ? `${roli} · ${specialiteti}` : roli}
            </Text>
          </View>
        </View>

        <Seksion titulli={t('m6_account')} ikona="pacient">
          {rreshti('Email', session?.user.email ?? '–')}
          {rreshti(t('m6_role'), roli)}
          {specialiteti ? rreshti(t('m6_specialty'), specialiteti) : null}
        </Seksion>

        <Seksion titulli={t('m6_preferences')} ikona="rregullime">
          <ZgjedhjetEPerdoruesit />
        </Seksion>

        <View style={[s.hint, { backgroundColor: c.infoSoft }]}>
          <Ikona emri="info" ngjyra={c.info} madhesia={16} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontWeight: '700', marginBottom: 2 }}>{t('m6_privacy_title')}</Text>
            <Text style={{ color: c.textMuted, fontSize: 13, lineHeight: 18 }}>{t('m6_privacy_note')}</Text>
          </View>
        </View>

        <View style={{ marginTop: 16 }}>
          <Butoni titulli={t('logout')} lloji="rrezik" kerkonLidhje={false} onPress={onDil} />
        </View>
      </ScrollView>
    </Faqja>
  );
}

// ---------------------------------------------------------------
// Shiriti poshte (si ne Instagram / Viber)
// ---------------------------------------------------------------

export type SkedaEShiritit = { celesi: string; label: string; ikona: EmriIkones; numri?: number };

export function ShiritiPoshte({
  skedat,
  aktive,
  onZgjidh,
}: {
  skedat: SkedaEShiritit[];
  aktive: string;
  onZgjidh: (celesi: string) => void;
}) {
  const { c } = useTema();
  return (
    <SafeAreaView
      edges={['bottom']}
      style={{
        backgroundColor: c.surface,
        borderTopWidth: 1,
        borderTopColor: c.borderSoft,
        shadowColor: c.shadow,
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: -2 },
        elevation: 8,
      }}
    >
      <View style={s.bar}>
        {skedat.map((k) => {
          const on = k.celesi === aktive;
          return (
            <Pressable
              key={k.celesi}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={k.label}
              onPress={() => onZgjidh(k.celesi)}
              style={({ pressed }) => [s.tab, pressed && { opacity: 0.7 }]}
            >
              <View style={[s.tabIcon, on && { backgroundColor: c.accentSoft }]}>
                <Ikona emri={k.ikona} ngjyra={on ? c.primary : c.textFaint} madhesia={22} />
                {k.numri ? (
                  <View style={[s.badge, { backgroundColor: c.danger, borderColor: c.surface }]}>
                    <Text style={[s.badgeText, { color: c.onDanger }]}>{k.numri}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[s.tabText, { color: on ? c.primary : c.textFaint }, on && { fontWeight: '700' }]}>
                {k.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, paddingTop: 4, paddingBottom: 30 },
  hint: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 14, marginTop: 12 },
  profileCard: { alignItems: 'center', borderRadius: 20, borderWidth: 1, paddingVertical: 22, paddingHorizontal: 16, marginTop: 8 },
  bigAvatar: { width: 84, height: 84, borderRadius: 42, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  rolePill: { marginTop: 8, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 11, borderTopWidth: 1 },
  bar: { flexDirection: 'row', paddingTop: 6, paddingBottom: 6 },
  tab: { flex: 1, alignItems: 'center', gap: 2 },
  tabIcon: { width: 56, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 12, fontWeight: '600' },
  badge: {
    position: 'absolute',
    top: -2,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
});
