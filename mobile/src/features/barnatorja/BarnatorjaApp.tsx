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
import { GJERE } from '../recepsioni/faqet';
import { merrRadhen } from './api';
import { FaqjaERadhes } from './Radha';
import { FaqjaEStokut } from './Stoku';

type Skeda = 'radha' | 'stoku' | 'profili';

/**
 * M35: aplikacioni i barnatores se spitalit. Merr urdhrat e terapise qe shkruan mjeku,
 * i pergatit dhe ia dergon repartit; infermierja konfirmon marrjen.
 * Nuk hap kartela, raporte ose diagnoza; lejet dhe statuset i vendos serveri.
 */
export default function BarnatorjaApp(p: { emri: string; onDil: () => void }) {
  return (
    <TemaERolit roli="barnatore">
      <Paneli {...p} />
    </TemaERolit>
  );
}

function Paneli({ emri, onDil }: { emri: string; onDil: () => void }) {
  const { c } = useTema();
  const { t } = useGjuha();
  const gjere = useWindowDimensions().width >= GJERE;
  const [skeda, setSkeda] = useState<Skeda>('radha');
  const radha = useLeximi(() => merrRadhen(), 'radha');
  const [versioni, setVersioni] = useState(0);
  const { rifresko } = radha;
  const ndryshoi = useCallback(() => {
    rifresko();
    setVersioni((n) => n + 1);
  }, [rifresko]);
  useNdryshimeLive([{ tabela: 'furnizimet_e_terapise' }], ndryshoi);

  const presin = radha.data?.filter((f) => f.statusi === 'KERKUAR').length ?? 0;
  const skedat: SkedaEShiritit[] = [
    { celesi: 'radha', label: t('m35_tab_queue'), ikona: 'barnatorja', numri: presin || undefined },
    { celesi: 'stoku', label: t('m35_tab_stock'), ikona: 'stoku' },
    { celesi: 'profili', label: t('m6_tab_profile'), ikona: 'rregullime' },
  ];

  const faqja =
    skeda === 'stoku' ? (
      <FaqjaEStokut versioni={versioni} onNdryshim={ndryshoi} />
    ) : skeda === 'profili' ? (
      <FaqjaEProfilit emri={emri} roli={t('m35_role')} inicialet={inicialetE(emri, 'BA')} onDil={onDil} />
    ) : (
      <FaqjaERadhes
        lista={radha.data}
        gabim={radha.gabim}
        dukeRifreskuar={radha.dukeRifreskuar}
        rifresko={ndryshoi}
        versioni={versioni}
      />
    );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: c.background, flexDirection: gjere ? 'row' : 'column' }}
    >
      {gjere ? (
        <View style={{ width: 232, backgroundColor: c.surface, borderRightWidth: 1, borderRightColor: c.border, padding: 14, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 10, marginBottom: 8 }}>
            <Logo size={32} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }}>HospitalFlow One</Text>
              <Text style={{ color: c.textMuted, fontSize: 13 }}>{t('m35_role')}</Text>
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
                <Text style={{ flex: 1, color: aktiv ? c.accent : c.text, fontSize: 15, fontWeight: aktiv ? '800' : '600' }}>
                  {k.label}
                </Text>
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
      <View style={{ flex: 1 }}>{faqja}</View>
      {gjere ? null : <ShiritiPoshte skedat={skedat} aktive={skeda} onZgjidh={(k) => setSkeda(k as Skeda)} />}
    </SafeAreaView>
  );
}
