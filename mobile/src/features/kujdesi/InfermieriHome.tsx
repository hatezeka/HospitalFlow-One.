import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { merrKerkesat, type Kerkesa } from './api';
import { merrEkipinTim } from '../kartela/api';
import { eshteUrgjenteEHapur } from '../dokumentimi/api';
import { KATEGORITE, eshteAktive, eshteUrgjent, filtroRadhen, numeroKategorite, type ElementIRadhes, type FiltriIRadhes } from '../smart/api';
import { RreshtiIRadhes, useRadha } from '../smart/RadhaEInfermieres';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useNdryshimeLive } from './useNdryshimeLive';
import { inicialetE } from './Pasqyra';
import {
  Bosh,
  ButoniPoshte,
  DukeNgarkuar,
  Gabim,
  Hero,
  useStilet,
} from './ui';

/**
 * UX04: kerkesat e mia te perfunduara (e gjithe historia, si te lista e meparshme)
 * shfaqen me te njejtin rresht si radha. Vetem pershtatje e pamjes; statusi vjen nga serveri.
 */
const siElementIRadhes = (k: Kerkesa): ElementIRadhes => ({
  lloji: 'KERKESE',
  id: k.id,
  kategoria: 'PERFUNDUAR',
  gjendja: 'PERFUNDUAR',
  renditja: 0,
  me_vonese: false,
  hospitalizimi_id: k.hospitalizimi_id ?? null,
  dhoma: k.dhoma,
  shtrati: k.shtrati ?? null,
  etiketa: null,
  tipi: k.kategoria,
  pershkrimi: k.pershkrimi,
  prioriteti: k.prioriteti,
  statusi: k.statusi,
  afati: null,
  krijuar_me: k.perditesuar_me,
  nga_mjeku: false,
});

