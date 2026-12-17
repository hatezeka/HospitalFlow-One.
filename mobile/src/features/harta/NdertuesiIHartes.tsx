import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useLeximi } from '../admin/perbashket';
import { merrSkemen, type DhomaNeSkeme } from '../dhomat/api';
import { useStiletEKarteles } from '../kartela/stilet';
import { Butoni, Etiketa, KokaEDetajit, njofto, useKonfirmim } from '../kujdesi/ui';
import { merrLokacionet, pasardhesit, type Lokacioni } from '../lokacionet/api';
import {
  celesiIProblemit,
  eshteIHapur,
  fshiLidhjen,
  fshiNyjen,
  gjeneroGrafinDemo,
  krijoDraftin,
  lidhjetENyjes,
  merrSpitalet,
  merrVersionet,
  merrVersionin,
  ndryshoLidhjen,
  ndryshoNyjen,
  publikoVersionin,
  riktheVersionin,
  shtoLidhjen,
  shtoNyjen,
  validoVersionin,
  type HartaEVersionit,
  type Problemi,
  type StatusiIVersionit,
} from './api';
import { KanavacaEHartes, SHENJA } from './KanavacaEHartes';
import { GpsIHyrjes } from './GpsIHyrjes';
import { FormaELidhjes, FormaENyjes, RreshtiILidhjes, emriINyjes } from './PaneliINyjes';

/**
 * M30 (S3): ndertuesi i hartes se spitalit, vetem per administratorin. Harta ndertohet ne
 * draft, kontrollohet ne server dhe publikohet si version; versioni i publikuar nuk ndryshon
 * dhe rikthimi ripublikon nje version te arkivuar. Grafi qe gjenerohet nga skema ka
 * distanca DEMO deri sa administratori t'i mase.
 */
