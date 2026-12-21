import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { PREKJA_MIN, useTema, type Ngjyrat, ZONA_E_PREKJES } from '@/tema/tema';

import { celesIRi, SPECIALITETET } from '../kujdesi/api';
import { useEtiketat } from '../kujdesi/etiketat';
import { Butoni, GabimIKartes, njofto, useKontrolliILidhjes } from '../kujdesi/ui';
import { GabimRrjeti } from './api';
import {
  anuloKerkesenPerMjekun,
  eshteEHapurPerMjekun,
  filtroMjeket,
  fushaKaMjekNeSherbim,
  fushatNeListe,
  grupoMjeket,
  kerkoMjekun,
  merrMjeketPerPacientin,
  type DisponueshmeriaPublike,
  type KerkesaPerMjekun,
  type Marresi,
  type MjeketPerPacientin,
  type MjekuPerPacientin,
} from './apiMjeket';

const ARSYET: CelesiM5[] = ['m34_r_talk', 'm34_r_treatment', 'm34_r_other'];

const ikonaEFushes = (sp: string | null): EmriIkones =>
  sp && (SPECIALITETET as readonly string[]).includes(sp) ? (`sp_${sp}` as EmriIkones) : 'mjeku';

const useEmriIFushes = () => {
  const { t } = useGjuha();
  return useCallback((sp: string) => t(`m6_sp_${sp}` as CelesiM5), [t]);
};

