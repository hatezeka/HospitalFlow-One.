import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { Progresi, RreshtiIPasqyres, Seksion } from './Pasqyra';
import { useSesioni } from '@/providers/sesioni';

import { Butoni, KokaEDetajit, ZgjedhjetEPerdoruesit } from './ui';

/**
 * Faqet qe hapen nga shiriti poshte. Pasqyra e mjekut (statistikat e eskalimeve dhe Aktiviteti)
 * u hoq me kerkese te ekipit me 18.12.2026; eskalimet mbeten te Kreu i mjekut.
 */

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
          <View style={[s.bigAvatar, { backgroundColor: c.accentSoft, borderColor: c.accent }]}>
            <Text style={{ color: c.accent, fontSize: 26, fontWeight: '800' }}>{inicialet}</Text>
          </View>
          <Text style={{ color: c.text, fontSize: 20, fontWeight: '800', marginTop: 12, textAlign: 'center' }}>{emri}</Text>
          <View style={[s.rolePill, { backgroundColor: c.accentSoft }]}>
            <Text style={{ color: c.accent, fontSize: 13, fontWeight: '700' }}>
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
                <Ikona emri={k.ikona} ngjyra={on ? c.accent : c.textFaint} madhesia={22} />
                {k.numri ? (
                  <View style={[s.badge, { backgroundColor: c.danger, borderColor: c.surface }]}>
                    <Text style={[s.badgeText, { color: c.onDanger }]}>{k.numri}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[s.tabText, { color: on ? c.accent : c.textFaint }, on && { fontWeight: '700' }]}>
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
