import { useCallback, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ikona } from '@/components/Ikona';
import { Logo } from '@/components/Logo';
import { useGjuha } from '@/i18n/gjuha';
import { TemaERolit, useTema } from '@/tema/tema';

import { useLeximi } from '../admin/perbashket';
import { FaqjaEProfilit, ShiritiPoshte, type SkedaEShiritit } from '../kujdesi/FaqetEPasqyres';
import { inicialetE } from '../kujdesi/Pasqyra';
import { useNdryshimeLive } from '../kujdesi/useNdryshimeLive';
import { merrDiten, veprimNeVizite, type VeprimiIVizites, type Vizita } from './api';
import {
  DritarjaECaktimit,
  DritarjaEPacientit,
  DritarjaEPageses,
  DritarjaEVizites,
  GabimiNeDritare,
  type FillimiICaktimit,
} from './dritaret';
import { FaqjaEGrafikeve } from './Grafiket';
import { FaqjaEArkes, FaqjaEPacienteve, FaqjaETermineve, FaqjaSot, GJERE } from './faqet';

type Skeda = 'sot' | 'terminet' | 'pacientet' | 'arka' | 'grafiket' | 'profili';

/**
 * M33: aplikacioni i recepsionistit. Lidh pacientin, mjekun dhe arken:
 * regjistrimi -> termini -> mberritja -> te mjeku -> pagesa.
 * Nuk hap asnje te dhene klinike; lejet dhe statuset i vendos serveri.
 */
export default function RecepsioniApp(p: { emri: string; onDil: () => void }) {
  return (
    <TemaERolit roli="recepsion">
      <Paneli {...p} />
    </TemaERolit>
  );
}

