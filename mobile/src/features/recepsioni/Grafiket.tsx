import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { useGjuha } from '@/i18n/gjuha';

import { useLeximi } from '../admin/perbashket';
import { grafikuIDites, merrDiten, shtoDite, type NumriIPacienteve } from './api';
import { KokaEFaqes, DukeLexuar, GJERE } from './faqet';
import { GabimiNeDritare } from './dritaret';
import { ButoniMeIkone, useEmriIDites, useStiletERecepsionit } from './pjeset';

/**
 * Ngjyrat e dy serive, te kontrolluara me validuesin e paletes mbi sfondin e kartes
 * (drite #FFFFFF, erret #13243A): dallohen edhe nga personat me daltonizem.
 */
const NGJYRAT = {
  drite: { erdhen: '#5146AE', priten: '#C98500' },
  erret: { erdhen: '#8A82E0', priten: '#C98500' },
};

const LARTESIA = 170;

/** Shenimet e boshtit: numra te plote, me se shumti 4 hapa. */
function hapatEBoshtit(max: number): number[] {
  const hapi = Math.max(1, Math.ceil(max / 4));
  const maja = Math.ceil(Math.max(1, max) / hapi) * hapi;
  return Array.from({ length: maja / hapi + 1 }, (_, i) => i * hapi);
}

/**
 * M34: grafiket e recepsionit. Pacientet e dites sipas ores dhe sipas mjekut.
 * Numrohen pacientet (jo vizitat): nje pacient me dy vizita numrohet nje here per dite.
 */
export function FaqjaEGrafikeve({ versioni }: { versioni: number }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const emriIDites = useEmriIDites();
  const gjere = useWindowDimensions().width >= GJERE;
  const [data, setData] = useState<string | null>(null);
  const { data: dita, gabim, dukeRifreskuar, rifresko } = useLeximi(() => merrDiten(data ?? undefined), `g|${versioni}|${data ?? ''}`);
  const ngjyrat = c.surface === '#FFFFFF' ? NGJYRAT.drite : NGJYRAT.erret;

  if (!dita) {
    return (
      <View style={s.permbajtja}>
        <DukeLexuar gabim={gabim} onProvo={rifresko} />
      </View>
    );
  }
  const g = grafikuIDites(dita);
  const bosh = g.gjithsej === 0;

  return (
    <ScrollView
      contentContainerStyle={[s.permbajtja, { width: '100%', maxWidth: 1100, alignSelf: 'center' }]}
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
    >
      <KokaEFaqes titulli={t('m34_tab_charts')} nentitulli={emriIDites(dita.data, dita.sot)}>
        <ButoniMeIkone ikona="prapa" titulli={t('m33_prev_day')} onPress={() => setData(shtoDite(dita.data, -1))} />
        <ButoniMeIkone ikona="perpara" titulli={t('m33_next_day')} onPress={() => setData(shtoDite(dita.data, 1))} />
      </KokaEFaqes>
      <GabimiNeDritare teksti={gabim} />

      <View style={[s.mbeshtjell, { gap: 12 }]}>
        {(
          [
            ['m34_patients_total', g.gjithsej],
            ['m34_arrived', g.erdhen],
            ['m34_expected', g.meTermin],
            ['m34_missed', g.nukErdhen],
          ] as const
        ).map(([emri, n]) => (
          <View key={emri} style={[s.blloku, { flexGrow: 1, flexBasis: 140, padding: 14, gap: 2 }]}>
            <Text style={s.muted}>{t(emri)}</Text>
            <Text style={{ color: c.text, fontSize: 28, fontWeight: '800' }}>{n}</Text>
          </View>
        ))}
      </View>

      {bosh ? (
        <View style={[s.blloku, { alignItems: 'center', paddingVertical: 32 }]}>
          <Text style={s.muted}>{t('m34_no_data')}</Text>
        </View>
      ) : (
        <View style={{ flexDirection: gjere ? 'row' : 'column', gap: 14, alignItems: 'stretch' }}>
          <View style={[s.blloku, gjere && { flex: 1 }]}>
            <Text style={s.titull}>{t('m34_by_hour')}</Text>
            <Legjenda ngjyrat={ngjyrat} />
            <GrafikuIOreve key={dita.data} oret={g.oret} ngjyrat={ngjyrat} />
          </View>
          <View style={[s.blloku, gjere && { flex: 1 }]}>
            <Text style={s.titull}>{t('m34_by_doctor')}</Text>
            <Legjenda ngjyrat={ngjyrat} />
            <GrafikuIMjekeve mjeket={g.mjeket} ngjyrat={ngjyrat} />
          </View>
        </View>
      )}
    </ScrollView>
  );
}

type Dy = { erdhen: string; priten: string };

function Legjenda({ ngjyrat }: { ngjyrat: Dy }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  return (
    <View style={[s.mbeshtjell, { gap: 16 }]}>
      {(['erdhen', 'priten'] as const).map((k) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: ngjyrat[k] }} />
          <Text style={{ color: c.textMuted, fontSize: 13 }}>{t(k === 'erdhen' ? 'm34_arrived' : 'm34_expected')}</Text>
        </View>
      ))}
    </View>
  );
}

