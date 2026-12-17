import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useStiletEKarteles } from '../kartela/stilet';
import { femijet, type Lokacioni } from './api';
import { ZONA_E_PREKJES } from '@/tema/tema';

/**
 * Zgjedhja e vendit nga hierarkia: ndertesa → kati → reparti → dhoma.
 * Cdo nivel nen spitalin mund te zgjidhet si destinacion.
 */
export function ZgjedhesiIVendit({
  lokacionet,
  vlera,
  onZgjidh,
}: {
  lokacionet: readonly Lokacioni[];
  vlera: string | null;
  onZgjidh: (id: string | null) => void;
}) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const sipasId = useMemo(() => new Map(lokacionet.map((l) => [l.id, l])), [lokacionet]);
  const rrenja = useMemo(() => lokacionet.find((l) => l.lloji === 'SPITALI') ?? null, [lokacionet]);
  // Niveli qe po shfletohet: femijet e tij shfaqen si zgjedhje.
  const [prindi, setPrindi] = useState<string | null>(null);
  const aktuali = prindi ?? rrenja?.id ?? null;

  const rruga: Lokacioni[] = [];
  for (let l = vlera ? sipasId.get(vlera) : undefined; l && l.lloji !== 'SPITALI'; l = l.prind_id ? sipasId.get(l.prind_id) : undefined) {
    rruga.unshift(l);
  }
  const lista = femijet(lokacionet, aktuali);
  const iPari = aktuali ? sipasId.get(aktuali) : undefined;

  return (
    <View style={{ gap: 6 }}>
      {rruga.length > 0 ? <Text style={s.body}>{rruga.map((l) => l.emri).join(' › ')}</Text> : null}
      <View style={s.wrap}>
        {lista.map((l) => {
          const zgjedhur = l.id === vlera;
          return (
            <Pressable
              key={l.id}
              style={[s.chip, zgjedhur && s.chipOn]}
              onPress={() => {
                onZgjidh(l.id);
                if (femijet(lokacionet, l.id).length > 0) setPrindi(l.id);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: zgjedhur }}
            >
              <Text style={[s.chipText, zgjedhur && s.chipTextOn]}>{l.emri}</Text>
            </Pressable>
          );
        })}
      </View>
      {iPari && iPari.lloji !== 'SPITALI' ? (
        <Pressable
          onPress={() => {
            setPrindi(iPari.prind_id);
            // Niveli i meparshem mbetet i zgjedhur dhe shihet mes vellezerve te tij.
            onZgjidh(iPari.id);
          }}
          accessibilityRole="button"
          hitSlop={12} style={ZONA_E_PREKJES}>
          <Text style={s.link}>‹ {t('m13_up')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
