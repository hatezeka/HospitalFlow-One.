import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useGjuha } from '@/i18n/gjuha';

import { Butoni, DukeNgarkuar, Gabim, KokaEDetajit, njofto } from '../kujdesi/ui';
import { useStiletEKarteles } from '../kartela/stilet';
import { oraEData } from '../kujdesi/etiketat';
import { afatiPerTerminin, dergoFtesen, merrKolleget, merrLokacionet, QELLIMET, type Kolegu, type Lokacioni, type Qellimi } from './api';
import { ZgjedhesiIVendit } from './ZgjedhesiIVendit';

const MINUTAT = [null, 15, 30, 60] as const;

/** Termini mjek–infermiere (M6) per te cilin dergohet ftesa ne zyre. */
export type TerminiIZyres = { id: string; marresi: string; emri: string; fillon: string; mbaron: string };

/**
 * Ftesa e re: per pacientin e nje hospitalizimi ose per nje koleg.
 * Vendi zgjidhet me dore; serveri kontrollon autorizimin dhe skadimin.
 */
export default function FtesaERe({
  hospitalizimiId,
  etiketa,
  termini,
  onKthehu,
}: {
  hospitalizimiId?: string;
  /** P.sh. "PAC-003 · Dhoma 305" (pa emer). */
  etiketa?: string;
  /** Ftesa per nje termin te pranuar: marresi dhe ora vijne nga termini. */
  termini?: TerminiIZyres;
  onKthehu: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lokacionet, setLokacionet] = useState<Lokacioni[] | null>(null);
  const [kolleget, setKolleget] = useState<Kolegu[]>([]);
  const [gabim, setGabim] = useState<string | null>(null);
  const [vendi, setVendi] = useState<string | null>(null);
  const [marresi, setMarresi] = useState<string | null>(null);
  const [qellimi, setQellimi] = useState<Qellimi>(hospitalizimiId ? 'EKZAMINIM' : 'TAKIM_ME_STAF');
  const [pasMinutash, setPasMinutash] = useState<number | null>(null);
  const [shenimi, setShenimi] = useState('');
  const [duke, setDuke] = useState(false);
  const [provo, setProvo] = useState(0);

  useEffect(() => {
    let aktiv = true;
    Promise.all([merrLokacionet(), hospitalizimiId || termini ? Promise.resolve([] as Kolegu[]) : merrKolleget()])
      .then(([l, k]) => {
        if (!aktiv) return;
        setLokacionet(l);
        setKolleget(k);
        setGabim(null);
      })
      .catch((e: unknown) => {
        if (aktiv) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
      });
    return () => {
      aktiv = false;
    };
  }, [hospitalizimiId, termini, provo, t]);

  const dergo = async () => {
    if (!vendi || (!hospitalizimiId && !termini && !marresi)) {
      njofto(t(!vendi ? 'm13_pick_place' : 'm13_pick_colleague'));
      return;
    }
    // Ftesa e terminit skadon 30 min pas mbarimit te tij (brenda kufijve te serverit).
    const afati = termini ? afatiPerTerminin(termini.fillon, termini.mbaron, Date.now()) : null;
    if (termini && afati === null) {
      njofto(t('m5_something_wrong'));
      return;
    }
    setDuke(true);
    try {
      await dergoFtesen({
        destinacioni: vendi,
        qellimi,
        hospitalizimi: hospitalizimiId,
        marresi: hospitalizimiId ? undefined : termini ? termini.marresi : (marresi ?? undefined),
        shenimi: shenimi.trim() || null,
        ora: termini ? termini.fillon : pasMinutash ? new Date(Date.now() + pasMinutash * 60000).toISOString() : null,
        skadonPasMinutash: afati ?? undefined,
        termini: termini?.id,
      });
      njofto(t('m13_sent_ok'));
      onKthehu();
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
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

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit
        titulli={hospitalizimiId ? t('m13_invite_patient') : termini ? t('m13_invite_office') : t('m13_invite_colleague')}
        onKthehu={onKthehu}
      />
      {gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => setProvo((n) => n + 1)} />
      ) : lokacionet === null ? (
        <DukeNgarkuar />
      ) : (
        <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View style={s.card}>
              <Text style={s.label}>{t('m13_to')}</Text>
              {hospitalizimiId ? (
                <Text style={s.title}>{etiketa ?? '—'}</Text>
              ) : termini ? (
                <Text style={s.title}>{termini.emri}</Text>
              ) : (
                <View style={s.wrap}>
                  {kolleget.map((k) =>
                    chip(
                      marresi === k.id,
                      `${k.emri ?? '—'} · ${t(k.roli === 'DOCTOR' ? 'm5_rl_doctor' : 'm5_rl_nurse')}`,
                      () => setMarresi(k.id),
                      k.id
                    )
                  )}
                </View>
              )}

              <Text style={s.label}>{t('m13_place')}</Text>
              <ZgjedhesiIVendit lokacionet={lokacionet} vlera={vendi} onZgjidh={setVendi} />

              <Text style={s.label}>{t('m13_purpose')}</Text>
              <View style={s.wrap}>
                {QELLIMET.map((q) => chip(qellimi === q, t(`m13_q_${q}`), () => setQellimi(q), q))}
              </View>

              <Text style={s.label}>{t('m13_when')}</Text>
              {termini ? (
                <Text style={s.body}>{t('m13_appt_at', { ora: oraEData(termini.fillon) })}</Text>
              ) : (
                <View style={s.wrap}>
                  {MINUTAT.map((m) =>
                    chip(pasMinutash === m, m ? t('m13_in_min', { n: m }) : t('m13_when_now'), () => setPasMinutash(m), `m${m}`)
                  )}
                </View>
              )}

              <TextInput
                style={[s.input, { marginTop: 8 }]}
                value={shenimi}
                onChangeText={setShenimi}
                placeholder={t('m13_note_ph')}
                placeholderTextColor={c.placeholder}
                maxLength={200}
              />
              <Text style={s.faint}>{t('m13_manual_hint')}</Text>
              <Butoni titulli={t('m13_send')} duke={duke} onPress={() => void dergo()} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}
