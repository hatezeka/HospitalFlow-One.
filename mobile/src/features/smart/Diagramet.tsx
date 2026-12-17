import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useTema } from '@/tema/tema';

import { maksimumi, type Kolona } from './grafiket';

const LARTESIA = 120;

/**
 * Diagram me kolona per nje seri te vetme ne kohe (p.sh. 7 dite). Nje ngjyre,
 * vija baze e lehte, vlera mbi kolonat qe kane vlere; prekja e nje kolone tregon
 * daten dhe vleren ne rreshtin siper (ne vend te tooltip-it te miut).
 */
export function GrafikuIKolonave({
  kolonat,
  udhezimi,
  pershkrimi,
}: {
  kolonat: readonly Kolona[];
  /** Teksti kur nuk eshte zgjedhur asnje kolone. */
  udhezimi: string;
  /** Teksti per kolonen e zgjedhur, p.sh. "17.12: 2". */
  pershkrimi: (k: Kolona) => string;
}) {
  const { c } = useTema();
  const [zgjedhur, setZgjedhur] = useState<string | null>(null);
  const max = maksimumi(kolonat.map((k) => k.vlera));
  const aktive = kolonat.find((k) => k.celesi === zgjedhur) ?? null;

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: aktive ? c.text : c.textMuted, fontSize: 13, fontWeight: aktive ? '700' : '400' }}>
        {aktive ? pershkrimi(aktive) : udhezimi}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: LARTESIA + 18 }}>
        {kolonat.map((k) => {
          const h = Math.round((k.vlera / max) * LARTESIA);
          const eZgjedhur = k.celesi === zgjedhur;
          return (
            <Pressable
              key={k.celesi}
              onPress={() => setZgjedhur(eZgjedhur ? null : k.celesi)}
              accessibilityRole="button"
              accessibilityLabel={pershkrimi(k)}
              accessibilityState={{ selected: eZgjedhur }}
              style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }}
            >
              {k.vlera > 0 ? (
                <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: '700', marginBottom: 3 }}>{k.vlera}</Text>
              ) : null}
              <View
                style={{
                  width: '72%',
                  maxWidth: 34,
                  height: Math.max(h, k.vlera > 0 ? 4 : 2),
                  borderTopLeftRadius: k.vlera > 0 ? 4 : 0,
                  borderTopRightRadius: k.vlera > 0 ? 4 : 0,
                  backgroundColor: k.vlera > 0 ? c.accent : c.borderSoft,
                  opacity: zgjedhur && !eZgjedhur ? 0.45 : 1,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: 1, backgroundColor: c.border, marginTop: -8 }} />
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {kolonat.map((k) => (
          <Text key={k.celesi} style={{ flex: 1, textAlign: 'center', color: c.textMuted, fontSize: 12 }}>
            {k.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

/**
 * Lista me shirita horizontale: emri dhe numri gjithmone te shkruar (identiteti
 * nuk varet nga ngjyra), gjatesia e shiritit tregon madhesine.
 */
export function ListaEShiritave({ rreshtat }: { rreshtat: readonly { celesi: string; label: string; vlera: number }[] }) {
  const { c } = useTema();
  const max = maksimumi(rreshtat.map((r) => r.vlera));
  return (
    <View style={{ gap: 10 }}>
      {rreshtat.map((r) => (
        <View key={r.celesi} accessible accessibilityLabel={`${r.label}: ${r.vlera}`} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ color: c.text, fontSize: 14, flex: 1 }}>{r.label}</Text>
            <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>{r.vlera}</Text>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: c.background, overflow: 'hidden' }}>
            {r.vlera > 0 ? (
              <View
                style={{
                  width: `${(r.vlera / max) * 100}%`,
                  height: '100%',
                  borderRadius: 4,
                  backgroundColor: c.accent,
                }}
              />
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}
