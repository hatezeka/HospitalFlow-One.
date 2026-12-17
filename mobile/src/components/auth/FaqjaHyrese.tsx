import { useMemo } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { Radius } from '@/constants/theme';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { useTema, type Ngjyrat } from '@/tema/tema';

/**
 * M22: faqja hyrese publike, para kycjes. Tregon cfare ben aplikacioni dhe kush
 * e perdor; nuk lexon asnje te dhene nga spitali (asnje numer, emer apo dhome).
 */
const MODULET: { ikona: EmriIkones; titulli: CelesiM5; teksti: CelesiM5 }[] = [
  { ikona: 'mjeku', titulli: 'm22_land_doc_t', teksti: 'm22_land_doc_b' },
  { ikona: 'infermiere', titulli: 'm22_land_nurse_t', teksti: 'm22_land_nurse_b' },
  { ikona: 'pastrim', titulli: 'm22_land_clean_t', teksti: 'm22_land_clean_b' },
  { ikona: 'pacient', titulli: 'm22_land_pat_t', teksti: 'm22_land_pat_b' },
];

const HAPAT: CelesiM5[] = ['m22_land_step1', 'm22_land_step2', 'm22_land_step3'];

export default function FaqjaHyrese({ onKycu, onPacient }: { onKycu: () => void; onPacient: () => void }) {
  const { t } = useGjuha();
  const { c } = useTema();
  const { width } = useWindowDimensions();
  const gjere = width >= 820;
  const s = useMemo(() => krijoStilet(c), [c]);

  return (
    <SafeAreaView style={s.container}>
      <ScrollView contentContainerStyle={[s.content, gjere && s.contentGjere]}>
        <View style={s.topRow}>
          <View style={s.brand}>
            <Logo size={34} />
            <Text style={s.brandText}>
              HospitalFlow <Text style={s.brandOne}>One</Text>
            </Text>
          </View>
          <View style={s.langRow}>
            <ZgjedhesiGjuhes mbiSfondTeErret />
            <ButoniTemes mbiSfondTeErret />
          </View>
        </View>

        <View style={[s.hero, gjere && s.heroGjere]}>
          <Text style={s.tagline}>{t('m22_land_tagline')}</Text>
          <Text style={[s.heroTitle, gjere && s.heroTitleGjere]} accessibilityRole="header">
            {t('m22_land_title')}
          </Text>
          <Text style={s.heroSub}>{t('m22_land_sub')}</Text>
          <View style={[s.ctaRow, !gjere && s.ctaKolone]}>
            <Pressable
              accessibilityRole="button"
              onPress={onKycu}
              style={({ pressed }) => [s.cta, pressed && s.pressed]}
            >
              <Text style={s.ctaText}>{t('m22_land_sign_in')}</Text>
              <Ikona emri="perpara" ngjyra={c.onAccent} madhesia={16} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onPacient}
              style={({ pressed }) => [s.ctaDytesor, pressed && s.pressed]}
            >
              <Ikona emri="pacient" ngjyra="#FFFFFF" madhesia={16} />
              <Text style={s.ctaDytesorText}>{t('m22_land_patient')}</Text>
            </Pressable>
          </View>
        </View>

        <Text style={s.seksioni}>{t('m22_land_modules')}</Text>
        <View style={s.grid}>
          {MODULET.map((m) => (
            <View key={m.titulli} style={[s.karta, gjere ? s.kartaGjere : s.kartaNgushte]}>
              <View style={s.kartaIkona}>
                <Ikona emri={m.ikona} ngjyra={c.accent} madhesia={22} />
              </View>
              <Text style={s.kartaTitulli}>{t(m.titulli)}</Text>
              <Text style={s.kartaTeksti}>{t(m.teksti)}</Text>
            </View>
          ))}
        </View>

        <Text style={s.seksioni}>{t('m22_land_how')}</Text>
        <View style={[s.hapat, gjere && s.hapatGjere]}>
          {HAPAT.map((h, i) => (
            <View key={h} style={[s.hapi, gjere && s.hapiGjere]}>
              <View style={s.numri}>
                <Text style={s.numriText}>{i + 1}</Text>
              </View>
              <Text style={s.hapiText}>{t(h)}</Text>
            </View>
          ))}
        </View>

        <View style={s.licenca}>
          <Ikona emri="info" ngjyra={c.info} madhesia={20} />
          <Text style={s.licencaText}>{t('m22_land_license')}</Text>
        </View>

        <Text style={s.emergjenca}>{t('m15_urgent_warn')}</Text>
        <Text style={s.footer}>{t('m22_land_footer')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.loginBg,
      ...(Platform.OS === 'web'
        ? ({ backgroundImage: c.loginGradient } as object)
        : { experimental_backgroundImage: c.loginGradient }),
    },
    content: { padding: 20, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center', gap: 14 },
    contentGjere: { maxWidth: 1040, padding: 32 },
    topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
    brandText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
    brandOne: { color: c.brandOne },
    langRow: { flexDirection: 'row', gap: 6 },
    hero: { paddingVertical: 18, gap: 10 },
    heroGjere: { paddingVertical: 40, maxWidth: 720 },
    tagline: { color: c.brandOne, fontSize: 13, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
    heroTitle: { color: '#FFFFFF', fontSize: 30, fontWeight: '800', lineHeight: 36 },
    heroTitleGjere: { fontSize: 42, lineHeight: 50 },
    heroSub: { color: '#C9DCEC', fontSize: 16, lineHeight: 23 },
    ctaRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
    ctaKolone: { flexDirection: 'column' },
    cta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: c.accent,
      paddingVertical: 15,
      paddingHorizontal: 22,
      borderRadius: Radius.md,
    },
    ctaText: { color: c.onAccent, fontSize: 16, fontWeight: '700' },
    ctaDytesor: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 15,
      paddingHorizontal: 22,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.45)',
    },
    ctaDytesorText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
    pressed: { opacity: 0.85 },
    seksioni: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', marginTop: 10 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    karta: { backgroundColor: c.surface, borderRadius: Radius.lg, padding: 16, gap: 6 },
    kartaGjere: { flexBasis: '23%', flexGrow: 1 },
    kartaNgushte: { flexBasis: '100%' },
    kartaIkona: {
      width: 42,
      height: 42,
      borderRadius: 12,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    kartaTitulli: { color: c.text, fontSize: 16, fontWeight: '700' },
    kartaTeksti: { color: c.textMuted, fontSize: 14, lineHeight: 20 },
    hapat: { gap: 10 },
    hapatGjere: { flexDirection: 'row' },
    hapi: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: 'rgba(255,255,255,0.08)',
      borderRadius: Radius.md,
      padding: 14,
    },
    hapiGjere: { flex: 1 },
    numri: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: c.brandOne,
      alignItems: 'center',
      justifyContent: 'center',
    },
    numriText: { color: c.loginBg, fontWeight: '800' },
    hapiText: { color: '#FFFFFF', fontSize: 15, flex: 1, lineHeight: 21 },
    licenca: {
      flexDirection: 'row',
      gap: 10,
      alignItems: 'flex-start',
      backgroundColor: c.infoSoft,
      borderRadius: Radius.md,
      padding: 14,
      marginTop: 6,
    },
    licencaText: { color: c.text, fontSize: 14, lineHeight: 20, flex: 1 },
    emergjenca: { color: '#FFD8A8', fontSize: 13, textAlign: 'center', marginTop: 6 },
    footer: { color: '#A9C3D9', fontSize: 12, textAlign: 'center' },
  });
