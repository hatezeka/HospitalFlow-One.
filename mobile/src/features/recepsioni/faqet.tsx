import { useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { Ikona, type EmriIkones } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';
import type { CelesiM5 } from '@/i18n/tekstiM5';

import { useLeximi } from '../admin/perbashket';
import {
  anuloPagesen,
  dataLokale,
  euro,
  kerkoKliente,
  mbetja,
  MENYRAT_E_PAGESES,
  merrArken,
  merrDiten,
  merrOret,
  ndajSipasKolonave,
  oraLokale,
  shfaqDaten,
  shtoDite,
  type DitaERecepsionit,
  type Klienti,
  type Kolona,
  type Pagesa,
  type VeprimiIVizites,
  type Vizita,
} from './api';
import {
  FormulariIPacientit,
  GabimiNeDritare,
  RreshtiIPacientit,
  usePrintoVertetimin,
  useVonese,
  ZgjedhjaEArsyes,
  type FillimiICaktimit,
} from './dritaret';
import {
  ButoniMeIkone,
  Cipi,
  Dritarja,
  KartaEVizites,
  ShiritiIDiteve,
  StatusiIVizitesEtiketa,
  useEmriIDites,
  useStiletERecepsionit,
  useTani,
} from './pjeset';

/** Gjeresia nga ku recepsioni punon si ekran kompjuteri (kolona dhe menu anash). */
export const GJERE = 1000;

export function KokaEFaqes({ titulli, nentitulli, children }: { titulli: string; nentitulli?: string; children?: ReactNode }) {
  const { s, c } = useStiletERecepsionit();
  return (
    <View style={[s.mbeshtjell, { justifyContent: 'space-between', gap: 12 }]}>
      <View>
        <Text style={{ color: c.text, fontSize: 24, fontWeight: '800' }} accessibilityRole="header">
          {titulli}
        </Text>
        {nentitulli ? <Text style={s.muted}>{nentitulli}</Text> : null}
      </View>
      {children ? <View style={{ flexDirection: 'row', gap: 8, maxWidth: '100%' }}>{children}</View> : null}
    </View>
  );
}

function Zbrazet({ ikona, teksti, children }: { ikona: EmriIkones; teksti: string; children?: ReactNode }) {
  const { s, c } = useStiletERecepsionit();
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
      <Ikona emri={ikona} ngjyra={c.textFaint} madhesia={30} />
      <Text style={[s.muted, { textAlign: 'center' }]}>{teksti}</Text>
      {children}
    </View>
  );
}

export function DukeLexuar({ gabim, onProvo }: { gabim: string | null; onProvo: () => void }) {
  const { c } = useStiletERecepsionit();
  const { t } = useGjuha();
  if (!gabim) return <ActivityIndicator style={{ marginTop: 40 }} size="large" color={c.accent} />;
  return (
    <View style={{ gap: 10 }}>
      <GabimiNeDritare teksti={gabim} />
      <ButoniMeIkone titulli={t('m5_retry_btn')} ikona="proces" onPress={onProvo} />
    </View>
  );
}

// ---------------------------------------------------------------
// Sot: pritorja
// ---------------------------------------------------------------

const KOLONAT: { celesi: Kolona; titulli: CelesiM5; bosh: CelesiM5; ikona: EmriIkones }[] = [
  { celesi: 'pritet', titulli: 'm33_col_expected', bosh: 'm33_empty_expected', ikona: 'kalendar' },
  { celesi: 'pritore', titulli: 'm33_col_waiting', bosh: 'm33_empty_waiting', ikona: 'pritje' },
  { celesi: 'te_mjeku', titulli: 'm33_col_doctor', bosh: 'm33_empty_doctor', ikona: 'mjeku' },
  { celesi: 'pagesa', titulli: 'm33_col_payment', bosh: 'm33_empty_payment', ikona: 'arka' },
  { celesi: 'mbyllur', titulli: 'm33_col_closed', bosh: 'm33_empty_closed', ikona: 'kryer' },
];

