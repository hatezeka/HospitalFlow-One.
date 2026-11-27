import { Pressable, StyleSheet, Text } from 'react-native';

import { useTema } from './tema';

/** Celesi ☀ / ☾ per te nderruar light dhe dark mode. */
export function ButoniTemes({ mbiSfondTeErret = false }: { mbiSfondTeErret?: boolean }) {
  const { eErret, ndrysho, c } = useTema();

  return (
    <Pressable
      onPress={ndrysho}
      accessibilityRole="switch"
      accessibilityState={{ checked: eErret }}
      accessibilityLabel={eErret ? 'Dark mode' : 'Light mode'}
      hitSlop={6}
      style={({ pressed }) => [
        s.button,
        mbiSfondTeErret
          ? { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'transparent' }
          : { backgroundColor: c.surface, borderColor: c.border },
        pressed && s.pressed,
      ]}
    >
      <Text style={[s.icon, { color: mbiSfondTeErret ? '#FFFFFF' : c.text }]}>
        {eErret ? '☾' : '☀'}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: {
    width: 36,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    fontSize: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
