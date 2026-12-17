import { View } from 'react-native';
import Svg, { Circle, G, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { useGjuha } from '@/i18n/gjuha';

import type { DhomaNeSkeme } from '../dhomat/api';
import { useStiletEKarteles } from '../kartela/stilet';
import type { Lidhja, LlojiINyjes, Nyja, Pika } from './api';

// E njejta hapesire si skema e katit (M18): koordinatat 0–100 vizatohen ne 1000 x 500.
export const W = 1000;
export const H = 500;
export const px = (x: number) => (x / 100) * W;
export const py = (y: number) => (y / 100) * H;

/** Shkurtesa e llojit brenda rrethit; kuptimi jepet me tekst ne legjende dhe ne panel. */
export const SHENJA: Record<LlojiINyjes, string> = {
  KORRIDOR: '',
  DHOME: 'D',
  DERE: 'd',
  ASHENSOR: 'A',
  SHKALLE: 'S',
  HYRJE: 'H',
  RECEPSION: 'R',
  LABORATOR: 'L',
  FARMACI: 'F',
  DALJE_EMERGJENCE: 'E',
};

/**
 * M30: kanavaca e nje kati te hartes. Dhomat e skemes vizatohen zbehte si sfond; mbi to
 * lidhjet (te nderprera kur distanca eshte DEMO, te kuqe kur jane te mbyllura) dhe nyjet.
 * Nyja me lidhje drejt nje kati tjeter ka unaze te dyfishte. Rruga, kur ka, vizatohet e trashe.
 */
export function KanavacaEHartes({
  dhomat,
  nyjet,
  lidhjet,
  zgjedhur = null,
  burimi = null,
  vijat = [],
  onNyje,
  meNderkate,
}: {
  dhomat: readonly DhomaNeSkeme[];
  nyjet: readonly Nyja[];
  lidhjet: readonly Lidhja[];
  zgjedhur?: string | null;
  /** Nyja nga e cila po krijohet nje lidhje e re. */
  burimi?: string | null;
  vijat?: readonly (readonly Pika[])[];
  onNyje?: (id: string) => void;
  /** Nyjet qe kane lidhje me nje kat ose ndertese tjeter. */
  meNderkate?: ReadonlySet<string>;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const sipasId = new Map(nyjet.map((n) => [n.id, n]));

  return (
    <View style={[s.card, { padding: 6 }]}>
      <Svg width="100%" style={{ aspectRatio: W / H }} viewBox={`0 0 ${W} ${H}`} accessibilityLabel={t('m30_canvas')}>
        <Rect x={0} y={0} width={W} height={H} fill={c.background} />
        {dhomat.map((d) => (
          <G key={d.id}>
            <Rect
              x={px(d.x)}
              y={py(d.y)}
              width={px(d.gjeresia)}
              height={py(d.lartesia)}
              rx={10}
              fill={c.surfaceAlt}
              stroke={c.border}
              strokeWidth={2}
            />
            <SvgText
              x={px(d.x + d.gjeresia / 2)}
              y={py(d.y + d.lartesia / 2) + 10}
              fontSize={Math.min(30, px(d.gjeresia) / 3)}
              fill={c.textFaint}
              textAnchor="middle"
            >
              {d.kodi}
            </SvgText>
          </G>
        ))}
        {lidhjet.map((l) => {
          const a = sipasId.get(l.nga_id);
          const b = sipasId.get(l.deri_id);
          if (!a || !b) return null;
          const ngjyra = l.mbyllur ? c.danger : l.lloji === 'SHKALLE' || !l.aksesueshme ? c.warning : c.textMuted;
          return (
            <Line
              key={l.id}
              x1={px(a.x)}
              y1={py(a.y)}
              x2={px(b.x)}
              y2={py(b.y)}
              stroke={ngjyra}
              strokeWidth={l.mbyllur ? 6 : 4}
              strokeDasharray={l.demo ? '10 8' : undefined}
            />
          );
        })}
        {vijat.map((v, i) => (
          <G key={`v${i}`}>
            <Polyline
              points={v.map((p) => `${px(p.x)},${py(p.y)}`).join(' ')}
              fill="none"
              stroke={c.surface}
              strokeWidth={18}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Polyline
              points={v.map((p) => `${px(p.x)},${py(p.y)}`).join(' ')}
              fill="none"
              stroke={c.accent}
              strokeWidth={10}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </G>
        ))}
        {nyjet.map((n) => {
          const eZgjedhur = n.id === zgjedhur || n.id === burimi;
          const r = n.lloji === 'KORRIDOR' ? 9 : 16;
          const ngjyra = n.mbyllur ? c.danger : n.qasja === 'TE_GJITHE' ? c.accent : c.warning;
          return (
            <G key={n.id} onPress={onNyje ? () => onNyje(n.id) : undefined}>
              {/* Zona e prekjes me e madhe se shenja. */}
              {onNyje ? <Circle cx={px(n.x)} cy={py(n.y)} r={30} fill="transparent" /> : null}
              {meNderkate?.has(n.id) ? (
                <Circle cx={px(n.x)} cy={py(n.y)} r={r + 8} fill="none" stroke={ngjyra} strokeWidth={3} />
              ) : null}
              {eZgjedhur ? <Circle cx={px(n.x)} cy={py(n.y)} r={r + 14} fill="none" stroke={c.text} strokeWidth={5} /> : null}
              <Circle cx={px(n.x)} cy={py(n.y)} r={r} fill={n.lloji === 'KORRIDOR' ? ngjyra : c.surface} stroke={ngjyra} strokeWidth={4} />
              {SHENJA[n.lloji] ? (
                <SvgText x={px(n.x)} y={py(n.y) + 7} fontSize={20} fontWeight="700" fill={ngjyra} textAnchor="middle">
                  {SHENJA[n.lloji]}
                </SvgText>
              ) : null}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
