import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { useLeximi } from '../admin/perbashket';
import { GabimiNeDritare } from '../recepsioni/dritaret';
import { DukeLexuar, KokaEFaqes } from '../recepsioni/faqet';
import { ButoniMeIkone, Cipi, Dritarja, Fusha, useStiletERecepsionit } from '../recepsioni/pjeset';
import {
  filtriIFurnizimit,
  kerkoNeStok,
  merrStokun,
  mundNukKa,
  sasiaEVlefshme,
  veprimiIRadhes,
  vepro,
  type FiltriIRadhes,
  type Furnizimi,
} from './api';
import { ora, StatusiIFurnizimitEtiketa, useNgjyraEFurnizimit } from './pjeset';

const mesazhi = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Radha e urdhrave: te rejat, ne pergatitje, gati, ne rruge dhe te mbyllurat e 24 oreve. */
export function FaqjaERadhes({
  lista,
  gabim,
  dukeRifreskuar,
  rifresko,
  versioni,
}: {
  lista: Furnizimi[] | null;
  gabim: string | null;
  dukeRifreskuar: boolean;
  rifresko: () => void;
  versioni: number;
}) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [filtri, setFiltri] = useState<FiltriIRadhes>('hapur');
  const [dukeId, setDukeId] = useState<string | null>(null);
  const [gabimVeprimi, setGabimVeprimi] = useState<string | null>(null);
  const [gati, setGati] = useState<Furnizimi | null>(null);
  const [nukKa, setNukKa] = useState<Furnizimi | null>(null);

  const numrat = useMemo(() => {
    const n: Record<FiltriIRadhes, number> = { hapur: 0, derguar: 0, mbyllur: 0 };
    for (const f of lista ?? []) n[filtriIFurnizimit(f.statusi)] += 1;
    return n;
  }, [lista]);
  const teFiltrit = (lista ?? []).filter((f) => filtriIFurnizimit(f.statusi) === filtri);

  const bej = async (f: Furnizimi) => {
    const v = veprimiIRadhes(f.statusi);
    if (!v) return;
    if (v === 'GATI') return setGati(f);
    setDukeId(f.id);
    try {
      await vepro(f.id, v);
      setGabimVeprimi(null);
    } catch (e) {
      setGabimVeprimi(mesazhi(e));
    } finally {
      setDukeId(null);
      rifresko();
    }
  };

  if (!lista) {
    return (
      <View style={s.permbajtja}>
        <DukeLexuar gabim={gabim} onProvo={rifresko} />
      </View>
    );
  }

  const FILTRAT: { celesi: FiltriIRadhes; label: string; bosh: string }[] = [
    { celesi: 'hapur', label: t('m35_f_open'), bosh: t('m35_empty_open') },
    { celesi: 'derguar', label: t('m35_f_sent'), bosh: t('m35_empty_sent') },
    { celesi: 'mbyllur', label: t('m35_f_closed'), bosh: t('m35_empty_closed') },
  ];

  return (
    <ScrollView
      contentContainerStyle={[s.permbajtja, { width: '100%', maxWidth: 1000, alignSelf: 'center' }]}
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
    >
      <KokaEFaqes titulli={t('m35_tab_queue')} />
      <View style={s.mbeshtjell}>
        {FILTRAT.map((f) => (
          <Cipi key={f.celesi} label={`${f.label} · ${numrat[f.celesi]}`} aktiv={filtri === f.celesi} onPress={() => setFiltri(f.celesi)} />
        ))}
      </View>
      <GabimiNeDritare teksti={gabim ?? gabimVeprimi} />
      {teFiltrit.length === 0 ? (
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <Ikona emri="barnatorja" ngjyra={c.textFaint} madhesia={30} />
          <Text style={[s.muted, { textAlign: 'center' }]}>{FILTRAT.find((f) => f.celesi === filtri)?.bosh}</Text>
        </View>
      ) : (
        teFiltrit.map((f) => (
          <KartaEUrdhrit
            key={f.id}
            f={f}
            duke={dukeId === f.id}
            onVeprim={() => bej(f)}
            onNukKa={() => setNukKa(f)}
          />
        ))
      )}

      {gati ? (
        <DritarjaEGatishmerise
          key={`${gati.id}-${versioni}`}
          f={gati}
          onMbyll={() => setGati(null)}
          onKryer={() => {
            setGati(null);
            rifresko();
          }}
        />
      ) : null}
      {nukKa ? (
        <DritarjaNukKa
          f={nukKa}
          onMbyll={() => setNukKa(null)}
          onKryer={() => {
            setNukKa(null);
            rifresko();
          }}
        />
      ) : null}
    </ScrollView>
  );
}