function Paneli({ emri, onDil }: { emri: string; onDil: () => void }) {
  const { c } = useTema();
  const { t } = useGjuha();
  const gjere = useWindowDimensions().width >= GJERE;
  const [skeda, setSkeda] = useState<Skeda>('sot');
  const { data: dita, gabim, dukeRifreskuar, rifresko } = useLeximi(() => merrDiten(), 'sot');
  // Rritet pas cdo ndryshimi (edhe nga mjeku ose nje koleg), qe faqja e hapur te lexohet perseri.
  const [versioni, setVersioni] = useState(0);
  const ndryshoi = useCallback(() => {
    rifresko();
    setVersioni((n) => n + 1);
  }, [rifresko]);
  useNdryshimeLive([{ tabela: 'vizitat_e_klinikes' }], ndryshoi);

  const [caktimi, setCaktimi] = useState<FillimiICaktimit | null>(null);
  const [vizita, setVizita] = useState<Vizita | null>(null);
  const [pagesa, setPagesa] = useState<Vizita | null>(null);
  const [pacienti, setPacienti] = useState<string | null>(null);
  const [dukeId, setDukeId] = useState<string | null>(null);
  const [gabimVeprimi, setGabimVeprimi] = useState<string | null>(null);

  /** Kthen mesazhin e gabimit, ose null kur serveri e konfirmoi. */
  const bejVeprimin = async (v: Vizita, veprimi: VeprimiIVizites, arsyeja?: string): Promise<string | null> => {
    setDukeId(v.id);
    try {
      await veprimNeVizite(v.id, veprimi, arsyeja);
      setGabimVeprimi(null);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    } finally {
      setDukeId(null);
      ndryshoi();
    }
  };

  const hapPagesen = (v: Vizita) => {
    setVizita(null);
    setPagesa(v);
  };

  const presin = dita?.vizitat.filter((v) => v.statusi === 'NE_PRITJE').length ?? 0;
  const skedat: SkedaEShiritit[] = [
    { celesi: 'sot', label: t('m33_tab_today'), ikona: 'shtepi', numri: presin || undefined },
    { celesi: 'terminet', label: t('m33_tab_bookings'), ikona: 'kalendar' },
    { celesi: 'pacientet', label: t('m33_tab_patients'), ikona: 'pacient' },
    ...(dita?.publik ? [] : [{ celesi: 'arka', label: t('m33_tab_cash'), ikona: 'arka' } as SkedaEShiritit]),
    { celesi: 'grafiket', label: t('m34_tab_charts'), ikona: 'grafik' },
    { celesi: 'profili', label: t('m6_tab_profile'), ikona: 'rregullime' },
  ];

  const faqja =
    skeda === 'terminet' ? (
      <FaqjaETermineve dita={dita} versioni={versioni} onCakto={setCaktimi} onHap={setVizita} />
    ) : skeda === 'pacientet' ? (
      <FaqjaEPacienteve versioni={versioni} onHap={setPacienti} />
    ) : skeda === 'arka' && !dita?.publik ? (
      <FaqjaEArkes versioni={versioni} onPaguaj={setPagesa} onHap={setVizita} onNdryshim={ndryshoi} />
    ) : skeda === 'grafiket' ? (
      <FaqjaEGrafikeve versioni={versioni} />
    ) : skeda === 'profili' ? (
      <FaqjaEProfilit emri={emri} roli={t('m33_role')} inicialet={inicialetE(emri, 'RE')} onDil={onDil} />
    ) : (
      <FaqjaSot
        dita={dita}
        gabim={gabim}
        dukeRifreskuar={dukeRifreskuar}
        rifresko={ndryshoi}
        dukeId={dukeId}
        onCakto={setCaktimi}
        onHap={setVizita}
        onVeprim={async (v, veprimi) => {
          if (veprimi === 'PAGUAJ') return setPagesa(v);
          setGabimVeprimi(await bejVeprimin(v, veprimi));
        }}
      />
    );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: c.background, flexDirection: gjere ? 'row' : 'column' }}>
      {gjere ? (
        <View style={{ width: 232, backgroundColor: c.surface, borderRightWidth: 1, borderRightColor: c.border, padding: 14, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 10, marginBottom: 8 }}>
            <Logo size={32} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }}>HospitalFlow One</Text>
              <Text style={{ color: c.textMuted, fontSize: 13 }}>{t('m33_role')}</Text>
            </View>
          </View>
          {skedat.map((k) => {
            const aktiv = k.celesi === skeda;
            return (
              <Pressable
                key={k.celesi}
                onPress={() => setSkeda(k.celesi as Skeda)}
                accessibilityRole="tab"
                accessibilityState={{ selected: aktiv }}
                style={({ pressed }) => [
                  { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, paddingHorizontal: 12 },
                  aktiv && { backgroundColor: c.accentSoft },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Ikona emri={k.ikona} ngjyra={aktiv ? c.accent : c.textMuted} madhesia={20} />
                <Text style={{ flex: 1, color: aktiv ? c.accent : c.text, fontSize: 15, fontWeight: aktiv ? '800' : '600' }}>{k.label}</Text>
                {k.numri ? (
                  <View style={{ backgroundColor: c.danger, borderRadius: 999, minWidth: 22, paddingHorizontal: 6, paddingVertical: 2, alignItems: 'center' }}>
                    <Text style={{ color: c.onDanger, fontSize: 12, fontWeight: '800' }}>{k.numri}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        {gabimVeprimi ? (
          <Pressable onPress={() => setGabimVeprimi(null)} accessibilityRole="button" accessibilityLabel={t('m5_close')} style={{ padding: 12, paddingBottom: 0 }}>
            <GabimiNeDritare teksti={gabimVeprimi} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }}>{faqja}</View>
      </View>
      {gjere ? null : <ShiritiPoshte skedat={skedat} aktive={skeda} onZgjidh={(k) => setSkeda(k as Skeda)} />}

      {pacienti ? (
        <DritarjaEPacientit
          id={pacienti}
          onMbyll={() => setPacienti(null)}
          onCakto={(k, meTermin) => {
            setPacienti(null);
            setCaktimi({ klienti: k, meTermin });
          }}
          onHapViziten={(v) => {
            setPacienti(null);
            setVizita(v);
          }}
          onNdryshim={ndryshoi}
        />
      ) : null}
      {caktimi && dita ? (
        <DritarjaECaktimit
          fillimi={caktimi}
          dita={dita}
          onMbyll={() => setCaktimi(null)}
          onKryer={() => {
            setCaktimi(null);
            ndryshoi();
          }}
        />
      ) : null}
      {vizita && dita ? (
        <DritarjaEVizites
          key={vizita.id}
          vizita={dita.vizitat.find((v) => v.id === vizita.id) ?? vizita}
          dita={dita}
          onMbyll={() => setVizita(null)}
          onVeprim={bejVeprimin}
          onPaguaj={hapPagesen}
          onNdryshim={ndryshoi}
        />
      ) : null}
      {pagesa ? (
        <DritarjaEPageses
          key={pagesa.id}
          vizita={pagesa}
          emriIm={emri}
          onMbyll={() => setPagesa(null)}
          onNdryshim={ndryshoi}
          onPaqarte={() => {
            setPagesa(null);
            setGabimVeprimi(t('m33_pay_unknown'));
            ndryshoi();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
