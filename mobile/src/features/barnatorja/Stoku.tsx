import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Switch, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useLeximi } from '../admin/perbashket';
import { GabimiNeDritare } from '../recepsioni/dritaret';
import { DukeLexuar, KokaEFaqes } from '../recepsioni/faqet';
import { ButoniMeIkone, Dritarja, Fusha, useStiletERecepsionit } from '../recepsioni/pjeset';
import { kerkoNeStok, merrLevizjet, merrStokun, ndryshoSasine, ruajBarnen, type BarnaEStokut } from './api';

const mesazhi = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Stoku DEMO: barnatorja e mban vete; nuk eshte katalog barnash. */
export function FaqjaEStokut({ versioni, onNdryshim }: { versioni: number; onNdryshim: () => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(() => merrStokun(), `stoku|${versioni}`);
  const [kerkimi, setKerkimi] = useState('');
  const [ndrysho, setNdrysho] = useState<BarnaEStokut | 'e_re' | null>(null);
  const [sasia, setSasia] = useState<{ b: BarnaEStokut; shenja: 1 | -1 } | null>(null);
  const [hapur, setHapur] = useState<string | null>(null);

  const kryer = () => {
    setNdrysho(null);
    setSasia(null);
    rifresko();
    onNdryshim();
  };

  if (!data) {
    return (
      <View style={s.permbajtja}>
        <DukeLexuar gabim={gabim} onProvo={rifresko} />
      </View>
    );
  }
  const teUleta = data.filter((b) => b.e_ulet).length;
  const pa = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const lista = kerkimi.trim()
    ? [...kerkoNeStok(data, kerkimi), ...data.filter((b) => !b.aktive && pa(b.emri).includes(pa(kerkimi.trim())))]
    : data;

  return (
    <ScrollView
      contentContainerStyle={[s.permbajtja, { width: '100%', maxWidth: 1000, alignSelf: 'center' }]}
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
      keyboardShouldPersistTaps="handled"
    >
      <KokaEFaqes titulli={t('m35_tab_stock')} nentitulli={teUleta ? t('m35_low_count', { n: teUleta }) : undefined}>
        <ButoniMeIkone lloji="kryesor" ikona="shto" titulli={t('m35_add_item')} onPress={() => setNdrysho('e_re')} />
      </KokaEFaqes>
      <View style={{ padding: 12, borderRadius: 12, backgroundColor: c.warningSoft, borderWidth: 1, borderColor: c.border }}>
        <Text style={{ color: c.text, fontSize: 13, lineHeight: 19 }}>{t('m35_stock_demo')}</Text>
      </View>
      <GabimiNeDritare teksti={gabim} />
      <Fusha label={t('m35_search_stock')} value={kerkimi} onChangeText={setKerkimi} autoCorrect={false} />
      {lista.length === 0 ? <Text style={[s.muted, { textAlign: 'center', paddingVertical: 20 }]}>{t('m35_stock_empty')}</Text> : null}
      {lista.map((b) => (
        <View key={b.id} style={[s.karta, { borderLeftColor: !b.aktive ? c.border : b.e_ulet ? c.danger : c.success }, !b.aktive && { opacity: 0.6 }]}>
          <Pressable
            onPress={() => setHapur(hapur === b.id ? null : b.id)}
            accessibilityRole="button"
            accessibilityState={{ expanded: hapur === b.id }}
            style={[s.mbeshtjell, { justifyContent: 'space-between' }]}
          >
            <View style={{ flexShrink: 1, gap: 2 }}>
              <Text style={{ color: c.text, fontSize: 16, fontWeight: '800' }}>
                {b.emri}
                {b.forma ? <Text style={{ fontWeight: '500', color: c.textMuted }}>{` · ${b.forma}`}</Text> : null}
              </Text>
              <View style={[s.mbeshtjell, { gap: 6 }]}>
                {b.demo ? <Etiketa teksti="DEMO" fg={c.warning} bg={c.warningSoft} /> : null}
                {!b.aktive ? <Etiketa teksti={t('m35_inactive')} fg={c.textMuted} bg={c.surfaceAlt} /> : null}
                {b.e_ulet ? <Etiketa teksti={t('m35_low')} fg={c.danger} bg={c.dangerSoft} /> : null}
                <Text style={s.metrika}>
                  {t('m35_item_min')}: {b.minimumi}
                </Text>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ color: b.e_ulet ? c.danger : c.text, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{b.sasia}</Text>
              <Text style={s.metrika}>{b.njesia}</Text>
            </View>
          </Pressable>
          <View style={[s.mbeshtjell, { gap: 8 }]}>
            <ButoniMeIkone ikona="shto" titulli={t('m35_add_qty')} onPress={() => setSasia({ b, shenja: 1 })} />
            <ButoniMeIkone titulli={t('m35_remove_qty')} joaktiv={b.sasia === 0} onPress={() => setSasia({ b, shenja: -1 })} />
            <ButoniMeIkone ikona="ndrysho" titulli={t('m35_edit_item')} onPress={() => setNdrysho(b)} />
          </View>
          {hapur === b.id ? <Levizjet id={b.id} versioni={versioni} /> : null}
        </View>
      ))}

      {ndrysho ? <DritarjaEBarnes key={ndrysho === 'e_re' ? 'e_re' : ndrysho.id} b={ndrysho === 'e_re' ? null : ndrysho} onMbyll={() => setNdrysho(null)} onKryer={kryer} /> : null}
      {sasia ? <DritarjaESasise key={`${sasia.b.id}${sasia.shenja}`} {...sasia} onMbyll={() => setSasia(null)} onKryer={kryer} /> : null}
    </ScrollView>
  );
}

function Etiketa({ teksti, fg, bg }: { teksti: string; fg: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{teksti}</Text>
    </View>
  );
}

function Levizjet({ id, versioni }: { id: string; versioni: number }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { data, gabim } = useLeximi(() => merrLevizjet(id), `${id}|${versioni}`);
  if (gabim) return <GabimiNeDritare teksti={gabim} />;
  if (!data) return null;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 10 }}>
      <Text style={s.label}>{t('m35_moves')}</Text>
      {data.length === 0 ? <Text style={s.muted}>{t('m35_no_moves')}</Text> : null}
      {data.map((l, i) => (
        <View key={i} style={[s.mbeshtjell, { justifyContent: 'space-between' }]}>
          <Text style={{ color: c.text, fontSize: 14, flexShrink: 1 }}>
            {l.arsyeja}
            {l.kush ? <Text style={{ color: c.textMuted }}>{` · ${l.kush}`}</Text> : null}
          </Text>
          <Text style={{ color: l.ndryshimi > 0 ? c.success : c.danger, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
            {l.ndryshimi > 0 ? `+${l.ndryshimi}` : l.ndryshimi} → {l.sasia_pas}
          </Text>
        </View>
      ))}
    </View>
  );
}

