import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema, type Ngjyrat } from '@/tema/tema';

import {
  SPECIALITETET,
  anuloTerminin,
  kerkoTermin,
  merrEmrat,
  merrMjeketSipasSpecialitetit,
  merrOrarin,
  merrOretELira,
  merrTerminet,
  vendosTerminin,
  type MjekuMeSpecialitet,
  type OrariIPunes,
  type Specialiteti,
  type StatusiTerminit,
  type Termini,
} from './api';
import { inicialetE } from './Pasqyra';
import { mundTeAnulojeTerminin } from './anulimi';
import { afatiPerTerminin } from '../lokacionet/api';
import { useNdryshimeLive } from './useNdryshimeLive';
import { Butoni, DukeNgarkuar, Gabim, KokaEDetajit, njofto, useKonfirmim, GabimIKartes } from './ui';

/**
 * M6 — Terminet mes infermieres dhe mjekut.
 *  * OrariIMjekut: mjeku sheh ditet, oret e lira, terminet dhe i pranon/refuzon.
 *  * TerminIRi: infermierja zgjedh specialitetin, mjekun, diten dhe oren e lire.
 * Oret jane sipas ores se pajisjes; serveri i kontrollon perseri (RPC).
 */

const NGJYRAT_SP: Record<Specialiteti, string> = {
  kirurgji: '#185FA5',
  dermatologji: '#993556',
  kardiologji: '#C0392B',
  neurologji: '#534AB7',
  pediatri: '#B7791F',
  ortopedi: '#5F5E5A',
  interne: '#0F6E56',
  gjinekologji: '#A0436B',
  orl: '#3B6D11',
  gastroenterologji: '#8A5A00',
  oftalmologji: '#0E6C8C',
};

// ---------------------------------------------------------------
// Ndihmesat per datat
// ---------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
const celesiIDites = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const oraE = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** 1 = e hene ... 7 = e diel. */
const ditaEJaves = (d: Date) => ((d.getDay() + 6) % 7) + 1;

function fillimiISotit(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Shtate ditet e ardhshme, duke filluar nga sot. */
function ditetEArdhshme(n = 7): Date[] {
  const sot = fillimiISotit();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(sot);
    d.setDate(sot.getDate() + i);
    return d;
  });
}

/** Oret 30-minuteshe te nje dite sipas orarit te punes. */
function oretEDites(dita: Date, orari: OrariIPunes | undefined): Date[] {
  if (!orari) return [];
  const [h1, m1] = orari.fillon.split(':').map(Number);
  const [h2, m2] = orari.mbaron.split(':').map(Number);
  const fillon = new Date(dita);
  fillon.setHours(h1, m1, 0, 0);
  const mbaron = new Date(dita);
  mbaron.setHours(h2, m2, 0, 0);
  const oret: Date[] = [];
  for (let t = fillon.getTime(); t + 30 * 60000 <= mbaron.getTime(); t += 30 * 60000) {
    oret.push(new Date(t));
  }
  return oret;
}

function useStatusiTerminit() {
  const { c } = useTema();
  const { t } = useGjuha();
  return (s: StatusiTerminit) =>
    ({
      REQUESTED: { label: t('m6_st_requested'), fg: c.warning, bg: c.warningSoft },
      ACCEPTED: { label: t('m6_st_accepted'), fg: c.success, bg: c.successSoft },
      DECLINED: { label: t('m6_st_declined'), fg: c.danger, bg: c.dangerSoft },
      CANCELLED: { label: t('m6_st_cancelled'), fg: c.textMuted, bg: c.surfaceAlt },
    })[s];
}

function useS() {
  const { c } = useTema();
  return { c, s: useMemo(() => krijoS(c), [c]) };
}

// ---------------------------------------------------------------
// Pjeset e perbashketa
// ---------------------------------------------------------------

