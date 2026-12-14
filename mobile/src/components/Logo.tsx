import { Platform, View, type ViewStyle } from 'react-native';

/** Gradient si sfond: CSS ne web, experimental_backgroundImage ne native. */
function gradient(v: string): ViewStyle {
  return (Platform.OS === 'web' ? { backgroundImage: v } : { experimental_backgroundImage: v }) as ViewStyle;
}

/**
 * Logoja e HospitalFlow One: pllake me gradient blu -> gurkali,
 * shkronja "H" e spitalit ne qender dhe nje shenje "kryer" (One Click)
 * ne kendin poshte djathtas. Vizatohet me View (pa librari ikonash),
 * ne permasa te shkallezuara nga nje rrjet 52 x 52.
 */
export function Logo({ size = 52 }: { size?: number }) {
  const k = size / 52;
  const px = (v: number) => v * k;
  const meShenje = size >= 40;

  const lartesia = 26; // lartesia e shkronjes H
  const shtylla = 7.5; // trashesia e vijave te H
  const fillimi = (52 - lartesia) / 2;

  return (
    <View style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel="HospitalFlow One">
      <View
        style={[
          {
            width: size,
            height: size,
            borderRadius: px(16),
            backgroundColor: '#2A7BC4',
            overflow: 'hidden',
            borderWidth: Math.max(1, px(1)),
            borderColor: 'rgba(255,255,255,0.25)',
          },
          gradient('linear-gradient(135deg, #3A8DFF 0%, #2A7BC4 45%, #17B39A 100%)'),
        ]}
      >
        {/* Shkelqimi lart majtas */}
        <View
          style={{
            position: 'absolute',
            left: px(-14),
            top: px(-18),
            width: px(46),
            height: px(46),
            borderRadius: px(23),
            backgroundColor: 'rgba(255,255,255,0.18)',
          }}
        />
        {/* Unaza e bute pas shkronjes */}
        <View
          style={{
            position: 'absolute',
            left: px(8),
            top: px(8),
            width: px(36),
            height: px(36),
            borderRadius: px(18),
            borderWidth: Math.max(1, px(1.5)),
            borderColor: 'rgba(255,255,255,0.28)',
          }}
        />
        {/* Shkronja "H" - shenja nderkombetare e spitalit */}
        {[fillimi, 52 - fillimi - shtylla].map((left) => (
          <View
            key={left}
            style={{
              position: 'absolute',
              left: px(left),
              top: px(fillimi),
              width: px(shtylla),
              height: px(lartesia),
              borderRadius: px(2.5),
              backgroundColor: '#FFFFFF',
            }}
          />
        ))}
        <View
          style={{
            position: 'absolute',
            left: px(fillimi + shtylla - 1),
            top: px((52 - shtylla) / 2),
            width: px(52 - 2 * fillimi - 2 * shtylla + 2),
            height: px(shtylla),
            backgroundColor: '#FFFFFF',
          }}
        />
      </View>

      {/* Shenja "kryer" (One Click) */}
      {meShenje ? (
        <View
          style={{
            position: 'absolute',
            right: px(-5),
            bottom: px(-5),
            width: px(20),
            height: px(20),
            borderRadius: px(10),
            backgroundColor: '#9FE1CB',
            borderWidth: px(2.5),
            borderColor: '#FFFFFF',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: px(8),
              height: px(4.5),
              borderLeftWidth: px(2),
              borderBottomWidth: px(2),
              borderColor: '#0F5C4A',
              transform: [{ rotate: '-45deg' }],
              marginTop: px(-1.5),
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
