import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { G, Line, Rect, Text as SvgText } from "react-native-svg";

import { useGjuha } from "@/i18n/gjuha";
import type { Ngjyrat } from "@/tema/tema";

import { useStiletEKarteles } from "../kartela/stilet";
import { Butoni, DukeNgarkuar, njofto } from "../kujdesi/ui";
import {
  kufizoPozicionin,
  merrKatet,
  merrSkemen,
  vendosPozicionin,
  type Pozicioni,
  type DhomaMeStatus,
  type DhomaNeSkeme,
  type KatiMeSkeme,
  type StatusiIDhomes,
} from "./api";

/** Ngjyra e dhomes ne skeme sipas statusit (te njejtat si ne liste). */
export const NGJYRA_E_STATUSIT: Record<
  StatusiIDhomes,
  (c: Ngjyrat) => [string, string]
> = {
  PER_PASTRIM: (c) => [c.warning, c.warningSoft],
  NE_PASTRIM: (c) => [c.info, c.infoSoft],
  PER_INSPEKTIM: (c) => [c.danger, c.dangerSoft],
  E_ZENE: (c) => [c.accent, c.accentSoft],
  E_GATSHME: (c) => [c.success, c.successSoft],
};

// Skema vizatohet ne 1000 x 500 njesi; koordinatat e serverit jane 0–100 te katit.
const W = 1000;
const H = 500;

/**
 * N4 (M18): skema e katit me ngjyren e statusit te cdo dhome. Pozicionet vijne nga serveri;
 * kur jane DEMO (jo planimetri reale), shfaqet qarte etiketa "DEMO". Prekja zgjedh dhomen.
 * Asnje gjurmim personash: skema tregon vetem dhomat dhe statusin e tyre.
 */
