import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { oraEData } from '../kujdesi/etiketat';
import { Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto, useKonfirmim, useKontrolliILidhjes, GabimIKartes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { useStiletEKarteles } from '../kartela/stilet';
import {
  anuloFtesen,
  eshteEHapur,
  hapatEUdhezimit,
  hapFtesen,
  konfirmoFtesen,
  merrFtesatEDerguara,
  merrFtesatEMia,
  rrugaPaShkalle,
  shenjoArritjen,
  statusiEfektiv,
  type Ftesa,
  type FtesaEDerguar,
  type StatusiIFteses,
} from './api';

/** Ngjyra e statusit te ftesës. */
function useNgjyratEStatusit() {
  const { c } = useStiletEKarteles();
  return (st: StatusiIFteses) =>
    st === 'ARRITUR'
      ? { fg: c.success, bg: c.successSoft }
      : st === 'ANULUAR' || st === 'SKADUAR'
        ? { fg: c.textMuted, bg: c.background }
        : st === 'KONFIRMUAR'
          ? { fg: c.accent, bg: c.accentSoft }
          : { fg: c.warning, bg: c.warningSoft };
}

/** Ekrani "Ftesat" i stafit: te marrat (konfirmo, arrita) dhe te derguarat (erdhi, anulo). */
export default function FtesatEStafit({
  hapId,
  onKthehu,
  onFtesaERe,
  onSkano,
  onEtiketat,
}: {
  /** Ftesa e hapur nga nje link: shenohet "e pare" dhe theksohet. */
  hapId?: string;
  onKthehu: () => void;
  onFtesaERe: () => void;
  /** Skaneri i QR-se se vendit (N2). */
  onSkano?: () => void;
  /** Etiketat QR per dyert (vetem kryeinfermierja). */
  onEtiketat?: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const ngjyra = useNgjyratEStatusit();
  const { pyet, dritarja } = useKonfirmim();
  const [marra, setMarra] = useState<Ftesa[]>([]);
  const [derguara, setDerguara] = useState<FtesaEDerguar[]>([]);
  const [duke, setDuke] = useState(true);
  const [rifreskim, setRifreskim] = useState(false);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);
  const [koha, setKoha] = useState(() => Date.now());

  const ngarko = useCallback(
    async (heshtur = false) => {
      if (!heshtur) setGabim(null);
      try {
        const [m, d] = await Promise.all([merrFtesatEMia(), merrFtesatEDerguara()]);
        setMarra(m);
        setDerguara(d);
        setKoha(Date.now());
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
    // Hapja nga link-u e shenon ftesen "te pare"; nje ftese e huaj ose e skaduar thjesht nuk shfaqet.
    const fillimi = hapId ? hapFtesen(hapId).catch(() => null) : Promise.resolve(null);
    void fillimi.then(() => ngarko());
  }, [hapId, ngarko]);

  useNdryshimeLive([{ tabela: 'ftesat_e_lokacionit' }], () => void ngarko(true));

  const kaLidhje = useKontrolliILidhjes();
  const veprim = async (id: string, fn: () => Promise<unknown>) => {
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

  const kartaEMarre = (f: Ftesa) => {
    const st = statusiEfektiv(f, koha);
    const n = ngjyra(st);
    const hapat = hapatEUdhezimit(f.rruga);
    return (
      <View key={f.id} style={[s.card, f.id === hapId && { borderColor: c.accent }, !eshteEHapur(st) && s.cardDone]}>
        <View style={s.row}>
          <Ikona emri="kalendar" ngjyra={c.accent} madhesia={18} />
          <Text style={[s.title, s.flex]}>{f.destinacioni}</Text>
          <Etiketa label={t(`m13_st_${st}`)} fg={n.fg} bg={n.bg} />
        </View>
        <Text style={s.muted}>
          {t(`m13_q_${f.qellimi}`)}
          {f.ora_e_takimit ? ` · ${t('m13_at', { ora: oraEData(f.ora_e_takimit) })}` : ''}
          {f.derguesi ? ` · ${t('m13_from', { emri: f.derguesi })}` : ''}
        </Text>
        {f.shenimi ? <Text style={s.body}>{f.shenimi}</Text> : null}
        {eshteEHapur(st) ? (
          <>
            {hapat.map((h, i) => (
              <Text key={`${f.id}-${i}`} style={s.faint}>
                {i + 1}. {h.emri}
                {h.udhezimet ? ` — ${h.udhezimet}` : ''}
              </Text>
            ))}
            {rrugaPaShkalle(f.rruga) ? <Text style={s.faint}>♿ {t('m13_step_free')}</Text> : null}
            <View style={s.actions}>
              {st !== 'KONFIRMUAR' ? (
                <View style={s.flex}>
                  <Butoni titulli={t('m13_confirm')} lloji="dytesor" kerkonLidhje duke={zene === `k${f.id}`} onPress={() => void veprim(`k${f.id}`, () => konfirmoFtesen(f.id))} />
                </View>
              ) : null}
              <View style={s.flex}>
                <Butoni titulli={t('m13_arrived_btn')} duke={zene === `a${f.id}`} onPress={() => void veprim(`a${f.id}`, () => shenjoArritjen(f.id))} />
              </View>
            </View>
          </>
        ) : null}
      </View>
    );
  };

  const kartaEDerguar = (f: FtesaEDerguar) => {
    const st = statusiEfektiv(f, koha);
    const n = ngjyra(st);
    return (
      <View key={f.id} style={[s.card, !eshteEHapur(st) && s.cardDone]}>
        <View style={s.row}>
          <Ikona emri={f.eshte_pacient ? 'carcafe' : 'pacient'} ngjyra={c.textMuted} madhesia={16} />
          <Text style={[s.title, s.flex]}>{f.marresi ?? '—'}</Text>
          <Etiketa
            label={`${t(`m13_st_${st}`)}${st === 'ARRITUR' && f.menyra_e_arritjes === 'QR_E_VERIFIKUAR' ? ` · ${t('m14_by_qr')}` : ''}`}
            fg={n.fg}
            bg={n.bg}
          />
        </View>
        <Text style={s.muted}>
          {f.destinacioni} · {t(`m13_q_${f.qellimi}`)}
          {f.ora_e_takimit ? ` · ${t('m13_at', { ora: oraEData(f.ora_e_takimit) })}` : ''}
        </Text>
        <View style={s.wrap}>
          {f.kerkon_shoqerim ? <Etiketa label={t('m13_with_escort')} fg={c.info} bg={c.infoSoft} /> : null}
          {eshteEHapur(st) ? <Text style={s.faint}>{t('m13_expires', { ora: oraEData(f.skadon_me) })}</Text> : null}
        </View>
        {eshteEHapur(st) ? (
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni
                titulli={t('m13_cancel')}
                lloji="dytesor" kerkonLidhje
                duke={zene === `x${f.id}`}
                onPress={async () => {
                  const po = await pyet({ titulli: t('m13_cancel'), teksti: f.destinacioni, po: t('m6_cx_confirm'), jo: t('m6_cx_keep') });
                  if (po) void veprim(`x${f.id}`, () => anuloFtesen(f.id));
                }}
              />
            </View>
            <View style={s.flex}>
              <Butoni titulli={t('m13_came_btn')} duke={zene === `a${f.id}`} onPress={() => void veprim(`a${f.id}`, () => shenjoArritjen(f.id))} />
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={s.screen}>
      <KokaEDetajit titulli={t('m13_invitations')} onKthehu={onKthehu} />
      {duke ? (
        <DukeNgarkuar />
      ) : gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : (
        <ScrollView
          contentContainerStyle={s.content}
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
          <Butoni titulli={`＋  ${t('m13_invite_colleague')}`} lloji="dytesor" onPress={onFtesaERe} />
          {onSkano ? <Butoni titulli={t('m14_scan')} lloji="dytesor" onPress={onSkano} /> : null}
          {onEtiketat ? <Butoni titulli={t('m14_labels')} lloji="dytesor" onPress={onEtiketat} /> : null}
          <Text style={s.section}>{t('m13_received')}</Text>
          {marra.length === 0 ? <Text style={s.muted}>{t('m13_none_received')}</Text> : marra.map(kartaEMarre)}
          <Text style={s.section}>{t('m13_sent')}</Text>
          {derguara.length === 0 ? <Text style={s.muted}>{t('m13_none_sent')}</Text> : derguara.map(kartaEDerguar)}
          <Text style={s.faint}>{t('m13_manual_hint')}</Text>
        </ScrollView>
      )}
      {dritarja}
    </SafeAreaView>
  );
}

/** Banderola ne kryefaqen e stafit kur ka ftesa te hapura per mua. */
export function KartaEFtesave({ onHap }: { onHap: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [hapura, setHapura] = useState(0);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(async () => {
    try {
      const tani = Date.now();
      setHapura((await merrFtesatEMia()).filter((f) => eshteEHapur(statusiEfektiv(f, tani))).length);
      setGabim(null);
    } catch (e) {
      // UX-S0 (R-01): nje ftese e pamarre nuk fshihet pas nje gabimi leximi.
      setGabim(e instanceof Error ? e.message : "");
    }
  }, []);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);
  useNdryshimeLive([{ tabela: 'ftesat_e_lokacionit' }], () => void ngarko());

  if (gabim !== null) {
    return (
      <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
        <Text style={s.title}>{t("m13_invitations")}</Text>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (hapura === 0) return null;
  return (
    <Pressable
      onPress={onHap}
      accessibilityRole="button"
      style={[s.card, s.row, { marginHorizontal: 16, marginTop: 6, borderColor: c.accent }]}
    >
      <Ikona emri="kalendar" ngjyra={c.accent} madhesia={18} />
      <Text style={[s.title, s.flex]}>{t('m13_new_banner', { n: hapura })}</Text>
      <Ikona emri="perpara" ngjyra={c.accent} madhesia={18} />
    </Pressable>
  );
}