function Karta({ titulli, children, djathtas }: { titulli?: string; children: React.ReactNode; djathtas?: string }) {
  const { s } = useS();
  return (
    <View style={s.card}>
      {titulli ? (
        <View style={s.cardHead}>
          <Text style={s.cardTitle}>{titulli}</Text>
          {djathtas ? <Text style={s.muted}>{djathtas}</Text> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

function Ditet({
  ditet,
  zgjedhur,
  onZgjidh,
  numrat,
}: {
  ditet: Date[];
  zgjedhur: string;
  onZgjidh: (k: string) => void;
  numrat?: Record<string, number>;
}) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const sot = celesiIDites(new Date());
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {ditet.map((d) => {
        const k = celesiIDites(d);
        const on = k === zgjedhur;
        const n = numrat?.[k] ?? 0;
        return (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onZgjidh(k)}
            style={[s.day, on && { backgroundColor: c.primary, borderColor: c.primary }]}
          >
            <Text style={[s.dayName, on && { color: c.primaryText, opacity: 0.8 }]}>
              {k === sot ? t('m6_today') : t(`m6_d${ditaEJaves(d)}` as CelesiM5)}
            </Text>
            <Text style={[s.dayNum, on && { color: c.primaryText }]}>{d.getDate()}</Text>
            <View style={[s.dayDot, { backgroundColor: n > 0 ? (on ? c.primaryText : c.primary) : 'transparent' }]} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function EtiketaEStatusit({ statusi }: { statusi: StatusiTerminit }) {
  const { s } = useS();
  const p = useStatusiTerminit()(statusi);
  return (
    <View style={[s.chip, { backgroundColor: p.bg }]}>
      <View style={[s.chipDot, { backgroundColor: p.fg }]} />
      <Text style={[s.chipText, { color: p.fg }]}>{p.label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------
// Karta "Sot" ne kryefaqe (mjeku dhe infermierja)
// ---------------------------------------------------------------

export function AgjendaESotme({
  userId,
  roli,
  onHap,
}: {
  userId: string;
  roli: 'mjek' | 'infermiere';
  onHap: () => void;
}) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const [terminet, setTerminet] = useState<Termini[] | null>(null);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [versioni, setVersioni] = useState(0);
  const [gabim, setGabim] = useState<string | null>(null);

  useNdryshimeLive(
    [{ tabela: 'appointments', filtri: `${roli === 'mjek' ? 'mjeku_id' : 'infermieri_id'}=eq.${userId}` }],
    () => setVersioni((v) => v + 1)
  );

  useEffect(() => {
    let aktiv = true;
    const sot = fillimiISotit();
    const neser = new Date(sot);
    neser.setDate(sot.getDate() + 1);
    merrTerminet(sot)
      .then(async (te) => {
        const sotme = te.filter(
          (x) =>
            (roli === 'mjek' ? x.mjeku_id === userId : x.infermieri_id === userId) &&
            (x.statusi === 'ACCEPTED' || x.statusi === 'REQUESTED') &&
            new Date(x.fillon_me) < neser
        );
        const em = await merrEmrat(sotme.map((x) => (roli === 'mjek' ? x.infermieri_id : x.mjeku_id)));
        if (aktiv) {
          setTerminet(sotme);
          setEmrat(em);
          setGabim(null);
        }
      })
      // UX-S0 (R-01): karta e orarit nuk zhduket kur leximi deshton.
      .catch((e: unknown) => {
        if (aktiv) setGabim(e instanceof Error ? e.message : "");
      });
    return () => {
      aktiv = false;
    };
  }, [userId, roli, versioni]);

  if (gabim !== null) {
    return (
      <View style={{ marginHorizontal: 16, marginTop: 6, padding: 14, gap: 6, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>{t("m6_tab_schedule")}</Text>
        <GabimIKartes mesazhi={gabim} onProvo={() => setVersioni((v) => v + 1)} />
      </View>
    );
  }
  if (!terminet) return null;
  const tani = Date.now();
  const tjetri = terminet.find((x) => new Date(x.fillon_me).getTime() + 30 * 60000 > tani);
  const emri = tjetri ? emrat[roli === 'mjek' ? tjetri.infermieri_id : tjetri.mjeku_id] ?? '' : '';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onHap}
      style={({ pressed }) => [s.today, pressed && { opacity: 0.9 }]}
    >
      <View style={[s.todayDate, { backgroundColor: c.primary }]}>
        <Text style={[s.todayDay, { color: c.primaryText }]}>{t(`m6_d${ditaEJaves(new Date())}` as CelesiM5)}</Text>
        <Text style={[s.todayNum, { color: c.primaryText }]}>{new Date().getDate()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.cardTitle}>
          {terminet.length === 1
            ? t('m21_today_one')
            : terminet.length
              ? t('m6_today_count', { n: terminet.length })
              : t('m6_today_agenda')}
        </Text>
        {/* 2 rreshta: ne telefon teksti "Orët e lira i sheh te Orari" pritej ne mes. */}
        <Text style={s.muted} numberOfLines={2}>
          {tjetri
            ? t('m6_today_next', { ora: oraE(new Date(tjetri.fillon_me)), emri })
            : terminet.length
              ? // Ka termine sot, por te gjitha kane kaluar: jo "Asnjë termin sot".
                t(roli === 'mjek' ? 'm21_today_passed_doc' : 'm21_today_passed_nurse')
              : roli === 'mjek'
              ? t('m6_today_none_doc')
              : t('m6_today_none_nurse')}
        </Text>
      </View>
      {tjetri ? <EtiketaEStatusit statusi={tjetri.statusi} /> : null}
      <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={18} />
    </Pressable>
  );
}

// ---------------------------------------------------------------
// Faqja e mjekut: Orari im
// ---------------------------------------------------------------

export function OrariIMjekut({
  userId,
  onKthehu,
  onFtoNeZyre,
  onTerminePritje,
}: {
  userId: string;
  onKthehu?: () => void;
  /** Numri i kerkesave ne pritje, per shenjen te skeda "Orari". */
  onTerminePritje?: (n: number) => void;
  /** N1: ftesa per infermieren ne zyre, per nje termin te pranuar brenda 24 oreve. */
  onFtoNeZyre?: (termini: Termini, emri: string) => void;
}) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const [orari, setOrari] = useState<OrariIPunes[]>([]);
  const [terminet, setTerminet] = useState<Termini[]>([]);
  const [emrat, setEmrat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [dita, setDita] = useState(celesiIDites(new Date()));
  const [zene, setZene] = useState<string | null>(null);
  const ditet = useMemo(() => ditetEArdhshme(7), []);
  const { pyet, dritarja } = useKonfirmim();

  const ngarko = useCallback(async (heshtur = false) => {
    try {
      const [o, te] = await Promise.all([merrOrarin(userId), merrTerminet(fillimiISotit())]);
      const teMjekut = te.filter((x) => x.mjeku_id === userId);
      setOrari(o);
      setTerminet(teMjekut);
      setGabim(null); // UX-S0 (R-01): vetem pas suksesit
      setEmrat(await merrEmrat(teMjekut.map((x) => x.infermieri_id)));
    } catch (e) {
      if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive([{ tabela: 'appointments', filtri: `mjeku_id=eq.${userId}` }], () => void ngarko(true));

  const aktive = terminet.filter((x) => x.statusi === 'REQUESTED' || x.statusi === 'ACCEPTED');
  const neP = aktive.filter((x) => x.statusi === 'REQUESTED');
  // Pa kete, shenja te skeda mbetej me numrin e vjeter pasi mjeku pranonte ose refuzonte.
  useEffect(() => {
    if (!duke) onTerminePritje?.(neP.length);
  }, [duke, neP.length, onTerminePritje]);
  const numrat: Record<string, number> = {};
  aktive.forEach((x) => {
    const k = celesiIDites(new Date(x.fillon_me));
    numrat[k] = (numrat[k] ?? 0) + 1;
  });

  const dataEZgjedhur = ditet.find((d) => celesiIDites(d) === dita) ?? ditet[0];
  const orariIDites = orari.find((o) => o.dita_javes === ditaEJaves(dataEZgjedhur));
  const oret = oretEDites(dataEZgjedhur, orariIDites);
  const sipasOres = new Map(aktive.map((x) => [new Date(x.fillon_me).getTime(), x]));
  const tani = Date.now();

  const vendos = async (x: Termini, pranon: boolean) => {
    setZene(x.id);
    try {
      await vendosTerminin(x.id, pranon);
      await ngarko();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
    }
  };

  const anulo = async (x: Termini) => {
    if (!(await pyet({ titulli: t('m6_cx_appt_q'), teksti: t('m6_cx_appt_body'), po: t('m6_cx_confirm'), jo: t('m6_cx_keep') }))) return;
    setZene(x.id);
    try {
      await anuloTerminin(x.id);
      njofto(t('m6_cx_appt_done'));
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
      await ngarko();
    }
  };

  const emriI = (x: Termini) => emrat[x.infermieri_id] ?? t('m5_nurse');

  const rreshti = (ora: Date) => {
    const x = sipasOres.get(ora.getTime());
    const kaluar = ora.getTime() + 30 * 60000 < tani;
    if (!x) {
      return (
        <View key={ora.getTime()} style={[s.slotRow, kaluar && { opacity: 0.45 }]}>
          <Text style={s.slotTime}>{oraE(ora)}</Text>
          <View style={s.slotFree}>
            <Text style={s.slotFreeText}>{t(kaluar ? 'm21_slot_past' : 'm6_free')}</Text>
          </View>
        </View>
      );
    }
    const pranuar = x.statusi === 'ACCEPTED';
    return (
      <View key={ora.getTime()} style={[s.slotRow, kaluar && { opacity: 0.6 }]}>
        <Text style={s.slotTime}>{oraE(ora)}</Text>
        <View style={[s.slotBusy, { borderLeftColor: pranuar ? c.success : c.warning }]}>
          <View style={s.slotTop}>
            <Text style={s.slotTitle} numberOfLines={1}>
              {emriI(x)}
            </Text>
            <EtiketaEStatusit statusi={x.statusi} />
          </View>
          <Text style={s.muted} numberOfLines={2}>
            {x.arsyeja}
          </Text>
          {!pranuar ? (
            <View style={s.actions}>
              <View style={{ flex: 1 }}>
                <Butoni titulli={t('m6_decline')} lloji="dytesor" kerkonLidhje duke={zene === x.id} onPress={() => vendos(x, false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Butoni titulli={t('m6_accept')} duke={zene === x.id} onPress={() => vendos(x, true)} />
              </View>
            </View>
          ) : mundTeAnulojeTerminin(x, userId, tani) || (onFtoNeZyre && afatiPerTerminin(x.fillon_me, x.mbaron_me, tani) !== null) ? (
            <View style={s.actions}>
              {mundTeAnulojeTerminin(x, userId, tani) ? (
                <View style={{ flex: 1 }}>
                  <Butoni titulli={t('m6_cx_appt')} lloji="dytesor" kerkonLidhje duke={zene === x.id} onPress={() => void anulo(x)} />
                </View>
              ) : null}
              {onFtoNeZyre && afatiPerTerminin(x.fillon_me, x.mbaron_me, tani) !== null ? (
                <View style={{ flex: 1 }}>
                  <Butoni titulli={t('m13_invite_office')} onPress={() => onFtoNeZyre(x, emriI(x))} />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  const paradite = oret.filter((o) => o.getHours() < 12);
  const pasdite = oret.filter((o) => o.getHours() >= 12);

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m6_my_schedule')} onKthehu={onKthehu} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.summary}>
            <View style={[s.summaryIcon, { backgroundColor: c.primary }]}>
              <Ikona emri="kalendar" ngjyra={c.primaryText} madhesia={20} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{t('m6_summary', { p: neP.length, a: aktive.length - neP.length })}</Text>
              <Text style={s.muted}>{t('m6_my_schedule_sub')}</Text>
            </View>
          </View>

          {neP.length > 0 ? (
            <Karta titulli={t('m6_new_requests')} djathtas={String(neP.length)}>
              {neP.map((x) => {
                const d = new Date(x.fillon_me);
                return (
                  <Pressable key={x.id} style={s.reqRow} onPress={() => setDita(celesiIDites(d))}>
                    <View style={[s.reqDate, { backgroundColor: c.warningSoft }]}>
                      <Text style={[s.reqDay, { color: c.warning }]}>{t(`m6_d${ditaEJaves(d)}` as CelesiM5)}</Text>
                      <Text style={[s.reqTime, { color: c.text }]}>{oraE(d)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.slotTitle} numberOfLines={1}>
                        {emriI(x)}
                      </Text>
                      <Text style={s.muted} numberOfLines={1}>
                        {x.arsyeja}
                      </Text>
                    </View>
                    <Ikona emri="perpara" ngjyra={c.textFaint} madhesia={16} />
                  </Pressable>
                );
              })}
            </Karta>
          ) : null}

          <Karta>
            <Ditet ditet={ditet} zgjedhur={dita} onZgjidh={setDita} numrat={numrat} />
            <Text style={[s.muted, { marginTop: 10 }]}>
              {orariIDites
                ? t('m6_work_hours', { nga: orariIDites.fillon.slice(0, 5), deri: orariIDites.mbaron.slice(0, 5) })
                : t('m6_day_off')}
            </Text>
          </Karta>

          {oret.length > 0 ? (
            <>
              {paradite.length > 0 ? (
                <Karta titulli={t('m6_morning')}>{paradite.map(rreshti)}</Karta>
              ) : null}
              {pasdite.length > 0 ? (
                <Karta titulli={t('m6_afternoon')}>{pasdite.map(rreshti)}</Karta>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      )}
      {dritarja}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------
// Faqja e infermieres: Termin i ri
// ---------------------------------------------------------------

export function TerminIRi({ userId, onKthehu }: { userId: string; onKthehu?: () => void }) {
  const { s, c } = useS();
  const { t } = useGjuha();
  const [mjeket, setMjeket] = useState<MjekuMeSpecialitet[]>([]);
  const [teMiat, setTeMiat] = useState<Termini[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [sp, setSp] = useState<Specialiteti | null>(null);
  const [mjekuId, setMjekuId] = useState<string | null>(null);
  const [dita, setDita] = useState(celesiIDites(new Date()));
  const [oret, setOret] = useState<string[]>([]);
  const [dukeOret, setDukeOret] = useState(false);
  const [ora, setOra] = useState<string | null>(null);
  const [arsyeja, setArsyeja] = useState('');
  const [verejtja, setVerejtja] = useState<string | null>(null);
  const [dergon, setDergon] = useState(false);
  const [anulon, setAnulon] = useState<string | null>(null);
  // Koha e ngarkimit te fundit: e mjaftueshme per butonin; serveri kontrollon perseri.
  const [koha, setKoha] = useState(() => Date.now());
  const ditet = useMemo(() => ditetEArdhshme(7), []);
  const { pyet, dritarja } = useKonfirmim();

  const ngarko = useCallback(async (heshtur = false) => {
    setGabim(null);
    try {
      const [m, te] = await Promise.all([merrMjeketSipasSpecialitetit(), merrTerminet(fillimiISotit())]);
      setMjeket(m);
      setTeMiat(te.filter((x) => x.infermieri_id === userId));
      setKoha(Date.now());
    } catch (e) {
      if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive([{ tabela: 'appointments', filtri: `infermieri_id=eq.${userId}` }], () => void ngarko(true));

  const ngarkoOret = useCallback(async () => {
    if (!mjekuId) return;
    setDukeOret(true);
    setOra(null);
    try {
      setOret(await merrOretELira(mjekuId, dita));
    } catch {
      setOret([]);
    } finally {
      setDukeOret(false);
    }
  }, [mjekuId, dita]);

  useEffect(() => {
    void ngarkoOret();
  }, [ngarkoOret]);

  const mjeketESp = mjeket.filter((m) => m.specialiteti === sp);
  const emriIMjekut = (id: string) => {
    const m = mjeket.find((x) => x.id === id);
    return m ? `Dr. ${m.emri} ${m.mbiemri}` : t('m5_doctor');
  };

  const dergo = async () => {
    if (!mjekuId || !ora) return setVerejtja(t('m6_pick_hour'));
    if (arsyeja.trim().length < 3) return setVerejtja(t('m6_reason_short'));
    setVerejtja(null);
    setDergon(true);
    try {
      await kerkoTermin(mjekuId, ora, arsyeja.trim());
      njofto(t('m6_sent'), t('m6_sent_sub'));
      setArsyeja('');
      await Promise.all([ngarko(), ngarkoOret()]);
    } catch (e) {
      setVerejtja(e instanceof Error ? e.message : t('m5_something_wrong'));
      await ngarkoOret();
    } finally {
      setDergon(false);
    }
  };

  const anulo = async (x: Termini) => {
    if (!(await pyet({ titulli: t('m6_cx_appt_q'), teksti: t('m6_cx_appt_body'), po: t('m6_cx_confirm'), jo: t('m6_cx_keep') }))) return;
    setAnulon(x.id);
    try {
      await anuloTerminin(x.id);
      njofto(t('m6_cx_appt_done'));
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setAnulon(null);
      await Promise.all([ngarko(), ngarkoOret()]);
    }
  };

  const pilula = (iso: string) => {
    const on = iso === ora;
    return (
      <Pressable
        key={iso}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => setOra(iso)}
        style={[s.pill, on && { backgroundColor: c.primary, borderColor: c.primary }]}
      >
        <Text style={[s.pillText, on && { color: c.primaryText }]}>{oraE(new Date(iso))}</Text>
      </Pressable>
    );
  };

  const paradite = oret.filter((o) => new Date(o).getHours() < 12);
  const pasdite = oret.filter((o) => new Date(o).getHours() >= 12);

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m6_new_appt')} onKthehu={onKthehu} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Karta titulli={`1 · ${t('m6_specialty')}`}>
            <View style={s.grid}>
              {SPECIALITETET.map((k) => {
                const on = k === sp;
                const ngjyra = NGJYRAT_SP[k];
                const n = mjeket.filter((m) => m.specialiteti === k).length;
                return (
                  <Pressable
                    key={k}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on, disabled: n === 0 }}
                    disabled={n === 0}
                    onPress={() => {
                      setSp(k);
                      setMjekuId(mjeket.find((m) => m.specialiteti === k)?.id ?? null);
                    }}
                    style={[
                      s.tile,
                      on && { borderColor: ngjyra, backgroundColor: `${ngjyra}14` },
                      n === 0 && { opacity: 0.45 },
                    ]}
                  >
                    <View style={[s.tileIcon, { backgroundColor: on ? ngjyra : `${ngjyra}1F` }]}>
                      <Ikona emri={`sp_${k}` as EmriIkones} ngjyra={on ? '#FFFFFF' : ngjyra} madhesia={20} />
                    </View>
                    <Text style={[s.tileText, on && { color: ngjyra }]} numberOfLines={1}>
                      {t(`m6_sp_${k}` as CelesiM5)}
                    </Text>
                    <Text style={s.tileSub}>{n === 1 ? t('m6_one_doctor') : n ? t('m6_n_doctors', { n }) : t('m6_no_doctors')}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Karta>

          {sp ? (
            <Karta titulli={`2 · ${t('m6_doctor')}`}>
              <View style={{ gap: 8 }}>
                {mjeketESp.map((m) => {
                  const on = m.id === mjekuId;
                  const ngjyra = NGJYRAT_SP[m.specialiteti];
                  return (
                    <Pressable
                      key={m.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setMjekuId(m.id)}
                      style={[s.doc, on && { borderColor: c.primary, backgroundColor: c.accentSoft }]}
                    >
                      <View style={[s.avatar, { backgroundColor: `${ngjyra}1F` }]}>
                        <Text style={[s.avatarText, { color: ngjyra }]}>{inicialetE(`${m.emri} ${m.mbiemri}`, 'DR')}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.slotTitle}>{`Dr. ${m.emri} ${m.mbiemri}`}</Text>
                        <Text style={s.muted}>{t(`m6_sp_${m.specialiteti}` as CelesiM5)}</Text>
                      </View>
                      {on ? (
                        <View style={[s.check, { backgroundColor: c.primary }]}>
                          <Ikona emri="pranuar" ngjyra={c.primaryText} madhesia={13} />
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </Karta>
          ) : null}

          {mjekuId ? (
            <Karta titulli={`3 · ${t('m6_day')} · ${t('m6_free_hours')}`}>
              <Ditet ditet={ditet} zgjedhur={dita} onZgjidh={setDita} />
              <View style={{ marginTop: 12 }}>
                {dukeOret ? (
                  <Text style={s.muted}>{t('loading')}</Text>
                ) : oret.length === 0 ? (
                  <Text style={s.muted}>
                    {[6, 7].includes(ditaEJaves(new Date(`${dita}T12:00:00`))) ? t('m6_not_working') : t('m6_no_free')}
                  </Text>
                ) : (
                  <>
                    {paradite.length > 0 ? (
                      <>
                        <Text style={s.groupLabel}>{t('m6_morning')}</Text>
                        <View style={s.pills}>{paradite.map(pilula)}</View>
                      </>
                    ) : null}
                    {pasdite.length > 0 ? (
                      <>
                        <Text style={s.groupLabel}>{t('m6_afternoon')}</Text>
                        <View style={s.pills}>{pasdite.map(pilula)}</View>
                      </>
                    ) : null}
                  </>
                )}
              </View>
            </Karta>
          ) : null}

          {mjekuId ? (
            <Karta titulli={`4 · ${t('m6_reason')}`}>
              <TextInput
                value={arsyeja}
                onChangeText={setArsyeja}
                placeholder={t('m6_reason_ph')}
                placeholderTextColor={c.placeholder}
                maxLength={300}
                multiline
                style={s.input}
              />
              <Text style={[s.hint]}>{t('m5_no_real_names')}</Text>
              {ora ? (
                <View style={s.summaryRow}>
                  <Ikona emri="kalendar" ngjyra={c.primary} madhesia={16} />
                  <Text style={s.summaryText}>
                    {`${t(`m6_d${ditaEJaves(new Date(ora))}` as CelesiM5)} ${new Date(ora).getDate()}, ${oraE(new Date(ora))} · ${emriIMjekut(mjekuId)}`}
                  </Text>
                </View>
              ) : null}
              {verejtja ? <Text style={[s.hint, { color: c.danger }]}>{verejtja}</Text> : null}
              <View style={{ marginTop: 10 }}>
                <Butoni titulli={t('m6_send')} duke={dergon} onPress={dergo} />
              </View>
            </Karta>
          ) : null}

          <Karta titulli={t('m6_my_requests')}>
            {teMiat.length === 0 ? (
              <Text style={s.muted}>{t('m6_no_requests')}</Text>
            ) : (
              <View style={{ gap: 8 }}>
                {teMiat.map((x) => {
                  const d = new Date(x.fillon_me);
                  return (
                    <View key={x.id} style={s.reqRow}>
                      <View style={[s.reqDate, { backgroundColor: c.accentSoft }]}>
                        <Text style={[s.reqDay, { color: c.primary }]}>
                          {`${t(`m6_d${ditaEJaves(d)}` as CelesiM5)} ${d.getDate()}`}
                        </Text>
                        <Text style={[s.reqTime, { color: c.text }]}>{oraE(d)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.slotTitle} numberOfLines={1}>
                          {emriIMjekut(x.mjeku_id)}
                        </Text>
                        <Text style={s.muted} numberOfLines={1}>
                          {x.arsyeja}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 6 }}>
                        <EtiketaEStatusit statusi={x.statusi} />
                        {mundTeAnulojeTerminin(x, userId, koha) ? (
                          <Butoni titulli={t('m6_cx_appt')} lloji="dytesor" kerkonLidhje duke={anulon === x.id} onPress={() => void anulo(x)} />
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </Karta>
        </ScrollView>
      )}
      {dritarja}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------
// Stilet
// ---------------------------------------------------------------

const krijoS = (c: Ngjyrat) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, paddingBottom: 40, gap: 12 },
    card: {
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
      shadowColor: c.shadow,
      shadowOpacity: 0.05,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    cardTitle: { fontSize: 15, fontWeight: '700', color: c.text },
    muted: { fontSize: 13, color: c.textMuted },
    summary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.borderSoft,
      padding: 14,
    },
    summaryIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    day: {
      width: 56,
      paddingVertical: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.borderSoft,
      backgroundColor: c.surfaceAlt,
      alignItems: 'center',
    },
    dayName: { fontSize: 12, color: c.textMuted, fontWeight: '600' },
    dayNum: { fontSize: 18, color: c.text, fontWeight: '700', marginTop: 2 },
    dayDot: { width: 6, height: 6, borderRadius: 3, marginTop: 4 },
    slotRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
    slotTime: { width: 46, fontSize: 14, fontWeight: '700', color: c.text, paddingTop: 10 },
    slotFree: {
      flex: 1,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: c.border,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    slotFreeText: { fontSize: 13, color: c.textFaint },
    slotBusy: {
      flex: 1,
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      borderLeftWidth: 4,
      paddingVertical: 9,
      paddingHorizontal: 12,
      gap: 3,
    },
    slotTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    slotTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: c.text },
    actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
    chipDot: { width: 6, height: 6, borderRadius: 3 },
    chipText: { fontSize: 12, fontWeight: '600' },
    reqRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
    reqDate: { width: 58, borderRadius: 12, paddingVertical: 6, alignItems: 'center' },
    reqDay: { fontSize: 12, fontWeight: '700' },
    reqTime: { fontSize: 14, fontWeight: '700' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: {
      width: '31.5%',
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: c.borderSoft,
      backgroundColor: c.surfaceAlt,
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 4,
      gap: 6,
    },
    tileIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    tileText: { fontSize: 13, fontWeight: '700', color: c.text },
    tileSub: { fontSize: 12, color: c.textFaint },
    doc: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 10,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: c.borderSoft,
      backgroundColor: c.surfaceAlt,
    },
    avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontSize: 14, fontWeight: '700' },
    check: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    groupLabel: { fontSize: 13, fontWeight: '700', color: c.textMuted, marginBottom: 6, marginTop: 4 },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
    pill: {
      width: '22.5%',
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      paddingVertical: 8,
      alignItems: 'center',
    },
    pillText: { fontSize: 14, fontWeight: '600', color: c.text },
    input: {
      minHeight: 70,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceAlt,
      padding: 12,
      fontSize: 15,
      color: c.text,
      textAlignVertical: 'top',
    },
    hint: { fontSize: 13, color: c.textMuted, marginTop: 8 },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
      padding: 10,
      borderRadius: 12,
      backgroundColor: c.accentSoft,
    },
    summaryText: { fontSize: 14, fontWeight: '600', color: c.text },
    today: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginHorizontal: 16,
      marginTop: 12,
      padding: 12,
      borderRadius: 18,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.borderSoft,
    },
    todayDate: { width: 48, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    todayDay: { fontSize: 12, fontWeight: '700', opacity: 0.85 },
    todayNum: { fontSize: 19, fontWeight: '800' },
  });