export default function NdertuesiIHartes({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { pyet, dritarja } = useKonfirmim();
  const [rifresko, setRifresko] = useState(0);
  const spitalet = useLeximi(merrSpitalet, `spitalet-${rifresko}`);
  const [spitaliZgjedhur, setSpitali] = useState<string | null>(null);
  const spitali = spitaliZgjedhur ?? spitalet.data?.[0]?.id ?? null;
  const lexoVersionet = useCallback(() => (spitali ? merrVersionet(spitali) : Promise.resolve([])), [spitali]);
  const versionet = useLeximi(lexoVersionet, `versionet-${spitali}-${rifresko}`);
  const [versioniZgjedhur, setVersioni] = useState<string | null>(null);
  const versioni =
    versioniZgjedhur && versionet.data?.some((v) => v.id === versioniZgjedhur)
      ? versioniZgjedhur
      : (versionet.data?.find((v) => eshteIHapur(v.statusi)) ?? versionet.data?.find((v) => v.statusi === 'PUBLIKUAR'))?.id ??
        null;

  const [harta, setHarta] = useState<HartaEVersionit | null>(null);
  const [lokacionet, setLokacionet] = useState<Lokacioni[]>([]);
  const [katiZgjedhur, setKati] = useState<string | null>(null);
  const [skema, setSkema] = useState<DhomaNeSkeme[]>([]);
  const [zgjedhur, setZgjedhur] = useState<string | null>(null);
  const [shto, setShto] = useState(false);
  const [burimi, setBurimi] = useState<string | null>(null);
  const [cifti, setCifti] = useState<string | null>(null);
  const [duke, setDuke] = useState<string | null>(null);

  useEffect(() => {
    merrLokacionet()
      .then(setLokacionet)
      .catch(() => setLokacionet([]));
  }, []);

  const ngarkoHarten = useCallback(async () => {
    if (!versioni) {
      setHarta(null);
      return;
    }
    try {
      setHarta(await merrVersionin(versioni));
    } catch (e) {
      njofto(t('m5_load_failed'), e instanceof Error ? e.message : '');
    }
  }, [versioni, t]);

  useEffect(() => {
    void ngarkoHarten();
  }, [ngarkoHarten]);

  const katet = useMemo(() => {
    if (!spitali) return [];
    const nenSpitalin = pasardhesit(lokacionet, spitali);
    const ndertesat = nenSpitalin.filter((l) => l.lloji === 'NDERTESA');
    return nenSpitalin
      .filter((l) => l.lloji === 'KATI')
      .map((k) => ({
        id: k.id,
        emri: ndertesat.length > 1 ? `${ndertesat.find((n) => n.id === k.prind_id)?.emri ?? ''} · ${k.emri}` : k.emri,
      }));
  }, [lokacionet, spitali]);
  const kati = katiZgjedhur && katet.some((k) => k.id === katiZgjedhur) ? katiZgjedhur : (katet[0]?.id ?? null);

  useEffect(() => {
    if (!kati) return;
    let aktiv = true;
    merrSkemen(kati)
      .then((d) => aktiv && setSkema(d))
      .catch(() => aktiv && setSkema([]));
    return () => {
      aktiv = false;
    };
  }, [kati]);

  const iHapur = harta ? eshteIHapur(harta.versioni.statusi) : false;
  const nyjetEKatit = useMemo(() => (harta && kati ? harta.nyjet.filter((n) => n.kati_id === kati) : []), [harta, kati]);
  const katiINyjes = useMemo(() => new Map((harta?.nyjet ?? []).map((n) => [n.id, n.kati_id])), [harta]);
  const lidhjetEKatit = useMemo(
    () => (harta ? harta.lidhjet.filter((l) => katiINyjes.get(l.nga_id) === kati && katiINyjes.get(l.deri_id) === kati) : []),
    [harta, kati, katiINyjes]
  );
  const meNderkate = useMemo(
    () =>
      new Set(
        (harta?.lidhjet ?? [])
          .filter((l) => katiINyjes.get(l.nga_id) !== katiINyjes.get(l.deri_id))
          .flatMap((l) => [l.nga_id, l.deri_id])
      ),
    [harta, katiINyjes]
  );
  const dhomatELira = useMemo(() => {
    if (!kati || !harta) return [];
    const meNyje = new Set(harta.nyjet.map((n) => n.lokacioni_id));
    return pasardhesit(lokacionet, kati).filter((l) => l.lloji === 'DHOMA' && !meNyje.has(l.id));
  }, [lokacionet, kati, harta]);
  const nyjaZgjedhur = harta?.nyjet.find((n) => n.id === zgjedhur) ?? null;

  // Cdo veprim shkrimi: njoftim i qarte kur deshton, rilexim kur kalon. Asnje sukses i supozuar.
  const veprim = async (emri: string, fn: () => Promise<unknown>, mesazhi?: string) => {
    setDuke(emri);
    try {
      await fn();
      if (mesazhi) njofto(mesazhi);
      await ngarkoHarten();
      return true;
    } catch (e) {
      njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
      return false;
    } finally {
      setDuke(null);
    }
  };

  const prekNyjen = (id: string) => {
    setShto(false);
    if (burimi && burimi !== id) {
      setCifti(id);
      return;
    }
    setZgjedhur(id === zgjedhur ? null : id);
  };

  const zgjidhProblemin = (p: Problemi) => {
    if (!p.nyja_id) return;
    const k = katiINyjes.get(p.nyja_id);
    if (k) setKati(k);
    setZgjedhur(p.nyja_id);
  };

  const ETIKETA: Record<StatusiIVersionit, [string, string]> = {
    DRAFT: [c.info, c.infoSoft],
    VALIDIMI_DESHTOI: [c.danger, c.dangerSoft],
    E_VALIDUAR: [c.success, c.successSoft],
    PUBLIKUAR: [c.accent, c.accentSoft],
    ARKIVUAR: [c.textMuted, c.surfaceAlt],
  };
  const etiketa = (st: StatusiIVersionit) => <Etiketa label={t(`m30_st_${st}`)} fg={ETIKETA[st][0]} bg={ETIKETA[st][1]} />;
  const kaDraft = versionet.data?.some((v) => eshteIHapur(v.statusi)) ?? false;

  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t('m30_builder')} onKthehu={onKthehu} />
      <ScrollView
        contentContainerStyle={[s.content, { gap: 10 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => setRifresko((n) => n + 1)} />}
      >
        <Text style={s.faint}>{t('m30_builder_hint')}</Text>
        {spitalet.gabim ? <Text style={s.danger}>{spitalet.gabim}</Text> : null}
        {spitalet.dukeNgarkuar ? <Text style={s.muted}>{t('loading')}</Text> : null}
        {(spitalet.data?.length ?? 0) > 1 ? (
          <View style={s.wrap}>
            {spitalet.data!.map((h) => (
              <Pressable
                key={h.id}
                onPress={() => {
                  setSpitali(h.id);
                  setVersioni(null);
                  setZgjedhur(null);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: h.id === spitali }}
                style={[s.chip, h.id === spitali && s.chipOn]}
              >
                <Text style={[s.chipText, h.id === spitali && s.chipTextOn]}>{h.emri}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Versionet */}
        {spitali ? (
          <View style={[s.card, { gap: 8 }]}>
            <Text style={s.title}>{t('m30_versions')}</Text>
            {versionet.gabim ? <Text style={s.danger}>{versionet.gabim}</Text> : null}
            {versionet.data?.length === 0 ? <Text style={s.muted}>{t('m30_no_versions')}</Text> : null}
            {versionet.data?.map((v) => (
              <Pressable
                key={v.id}
                onPress={() => {
                  setVersioni(v.id);
                  setZgjedhur(null);
                  setBurimi(null);
                  setCifti(null);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: v.id === versioni }}
                style={[s.row, { gap: 8, flexWrap: 'wrap', padding: 8, borderRadius: 10 }, v.id === versioni && { backgroundColor: c.accentSoft }]}
              >
                <Text style={[s.body, { fontWeight: '700' }]}>v{v.numri}</Text>
                {etiketa(v.statusi)}
                <Text style={[s.faint, s.flex]}>
                  {t('m30_counts', { nyjet: v.nyjet, lidhjet: v.lidhjet })}
                  {v.demo > 0 ? ` · ${t('m30_demo_edges', { n: v.demo })}` : ''}
                </Text>
                {v.statusi === 'ARKIVUAR' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={async () => {
                      const po = await pyet({
                        titulli: t('m30_rollback'),
                        teksti: t('m30_rollback_body', { numri: v.numri }),
                        po: t('m30_rollback'),
                        jo: t('m5_cancel'),
                      });
                      if (po && (await veprim('rikthe', () => riktheVersionin(v.id), t('m30_rolled_back')))) setRifresko((n) => n + 1);
                    }}
                  >
                    <Text style={s.link}>{t('m30_rollback')}</Text>
                  </Pressable>
                ) : null}
              </Pressable>
            ))}
            {!kaDraft && versionet.data ? (
              <Butoni
                titulli={t('m30_new_draft')}
                duke={duke === 'draft'}
                onPress={async () => {
                  setDuke('draft');
                  try {
                    const id = await krijoDraftin(spitali);
                    setVersioni(id);
                    setRifresko((n) => n + 1);
                  } catch (e) {
                    njofto(t('m5_action_failed'), e instanceof Error ? e.message : '');
                  } finally {
                    setDuke(null);
                  }
                }}
              />
            ) : null}
          </View>
        ) : null}

        {/* Versioni i hapur: gjenerimi, kontrolli dhe publikimi */}
        {harta ? (
          <View style={[s.card, { gap: 8 }]}>
            <View style={[s.row, { gap: 8 }]}>
              <Text style={[s.title, s.flex]}>{t('m30_version_n', { numri: harta.versioni.numri })}</Text>
              {etiketa(harta.versioni.statusi)}
            </View>
            {iHapur ? (
              <>
                <Text style={s.faint}>{t('m30_draft_hint')}</Text>
                <View style={s.actions}>
                  <View style={s.flex}>
                    <Butoni
                      titulli={t('m30_generate')}
                      lloji="dytesor"
                      kerkonLidhje
                      duke={duke === 'gjenero'}
                      onPress={async () => {
                        const po = await pyet({
                          titulli: t('m30_generate'),
                          teksti: t('m30_generate_body'),
                          po: t('m30_generate'),
                          jo: t('m5_cancel'),
                        });
                        if (po) await veprim('gjenero', () => gjeneroGrafinDemo(harta.versioni.id), t('m30_generated'));
                      }}
                    />
                  </View>
                  <View style={s.flex}>
                    <Butoni
                      titulli={t('m30_validate')}
                      duke={duke === 'valido'}
                      onPress={() => void veprim('valido', () => validoVersionin(harta.versioni.id))}
                    />
                  </View>
                </View>
                {harta.versioni.statusi === 'E_VALIDUAR' ? (
                  <Butoni
                    titulli={t('m30_publish')}
                    duke={duke === 'publiko'}
                    onPress={async () => {
                      const po = await pyet({
                        titulli: t('m30_publish'),
                        teksti: t('m30_publish_body'),
                        po: t('m30_publish'),
                        jo: t('m5_cancel'),
                      });
                      if (po && (await veprim('publiko', () => publikoVersionin(harta.versioni.id), t('m30_published')))) {
                        setRifresko((n) => n + 1);
                      }
                    }}
                  />
                ) : null}
              </>
            ) : (
              <Text style={s.faint}>{t('m30_read_only')}</Text>
            )}
            {harta.versioni.gabimet.length > 0 ? <Text style={s.danger}>{t('m30_errors')}</Text> : null}
            {harta.versioni.gabimet.map((p, i) => (
              <RreshtiIProblemit key={`g${i}`} p={p} gabim onPress={() => zgjidhProblemin(p)} />
            ))}
            {harta.versioni.paralajmerimet.length > 0 ? <Text style={[s.title, { color: c.warning }]}>{t('m30_warnings')}</Text> : null}
            {harta.versioni.paralajmerimet.map((p, i) => (
              <RreshtiIProblemit key={`p${i}`} p={p} onPress={() => zgjidhProblemin(p)} />
            ))}
          </View>
        ) : null}

        {/* Katet dhe kanavaca */}
        {harta && katet.length > 0 ? (
          <>
            <View style={s.wrap}>
              {katet.map((k) => (
                <Pressable
                  key={k.id}
                  onPress={() => {
                    setKati(k.id);
                    if (!burimi) setZgjedhur(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: k.id === kati }}
                  style={[s.chip, k.id === kati && s.chipOn]}
                >
                  <Text style={[s.chipText, k.id === kati && s.chipTextOn]}>{k.emri}</Text>
                </Pressable>
              ))}
            </View>
            <KanavacaEHartes
              dhomat={skema}
              nyjet={nyjetEKatit}
              lidhjet={lidhjetEKatit}
              zgjedhur={zgjedhur}
              burimi={burimi}
              onNyje={prekNyjen}
              meNderkate={meNderkate}
            />
            <Legjenda />
            {iHapur && !shto && !burimi ? (
              <Butoni
                titulli={t('m30_add_node')}
                lloji="dytesor"
                kerkonLidhje
                onPress={() => {
                  setShto(true);
                  setZgjedhur(null);
                }}
              />
            ) : null}
          </>
        ) : null}

        {shto && harta && kati ? (
          <FormaENyjes
            nyja={null}
            dhomatELira={dhomatELira}
            iHapur
            onAnulo={() => setShto(false)}
            onRuaj={async (d) => {
              let id: string | null = null;
              const ok = await veprim('shto', async () => {
                id = await shtoNyjen(harta.versioni.id, kati, d.lloji, d);
              });
              if (ok) {
                setShto(false);
                setZgjedhur(id);
              }
            }}
          />
        ) : null}

        {/* Lidhja e re: burimi u zgjodh, pritet nyja tjeter (edhe ne kat tjeter) */}
        {burimi && !cifti ? (
          <View style={[s.card, { gap: 6, borderColor: c.accent }]}>
            <Text style={s.body}>{t('m30_connect_hint', { emri: emriINyjes(harta!.nyjet.find((n) => n.id === burimi)!, t) })}</Text>
            <Pressable onPress={() => setBurimi(null)} accessibilityRole="button">
              <Text style={s.link}>{t('m5_cancel')}</Text>
            </Pressable>
          </View>
        ) : null}
        {burimi && cifti && harta ? (
          <FormaELidhjes
            key={`${burimi}-${cifti}`}
            nga={harta.nyjet.find((n) => n.id === burimi)!}
            deri={harta.nyjet.find((n) => n.id === cifti)!}
            onAnulo={() => {
              setBurimi(null);
              setCifti(null);
            }}
            onRuaj={async (lloji, distanca, aksesueshme) => {
              if (await veprim('lidh', () => shtoLidhjen(burimi, cifti, lloji, distanca, aksesueshme))) {
                setZgjedhur(cifti);
                setBurimi(null);
                setCifti(null);
              }
            }}
          />
        ) : null}

        {/* Nyja e zgjedhur dhe lidhjet e saj */}
        {nyjaZgjedhur && harta && !burimi ? (
          <>
            <FormaENyjes
              key={nyjaZgjedhur.id + harta.versioni.statusi}
              nyja={nyjaZgjedhur}
              dhomatELira={[]}
              iHapur={iHapur}
              onAnulo={() => setZgjedhur(null)}
              onRuaj={async (d) => {
                await veprim('ndrysho', () => ndryshoNyjen(nyjaZgjedhur.id, d), t('m30_saved'));
              }}
              onFshi={
                iHapur
                  ? async () => {
                      const po = await pyet({
                        titulli: t('m30_delete_node'),
                        teksti: t('m30_delete_node_body', { emri: emriINyjes(nyjaZgjedhur, t) }),
                        po: t('m30_delete_node'),
                        jo: t('m5_cancel'),
                      });
                      if (po && (await veprim('fshi', () => fshiNyjen(nyjaZgjedhur.id)))) setZgjedhur(null);
                    }
                  : undefined
              }
            />
            {nyjaZgjedhur.lloji === 'HYRJE' ? (
              <GpsIHyrjes key={nyjaZgjedhur.id + harta.versioni.statusi} versioni={harta.versioni.id} nyja={nyjaZgjedhur.id} iHapur={iHapur} />
            ) : null}
            <View style={[s.card, { gap: 4 }]}>
              <Text style={s.title}>{t('m30_edges')}</Text>
              {lidhjetENyjes(harta.lidhjet, nyjaZgjedhur.id).length === 0 ? <Text style={s.muted}>{t('m30_no_edges')}</Text> : null}
              {lidhjetENyjes(harta.lidhjet, nyjaZgjedhur.id).map((l) => (
                <RreshtiILidhjes
                  key={l.id + String(l.distanca_m)}
                  lidhja={l}
                  tjetra={harta.nyjet.find((n) => n.id === (l.nga_id === nyjaZgjedhur.id ? l.deri_id : l.nga_id))}
                  iHapur={iHapur}
                  onNdrysho={async (d, a) => {
                    await veprim('matje', () => ndryshoLidhjen(l.id, d, a), t('m30_saved'));
                  }}
                  onFshi={() => void veprim('fshiL', () => fshiLidhjen(l.id))}
                />
              ))}
              {iHapur ? (
                <Butoni titulli={t('m30_connect')} lloji="dytesor" kerkonLidhje onPress={() => setBurimi(nyjaZgjedhur.id)} />
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>
      {dritarja}
    </View>
  );
}

function RreshtiIProblemit({ p, gabim = false, onPress }: { p: Problemi; gabim?: boolean; onPress: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const celesi = celesiIProblemit(p.kodi);
  const teksti = celesi ? t(celesi, { emri: p.emri ?? '', n: p.numri ?? 0, lloji: p.lloji ?? '' }) : p.kodi;
  return (
    <Pressable onPress={onPress} disabled={!p.nyja_id} accessibilityRole={p.nyja_id ? 'button' : undefined} style={[s.row, { gap: 6 }]}>
      <Text style={{ color: gabim ? c.danger : c.warning, fontWeight: '700' }}>{gabim ? '✕' : '!'}</Text>
      <Text style={[s.body, s.flex]}>{teksti}</Text>
      {p.nyja_id ? <Text style={s.link}>›</Text> : null}
    </Pressable>
  );
}

function Legjenda() {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <View style={[s.wrap, { gap: 10 }]}>
      {(Object.keys(SHENJA) as (keyof typeof SHENJA)[])
        .filter((k) => SHENJA[k])
        .map((k) => (
          <Text key={k} style={s.faint}>
            <Text style={{ fontWeight: '700' }}>{SHENJA[k]}</Text> {t(`m30_n_${k}`)}
          </Text>
        ))}
      <Text style={s.faint}>– – {t('m30_legend_demo')}</Text>
      <Text style={s.faint}>◎ {t('m30_legend_other_floor')}</Text>
    </View>
  );
}
