import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';

import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { merrKerkesat, type Kerkesa } from './api';
import { merrEkipinTim, teEkipitTeParat } from '../kartela/api';
import { eshteUrgjenteEHapur, urgjentetTeParat } from '../dokumentimi/api';
import { useNdryshimeLive } from './useNdryshimeLive';
import { useEtiketat } from './etiketat';
import { inicialetE } from './Pasqyra';
import {
  Bosh,
  ButoniPoshte,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  Hero,
  Kartela,
  Skedat,
  Statistikat,
  useStilet,
} from './ui';

type Skeda = 'te_reja' | 'te_miat' | 'perfunduara';

const RENDI_I_PRIORITETIT = { larte: 0, normal: 1, ulet: 2 } as const;

/** Paneli i infermierit (NU-01, NU-02, NU-04). */
export default function InfermieriHome({
  userId,
  emri,
  kryeinfermiere = false,
  onHap,
  onKerkeseERe,
  onDil,
  siper,
}: {
  userId: string;
  emri: string;
  kryeinfermiere?: boolean;
  onHap: (kerkesaId: string) => void;
  onKerkeseERe: () => void;
  onDil: () => void;
  /** Karte shtese poshte statistikave (p.sh. agjenda e sotme). */
  siper?: ReactNode;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { statusiKerkeses, emriIKategorise, emriIPrioritetit, kohaMePare } = useEtiketat();
  const stilet = useStilet();
  const [kerkesat, setKerkesat] = useState<Kerkesa[]>([]);
  const [duke, setDuke] = useState(true);
  const [gabim, setGabim] = useState<string | null>(null);
  const [skeda, setSkeda] = useState<Skeda>('te_reja');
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

  const ngaEkipi = (k: Kerkesa) => !!k.hospitalizimi_id && ekipi.has(k.hospitalizimi_id);

  // Statistikat llogariten nga te dhenat reale (AC-22).
  const teReja = kerkesat.filter((k) => k.statusi === 'PENDING');
  const teMiat = kerkesat.filter(
    (k) => k.infermieri_id === userId && !['COMPLETED', 'CANCELLED'].includes(k.statusi)
  );
  const perfunduara = kerkesat.filter(
    (k) => k.infermieri_id === userId && k.statusi === 'COMPLETED'
  );
  const teMjeku = teMiat.filter((k) => k.statusi === 'ESCALATED').length;
  const mePergjigje = teMiat.filter((k) => k.statusi === 'DOCTOR_RESPONDED');
  const pergjigje = mePergjigje.length;

  const lista = useMemo(() => {
    const zgjedhur =
      skeda === 'te_reja' ? teReja : skeda === 'te_miat' ? teMiat : perfunduara;
    if (skeda === 'perfunduara') return zgjedhur;
    // Renditja: prioriteti i larte i pari, pastaj me te vjetrat (NU-04).
    const renditur = [...zgjedhur].sort(
      (a, b) =>
        RENDI_I_PRIORITETIT[a.prioriteti] - RENDI_I_PRIORITETIT[b.prioriteti] ||
        a.krijuar_me.localeCompare(b.krijuar_me)
    );
    if (skeda !== 'te_reja') return urgjentetTeParat(renditur);
    // Te rejat nga pacientet e ekipit tim dalin te parat; te tjerat mbeten te dukshme.
    // Ndihma urgjente (V-4) del gjithmone e para dhe nuk fshihet nga filtri "Pacientet e mi".
    const sipasEkipit = urgjentetTeParat(teEkipitTeParat(renditur, ekipi));
    return vetemTeMiat
      ? sipasEkipit.filter((k) => eshteUrgjenteEHapur(k) || (!!k.hospitalizimi_id && ekipi.has(k.hospitalizimi_id)))
      : sipasEkipit;
  }, [skeda, teReja, teMiat, perfunduara, ekipi, vetemTeMiat]);
  const teRejaNgaEkipi = teReja.filter(ngaEkipi).length;
  const urgjente = teReja.filter(eshteUrgjenteEHapur);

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
      <Statistikat
        te={[
          { vlera: duke ? '–' : teReja.length, label: t('m5_new'), ngjyra: c.warning, ikona: 'pritje' },
          { vlera: duke ? '–' : teMiat.length, label: t('m5_mine'), ngjyra: c.accent, ikona: 'infermiere' },
          { vlera: duke ? '–' : teMjeku, label: t('m5_with_doctor'), ngjyra: c.danger, ikona: 'mjeku' },
          { vlera: duke ? '–' : pergjigje, label: t('m5_responses'), ngjyra: c.success, ikona: 'pergjigje' },
        ]}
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
            <Ikona emri="urgjent" ngjyra="#FFFFFF" madhesia={18} />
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
      {siper}
      <Skedat
        vlera={skeda}
        onNdrysho={setSkeda}
        opsionet={[
          { value: 'te_reja', label: `${t('m5_new')} (${teReja.length})` },
          { value: 'te_miat', label: `${t('m5_mine')} (${teMiat.length})` },
          { value: 'perfunduara', label: t('m5_completed_tab') },
        ]}
      />

      {skeda === 'te_reja' && ekipi.size > 0 ? (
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
              {t('m12_my_patients')} ({teRejaNgaEkipi})
            </Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );

  return (
    <View style={stilet.container}>
      {duke || gabim ? (
        <ScrollView contentContainerStyle={l.bosh}>
          {koka}
          {duke ? <DukeNgarkuar /> : <Gabim mesazhi={gabim ?? ''} onProvo={() => void ngarko()} />}
        </ScrollView>
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(k) => k.id}
          ListHeaderComponent={koka}
          ListHeaderComponentStyle={l.koka}
          contentContainerStyle={l.lista}
          refreshing={false}
          onRefresh={() => void ngarko()}
          ListEmptyComponent={
            <Bosh
              titulli={
                skeda === 'te_reja'
                  ? t('m5_empty_new')
                  : skeda === 'te_miat'
                    ? t('m5_empty_mine')
                    : t('m5_empty_done')
              }
              teksti={t('m5_pull_refresh')}
            />
          }
          renderItem={({ item }) => {
            const p = statusiKerkeses(c)[item.statusi];
            const larte = item.prioriteti === 'larte';
            const urgjent = eshteUrgjenteEHapur(item);
            return (
              <Kartela
                ikona={p.ikona}
                fg={p.fg}
                bg={p.bg}
                titulli={`${t('m5_room_n', { n: item.dhoma })}${item.shtrati ? ` · ${item.shtrati}` : ''}`}
                nentitulli={`${emriIKategorise(item.kategoria)} — ${item.pershkrimi}`}
                koha={kohaMePare(item.krijuar_me)}
                urgjente={larte && item.statusi !== 'COMPLETED'}
                onPress={() => onHap(item.id)}
                etiketat={
                  <>
                    {urgjent ? <Etiketa label={t('m15_urgent_tag')} fg="#FFFFFF" bg={c.danger} /> : null}
                    <Etiketa label={p.label} fg={p.fg} bg={p.bg} />
                    {ngaEkipi(item) ? <Etiketa label={t('m12_my_patient')} fg={c.accent} bg={c.accentSoft} /> : null}
                    <Etiketa
                      label={emriIPrioritetit(item.prioriteti)}
                      fg={larte ? c.danger : c.textMuted}
                      bg={larte ? c.dangerSoft : c.background}
                    />
                  </>
                }
              />
            );
          }}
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
  filter: {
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
