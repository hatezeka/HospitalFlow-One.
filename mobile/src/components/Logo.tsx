import { View } from 'react-native';

/**
 * Logoja e HospitalFlow One: nderteste spitali me kryq lart,
 * kater dritare dhe dere mint. Vizatohet me View (pa librari ikonash),
 * ne permasa te shkallezuara nga nje rrjet 52 x 52.
 */
export function Logo({ size = 52 }: { size?: number }) {
  const k = size / 52;
  const px = (v: number) => v * k;

  const blu = '#3276A9';
  const mint = '#9FE1CB';

  const dritare = [
    { left: 17, top: 21 },
    { left: 30, top: 21 },
    { left: 17, top: 30 },
    { left: 30, top: 30 },
  ];

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: px(15),
        backgroundColor: blu,
        overflow: 'hidden',
      }}
      accessibilityRole="image"
      accessibilityLabel="HospitalFlow One"
    >
      {/* Trupi i nderteses */}
      <View
        style={{
          position: 'absolute',
          left: px(13),
          top: px(16),
          width: px(26),
          height: px(26),
          borderRadius: px(3),
          backgroundColor: '#FFFFFF',
        }}
      />
      {/* Kulla me kryq */}
      <View
        style={{
          position: 'absolute',
          left: px(21),
          top: px(9),
          width: px(10),
          height: px(10),
          borderRadius: px(2),
          backgroundColor: '#FFFFFF',
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: px(24.5),
          top: px(11),
          width: px(3),
          height: px(6),
          backgroundColor: blu,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: px(23),
          top: px(12.5),
          width: px(6),
          height: px(3),
          backgroundColor: blu,
        }}
      />
      {/* Dritaret */}
      {dritare.map((d) => (
        <View
          key={`${d.left}-${d.top}`}
          style={{
            position: 'absolute',
            left: px(d.left),
            top: px(d.top),
            width: px(5),
            height: px(5),
            borderRadius: px(1),
            backgroundColor: blu,
          }}
        />
      ))}
      {/* Dera */}
      <View
        style={{
          position: 'absolute',
          left: px(23),
          top: px(33),
          width: px(6),
          height: px(9),
          borderRadius: px(1),
          backgroundColor: mint,
        }}
      />
    </View>
  );
}
