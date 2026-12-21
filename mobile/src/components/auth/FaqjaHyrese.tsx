import { useMemo } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { Radius } from '@/constants/theme';
import { useGjuha } from '@/i18n/gjuha';
import { ZgjedhesiGjuhes } from '@/i18n/ZgjedhesiGjuhes';
import { ButoniTemes } from '@/tema/ButoniTemes';
import { ngjyratERolit, useTema, type Ngjyrat } from '@/tema/tema';

import { NGJYRA_E_HYRJES, ROLET_E_HYRJES, type RoliIHyrjes } from './rolet';

/**
 * Faqja hyrese publike, para kycjes: cdo rol eshte buton qe hap hyrjen e vet.
 * Nuk lexon asnje te dhene nga spitali (asnje numer, emer apo dhome).
 */
export default function FaqjaHyrese({ gabimi, onRoli }: { gabimi: string | null; onRoli: (r: RoliIHyrjes) => void }) {
  const { t } = useGjuha();
  const { c, eErret } = useTema();
  const { width } = useWindowDimensions();
  const gjere = width >= 900;
  const s = useMemo(() => krijoStilet(c), [c]);
  const stafi = ROLET_E_HYRJES.filter((r) => r.value !== 'pacient');

  return (
    <SafeAreaView style={s.container}>
      <ScrollView contentContainerStyle={[s.content, gjere && s.contentGjere]} keyboardShouldPersistTaps="handled">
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

        <View style={[s.trupi, gjere && s.trupiGjere]}>
          <View style={[s.hero, gjere && s.heroGjere]}>
            <Text style={[s.heroTitle, gjere && s.heroTitleGjere]} accessibilityRole="header">
              {t('m33_land_title')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => onRoli('pacient')}
              style={({ pressed }) => [s.pacienti, pressed && s.pressed]}
            >
              <View style={s.pacientiIkona}>
                <Ikona emri="pacient" ngjyra="#FFFFFF" madhesia={24} />
              </View>
              <Text style={s.pacientiText}>{t('m10_im_patient')}</Text>
              <Ikona emri="perpara" ngjyra="#FFFFFF" madhesia={20} />
            </Pressable>
          </View>

          <View style={[s.paneli, gjere && s.paneliGjere]}>
            <Text style={s.paneliTitulli}>{t('m33_land_staff')}</Text>
            {gabimi ? (
              <View accessibilityRole="alert" style={s.gabimi}>
                <Ikona emri="urgjent" ngjyra={c.danger} madhesia={16} />
                <Text style={s.gabimiText}>{gabimi}</Text>
              </View>
            ) : null}
            <View style={s.grid}>
              {stafi.map((r) => {
                const n = { ...c, ...ngjyratERolit(NGJYRA_E_HYRJES[r.value], eErret) };
                return (
                  <Pressable
                    key={r.value}
                    accessibilityRole="button"
                    accessibilityLabel={t(r.emri)}
                    onPress={() => onRoli(r.value)}
                    style={({ pressed }) => [s.roli, pressed && { borderColor: n.accent, backgroundColor: n.accentSoft }]}
                  >
                    <View style={[s.roliIkona, { backgroundColor: n.accentSoft }]}>
                      <Ikona emri={r.ikona} ngjyra={n.accent} madhesia={24} />
                    </View>
                    <Text style={s.roliText}>{t(r.emri)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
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
    content: { flexGrow: 1, padding: 20, paddingBottom: 32, width: '100%', maxWidth: 560, alignSelf: 'center', gap: 14 },
    contentGjere: { maxWidth: 1120, padding: 32 },
    topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
    brandText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
    brandOne: { color: c.brandOne },
    langRow: { flexDirection: 'row', gap: 6 },
    trupi: { flexGrow: 1, justifyContent: 'center', gap: 20, paddingVertical: 16 },
    trupiGjere: { flexDirection: 'row', alignItems: 'center', gap: 56 },
    hero: { gap: 20 },
    heroGjere: { flex: 1, gap: 32 },
    heroTitle: { color: '#FFFFFF', fontSize: 30, fontWeight: '800', lineHeight: 37 },
    heroTitleGjere: { fontSize: 46, lineHeight: 55 },
    pacienti: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      padding: 14,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.4)',
      backgroundColor: 'rgba(255,255,255,0.1)',
      width: '100%',
      maxWidth: 420,
    },
    pacientiIkona: {
      width: 46,
      height: 46,
      borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.16)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    pacientiText: { flex: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
    pressed: { opacity: 0.85 },
    paneli: { backgroundColor: c.surface, borderRadius: Radius.xl, padding: 20, gap: 14 },
    paneliGjere: { width: 460, padding: 26 },
    paneliTitulli: { color: c.text, fontSize: 20, fontWeight: '800' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    roli: {
      flexGrow: 1,
      flexBasis: '45%',
      minHeight: 108,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceAlt,
      padding: 14,
      gap: 10,
      justifyContent: 'space-between',
    },
    roliIkona: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    roliText: { color: c.text, fontSize: 15, fontWeight: '700' },
    gabimi: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'center',
      padding: 12,
      borderRadius: 12,
      backgroundColor: c.dangerSoft,
      borderWidth: 1,
      borderColor: c.dangerBorder,
    },
    gabimiText: { flex: 1, color: c.text, fontSize: 14, lineHeight: 19 },
    emergjenca: { color: '#FFD8A8', fontSize: 13, textAlign: 'center' },
    footer: { color: '#A9C3D9', fontSize: 12, textAlign: 'center' },
  });