export function SkemaEKatit({
  dhomat,
  onZgjidh,
  redaktues = false,
}: {
  dhomat: readonly DhomaMeStatus[];
  onZgjidh: (dhomaId: string) => void;
  /** M21: administratori vendos pozicionin real te dhomes (heq DEMO-n). */
  redaktues?: boolean;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [katet, setKatet] = useState<KatiMeSkeme[] | null>(null);
  const [kati, setKati] = useState<string | null>(null);
  const [skema, setSkema] = useState<{
    kati: string;
    dhomat: DhomaNeSkeme[];
  } | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifresko, setRifresko] = useState(0);
  const [redakto, setRedakto] = useState<{ id: string; kodi: string; p: Pozicioni } | null>(null);
  const [zene, setZene] = useState(false);

  useEffect(() => {
    let aktiv = true;
    merrKatet()
      .then((k) => {
        if (!aktiv) return;
        setKatet(k);
        setKati((x) => x ?? k[0]?.id ?? null);
      })
      .catch((e: unknown) => {
        if (aktiv)
          setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
      });
    return () => {
      aktiv = false;
    };
  }, [t]);

  useEffect(() => {
    if (!kati) return;
    let aktiv = true;
    merrSkemen(kati)
      .then((d) => {
        if (aktiv) setSkema({ kati, dhomat: d });
      })
      .catch((e: unknown) => {
        if (aktiv)
          setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
      });
    return () => {
      aktiv = false;
    };
  }, [kati, t, rifresko]);

  if (gabim) return <Text style={s.danger}>{gabim}</Text>;
  if (katet === null) return <DukeNgarkuar />;
  if (katet.length === 0) {
    return (
      <View style={s.card}>
        <Text style={s.title}>{t("m18_plan_none")}</Text>
        <Text style={s.muted}>{t("m18_plan_none_body")}</Text>
      </View>
    );
  }

  const statusi = new Map(dhomat.map((d) => [d.id, d.statusi]));
  const neSkeme = skema && skema.kati === kati ? skema.dhomat : null;
  const katiIZgjedhur = katet.find((k) => k.id === kati);

  return (
    <View style={{ gap: 10 }}>
      <View style={s.wrap}>
        {katet.map((k) => (
          <Pressable
            key={k.id}
            style={[s.chip, k.id === kati && s.chipOn]}
            onPress={() => setKati(k.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: k.id === kati }}
          >
            <Text style={[s.chipText, k.id === kati && s.chipTextOn]}>
              {k.emri}
            </Text>
          </Pressable>
        ))}
      </View>
      {katiIZgjedhur?.demo ? (
        <View
          style={[
            s.card,
            { backgroundColor: c.warningSoft, borderColor: c.warning },
          ]}
        >
          <Text style={[s.title, { color: c.warning }]}>
            {t("m18_plan_demo")}
          </Text>
          <Text style={s.muted}>{t("m18_plan_demo_body")}</Text>
        </View>
      ) : null}
      {neSkeme === null ? (
        <DukeNgarkuar />
      ) : (
        <View style={[s.card, { padding: 6 }]}>
          <Svg
            width="100%"
            style={{ aspectRatio: W / H }}
            viewBox={`0 0 ${W} ${H}`}
            accessibilityLabel={t("m18_plan")}
          >
            {/* Korridori */}
            <Rect
              x={0}
              y={H * 0.42}
              width={W}
              height={H * 0.16}
              fill={c.background}
            />
            <Line
              x1={20}
              y1={H / 2}
              x2={W - 20}
              y2={H / 2}
              stroke={c.border}
              strokeDasharray="12 10"
              strokeWidth={3}
            />
            {neSkeme.map((d) => {
              const st = statusi.get(d.id);
              const [fg, bg] = st
                ? NGJYRA_E_STATUSIT[st](c)
                : [c.textMuted, c.surfaceAlt];
              const x = (d.x / 100) * W;
              const y = (d.y / 100) * H;
              const w = (d.gjeresia / 100) * W;
              const h = (d.lartesia / 100) * H;
              return (
                <G
                  key={d.id}
                  onPress={() => {
                    onZgjidh(d.id);
                    if (redaktues)
                      setRedakto({ id: d.id, kodi: d.kodi, p: { x: d.x, y: d.y, gjeresia: d.gjeresia, lartesia: d.lartesia } });
                  }}
                >
                  <Rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={10}
                    fill={bg}
                    stroke={fg}
                    strokeWidth={4}
                  />
                  <SvgText
                    x={x + w / 2}
                    y={y + h / 2 + 12}
                    fontSize={Math.min(36, w / 3)}
                    fontWeight="700"
                    fill={fg}
                    textAnchor="middle"
                  >
                    {d.kodi}
                  </SvgText>
                </G>
              );
            })}
          </Svg>
        </View>
      )}
      {redaktues && redakto ? (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.title}>{t("m20_plan_edit", { kodi: redakto.kodi })}</Text>
          <Text style={s.faint}>{t("m20_plan_edit_hint")}</Text>
          {(
            [
              ["x", "m20_plan_x"],
              ["y", "m20_plan_y"],
              ["gjeresia", "m20_plan_w"],
              ["lartesia", "m20_plan_h"],
            ] as const
          ).map(([k, l]) => (
            <View key={k} style={[s.row, { gap: 8 }]}>
              <Text style={[s.body, s.flex]}>
                {t(l)}: {redakto.p[k]}
              </Text>
              {[-5, -1, 1, 5].map((h) => (
                <Pressable
                  key={h}
                  style={s.chip}
                  accessibilityRole="button"
                  accessibilityLabel={`${t(l)} ${h > 0 ? "+" : ""}${h}`}
                  onPress={() =>
                    setRedakto((x) => (x ? { ...x, p: kufizoPozicionin({ ...x.p, [k]: x.p[k] + h }) } : x))
                  }
                >
                  <Text style={s.chipText}>{h > 0 ? `+${h}` : h}</Text>
                </Pressable>
              ))}
            </View>
          ))}
          <Butoni
            titulli={t("m20_plan_save")}
            duke={zene}
            onPress={async () => {
              setZene(true);
              try {
                await vendosPozicionin(redakto.id, redakto.p);
                setRedakto(null);
                setRifresko((n) => n + 1);
                njofto(t("m20_plan_saved"));
              } catch (e) {
                njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
              } finally {
                setZene(false);
              }
            }}
          />
        </View>
      ) : null}
      <View style={s.wrap}>
        {(Object.keys(NGJYRA_E_STATUSIT) as StatusiIDhomes[]).map((k) => {
          const [fg, bg] = NGJYRA_E_STATUSIT[k](c);
          return (
            <View key={k} style={[s.row, { gap: 6 }]}>
              <View
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 4,
                  backgroundColor: bg,
                  borderColor: fg,
                  borderWidth: 2,
                }}
              />
              <Text style={s.faint}>{t(`m18_legend_${k}`)}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
