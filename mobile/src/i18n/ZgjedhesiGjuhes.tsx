import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Ikona } from '@/components/Ikona';
import { Radius } from '@/constants/theme';
import { useTema, type Ngjyrat } from '@/tema/tema';

import { useGjuha } from './gjuha';
import { GJUHET } from './teksti';

/**
 * Zgjedhesi i gjuhes: nje buton i vogel (per sfond navy) ose nje rresht i plote
 * (te Rregullimet / Profili) qe hap listen vertikale me te gjitha gjuhet.
 */
export function ZgjedhesiGjuhes({
  mbiSfondTeErret = false,
  pamja = 'buton',
}: {
  mbiSfondTeErret?: boolean;
  /** "rresht": fushe e plote me emrin e gjuhes aktuale, si nje liste zgjedhjeje. */
  pamja?: 'buton' | 'rresht';
}) {
  const { gjuha, ndrysho } = useGjuha();
  const { c } = useTema();
  const s = useMemo(() => krijoStilet(c), [c]);
  const [hapur, setHapur] = useState(false);
  const [kerko, setKerko] = useState('');
  const aktuale = GJUHET.find((g) => g.kodi === gjuha) ?? GJUHET[0];

  const fjala = kerko.trim().toLowerCase();
  const teFiltruara = fjala
    ? GJUHET.filter((g) =>
        [g.emri, g.shqip, g.shkurt].some((v) => v.toLowerCase().includes(fjala))
      )
    : GJUHET;

  const mbyll = () => {
    setHapur(false);
    setKerko('');
  };

  return (
    <>
      {pamja === 'rresht' ? (
        <Pressable
          style={({ pressed }) => [s.field, pressed && s.pressed]}
          onPress={() => setHapur(true)}
          accessibilityRole="button"
          accessibilityLabel={`Gjuha: ${aktuale.emri}`}
        >
          <View style={[s.code, s.codeActive]}>
            <Text style={[s.codeText, s.codeTextActive]}>{aktuale.shkurt}</Text>
          </View>
          <View style={s.names}>
            <Text style={s.name}>{aktuale.emri}</Text>
            {aktuale.kodi !== 'sq' ? <Text style={s.nameSq}>{aktuale.shqip}</Text> : null}
          </View>
          <Text style={s.chevron}>▾</Text>
        </Pressable>
      ) : (
        <Pressable
          style={({ pressed }) => [s.button, !mbiSfondTeErret && s.buttonLight, pressed && s.pressed]}
          onPress={() => setHapur(true)}
          accessibilityRole="button"
          accessibilityLabel={`Gjuha: ${aktuale.emri}`}
          hitSlop={12}
        >
          <Ikona emri="gjuha" madhesia={15} ngjyra={mbiSfondTeErret ? '#FFFFFF' : c.text} />
          <Text style={[s.buttonText, !mbiSfondTeErret && s.buttonTextLight]}>{aktuale.shkurt} ▾</Text>
        </Pressable>
      )}

      <Modal visible={hapur} transparent animationType="fade" onRequestClose={mbyll}>
        <View style={s.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={mbyll} />
          <View style={s.sheet}>
            <View style={s.sheetTitle}>
              <Ikona emri="gjuha" madhesia={24} ngjyra={c.accent} />
            </View>
            <TextInput
              style={s.search}
              placeholder="Gjuha / Language"
              placeholderTextColor={c.placeholder}
              value={kerko}
              onChangeText={setKerko}
              autoCorrect={false}
              autoCapitalize="none"
            />
            <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
              {teFiltruara.map((g) => {
                const aktiv = g.kodi === gjuha;
                return (
                  <Pressable
                    key={g.kodi}
                    style={({ pressed }) => [s.row, aktiv && s.rowActive, pressed && s.pressed]}
                    onPress={() => {
                      ndrysho(g.kodi);
                      mbyll();
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: aktiv }}
                  >
                    <View style={[s.code, aktiv && s.codeActive]}>
                      <Text style={[s.codeText, aktiv && s.codeTextActive]}>{g.shkurt}</Text>
                    </View>
                    <View style={s.names}>
                      <Text style={[s.name, aktiv && s.nameActive]}>{g.emri}</Text>
                      {g.kodi !== 'sq' ? <Text style={s.nameSq}>{g.shqip}</Text> : null}
                    </View>
                    {aktiv ? <Text style={s.check}>✓</Text> : null}
                  </Pressable>
                );
              })}
              {teFiltruara.length === 0 ? <Text style={s.none}>—</Text> : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const krijoStilet = (c: Ngjyrat) =>
  StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  buttonLight: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  buttonTextLight: {
    color: c.text,
  },
  pressed: {
    opacity: 0.8,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  chevron: {
    fontSize: 16,
    color: c.textMuted,
    fontWeight: '700',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 47, 71, 0.45)',
    justifyContent: 'center',
    padding: 28,
  },
  sheet: {
    backgroundColor: c.surface,
    borderRadius: Radius.xl,
    padding: 14,
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
  },
  sheetTitle: {
    alignItems: 'center',
    marginBottom: 8,
  },
  search: {
    backgroundColor: c.background,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    color: c.text,
    marginBottom: 8,
  },
  list: {
    maxHeight: 420,
  },
  names: {
    flex: 1,
  },
  nameSq: {
    fontSize: 12,
    color: c.textMuted,
    marginTop: 1,
  },
  none: {
    textAlign: 'center',
    color: c.textMuted,
    paddingVertical: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: Radius.md,
  },
  rowActive: {
    backgroundColor: c.accentSoft,
  },
  code: {
    width: 38,
    height: 30,
    borderRadius: Radius.sm,
    backgroundColor: c.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeActive: {
    backgroundColor: c.accent,
  },
  codeText: {
    fontSize: 12,
    fontWeight: '800',
    color: c.textMuted,
  },
  codeTextActive: {
    color: c.onAccent,
  },
  name: {
    fontSize: 16,
    color: c.text,
    fontWeight: '600',
  },
  nameActive: {
    color: c.accent,
  },
  check: {
    fontSize: 16,
    fontWeight: '800',
    color: c.accent,
  },
});
