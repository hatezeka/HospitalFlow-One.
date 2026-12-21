import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Switch, Text, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { useGjuha } from '@/i18n/gjuha';

import { KokaEDetajit, useKonfirmim } from '../kujdesi/ui';
import { euro, lexoShumen, merrKliniken, ruajSherbimin, vendosInstitucionin, type SherbimiIAdminit } from '../recepsioni/api';
import { GabimiNeDritare } from '../recepsioni/dritaret';
import { ButoniMeIkone, Cipi, Dritarja, Fusha, useStiletERecepsionit } from '../recepsioni/pjeset';
import { useLeximi } from './perbashket';

/** M33: lloji i institucionit (private me pagesa, ose publik pa pagesa), sherbimet dhe cmimet. */
export default function Klinika({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(merrKliniken, 'klinika');
  const { pyet, dritarja } = useKonfirmim();
  const [hapur, setHapur] = useState<SherbimiIAdminit | 'i_ri' | null>(null);
  const [gabimVeprimi, setGabimVeprimi] = useState<string | null>(null);

  const ndryshoLlojin = async (publik: boolean) => {
    if (!data || data.publik === publik) return;
    const po = await pyet({
      titulli: t(publik ? 'm33_public' : 'm33_private'),
      teksti: t(publik ? 'm33_public_confirm' : 'm33_private_confirm'),
      po: t('m33_confirm'),
      jo: t('cancel'),
    });
    if (!po) return;
    setGabimVeprimi(null);
    try {
      await vendosInstitucionin(publik);
    } catch (e) {
      setGabimVeprimi(e instanceof Error ? e.message : String(e));
    }
    rifresko();
  };

  return (
    <View style={s.ekrani}>
      {dritarja}
      <KokaEDetajit titulli={t('m33_clinic')} onKthehu={onKthehu} />
      <ScrollView
        contentContainerStyle={s.permbajtja}
        refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
      >
        <GabimiNeDritare teksti={gabimVeprimi ?? gabim} />
        {!data && !gabim ? <Text style={s.muted}>{t('loading')}</Text> : null}
        {data ? (
          <>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Cipi label={t('m33_private')} nen={t('m33_private_d')} aktiv={!data.publik} onPress={() => void ndryshoLlojin(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Cipi label={t('m33_public')} nen={t('m33_public_d')} aktiv={data.publik} onPress={() => void ndryshoLlojin(true)} />
              </View>
            </View>
            <View style={[s.mbeshtjell, { justifyContent: 'space-between' }]}>
              <Text style={s.titull}>{t('m33_services')}</Text>
              <ButoniMeIkone lloji="kryesor" ikona="shto" titulli={t('m33_new_service')} onPress={() => setHapur('i_ri')} />
            </View>
            {data.sherbimet.length === 0 ? <Text style={s.muted}>{t('m33_no_services')}</Text> : null}
            {data.sherbimet.map((x) => (
              <Pressable
                key={x.id}
                onPress={() => setHapur(x)}
                accessibilityRole="button"
                accessibilityLabel={`${x.emri}, ${euro(x.cmimi)}`}
                style={({ pressed }) => [s.blloku, s.rreshti, { padding: 14 }, !x.aktiv && { opacity: 0.6 }, pressed && { opacity: 0.75 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.emri}>{x.emri}</Text>
                  {x.demo || !x.aktiv ? (
                    <Text style={[s.metrika, x.demo && { color: c.warning }]}>{[x.demo ? 'DEMO' : '', x.aktiv ? '' : t('m33_inactive')].filter(Boolean).join(' · ')}</Text>
                  ) : null}
                </View>
                <Text style={s.titull}>{euro(x.cmimi)}</Text>
                <Ikona emri="ndrysho" ngjyra={c.textFaint} madhesia={18} />
              </Pressable>
            ))}
          </>
        ) : null}
      </ScrollView>
      {hapur ? (
        <DritarjaESherbimit
          sherbimi={hapur === 'i_ri' ? null : hapur}
          onMbyll={() => setHapur(null)}
          onRuajtur={() => {
            setHapur(null);
            rifresko();
          }}
        />
      ) : null}
    </View>
  );
}

function DritarjaESherbimit({ sherbimi, onMbyll, onRuajtur }: { sherbimi: SherbimiIAdminit | null; onMbyll: () => void; onRuajtur: () => void }) {
  const { s } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [emri, setEmri] = useState(sherbimi?.emri ?? '');
  const [cmimi, setCmimi] = useState(sherbimi ? sherbimi.cmimi.toFixed(2).replace('.', ',') : '');
  const [aktiv, setAktiv] = useState(sherbimi?.aktiv ?? true);
  const [gabim, setGabim] = useState<string | null>(null);
  const shuma = lexoShumen(cmimi);

  const ruaj = async () => {
    if (shuma === null) return;
    setGabim(null);
    try {
      await ruajSherbimin({ id: sherbimi?.id, emri, cmimi: shuma, aktiv });
      onRuajtur();
    } catch (e) {
      setGabim(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Dritarja
      hapur
      titulli={t(sherbimi ? 'm33_edit_service' : 'm33_new_service')}
      onMbyll={onMbyll}
      fundi={
        <ButoniMeIkone shtrire lloji="kryesor" ikona="pranuar" titulli={t('m33_save')} joaktiv={emri.trim().length < 2 || shuma === null} onPress={ruaj} />
      }
    >
      <GabimiNeDritare teksti={gabim} />
      <Fusha label={t('m33_service')} value={emri} onChangeText={setEmri} maxLength={80} />
      <Fusha
        label={`${t('m33_price')} (€)`}
        value={cmimi}
        onChangeText={setCmimi}
        keyboardType="decimal-pad"
        gabim={cmimi && shuma === null ? t('m33_price_bad') : null}
      />
      {sherbimi ? (
        <View style={[s.rreshti, { justifyContent: 'space-between' }]}>
          <Text style={s.emri}>{t('m33_active')}</Text>
          <Switch value={aktiv} onValueChange={setAktiv} accessibilityLabel={t('m33_active')} />
        </View>
      ) : null}
    </Dritarja>
  );
}