const ora = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Nje shtylle per ore. Prekja (ose miu) tregon numrat e sakte te asaj ore. */
function GrafikuIOreve({ oret, ngjyrat }: { oret: ({ ora: number } & NumriIPacienteve)[]; ngjyrat: Dy }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const [zgjedhur, setZgjedhur] = useState<number | null>(null);
  const hapat = hapatEBoshtit(Math.max(...oret.map((o) => o.erdhen + o.priten)));
  const maja = hapat[hapat.length - 1];
  const h = (n: number) => (n / maja) * LARTESIA;
  const detaji = oret.find((o) => o.ora === zgjedhur) ?? null;
  const pershkrimi = (o: (typeof oret)[number]) => t('m34_bar_a11y', { emri: ora(o.ora), erdhen: o.erdhen, priten: o.priten });

  return (
    <View style={{ gap: 8 }}>
      <Text style={[s.metrika, { minHeight: 18 }]} accessibilityLiveRegion="polite">
        {detaji ? pershkrimi(detaji) : ''}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 24, height: LARTESIA }}>
          {hapat.map((n) => (
            <Text key={n} style={{ position: 'absolute', right: 6, bottom: h(n) - 8, color: c.textMuted, fontSize: 12 }}>
              {n}
            </Text>
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ height: LARTESIA }}>
            {hapat.map((n) => (
              <View key={n} style={{ position: 'absolute', left: 0, right: 0, bottom: h(n), height: 1, backgroundColor: n === 0 ? c.border : c.borderSoft }} />
            ))}
            <View style={{ flex: 1, flexDirection: 'row' }}>
              {oret.map((o) => {
                const aktiv = o.ora === zgjedhur;
                return (
                  <Pressable
                    key={o.ora}
                    onPress={() => setZgjedhur(o.ora)}
                    onHoverIn={() => setZgjedhur(o.ora)}
                    onHoverOut={() => setZgjedhur(null)}
                    accessibilityRole="button"
                    accessibilityLabel={pershkrimi(o)}
                    style={[{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }, aktiv && { backgroundColor: c.surfaceAlt }]}
                  >
                    {/* Hapesire 2 px mes segmenteve; vetem maja e shtylles rrumbullakohet. */}
                    <View style={{ width: '60%', maxWidth: 24, gap: 2 }}>
                      {o.priten > 0 ? (
                        <View style={{ height: h(o.priten), backgroundColor: ngjyrat.priten, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                      ) : null}
                      {o.erdhen > 0 ? (
                        <View
                          style={[
                            { height: h(o.erdhen) - (o.priten > 0 ? 2 : 0), backgroundColor: ngjyrat.erdhen },
                            o.priten === 0 && { borderTopLeftRadius: 4, borderTopRightRadius: 4 },
                          ]}
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={{ flexDirection: 'row', marginTop: 6 }}>
            {oret.map((o) => (
              <Text key={o.ora} style={{ flex: 1, textAlign: 'center', color: c.textMuted, fontSize: 12 }}>
                {String(o.ora).padStart(2, '0')}
              </Text>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

/** Nje shirit per mjek, me numrin e pacienteve te shkruar; mjeku qe punon pa paciente del me 0. */
function GrafikuIMjekeve({ mjeket, ngjyrat }: { mjeket: ({ id: string; emri: string } & NumriIPacienteve)[]; ngjyrat: Dy }) {
  const { s, c } = useStiletERecepsionit();
  const { t } = useGjuha();
  const max = Math.max(1, ...mjeket.map((m) => m.erdhen + m.priten));
  return (
    <View style={{ gap: 14 }}>
      {mjeket.map((m) => {
        const gjithsej = m.erdhen + m.priten;
        return (
          <View
            key={m.id}
            accessible
            accessibilityLabel={t('m34_bar_a11y', { emri: m.emri, erdhen: m.erdhen, priten: m.priten })}
            style={{ gap: 6 }}
          >
            <View style={[s.rreshti, { justifyContent: 'space-between' }]}>
              <Text style={[s.emri, { fontSize: 15, flexShrink: 1 }]}>{m.emri}</Text>
              <Text style={s.metrika}>
                {[m.erdhen ? `${t('m34_arrived')} ${m.erdhen}` : null, m.priten ? `${t('m34_expected')} ${m.priten}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, height: 14, flexDirection: 'row', gap: 2 }}>
                {(['erdhen', 'priten'] as const).map((k) =>
                  m[k] > 0 ? (
                    <View
                      key={k}
                      style={[
                        { flex: m[k], backgroundColor: ngjyrat[k] },
                        (k === 'priten' || m.priten === 0) && { borderTopRightRadius: 4, borderBottomRightRadius: 4 },
                      ]}
                    />
                  ) : null
                )}
                {max > gjithsej ? <View style={{ flex: max - gjithsej }} /> : null}
              </View>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '800', minWidth: 24, textAlign: 'right' }}>{gjithsej}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
