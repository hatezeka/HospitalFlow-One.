import { Pressable, StyleSheet } from 'react-native';

import { Ikona } from '@/components/Ikona';

import { useTema } from './tema';

/** Celesi diell / hene per te nderruar light dhe dark mode. */
export function ButoniTemes({ mbiSfondTeErret = false }: { mbiSfondTeErret?: boolean }) {
  const { eErret, ndrysho, c } = useTema();

  return (
    <Pressable
      onPress={ndrysho}
      accessibilityRole="switch"
      accessibilityState={{ checked: eErret }}
      accessibilityLabel={eErret ? 'Dark mode' : 'Light mode'}
      hitSlop={12}
      style={({ pressed }) => [
        s.button,
        mbiSfondTeErret
          ? { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'transparent' }
          : { backgroundColor: c.surface, borderColor: c.border },
        pressed && s.pressed,
      ]}
    >
      <Ikona emri={eErret ? 'hena' : 'diell'} ngjyra={mbiSfondTeErret ? '#FFFFFF' : c.text} madhesia={17} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: {
    // UX04: 44 px edhe ne web (hitSlop nuk vlen atje).
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
});