function DritarjaEBarnes({ b, onMbyll, onKryer }: { b: BarnaEStokut | null; onMbyll: () => void; onKryer: () => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [emri, setEmri] = useState(b?.emri ?? '');
  const [forma, setForma] = useState(b?.forma ?? '');
  const [njesia, setNjesia] = useState(b?.njesia ?? 'copë');
  const [minimumi, setMinimumi] = useState(String(b?.minimumi ?? 0));
  const [aktive, setAktive] = useState(b?.aktive ?? true);
  const [gabim, setGabim] = useState<string | null>(null);
  const min = /^\d{1,7}$/.test(minimumi.trim()) ? Number(minimumi.trim()) : null;

  const ruaj = async () => {
    setGabim(null);
    try {
      await ruajBarnen({ id: b?.id ?? null, emri, forma, njesia, minimumi: min ?? 0, aktive });
      onKryer();
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };

  return (
    <Dritarja
      hapur
      titulli={b ? t('m35_edit_item') : t('m35_add_item')}
      onMbyll={onMbyll}
      fundi={
        <>
          <ButoniMeIkone titulli={t('m5_close')} onPress={onMbyll} shtrire />
          <ButoniMeIkone lloji="kryesor" ikona="kryer" titulli={t('m35_save')} joaktiv={emri.trim().length < 2 || min === null} onPress={ruaj} shtrire />
        </>
      }
    >
      <GabimiNeDritare teksti={gabim} />
      <Fusha label={t('m35_item_name')} value={emri} onChangeText={setEmri} maxLength={120} />
      <View style={s.mbeshtjell}>
        <Fusha label={t('m35_item_form')} value={forma} onChangeText={setForma} maxLength={40} />
        <Fusha label={t('m35_item_unit')} value={njesia} onChangeText={setNjesia} maxLength={20} />
      </View>
      <Fusha label={t('m35_item_min')} value={minimumi} onChangeText={setMinimumi} keyboardType="number-pad" />
      {b ? (
        <View style={[s.mbeshtjell, { justifyContent: 'space-between' }]}>
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>{t('m35_item_active')}</Text>
          <Switch value={aktive} onValueChange={setAktive} accessibilityLabel={t('m35_item_active')} />
        </View>
      ) : null}
    </Dritarja>
  );
}

function DritarjaESasise({ b, shenja, onMbyll, onKryer }: { b: BarnaEStokut; shenja: 1 | -1; onMbyll: () => void; onKryer: () => void }) {
  const { t } = useGjuha();
  const [sasia, setSasia] = useState('');
  const [arsyeja, setArsyeja] = useState('');
  const [gabim, setGabim] = useState<string | null>(null);
  const n = /^\d{1,7}$/.test(sasia.trim()) ? Number(sasia.trim()) : 0;
  const teper = shenja < 0 && n > b.sasia;

  const ruaj = async () => {
    setGabim(null);
    try {
      await ndryshoSasine(b.id, shenja * n, arsyeja);
      onKryer();
    } catch (e) {
      setGabim(mesazhi(e));
    }
  };

  return (
    <Dritarja
      hapur
      titulli={shenja > 0 ? t('m35_add_qty') : t('m35_remove_qty')}
      nentitulli={`${b.emri} · ${t('m35_in_stock', { n: b.sasia, njesia: b.njesia })}`}
      onMbyll={onMbyll}
      fundi={
        <>
          <ButoniMeIkone titulli={t('m5_close')} onPress={onMbyll} shtrire />
          <ButoniMeIkone
            lloji={shenja > 0 ? 'kryesor' : 'rrezik'}
            ikona="kryer"
            titulli={t('m35_save')}
            joaktiv={n < 1 || teper || arsyeja.trim().length < 3}
            onPress={ruaj}
            shtrire
          />
        </>
      }
    >
      <GabimiNeDritare teksti={gabim} />
      <Fusha
        label={`${t('m35_quantity')} (${b.njesia})`}
        value={sasia}
        onChangeText={setSasia}
        keyboardType="number-pad"
        gabim={teper ? t('m35_in_stock', { n: b.sasia, njesia: b.njesia }) : null}
      />
      <Fusha label={t('m35_reason')} value={arsyeja} onChangeText={setArsyeja} maxLength={200} />
    </Dritarja>
  );
}
