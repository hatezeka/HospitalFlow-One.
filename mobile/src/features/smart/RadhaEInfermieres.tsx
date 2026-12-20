import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';
import { useTema } from '@/tema/tema';

import { useStiletEKarteles } from '../kartela/stilet';
import { oraEData, useEtiketat } from '../kujdesi/etiketat';
import { Bosh, DukeNgarkuar, Etiketa, Gabim, Kartela, KokaEDetajit, useStilet, GabimIKartes } from '../kujdesi/ui';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import {
  KATEGORITE,
  eshteAktive,
  eshteUrgjent,
  filtroRadhen,
  merrRadhenTime,
  numeroKategorite,
  type ElementIRadhes,
  type FiltriIRadhes,
} from './api';
import { pamjaEKategorise } from './perbashket';

const BURIMET = [{ tabela: 'service_requests' }, { tabela: 'detyrat_e_kujdesit' }] as const;

export function useRadha() {
  const [radha, setRadha] = useState<ElementIRadhes[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [duke, setDuke] = useState(true);

  const ngarko = useCallback(async (heshtur = false) => {
    if (!heshtur) setDuke(true);
    try {
      setRadha(await merrRadhenTime());
      setGabim(null);
    } catch (e) {
      // Rifreskimi live nuk e zevendeson listen ekzistuese me gabim.
      if (!heshtur) setGabim(e instanceof Error ? e.message : '');
    } finally {
      setDuke(false);
    }
  }, []);

  useEffect(() => {
    void ngarko();
  }, [ngarko]);
  useNdryshimeLive(BURIMET, () => void ngarko(true));

  // M34: kerkesa e nje kolegu del ne radhen time pas 15 minutash pa asnje ndryshim ne databaze,
  // prandaj sa kohe ka te tilla, radha rilexohet cdo minute.
  const kaPerKoleget = !!radha?.some((e) => e.per_kolege);
  useEffect(() => {
    if (!kaPerKoleget) return;
    const id = setInterval(() => void ngarko(true), 60_000);
    return () => clearInterval(id);
  }, [kaPerKoleget, ngarko]);

  return { radha, gabim, duke, ngarko };
}

/** Karta e kreut te infermieres: numrat sipas kategorise; prekja hap radhen e filtruar. */
export function KartaERadhes({ onHap }: { onHap: (f: FiltriIRadhes) => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { radha, gabim, ngarko } = useRadha();

  // UX-S0 (R-01): radha nuk zhduket kur leximi deshton.
  if (gabim && !radha) {
    return (
      <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
        <Text style={s.title}>{t("m24_queue_title")}</Text>
        <GabimIKartes mesazhi={gabim} onProvo={() => void ngarko()} />
      </View>
    );
  }
  if (!radha) return null;
  const numrat = numeroKategorite(radha);
  const aktive = filtroRadhen(radha, 'AKTIVE').length;

  return (
    <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
      <Pressable onPress={() => onHap('AKTIVE')} accessibilityRole="button" style={s.row}>
        <Ikona emri="kryer" ngjyra={c.accent} madhesia={18} />
        <View style={s.flex}>
          <Text style={s.title}>{t('m24_queue_title')}</Text>
          <Text style={s.faint}>{t('m24_queue_sub')}</Text>
        </View>
        <Etiketa label={String(aktive)} fg={c.accent} bg={c.accentSoft} />
        <Ikona emri="perpara" ngjyra={c.accent} madhesia={18} />
      </Pressable>
      {aktive === 0 ? <Text style={s.faint}>{t('m24_queue_empty')}</Text> : null}
      <View style={s.wrap}>
        {KATEGORITE.filter((k) => eshteAktive(k) && numrat[k] > 0).map((k) => {
          const p = pamjaEKategorise(k, c);
          return (
            <Pressable
              key={k}
              onPress={() => onHap(k)}
              accessibilityRole="button"
              accessibilityLabel={`${t(`m24_cat_${k}` as CelesiM5)}: ${numrat[k]}`}
              style={[s.chip, s.row, { gap: 6, borderColor: p.fg, backgroundColor: p.bg }]}
            >
              <Ikona emri={p.ikona} ngjyra={p.fg} madhesia={13} />
              <Text style={{ color: p.fg, fontWeight: '700', fontSize: 13 }}>
                {t(`m24_cat_${k}` as CelesiM5)} · {numrat[k]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Nje element i radhes (kerkese ose detyre); i perbashket per Kreun dhe ekranin e radhes. */
export function RreshtiIRadhes({
  item,
  onPress,
  ngaEkipi = false,
}: {
  item: ElementIRadhes;
  onPress: () => void;
  ngaEkipi?: boolean;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const { emriIKategorise, kohaMePare } = useEtiketat();
  const p = pamjaEKategorise(item.kategoria, c);
  // M25: kur etiketa kryesore eshte urgjenca, gjendja e rrjedhes shfaqet me vete (p.sh. "Pret konfirmimin tend").
  const gjendja =
    item.gjendja && item.gjendja !== 'NE_PRITJE' && item.gjendja !== item.kategoria ? item.gjendja : null;
  const pg = gjendja ? pamjaEKategorise(gjendja, c) : null;
  // M34: kujt i drejtohet kerkesa, derisa te merret.
  const drejtimi =
    item.gjendja !== 'NE_PRITJE' || !item.drejtuar_per || item.drejtuar_per === 'TE_GJITHE'
      ? null
      : item.per_mua
        ? t(item.drejtuar_per === 'PERSONI' ? 'm34_for_you' : 'm34_for_field')
        : item.drejtuar_per === 'PERSONI'
          ? t('m34_for_person', { emri: item.drejtuar_emri ?? '' })
          : t('m34_for_field_n', { fusha: t(`m6_sp_${item.drejtuar_fusha}` as CelesiM5) });
  const vendi = [t('m5_room_n', { n: item.dhoma }), item.shtrati, item.etiketa].filter(Boolean).join(' · ');
  const pershkrimi =
    item.lloji === 'KERKESE' ? `${emriIKategorise(item.tipi)} — ${item.pershkrimi}` : item.pershkrimi;
  return (
    <Kartela
      ikona={p.ikona}
      fg={p.fg}
      bg={p.bg}
      titulli={vendi}
      nentitulli={pershkrimi}
      koha={kohaMePare(item.krijuar_me)}
      urgjente={eshteUrgjent(item)}
      onPress={onPress}
      etiketat={
        <>
          <Etiketa label={t(`m24_cat_${item.kategoria}` as CelesiM5)} fg={p.fg} bg={p.bg} />
          {gjendja && pg ? <Etiketa label={t(`m24_cat_${gjendja}` as CelesiM5)} fg={pg.fg} bg={pg.bg} /> : null}
          <Etiketa
            label={item.lloji === 'KERKESE' ? t('m24_kind_KERKESE') : t(`m11_kind_${item.tipi}` as CelesiM5)}
            fg={c.textMuted}
            bg={c.background}
          />
          {drejtimi ? (
            <Etiketa label={drejtimi} fg={item.per_mua ? c.accent : c.textMuted} bg={item.per_mua ? c.accentSoft : c.background} />
          ) : null}
          {item.me_vonese ? <Etiketa label={t('m11_overdue')} fg={c.danger} bg={c.dangerSoft} /> : null}
          {item.nga_mjeku ? <Etiketa label={t('m24_from_doctor')} fg={c.accent} bg={c.accentSoft} /> : null}
          {ngaEkipi ? <Etiketa label={t('m12_my_patient')} fg={c.accent} bg={c.accentSoft} /> : null}
          {item.afati && item.kategoria !== 'PERFUNDUAR' ? (
            <Etiketa label={t('m11_due_at', { ora: oraEData(item.afati) })} fg={c.textMuted} bg={c.background} />
          ) : null}
        </>
      }
    />
  );
}

/** Ekrani i plote i radhes se unifikuar (kerkesat + detyrat), me filtra sipas kategorise. */
export function RadhaEInfermieres({
  filtriFillestar = 'AKTIVE',
  onHapKerkesen,
  onHapKartelen,
  onKthehu,
}: {
  filtriFillestar?: FiltriIRadhes;
  onHapKerkesen: (id: string) => void;
  /** UX04: detyra hap kartelen te vete detyra. */
  onHapKartelen: (hospitalizimiId: string, detyraId?: string) => void;
  onKthehu: () => void;
}) {
  const { s } = useStiletEKarteles();
  const stilet = useStilet();
  const { t } = useGjuha();
  const { radha, gabim, duke, ngarko } = useRadha();
  const [filtri, setFiltri] = useState<FiltriIRadhes>(filtriFillestar);

  const numrat = useMemo(() => numeroKategorite(radha ?? []), [radha]);
  const lista = useMemo(() => filtroRadhen(radha ?? [], filtri), [radha, filtri]);
  const aktive = filtroRadhen(radha ?? [], 'AKTIVE').length;
  const koleget = filtroRadhen(radha ?? [], 'KOLEGET').length;
  const filtrat: { v: FiltriIRadhes; label: string }[] = [
    { v: 'AKTIVE', label: `${t('m24_filter_active')} (${aktive})` },
    ...KATEGORITE.map((k) => ({ v: k as FiltriIRadhes, label: `${t(`m24_cat_${k}` as CelesiM5)} (${numrat[k]})` })),
    ...(koleget > 0 || filtri === 'KOLEGET' ? [{ v: 'KOLEGET' as const, label: `${t('m34_colleagues')} (${koleget})` }] : []),
  ];

  const hap = (e: ElementIRadhes) => {
    if (e.lloji === 'KERKESE') onHapKerkesen(e.id);
    else if (e.hospitalizimi_id) onHapKartelen(e.hospitalizimi_id, e.id);
  };

  return (
    <View style={stilet.container}>
      <KokaEDetajit titulli={t('m24_queue_title')} onKthehu={onKthehu} />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, padding: 12 }}>
          {filtrat.map((f) => {
            const aktiv = f.v === filtri;
            return (
              <Pressable
                key={f.v}
                onPress={() => setFiltri(f.v)}
                accessibilityRole="button"
                accessibilityState={{ selected: aktiv }}
                style={[s.chip, aktiv && s.chipOn]}
              >
                <Text style={[s.chipText, aktiv && s.chipTextOn]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {duke && !radha ? (
        <DukeNgarkuar />
      ) : gabim && !radha ? (
        <Gabim mesazhi={gabim || t('m5_load_failed')} onProvo={() => void ngarko()} />
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(e) => `${e.lloji}-${e.id}`}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          refreshing={false}
          onRefresh={() => void ngarko()}
          ListEmptyComponent={<Bosh titulli={t('m24_queue_empty')} teksti={t('m24_queue_empty_hint')} />}
          renderItem={({ item }) => <RreshtiIRadhes item={item} onPress={() => hap(item)} />}
        />
      )}
    </View>
  );
}
