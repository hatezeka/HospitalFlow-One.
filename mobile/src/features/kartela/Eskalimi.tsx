import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { KATEGORITE, useEtiketat } from '../kujdesi/etiketat';
import { Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto, GabimIKartes } from '../kujdesi/ui';
import { kohezgjatja } from '../kujdesi/Pasqyra';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { merrKerkesatEVonuara, merrRregullat, vendosRregullin, type KerkesaEVonuar, type RregulliIEskalimit } from './api';
import { useStiletEKarteles } from './stilet';

/** Leximi i vonesave perseritet kete shpesh (koha kalon edhe pa ndryshime ne tabela). */
const RIFRESKIMI_MS = 60000;

/**
 * Karta e kryeinfermieres: kerkesat ne pritje pertej afatit te rregullave aktive.
 * Vetem shfaq; nuk thërret askënd dhe nuk ndryshon kerkesen automatikisht.
 */
/** onHap mungon per administratorin: sheh vonesen, por jo hollesite e kerkeses. */
export function KerkesatEVonuara({ onHap, onRregullat }: { onHap?: (kerkesaId: string) => void; onRregullat: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { emriIKategorise } = useEtiketat();
  const [lista, setLista] = useState<KerkesaEVonuar[] | null>(null);
  const [kaRregulla, setKaRregulla] = useState(false);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      const [v, r] = await Promise.all([merrKerkesatEVonuara(), merrRregullat()]);
      setLista(v);
      setKaRregulla(r.some((x) => x.aktiv));
      setGabim(null);
    } catch (e) {
      // UX-S0 (R-01): deshtimi i leximit nuk shfaqet si "pa vonesa" ose "rregullat jane te fikura".
      setGabim(e instanceof Error ? e.message : "");
    }
  }, []);

  useEffect(() => {
    void ngarko();
    const i = setInterval(() => void ngarko(), RIFRESKIMI_MS);
    return () => clearInterval(i);
  }, [ngarko]);
  useNdryshimeLive([{ tabela: 'service_requests' }], () => void ngarko());

  if (lista === null && gabim === null) return null;
  if (gabim !== null) {
    return (
      <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
        <View style={s.row}>
          <Ikona emri="pritje" ngjyra={c.danger} madhesia={18} />
          <Text style={[s.title, s.flex]}>{t("m12_late_title")}</Text>
        </View>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (lista === null) return null;
  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }, lista.length > 0 && s.cardUrgent]}>
      <View style={s.row}>
        <Ikona emri="pritje" ngjyra={lista.length > 0 ? c.danger : c.textMuted} madhesia={18} />
        <Text style={[s.title, s.flex]}>
          {t('m12_late_title')}
          {lista.length > 0 ? ` (${lista.length})` : ''}
        </Text>
        <Pressable onPress={onRregullat} accessibilityRole="button" hitSlop={12} style={s.lidhja}>
          <Text style={s.link}>{t('m12_rules_open')}</Text>
        </Pressable>
      </View>
      {!kaRregulla ? (
        <Text style={s.faint}>{t('m12_late_off')}</Text>
      ) : lista.length === 0 ? (
        <Text style={s.faint}>{t('m12_late_none')}</Text>
      ) : (
        lista.slice(0, 3).map((k) => (
          <Pressable
            key={k.id}
            onPress={onHap ? () => onHap(k.id) : undefined}
            disabled={!onHap}
            accessibilityRole={onHap ? "button" : undefined}
            style={s.row}
          >
            <View style={s.flex}>
              <Text style={s.body}>
                {t('m5_room_n', { n: k.dhoma })}
                {k.shtrati ? ` · ${k.shtrati}` : ''} — {emriIKategorise(k.kategoria)}
              </Text>
              <Text style={s.faint}>{t('m12_late_item', {
                  n: kohezgjatja(k.vonesa_minuta * 60000, {
                    min: t('m5_u_min'),
                    ore: t('m5_u_hours'),
                    dite: t('m5_u_days'),
                  }),
                  a: k.afati_minuta,
                })}</Text>
            </View>
            {k.burimi === 'PACIENT' ? <Etiketa label={t('m10_from_patient')} fg={c.info} bg={c.infoSoft} /> : null}
          </Pressable>
        ))
      )}
    </View>
  );
}

/** Ekrani i rregullave: afati ne minuta per cdo kategori, i fikur si parazgjedhje. */
export function RregullatEEskalimit({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { emriIKategorise } = useEtiketat();
  const [rregullat, setRregullat] = useState<Record<string, RregulliIEskalimit>>({});
  const [minutat, setMinutat] = useState<Record<string, string>>({});
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    setGabim(null);
    try {
      const r = await merrRregullat();
      setRregullat(Object.fromEntries(r.map((x) => [x.kategoria, x])));
      setMinutat(Object.fromEntries(r.map((x) => [x.kategoria, String(x.minuta)])));
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const ruaj = async (kategoria: string, aktiv: boolean) => {
    const n = Number(minutat[kategoria] ?? '');
    if (!Number.isInteger(n) || n < 5 || n > 720) {
      njofto(t('m5_something_wrong'), '5–720 min');
      return;
    }
    setZene(kategoria);
    try {
      const r = await vendosRregullin(kategoria, n, aktiv);
      setRregullat((x) => ({ ...x, [kategoria]: r }));
      njofto(t('m12_rule_saved'));
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setZene(null);
    }
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m12_rules')} onKthehu={onKthehu} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Text style={s.muted}>{t('m12_rules_hint')}</Text>
          {Object.values(rregullat).some((r) => r.demo) ? <Text style={s.faint}>{t('m18_rules_demo')}</Text> : null}
          {KATEGORITE.map(({ value }) => {
            const r = rregullat[value];
            const aktiv = r?.aktiv ?? false;
            // Afati i ndryshuar te nje rregull aktiv ruhet pa e fikur rregullin.
            const ndryshuar = aktiv && (minutat[value] ?? '') !== String(r?.minuta ?? '');
            return (
              <View key={value} style={s.card}>
                <View style={s.row}>
                  <Text style={[s.title, s.flex]}>{emriIKategorise(value)}</Text>
                  {r?.demo ? <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} /> : null}
                  <Etiketa
                    label={t(aktiv ? 'm12_rule_on' : 'm12_rule_off')}
                    fg={aktiv ? c.success : c.textMuted}
                    bg={aktiv ? c.successSoft : c.background}
                  />
                </View>
                <View style={s.row}>
                  <TextInput
                    style={[s.input, { width: 90 }]}
                    value={minutat[value] ?? ''}
                    onChangeText={(v) => setMinutat((m) => ({ ...m, [value]: v.replace(/[^0-9]/g, '') }))}
                    keyboardType="number-pad"
                    maxLength={3}
                    placeholder="30"
                    placeholderTextColor={c.placeholder}
                    accessibilityLabel={`${emriIKategorise(value)} min`}
                  />
                  <Text style={s.muted}>min</Text>
                  <View style={s.flex}>
                    <Butoni
                      titulli={t(ndryshuar ? 'm21_rule_save' : aktiv ? 'm21_rule_turn_off' : 'm21_rule_turn_on')}
                      lloji={aktiv && !ndryshuar ? 'dytesor' : 'kryesor'}
                      kerkonLidhje
                      duke={zene === value}
                      onPress={() => void ruaj(value, ndryshuar ? true : !aktiv)}
                    />
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