/** Paneli i infermierit (NU-01, NU-02, NU-04). */
export default function InfermieriHome({
  userId,
  emri,
  kryeinfermiere = false,
  onHap,
  onHapDetyren,
  onKerkeseERe,
  onDil,
  siper,
}: {
  userId: string;
  emri: string;
  kryeinfermiere?: boolean;
  onHap: (kerkesaId: string) => void;
  /** UX04: detyra e radhes hap kartelen te vete detyra. */
  onHapDetyren: (hospitalizimiId: string, detyraId: string) => void;
  onKerkeseERe: () => void;
  onDil: () => void;
  /** Kartat dytesore (veprimet e shpejta, agjenda, dhomat); dalin poshte radhes. */
  siper?: ReactNode;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const stilet = useStilet();
  const radha = useRadha();
  const [filtri, setFiltri] = useState<FiltriIRadhes>('AKTIVE');
  const [kerkesat, setKerkesat] = useState<Kerkesa[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  // Smart Routing: pacientet ku jam ne ekipin e kujdesit.
  const [ekipi, setEkipi] = useState<ReadonlySet<string>>(new Set());
  const [vetemTeMiat, setVetemTeMiat] = useState(false);

  const ngarko = useCallback(async (heshtur = false) => {
    // Rifreskimi live (heshtur) nuk e fsheh ekranin pas ngarkimit dhe nuk e zevendeson me gabim.
    if (!heshtur) setDuke(true);
    setGabim(null);
    try {
      const [k, e] = await Promise.all([merrKerkesat(), merrEkipinTim().catch(() => [] as string[])]);
      setKerkesat(k);
      setEkipi(new Set(e));
    } catch (e) {
      if (!heshtur) setGabim(e instanceof Error ? e.message : t('m5_load_failed'));
    } finally {
      setDuke(false);
    }
  }, [t]);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);

  useNdryshimeLive([{ tabela: 'service_requests' }], () => void ngarko(true));

  // Banerat (ndihma urgjente, pergjigjet e mjekut) lexohen nga kerkesat reale.
  const teReja = kerkesat.filter((k) => k.statusi === 'PENDING');
  const mePergjigje = kerkesat.filter((k) => k.infermieri_id === userId && k.statusi === 'DOCTOR_RESPONDED');
  const pergjigje = mePergjigje.length;
  const urgjente = teReja.filter(eshteUrgjenteEHapur);

  // UX04: nje radhe e vetme (kerkesat + detyrat) me renditjen e serverit, ne vend te dy listave.
  const elementet = useMemo(() => radha.radha ?? [], [radha.radha]);
  const numrat = useMemo(() => numeroKategorite(elementet), [elementet]);
  const perfunduara = useMemo(() => {
    const kerkesatEMia = kerkesat
      .filter((k) => k.infermieri_id === userId && k.statusi === 'COMPLETED')
      .map(siElementIRadhes);
    const detyrat = elementet.filter((e) => e.kategoria === 'PERFUNDUAR' && e.lloji === 'DETYRE');
    return [...kerkesatEMia, ...detyrat].sort((x, y) => y.krijuar_me.localeCompare(x.krijuar_me));
  }, [kerkesat, elementet, userId]);
  const iEkipit = (e: ElementIRadhes) => !!e.hospitalizimi_id && ekipi.has(e.hospitalizimi_id);
  const lista = useMemo(() => {
    const zgjedhur = filtri === 'PERFUNDUAR' ? perfunduara : filtroRadhen(elementet, filtri);
    // Ndihma urgjente nuk fshihet kurre nga filtri "Pacientet e mi".
    return vetemTeMiat
      ? zgjedhur.filter((e) => eshteUrgjent(e) || (!!e.hospitalizimi_id && ekipi.has(e.hospitalizimi_id)))
      : zgjedhur;
  }, [filtri, perfunduara, elementet, vetemTeMiat, ekipi]);
  const aktive = filtroRadhen(elementet, 'AKTIVE').length;
  const koleget = filtroRadhen(elementet, 'KOLEGET').length;
  const filtrat: { v: FiltriIRadhes; label: string }[] = [
    { v: 'AKTIVE', label: `${t('m24_filter_active')} (${aktive})` },
    ...KATEGORITE.filter((k) => eshteAktive(k) && (numrat[k] > 0 || filtri === k)).map((k) => ({
      v: k as FiltriIRadhes,
      label: `${t(`m24_cat_${k}` as CelesiM5)} (${numrat[k]})`,
    })),
    ...(koleget > 0 || filtri === 'KOLEGET' ? [{ v: 'KOLEGET' as const, label: `${t('m34_colleagues')} (${koleget})` }] : []),
    { v: 'PERFUNDUAR', label: t('m5_completed_tab') },
  ];
  const hap = (e: ElementIRadhes) => {
    if (e.lloji === 'KERKESE') onHap(e.id);
    else if (e.hospitalizimi_id) onHapDetyren(e.hospitalizimi_id, e.id);
  };
  const ngarkoTeGjitha = () => {
    void ngarko();
    void radha.ngarko();
  };
  const dukeGjithsej = duke || (radha.duke && !radha.radha);
  const gabimGjithsej = gabim ?? (radha.gabim !== null && !radha.radha ? radha.gabim || t('m5_load_failed') : null);

  // Gjithçka mbi listë lëviz bashkë me të. Më parë koka mbetej e fiksuar dhe te kryeinfermierja
  // (me më shumë karta) lista ngushtohej në një dritare të vogël nën butonin "Kërkesë e re".
  const koka = (
    <>
      <Hero
        nentitulli={kryeinfermiere ? `${t('m17_role_head_nurse')} · HospitalFlow One` : t('m5_role_nurse')}
        titulli={t('m5_welcome', { emri })}
        inicialet={inicialetE(emri, 'IN')}
        onDil={onDil}
      />
      {!duke && urgjente.length > 0 && (
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [
            b.banner,
            { backgroundColor: c.dangerSoft, borderColor: c.danger },
            pressed && { opacity: 0.85 },
          ]}
          onPress={() => onHap(urgjente[0].id)}
        >
          <View style={[b.bannerIcon, { backgroundColor: c.danger }]}>
            <Ikona emri="urgjent" ngjyra={c.onDanger} madhesia={18} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[b.bannerTitle, { color: c.text }]}>{t('m15_urgent_banner', { n: urgjente.length })}</Text>
            <Text style={[b.bannerSub, { color: c.textMuted }]}>
              {t('m15_urgent_banner_sub', { dhoma: urgjente[0].dhoma })}
            </Text>
          </View>
          <Ikona emri="perpara" ngjyra={c.danger} madhesia={18} />
        </Pressable>
      )}
      {!duke && pergjigje > 0 && (
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [
            b.banner,
            { backgroundColor: c.successSoft, borderColor: c.success },
            pressed && { opacity: 0.85 },
          ]}
          onPress={() => onHap(mePergjigje[0].id)}
        >
          <View style={[b.bannerIcon, { backgroundColor: c.success }]}>
            <Ikona emri="pergjigje" ngjyra={c.onSuccess} madhesia={18} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[b.bannerTitle, { color: c.text }]}>
              {t('m5_banner_replies', { n: pergjigje })}
            </Text>
            <Text style={[b.bannerSub, { color: c.textMuted }]}>{t('m5_banner_sub')}</Text>
          </View>
          <Ikona emri="perpara" ngjyra={c.success} madhesia={18} />
        </Pressable>
      )}
      <View style={b.titulliRow}>
        <Text style={[b.titulli, { color: c.text }]}>{t('m24_queue_title')}</Text>
        <Text style={[b.nentitulli, { color: c.textMuted }]}>{t('m24_queue_sub')}</Text>
      </View>
      <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={b.filtrat}>
        {filtrat.map((f) => {
          const aktiv = f.v === filtri;
          return (
            <Pressable
              key={f.v}
              onPress={() => setFiltri(f.v)}
              accessibilityRole="button"
              accessibilityState={{ selected: aktiv }}
              style={[
                b.filter,
                { borderColor: aktiv ? c.accent : c.border, backgroundColor: aktiv ? c.accentSoft : c.surface },
              ]}
            >
              <Text style={[b.filterText, { color: aktiv ? c.accent : c.textMuted }]}>{f.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {ekipi.size > 0 ? (
        <View style={b.filterRow}>
          <Pressable
            onPress={() => setVetemTeMiat((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ selected: vetemTeMiat }}
            style={[
              b.filter,
              { borderColor: vetemTeMiat ? c.accent : c.border, backgroundColor: vetemTeMiat ? c.accentSoft : c.surface },
            ]}
          >
            <Ikona emri="carcafe" ngjyra={vetemTeMiat ? c.accent : c.textMuted} madhesia={14} />
            <Text style={[b.filterText, { color: vetemTeMiat ? c.accent : c.textMuted }]}>
              {t('m12_my_patients')} ({filtroRadhen(elementet, 'AKTIVE').filter(iEkipit).length})
            </Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );

  return (
    <View style={stilet.container}>
      {dukeGjithsej || gabimGjithsej ? (
        <ScrollView contentContainerStyle={l.bosh}>
          {koka}
          {dukeGjithsej ? <DukeNgarkuar /> : <Gabim mesazhi={gabimGjithsej ?? ''} onProvo={ngarkoTeGjitha} />}
        </ScrollView>
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(e) => `${e.lloji}-${e.id}`}
          ListHeaderComponent={koka}
          ListHeaderComponentStyle={l.koka}
          ListFooterComponent={siper ? <View style={l.poshte}>{siper}</View> : undefined}
          contentContainerStyle={l.lista}
          refreshing={false}
          onRefresh={ngarkoTeGjitha}
          ListEmptyComponent={
            <Bosh
              titulli={filtri === 'PERFUNDUAR' ? t('m5_empty_done') : t('m24_queue_empty')}
              teksti={t('m24_queue_empty_hint')}
            />
          }
          renderItem={({ item }) => <RreshtiIRadhes item={item} ngaEkipi={iEkipit(item)} onPress={() => hap(item)} />}
        />
      )}

      <ButoniPoshte titulli={`＋  ${t('m5_new_title')}`} onPress={onKerkeseERe} />
    </View>
  );
}

// Koka nuk ka padding anësor (kartat e saj kanë hapësirën e vet); vetëm kërkesat e listës kanë 16.
const l = StyleSheet.create({
  koka: { marginHorizontal: -16, marginBottom: 16 },
  lista: { paddingHorizontal: 16, paddingBottom: 110 },
  bosh: { flexGrow: 1, paddingBottom: 110 },
  poshte: { marginHorizontal: -16, marginTop: 20 },
});

const b = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  bannerIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bannerTitle: { fontSize: 15, fontWeight: '700' },
  bannerSub: { fontSize: 13, marginTop: 2 },
  filterRow: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 6 },
  titulliRow: { paddingHorizontal: 16, paddingTop: 14, gap: 2 },
  titulli: { fontSize: 17, fontWeight: '800' },
  nentitulli: { fontSize: 13 },
  filtrat: { gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  filter: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterText: { fontSize: 13, fontWeight: '700' },
});