/** Kerkesa e pacientit per mjekun: te kush shkoi, statusi, vendi dhe pergjigjja. */
export function KartaEKerkesesPerMjekun({
  k,
  aksesueshem,
  onNdryshim,
}: {
  k: KerkesaPerMjekun;
  aksesueshem: boolean;
  onNdryshim: () => void | Promise<void>;
}) {
  const { c } = useTema();
  const s = useMemo(() => krijo(c, aksesueshem), [c, aksesueshem]);
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const emriIFushes = useEmriIFushes();
  const kaLidhje = useKontrolliILidhjes();
  const [duke, setDuke] = useState(false);
  const ngjyra = k.statusi === 'REFUZUAR' ? c.danger : k.statusi === 'ANULUAR' ? c.textMuted : k.statusi === 'DERGUAR' ? c.warning : c.success;

  const anulo = async () => {
    if (!kaLidhje()) return;
    setDuke(true);
    try {
      await anuloKerkesenPerMjekun(k.id);
    } catch (e) {
      njofto(t('m5_something_wrong'), e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
      await onNdryshim();
    }
  };

  return (
    <View style={[s.karta, !eshteEHapurPerMjekun(k.statusi) && { opacity: 0.75 }]}>
      <View style={s.rresht}>
        <View style={s.avatar}>
          <Ikona emri={ikonaEFushes(k.specialiteti ?? k.fusha)} ngjyra={c.accent} madhesia={20} />
        </View>
        <View style={s.flex}>
          <Text style={s.emri}>{k.mjeku ? `Dr. ${k.mjeku}` : t('m34_field_doctors', { fusha: emriIFushes(k.fusha ?? '') })}</Text>
          {k.mjeku && k.specialiteti ? <Text style={s.zbehte}>{emriIFushes(k.specialiteti)}</Text> : null}
        </View>
        <Text style={s.vogel}>{kohaMePare(k.krijuar_me)}</Text>
      </View>
      {k.vendi ? (
        <View style={[s.rresht, { gap: 6 }]}>
          <Ikona emri="harta" ngjyra={c.textMuted} madhesia={15} />
          <Text style={[s.zbehte, s.flex]}>{k.vendi}</Text>
        </View>
      ) : null}
      <Text style={s.teksti}>{k.arsyeja}</Text>
      <Text style={{ color: ngjyra, fontWeight: '700', fontSize: s.zbehte.fontSize }}>{t(`m34_st_${k.statusi}` as CelesiM5)}</Text>
      {k.pergjigjja ? <Text style={s.teksti}>{`${t('m34_doctor_says')}: ${k.pergjigjja}`}</Text> : null}
      {k.statusi === 'DERGUAR' ? (
        <Pressable onPress={() => void anulo()} disabled={duke} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
          <Text style={{ color: c.danger, fontWeight: '700', fontSize: s.zbehte.fontSize, opacity: duke ? 0.6 : 1 }}>{t('m10_cancel_req')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const IKONA_DISP: Record<DisponueshmeriaPublike, CelesiM5> = {
  I_LIRE: 'm34_av_free',
  I_ZENE: 'm34_av_busy',
  JO_NE_SHERBIM: 'm34_av_off',
};

function KartaEMjekut({ m, s, c, onKerko }: { m: MjekuPerPacientin; s: Stilet; c: Ngjyrat; onKerko: () => void }) {
  const { t } = useGjuha();
  const emriIFushes = useEmriIFushes();
  const jashte = m.disponueshmeria === 'JO_NE_SHERBIM';
  const ngjyra = jashte ? c.textMuted : m.disponueshmeria === 'I_LIRE' ? c.success : c.warning;
  return (
    <View style={s.karta}>
      <View style={s.rresht}>
        <View style={s.avatar}>
          <Text style={s.inicialet}>{`${m.emri[0] ?? ''}${m.mbiemri[0] ?? ''}`.toUpperCase()}</Text>
        </View>
        <View style={s.flex}>
          <Text style={s.emri}>{`Dr. ${m.emri} ${m.mbiemri}`}</Text>
          {m.specialiteti ? <Text style={s.zbehte}>{emriIFushes(m.specialiteti)}</Text> : null}
        </View>
      </View>
      <View style={[s.rresht, { gap: 6 }]}>
        <Ikona emri="harta" ngjyra={c.textMuted} madhesia={15} />
        <Text style={[s.zbehte, s.flex]}>{m.vendi ?? t('m34_no_place')}</Text>
        {m.disponueshmeria ? (
          <View style={[s.rresht, { gap: 5 }]}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ngjyra }} />
            <Text style={{ color: ngjyra, fontWeight: '700', fontSize: s.zbehte.fontSize }}>{t(IKONA_DISP[m.disponueshmeria])}</Text>
          </View>
        ) : null}
      </View>
      {jashte ? null : <Butoni titulli={t('m34_ask_btn')} lloji={m.i_imi ? 'kryesor' : 'dytesor'} onPress={onKerko} />}
    </View>
  );
}

/**
 * M34: pacienti kerkon mjekun. E para del kartela e mjekut te vet, pastaj mjeket e fushes
 * se tij, pastaj te tjeret; kerkimi punon me emer ose profesion. Aplikacioni nuk sugjeron
 * fushe nga simptomat: e zgjedh pacienti ose e ka caktuar stafi.
 */
export function KerkoMjekun({
  kerkesat,
  aksesueshem,
  onKthehu,
  onNdryshim,
  paralajmerimi,
}: {
  kerkesat: readonly KerkesaPerMjekun[];
  aksesueshem: boolean;
  onKthehu: () => void;
  onNdryshim: () => void | Promise<void>;
  /** Zilja dhe 112: shfaqet gjithmone lart. */
  paralajmerimi: ReactNode;
}) {
  const { c } = useTema();
  const s = useMemo(() => krijo(c, aksesueshem), [c, aksesueshem]);
  const { t } = useGjuha();
  const emriIFushes = useEmriIFushes();
  const kaLidhje = useKontrolliILidhjes();

  const [data, setData] = useState<MjeketPerPacientin | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [kerkimi, setKerkimi] = useState('');
  const [fusha, setFusha] = useState<string | null>(null);
  const [zgjedhur, setZgjedhur] = useState<{ marresi: Marresi; titulli: string; nen: string | null } | null>(null);
  const [arsyeja, setArsyeja] = useState<CelesiM5 | null>(null);
  const [teksti, setTeksti] = useState('');
  const [mungon, setMungon] = useState(false);
  const [duke, setDuke] = useState(false);
  const [gabimDergimi, setGabimDergimi] = useState<string | null>(null);
  const [uDergua, setUDergua] = useState<string | null>(null);
  // I njejti celes derisa serveri te pergjigjet: "Provo perseri" nuk e dyfishon kerkesen.
  const celesi = useRef<string | null>(null);

  const ngarko = useCallback(async () => {
    setGabim(null);
    try {
      setData(await merrMjeketPerPacientin());
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    }
  }, [t]);
  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  const hap = (marresi: Marresi, titulli: string, nen: string | null) => {
    celesi.current = null;
    setArsyeja(null);
    setTeksti('');
    setMungon(false);
    setGabimDergimi(null);
    setUDergua(null);
    setZgjedhur({ marresi, titulli, nen });
  };

  const dergo = async () => {
    if (!zgjedhur || !kaLidhje()) return;
    const shenimi = teksti.trim();
    // "Tjeter" kerkon tekst: mjeku duhet te dije pse thirret.
    if (!arsyeja || (arsyeja === 'm34_r_other' && shenimi.length < 3)) {
      setMungon(true);
      return;
    }
    const plote = arsyeja === 'm34_r_other' ? shenimi : [t(arsyeja), shenimi].filter(Boolean).join('. ');
    celesi.current ??= celesIRi();
    setDuke(true);
    setGabimDergimi(null);
    try {
      const r = await kerkoMjekun(zgjedhur.marresi, plote, celesi.current);
      celesi.current = null;
      setUDergua(t(r.ekzistonte ? 'm34_already' : 'm34_sent', { emri: zgjedhur.titulli }));
      setZgjedhur(null);
      await onNdryshim();
    } catch (e) {
      // Gabim rrjeti: nuk dihet nese u ruajt; celesi mbetet, qe perseritja te jete e sigurt.
      if (!(e instanceof GabimRrjeti)) celesi.current = null;
      setGabimDergimi(e instanceof GabimRrjeti ? t('m10_send_failed') : e instanceof Error ? e.message : t('m5_something_wrong'));
    } finally {
      setDuke(false);
    }
  };

  const hapura = kerkesat.filter((k) => eshteEHapurPerMjekun(k.statusi));
  const poKerkon = kerkimi.trim() !== '' || fusha !== null;
  const lista = data ? filtroMjeket(data.mjeket, kerkimi, fusha, emriIFushes) : [];
  const grupet = grupoMjeket(lista);
  const fushaPerDergim = fusha ?? (poKerkon ? null : (data?.fusha ?? null));

  const kartat = (m: readonly MjekuPerPacientin[]) =>
    m.map((x) => (
      <KartaEMjekut
        key={x.id}
        m={x}
        s={s}
        c={c}
        onKerko={() => hap({ mjeku: x.id }, `Dr. ${x.emri} ${x.mbiemri}`, [x.specialiteti ? emriIFushes(x.specialiteti) : null, x.vendi].filter(Boolean).join(' · ') || null)}
      />
    ));
  const butoniIFushes =
    data && fushaPerDergim ? (
      fushaKaMjekNeSherbim(data, fushaPerDergim) ? (
        <Butoni
          titulli={t('m34_ask_field', { fusha: emriIFushes(fushaPerDergim) })}
          lloji={grupet.imi.length > 0 && !poKerkon ? 'dytesor' : 'kryesor'}
          onPress={() => hap({ fusha: fushaPerDergim }, t('m34_field_doctors', { fusha: emriIFushes(fushaPerDergim) }), null)}
        />
      ) : (
        <Text style={s.zbehte}>{t('m34_field_off', { fusha: emriIFushes(fushaPerDergim) })}</Text>
      )
    ) : null;

  return (
    <>
      <Pressable onPress={onKthehu} accessibilityRole="button" hitSlop={12} style={ZONA_E_PREKJES}>
        <Text style={s.lidhja}>‹ {t('m11_back')}</Text>
      </Pressable>
      <Text style={s.titulli} accessibilityRole="header">
        {t('m34_find_doctor')}
      </Text>
      {paralajmerimi}
      {uDergua ? (
        <View style={s.sukses} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Ikona emri="kryer" ngjyra={c.success} madhesia={20} />
          <Text style={[s.teksti, s.flex]}>{uDergua}</Text>
        </View>
      ) : null}
      {hapura.map((k) => (
        <KartaEKerkesesPerMjekun key={k.id} k={k} aksesueshem={aksesueshem} onNdryshim={onNdryshim} />
      ))}

      {gabim && !data ? <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} /> : null}
      {!data && !gabim ? <ActivityIndicator color={c.accent} /> : null}
      {data ? (
        <>
          <View style={s.kerkimi}>
            <Ikona emri="kerko" ngjyra={c.textMuted} madhesia={20} />
            <TextInput
              value={kerkimi}
              onChangeText={setKerkimi}
              placeholder={t('m34_search_ph')}
              accessibilityLabel={t('m34_search_ph')}
              placeholderTextColor={c.placeholder}
              autoCorrect={false}
              style={s.kerkimiText}
            />
            {kerkimi ? (
              <Pressable onPress={() => setKerkimi('')} accessibilityRole="button" accessibilityLabel={t('m34_clear')} hitSlop={12}>
                <Ikona emri="anuluar" ngjyra={c.textMuted} madhesia={18} />
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[null, ...fushatNeListe(data)].map((f) => {
              const aktiv = f === fusha;
              return (
                <Pressable
                  key={f ?? '-'}
                  onPress={() => setFusha(f)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: aktiv }}
                  style={[s.cipi, aktiv && { backgroundColor: c.accent, borderColor: c.accent }]}
                >
                  {f ? <Ikona emri={ikonaEFushes(f)} ngjyra={aktiv ? c.onAccent : c.accent} madhesia={16} /> : null}
                  <Text style={[s.cipiText, aktiv && { color: c.onAccent }]}>{f ? emriIFushes(f) : t('m34_all')}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {poKerkon ? (
            <>
              {butoniIFushes}
              {kartat(lista)}
              {lista.length === 0 ? <Text style={s.zbehte}>{t('m34_none_found')}</Text> : null}
            </>
          ) : (
            <>
              {grupet.imi.length > 0 ? <Text style={s.seksioni}>{t('m34_my_doctor')}</Text> : null}
              {kartat(grupet.imi)}
              {data.fusha ? (
                <>
                  <Text style={s.seksioni}>{t('m34_my_field', { fusha: emriIFushes(data.fusha) })}</Text>
                  {butoniIFushes}
                  {kartat(grupet.fusha)}
                </>
              ) : null}
              {grupet.tjere.length > 0 ? <Text style={s.seksioni}>{t(data.fusha ? 'm34_other_doctors' : 'm34_doctors')}</Text> : null}
              {kartat(grupet.tjere)}
              {data.mjeket.length === 0 ? <Text style={s.zbehte}>{t('m34_no_doctors')}</Text> : null}
            </>
          )}
        </>
      ) : null}

      <Modal visible={zgjedhur !== null} transparent animationType="slide" onRequestClose={() => setZgjedhur(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.fletaSfondi}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setZgjedhur(null)} accessibilityLabel={t('m5_cancel')} />
          {zgjedhur ? (
            <View style={s.fleta} accessibilityViewIsModal>
              <Text style={s.titulli}>{zgjedhur.titulli}</Text>
              {zgjedhur.nen ? <Text style={s.zbehte}>{zgjedhur.nen}</Text> : null}
              <View style={{ gap: 8 }}>
                {ARSYET.map((a) => {
                  const aktiv = a === arsyeja;
                  return (
                    <Pressable
                      key={a}
                      onPress={() => {
                        setArsyeja(a);
                        setMungon(false);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: aktiv }}
                      style={[s.arsyeja, aktiv && { borderColor: c.accent, backgroundColor: c.accentSoft }]}
                    >
                      <Text style={[s.teksti, aktiv && { color: c.accent, fontWeight: '700' }]}>{t(a)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                value={teksti}
                onChangeText={(v) => {
                  setTeksti(v);
                  setMungon(false);
                }}
                placeholder={t('m34_note_ph')}
                accessibilityLabel={t('m34_note_ph')}
                placeholderTextColor={c.placeholder}
                maxLength={200}
                multiline
                style={s.shenimi}
              />
              {mungon ? (
                <Text style={s.gabimi} accessibilityRole="alert">
                  {t(arsyeja === 'm34_r_other' ? 'm34_need_text' : 'm21_req_need_reason')}
                </Text>
              ) : null}
              {gabimDergimi ? (
                <Text style={s.gabimi} accessibilityRole="alert">
                  {gabimDergimi}
                </Text>
              ) : null}
              <View style={[s.rresht, { gap: 10 }]}>
                <View style={s.flex}>
                  <Butoni titulli={t('m5_cancel')} lloji="dytesor" onPress={() => setZgjedhur(null)} />
                </View>
                <View style={s.flex}>
                  <Butoni titulli={t('m15_send')} duke={duke} onPress={dergo} />
                </View>
              </View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

type Stilet = ReturnType<typeof krijo>;

const krijo = (c: Ngjyrat, a11y: boolean) => {
  // Menyra e aksesueshme e pacientit: tekst +30 % dhe kufij me te forte, si ne PacientiApp.
  const f = (n: number) => (a11y ? Math.round(n * 1.3) : n);
  const kufiri = a11y ? c.text : c.borderSoft;
  return StyleSheet.create({
    flex: { flex: 1 },
    rresht: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    titulli: { color: c.text, fontSize: f(21), fontWeight: '800' },
    seksioni: { color: c.text, fontSize: f(16), fontWeight: '800', marginTop: 6 },
    emri: { color: c.text, fontSize: f(16), fontWeight: '700' },
    teksti: { color: c.text, fontSize: f(15), lineHeight: f(21) },
    zbehte: { color: a11y ? c.text : c.textMuted, fontSize: f(14), lineHeight: f(20) },
    vogel: { color: c.textFaint, fontSize: f(12.5) },
    lidhja: { color: c.accent, fontSize: f(14), fontWeight: '700' },
    gabimi: { color: c.danger, fontSize: f(14) },
    karta: { backgroundColor: c.surface, borderRadius: 16, borderWidth: a11y ? 2 : 1, borderColor: kufiri, padding: 14, gap: 10 },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' },
    inicialet: { color: c.accent, fontWeight: '800', fontSize: 15 },
    sukses: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.successSoft, borderRadius: 12, padding: 12 },
    kerkimi: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.borderInput,
      paddingHorizontal: 14,
    },
    kerkimiText: { flex: 1, minHeight: 48, fontSize: f(16), color: c.text },
    cipi: {
      minHeight: PREKJA_MIN,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    cipiText: { color: c.text, fontSize: f(14), fontWeight: '600' },
    fletaSfondi: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
    fleta: {
      backgroundColor: c.background,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 18,
      paddingBottom: 28,
      gap: 12,
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
    },
    arsyeja: { borderWidth: a11y ? 2 : 1, borderColor: c.border, backgroundColor: c.surface, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14 },
    shenimi: {
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.borderInput,
      padding: 12,
      minHeight: 64,
      fontSize: f(15),
      color: c.text,
      textAlignVertical: 'top',
    },
  });
};