export function FaqjaSot({
  dita,
  gabim,
  dukeRifreskuar,
  rifresko,
  dukeId,
  onCakto,
  onHap,
  onVeprim,
}: {
  dita: DitaERecepsionit | null;
  gabim: string | null;
  dukeRifreskuar: boolean;
  rifresko: () => void;
  dukeId: string | null;
  onCakto: (f: FillimiICaktimit) => void;
  onHap: (v: Vizita) => void;
  onVeprim: (v: Vizita, veprimi: VeprimiIVizites | 'PAGUAJ') => void | Promise<unknown>;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const tani = useTani();
  const gjere = useWindowDimensions().width >= GJERE;
  const [mjeku, setMjeku] = useState<string | null>(null);
  const [zgjedhur, setZgjedhur] = useState<Kolona | null>(null);
  const kolonat = useMemo(
    () => ndajSipasKolonave((dita?.vizitat ?? []).filter((v) => !mjeku || v.mjeku_id === mjeku)),
    [dita, mjeku]
  );
  const teDukshmet = KOLONAT.filter((k) => !(k.celesi === 'pagesa' && dita?.publik));
  // Ne telefon hapet kolona e pare qe ka pune.
  const aktive = zgjedhur ?? (['pritore', 'te_mjeku', 'pagesa', 'pritet'] as const).find((k) => kolonat[k].length > 0) ?? 'pritet';

  const lista = (k: (typeof KOLONAT)[number]) =>
    kolonat[k.celesi].length === 0 ? (
      <Zbrazet ikona={k.ikona} teksti={t(k.bosh)} />
    ) : (
      kolonat[k.celesi].map((v) => (
        <KartaEVizites key={v.id} v={v} sot={dita?.sot ?? ''} tani={tani} dukeId={dukeId} onHap={() => onHap(v)} onVeprim={(x) => onVeprim(v, x)} />
      ))
    );

  return (
    <ScrollView
      contentContainerStyle={s.permbajtja}
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
    >
      <KokaEFaqes titulli={t('m33_tab_today')} nentitulli={dita ? shfaqDaten(dita.sot) : undefined}>
        <ButoniMeIkone ikona="pacientIRi" titulli={t('m33_walk_in_add')} joaktiv={!dita} onPress={() => onCakto({})} />
        <ButoniMeIkone lloji="kryesor" ikona="kalendar" titulli={t('m33_book')} joaktiv={!dita} onPress={() => onCakto({ meTermin: true })} />
      </KokaEFaqes>
      {!dita ? (
        <DukeLexuar gabim={gabim} onProvo={rifresko} />
      ) : (
        <>
          <GabimiNeDritare teksti={gabim} />
          {/* Mjeket: kush eshte i zene tani dhe sa presin; prekja filtron panelin. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {dita.mjeket.map((m) => {
              const v = dita.vizitat.filter((x) => x.mjeku_id === m.id);
              const brenda = v.find((x) => x.statusi === 'NE_VIZITE');
              const presin = v.filter((x) => x.statusi === 'NE_PRITJE').length;
              const aktiv = mjeku === m.id;
              return (
                <Pressable
                  key={m.id}
                  onPress={() => setMjeku(aktiv ? null : m.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: aktiv }}
                  style={[s.blloku, { padding: 12, gap: 4, minWidth: 190 }, aktiv && { borderColor: c.accent, borderWidth: 2 }]}
                >
                  <View style={[s.rreshti, { gap: 8 }]}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: brenda ? c.info : c.success }} />
                    <Text style={s.emri}>{m.emri}</Text>
                  </View>
                  <Text style={s.metrika}>
                    {t(brenda ? 'm33_doc_busy' : 'm33_doc_free')} · {t('m33_n_waiting', { n: presin })}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {gjere ? (
            <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
              {teDukshmet
                .filter((k) => k.celesi !== 'mbyllur')
                .map((k) => (
                  <View key={k.celesi} style={{ flex: 1, gap: 10, backgroundColor: c.surfaceAlt, borderRadius: 16, borderWidth: 1, borderColor: c.borderSoft, padding: 10, minHeight: 320 }}>
                    <View style={[s.rreshti, { justifyContent: 'space-between', paddingHorizontal: 4 }]}>
                      <Text style={s.titull}>{t(k.titulli)}</Text>
                      <Text style={[s.titull, { color: c.accent }]}>{kolonat[k.celesi].length}</Text>
                    </View>
                    {lista(k)}
                  </View>
                ))}
            </View>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {teDukshmet.map((k) => (
                  <Cipi
                    key={k.celesi}
                    label={`${t(k.titulli)} ${kolonat[k.celesi].length}`}
                    aktiv={aktive === k.celesi}
                    onPress={() => setZgjedhur(k.celesi)}
                  />
                ))}
              </ScrollView>
              <View style={{ gap: 10 }}>{lista(teDukshmet.find((k) => k.celesi === aktive) ?? teDukshmet[0])}</View>
            </>
          )}
          {gjere && kolonat.mbyllur.length > 0 ? (
            <View style={{ gap: 10 }}>
              <Text style={s.titull}>{`${t('m33_col_closed')} ${kolonat.mbyllur.length}`}</Text>
              <View style={[s.mbeshtjell, { alignItems: 'stretch' }]}>
                {kolonat.mbyllur.map((v) => (
                  <Cipi key={v.id} label={v.klienti} nen={t(`m33_st_${v.statusi}` as CelesiM5)} aktiv={false} onPress={() => onHap(v)} />
                ))}
              </View>
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------
// Terminet: agjenda e nje mjeku per nje dite
// ---------------------------------------------------------------

export function FaqjaETermineve({
  dita,
  versioni,
  onCakto,
  onHap,
}: {
  dita: DitaERecepsionit | null;
  /** Rritet pas cdo ndryshimi, qe agjenda te lexohet perseri. */
  versioni: number;
  onCakto: (f: FillimiICaktimit) => void;
  onHap: (v: Vizita) => void;
}) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const emriIDites = useEmriIDites();
  const [data, setData] = useState<string | null>(null);
  const [mjeku, setMjeku] = useState<string | null>(null);
  if (!dita) return <DukeLexuar gabim={null} onProvo={() => undefined} />;
  const d = data ?? dita.sot;
  const m = mjeku ?? dita.mjeket[0]?.id ?? null;
  return (
    <ScrollView contentContainerStyle={s.permbajtja}>
      <KokaEFaqes titulli={t('m33_tab_bookings')} nentitulli={emriIDites(d, dita.sot)}>
        <ButoniMeIkone
          lloji="kryesor"
          ikona="kalendar"
          titulli={t('m33_book')}
          onPress={() => onCakto({ meTermin: true, data: d, mjeku: m ?? undefined })}
        />
      </KokaEFaqes>
      <ShiritiIDiteve nga={dita.sot} sot={dita.sot} vlera={d} onNdrysho={setData} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {dita.mjeket.map((x) => (
          <Cipi
            key={x.id}
            label={x.emri}
            nen={x.specialiteti ? t(`m6_sp_${x.specialiteti}` as CelesiM5) : undefined}
            aktiv={m === x.id}
            onPress={() => setMjeku(x.id)}
          />
        ))}
      </ScrollView>
      {m ? <Agjenda key={`${m}|${d}`} mjeku={m} data={d} versioni={versioni} onCakto={onCakto} onHap={onHap} /> : <Text style={s.muted}>{t('m33_no_doctors')}</Text>}
    </ScrollView>
  );
}

function Agjenda({
  mjeku,
  data,
  versioni,
  onCakto,
  onHap,
}: {
  mjeku: string;
  data: string;
  versioni: number;
  onCakto: (f: FillimiICaktimit) => void;
  onHap: (v: Vizita) => void;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const tani = useTani();
  const { data: r, gabim, rifresko } = useLeximi(async () => {
    const [oret, x] = await Promise.all([merrOret(mjeku, data), merrDiten(data)]);
    return { oret, vizitat: x.vizitat.filter((v) => v.mjeku_id === mjeku && v.statusi !== 'ANULUAR' && v.statusi !== 'NUK_ERDHI') };
  }, `${versioni}`);
  if (!r) return <DukeLexuar gabim={gabim} onProvo={rifresko} />;
  const meOre = new Map(r.vizitat.filter((v) => !v.pa_termin).map((v) => [new Date(v.fillon_me).getTime(), v]));
  const paTermin = r.vizitat.filter((v) => v.pa_termin);
  // Oret e kaluara pa pacient nuk shfaqen; mbeten te lirat, te zenat dhe terminet e dites.
  const oret = r.oret.filter((o) => new Date(o.fillon_me).getTime() > tani || meOre.has(new Date(o.fillon_me).getTime()));
  return (
    <View style={{ gap: 14 }}>
      <GabimiNeDritare teksti={gabim} />
      {r.oret.length === 0 ? <Zbrazet ikona="kalendar" teksti={t('m33_no_schedule')} /> : null}
      {r.oret.length > 0 && oret.length === 0 ? <Zbrazet ikona="kalendar" teksti={t('m33_day_full')} /> : null}
      <View style={[s.mbeshtjell, { gap: 10, alignItems: 'stretch' }]}>
        {oret.map((o) => {
          const v = meOre.get(new Date(o.fillon_me).getTime());
          return (
            <Pressable
              key={o.fillon_me}
              disabled={!v && !o.e_lire}
              onPress={() => (v ? onHap(v) : onCakto({ meTermin: true, mjeku, data, fillon: o.fillon_me }))}
              accessibilityRole="button"
              accessibilityLabel={`${oraLokale(o.fillon_me)} ${v ? v.klienti : t(o.e_lire ? 'm33_slot_free' : 'm33_slot_busy')}`}
              style={({ pressed }) => [
                s.blloku,
                { padding: 12, gap: 4, flexGrow: 1, flexBasis: 150, maxWidth: 320, minHeight: 74 },
                v
                  ? { borderLeftWidth: 4, borderLeftColor: c.accent }
                  : o.e_lire
                    ? { borderStyle: 'dashed', borderColor: c.success }
                    : { backgroundColor: c.surfaceAlt },
                pressed && { opacity: 0.75 },
              ]}
            >
              <Text style={[s.oraText, !v && !o.e_lire && { color: c.textFaint }]}>{oraLokale(o.fillon_me)}</Text>
              {v ? (
                <>
                  <Text style={s.emri} numberOfLines={1}>
                    {v.klienti}
                  </Text>
                  <StatusiIVizitesEtiketa statusi={v.statusi} />
                </>
              ) : (
                <Text style={[s.metrika, o.e_lire && { color: c.success }]}>
                  {o.e_lire ? `+ ${t('m33_slot_free')}` : t('m33_slot_busy')}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {paTermin.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Text style={s.titull}>{t('m33_walk_in')}</Text>
          <View style={s.mbeshtjell}>
            {paTermin.map((v) => (
              <Cipi key={v.id} label={v.klienti} nen={t(`m33_st_${v.statusi}` as CelesiM5)} aktiv={false} onPress={() => onHap(v)} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------
// Pacientet
// ---------------------------------------------------------------

export function FaqjaEPacienteve({ versioni, onHap }: { versioni: number; onHap: (id: string) => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [teksti, setTeksti] = useState('');
  const [iRi, setIRi] = useState(false);
  const kerkimi = useVonese(teksti.trim());
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(() => kerkoKliente(kerkimi), `${versioni}|${kerkimi}`);
  return (
    <ScrollView
      contentContainerStyle={[s.permbajtja, { width: '100%', maxWidth: 900, alignSelf: 'center' }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
    >
      <KokaEFaqes titulli={t('m33_tab_patients')}>
        <ButoniMeIkone lloji="kryesor" ikona="pacientIRi" titulli={t('m33_new_patient')} onPress={() => setIRi(true)} />
      </KokaEFaqes>
      <View style={[s.rreshti, { gap: 10 }]}>
        <Ikona emri="kerko" ngjyra={c.textMuted} madhesia={20} />
        <TextInput
          value={teksti}
          onChangeText={setTeksti}
          placeholder={t('m33_search_ph')}
          accessibilityLabel={t('m33_search_ph')}
          placeholderTextColor={c.placeholder}
          autoCorrect={false}
          style={[s.input, { flex: 1 }]}
        />
      </View>
      {!data ? <DukeLexuar gabim={gabim} onProvo={rifresko} /> : <GabimiNeDritare teksti={gabim} />}
      {data?.map((k: Klienti) => (
        <RreshtiIPacientit key={k.id} k={k} onPress={() => onHap(k.id)} />
      ))}
      {data?.length === 0 ? <Zbrazet ikona="pacient" teksti={t(kerkimi ? 'm33_no_patient_found' : 'm33_no_patients')} /> : null}
      {iRi ? (
        <Dritarja hapur titulli={t('m33_new_patient')} onMbyll={() => setIRi(false)}>
          <FormulariIPacientit
            onAnulo={() => setIRi(false)}
            onRuajtur={(k) => {
              setIRi(false);
              rifresko();
              onHap(k.id);
            }}
          />
        </Dritarja>
      ) : null}
    </ScrollView>
  );
}

// ---------------------------------------------------------------
// Arka
// ---------------------------------------------------------------

export function FaqjaEArkes({
  versioni,
  onPaguaj,
  onHap,
  onNdryshim,
}: {
  versioni: number;
  onPaguaj: (v: Vizita) => void;
  onHap: (v: Vizita) => void;
  onNdryshim: () => void;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const emriIDites = useEmriIDites();
  const printo = usePrintoVertetimin();
  const [data, setData] = useState<string | null>(null);
  const { data: a, gabim, dukeRifreskuar, rifresko } = useLeximi(() => merrArken(data ?? undefined), `${versioni}|${data ?? ''}`);
  const [perAnulim, setPerAnulim] = useState<Pagesa | null>(null);
  const [arsyeja, setArsyeja] = useState('');
  const [gabimVeprimi, setGabimVeprimi] = useState<string | null>(null);

  const anulo = async () => {
    if (!perAnulim) return;
    setGabimVeprimi(null);
    try {
      await anuloPagesen(perAnulim.id, arsyeja);
      setPerAnulim(null);
      onNdryshim();
    } catch (e) {
      setGabimVeprimi(e instanceof Error ? e.message : String(e));
    }
  };

  if (!a) {
    return (
      <View style={s.permbajtja}>
        <DukeLexuar gabim={gabim} onProvo={rifresko} />
      </View>
    );
  }
  return (
    <ScrollView
      contentContainerStyle={[s.permbajtja, { width: '100%', maxWidth: 1000, alignSelf: 'center' }]}
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
    >
      <KokaEFaqes titulli={t('m33_tab_cash')} nentitulli={emriIDites(a.data, a.sot)}>
        <ButoniMeIkone ikona="prapa" titulli={t('m33_prev_day')} onPress={() => setData(shtoDite(a.data, -1))} />
        <ButoniMeIkone ikona="perpara" titulli={t('m33_next_day')} joaktiv={a.data >= a.sot} onPress={() => setData(shtoDite(a.data, 1))} />
      </KokaEFaqes>
      <GabimiNeDritare teksti={gabim ?? (perAnulim ? null : gabimVeprimi)} />
      <View style={[s.blloku, { backgroundColor: c.primary, borderColor: c.primary }]}>
        <Text style={{ color: c.primaryText, fontSize: 14, fontWeight: '600' }}>{t('m33_total_day')}</Text>
        <Text style={{ color: c.primaryText, fontSize: 36, fontWeight: '800' }}>{euro(a.totali)}</Text>
        <View style={[s.mbeshtjell, { gap: 18 }]}>
          {MENYRAT_E_PAGESES.map((m) => (
            <View key={m}>
              <Text style={{ color: c.primaryText, fontSize: 12, opacity: 0.85 }}>{t(`m33_pm_${m}` as CelesiM5)}</Text>
              <Text style={{ color: c.primaryText, fontSize: 16, fontWeight: '700' }}>{euro(a.sipas_menyres[m] ?? 0)}</Text>
            </View>
          ))}
        </View>
      </View>

      <Text style={s.titull}>{`${t('m33_unpaid')} ${a.papaguar.length}`}</Text>
      {a.papaguar.length === 0 ? <Zbrazet ikona="kryer" teksti={t('m33_all_paid')} /> : null}
      {a.papaguar.map((v) => (
        <View key={v.id} style={[s.blloku, s.mbeshtjell, { padding: 12, justifyContent: 'space-between' }]}>
          <Pressable onPress={() => onHap(v)} accessibilityRole="button" style={{ flexGrow: 1, flexBasis: 180 }}>
            <Text style={s.emri}>{v.klienti}</Text>
            <Text style={s.muted}>
              {shfaqDaten(dataLokale(v.fillon_me))} · {v.sherbimi}
            </Text>
          </Pressable>
          <Text style={[s.titull, { color: c.danger }]}>{euro(mbetja(v))}</Text>
          <ButoniMeIkone lloji="kryesor" ikona="arka" titulli={t('m33_do_PAGUAJ')} onPress={() => onPaguaj(v)} />
        </View>
      ))}

      <Text style={s.titull}>{`${t('m33_payments')} ${a.pagesat.length}`}</Text>
      {a.pagesat.length === 0 ? <Zbrazet ikona="arka" teksti={t('m33_no_payments')} /> : null}
      {a.pagesat.map((p) => (
        <View key={p.id} style={[s.blloku, s.mbeshtjell, { padding: 12, justifyContent: 'space-between' }]}>
          <View style={{ flexGrow: 1, flexBasis: 180 }}>
            <Text style={[s.emri, !!p.anuluar_me && { textDecorationLine: 'line-through', color: c.textMuted }]}>
              {p.vizita.klienti} · {euro(p.shuma)}
            </Text>
            <Text style={s.muted}>
              {oraLokale(p.marre_me)} · {t(`m33_pm_${p.menyra}` as CelesiM5)} · {t('m33_receipt_no', { n: p.numri })}
            </Text>
            {p.anuluar_me ? <Text style={{ color: c.danger, fontSize: 13 }}>{t('m33_voided', { arsyeja: p.arsyeja_anulimit ?? '' })}</Text> : null}
          </View>
          {p.anuluar_me ? null : (
            <View style={s.mbeshtjell}>
              <ButoniMeIkone
                ikona="printo"
                titulli={t('m33_print')}
                onPress={() =>
                  printo({ ...p, marre_nga: p.marre_nga ?? '' }).catch((e) => setGabimVeprimi(e instanceof Error ? e.message : String(e)))
                }
              />
              {a.data === a.sot ? (
                <ButoniMeIkone
                  lloji="rrezik"
                  ikona="anuluar"
                  titulli={t('m33_void')}
                  onPress={() => {
                    setArsyeja('');
                    setGabimVeprimi(null);
                    setPerAnulim(p);
                  }}
                />
              ) : null}
            </View>
          )}
        </View>
      ))}
      {perAnulim ? (
        <Dritarja
          hapur
          titulli={t('m33_void_title')}
          nentitulli={`${perAnulim.vizita.klienti} · ${euro(perAnulim.shuma)}`}
          onMbyll={() => setPerAnulim(null)}
          fundi={
            <ButoniMeIkone
              shtrire
              lloji="rrezik"
              ikona="anuluar"
              titulli={t('m33_void_title')}
              joaktiv={arsyeja.trim().length < 3}
              onPress={anulo}
            />
          }
        >
          <GabimiNeDritare teksti={gabimVeprimi} />
          <ZgjedhjaEArsyes opsionet={['m33_void_wrong_amount', 'm33_void_wrong_method', 'm33_void_refund']} vlera={arsyeja} onNdrysho={setArsyeja} />
        </Dritarja>
      ) : null}
    </ScrollView>
  );
}