function KartaEUrdhrit({ f, duke, onVeprim, onNukKa }: { f: Furnizimi; duke: boolean; onVeprim: () => void; onNukKa: () => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const ngjyra = useNgjyraEFurnizimit()(f.statusi);
  const v = veprimiIRadhes(f.statusi);
  const vendi = f.shtrati ? t('m35_room_bed', { dhoma: f.dhoma, shtrati: f.shtrati }) : t('m35_room', { dhoma: f.dhoma });
  return (
    <View style={[s.karta, { borderLeftColor: ngjyra.fg }]}>
      <View style={[s.mbeshtjell, { justifyContent: 'space-between' }]}>
        <StatusiIFurnizimitEtiketa statusi={f.statusi} />
        <Text style={s.metrika}>{ora(f.krijuar_me)}</Text>
      </View>
      <View style={{ gap: 2 }}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: '800' }}>{f.preparati}</Text>
        <Text style={{ color: c.text, fontSize: 15 }}>
          {[f.doza, f.rruga, f.cdo_ore ? t('m35_every_h', { n: f.cdo_ore }) : null].filter(Boolean).join(' · ')}
        </Text>
        {f.udhezimet ? <Text style={s.muted}>{f.udhezimet}</Text> : null}
      </View>
      <View style={[s.mbeshtjell, { gap: 14 }]}>
        <Rreshti ikona="shtepi" teksti={[f.reparti, vendi].filter(Boolean).join(' · ')} />
        <Rreshti ikona="pacient" teksti={f.kodi} />
        {f.mjeku ? <Rreshti ikona="mjeku" teksti={f.mjeku} /> : null}
      </View>
      {f.barna ? (
        <Rreshti ikona="stoku" teksti={`${f.barna} · ${f.sasia ?? ''} ${f.njesia ?? ''}`.trim()} />
      ) : null}
      {f.barnatori && f.statusi !== 'KERKUAR' ? <Text style={s.metrika}>{t('m35_prepared_by', { emri: f.barnatori })}</Text> : null}
      {!f.urdhri_aktiv ? <Text style={{ color: c.danger, fontSize: 13, fontWeight: '700' }}>{t('m35_order_stopped')}</Text> : null}
      {f.arsyeja ? <Text style={[s.muted, { color: c.danger }]}>{f.arsyeja}</Text> : null}
      {v || mundNukKa(f.statusi) ? (
        <View style={[s.mbeshtjell, { gap: 8 }]}>
          {v ? (
            <ButoniMeIkone
              lloji={v === 'DERGO' ? 'sukses' : 'kryesor'}
              ikona={v === 'DERGO' ? 'dergo' : v === 'GATI' ? 'kryer' : 'pranuar'}
              titulli={t(v === 'PERGATIT' ? 'm35_take' : v === 'GATI' ? 'm35_ready' : 'm35_send')}
              duke={duke}
              onPress={onVeprim}
            />
          ) : null}
          {mundNukKa(f.statusi) ? (
            <ButoniMeIkone lloji="rrezik" ikona="anuluar" titulli={t('m35_not_available')} joaktiv={duke} onPress={onNukKa} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Rreshti({ ikona, teksti }: { ikona: 'shtepi' | 'pacient' | 'mjeku' | 'stoku'; teksti: string }) {
  const { c } = useStiletERecepsionit();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      <Ikona emri={ikona} ngjyra={c.textMuted} madhesia={15} />
      <Text style={{ color: c.text, fontSize: 14, flexShrink: 1 }}>{teksti}</Text>
    </View>
  );
}

/** Gati: barnatorja zgjedh vete barnen nga stoku dhe sasine, ose e ben pa zbritje nga stoku. */
function DritarjaEGatishmerise({ f, onMbyll, onKryer }: { f: Furnizimi; onMbyll: () => void; onKryer: () => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { data: stoku, gabim: gabimStoku } = useLeximi(() => merrStokun(), 'stoku');
  const [kerkimi, setKerkimi] = useState('');
  const [barna, setBarna] = useState<string | null>(null);
  const [sasia, setSasia] = useState('');
  const [gabim, setGabim] = useState<string | null>(null);
  const zgjedhur = stoku?.find((b) => b.id === barna) ?? null;
  const n = sasiaEVlefshme(sasia);
  const mjafton = !zgjedhur || (n !== null && n <= zgjedhur.sasia);

  const ruaj = async () => {
    setGabim(null);
    try {
      await vepro(f.id, 'GATI', zgjedhur ? { barna: zgjedhur.id, sasia: n } : {});
      onKryer();
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };

  return (
    <Dritarja
      hapur
      titulli={t('m35_ready_title')}
      nentitulli={`${f.preparati} · ${f.doza}`}
      onMbyll={onMbyll}
      fundi={
        <>
          <ButoniMeIkone titulli={t('m5_close')} onPress={onMbyll} shtrire />
          <ButoniMeIkone
            lloji="kryesor"
            ikona="kryer"
            titulli={t('m35_ready')}
            joaktiv={!!zgjedhur && (n === null || !mjafton)}
            onPress={ruaj}
            shtrire
          />
        </>
      }
    >
      <GabimiNeDritare teksti={gabim ?? gabimStoku} />
      <Text style={s.label}>{t('m35_from_stock')}</Text>
      <Fusha label={t('m35_search_stock')} value={kerkimi} onChangeText={setKerkimi} autoCorrect={false} />
      <View style={{ gap: 8 }}>
        <Pressable
          onPress={() => setBarna(null)}
          accessibilityRole="radio"
          accessibilityState={{ checked: barna === null }}
          style={[s.blloku, { padding: 12 }, barna === null && { borderColor: c.accent, backgroundColor: c.accentSoft }]}
        >
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{t('m35_no_stock_link')}</Text>
        </Pressable>
        {kerkoNeStok(stoku ?? [], kerkimi)
          .slice(0, 8)
          .map((b) => (
            <Pressable
              key={b.id}
              onPress={() => setBarna(b.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: barna === b.id }}
              style={[s.blloku, { padding: 12, gap: 2 }, barna === b.id && { borderColor: c.accent, backgroundColor: c.accentSoft }]}
            >
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>
                {b.emri}
                {b.forma ? ` · ${b.forma}` : ''}
              </Text>
              <Text style={[s.metrika, b.sasia <= b.minimumi && { color: c.danger }]}>
                {t('m35_in_stock', { n: b.sasia, njesia: b.njesia })}
                {b.demo ? ' · DEMO' : ''}
              </Text>
            </Pressable>
          ))}
      </View>
      {zgjedhur ? (
        <Fusha
          label={`${t('m35_quantity')} (${zgjedhur.njesia})`}
          value={sasia}
          onChangeText={setSasia}
          keyboardType="number-pad"
          gabim={sasia && (n === null || !mjafton) ? t('m35_in_stock', { n: zgjedhur.sasia, njesia: zgjedhur.njesia }) : null}
        />
      ) : null}
      <Text style={[s.muted, { fontSize: 13 }]}>{t('m35_stock_demo')}</Text>
    </Dritarja>
  );
}

function DritarjaNukKa({ f, onMbyll, onKryer }: { f: Furnizimi; onMbyll: () => void; onKryer: () => void }) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [arsyeja, setArsyeja] = useState('');
  const [gabim, setGabim] = useState<string | null>(null);
  const ruaj = async () => {
    setGabim(null);
    try {
      await vepro(f.id, 'NUK_KA', { arsyeja });
      onKryer();
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };
  return (
    <Dritarja
      hapur
      titulli={t('m35_not_available')}
      nentitulli={`${f.preparati} · ${f.doza}`}
      onMbyll={onMbyll}
      fundi={
        <>
          <ButoniMeIkone titulli={t('m5_close')} onPress={onMbyll} shtrire />
          <ButoniMeIkone lloji="rrezik" ikona="anuluar" titulli={t('m35_not_available')} joaktiv={arsyeja.trim().length < 3} onPress={ruaj} shtrire />
        </>
      }
    >
      <GabimiNeDritare teksti={gabim} />
      <Fusha label={t('m35_reason')} value={arsyeja} onChangeText={setArsyeja} maxLength={300} multiline />
      <Text style={s.muted}>{t('m35_reason_visible')}</Text>
    </Dritarja>
  );
}
