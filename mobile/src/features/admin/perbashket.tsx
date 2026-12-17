import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { useLokacionet } from "../lokacionet/useLokacionet";
import type { Periudha } from "./api";

/**
 * Leximi i nje burimi me gjendjet ngarkim / gabim / rifreskim. Celesi ndryshon
 * kur ndryshojne filtrat; `rifresko` e lexon perseri (pull-to-refresh, live).
 */
export function useLeximi<T>(lexo: () => Promise<T>, celesi: string) {
  const [gjendja, setGjendja] = useState<{ prova: number; data: T | null; gabim: string | null }>({
    prova: -1,
    data: null,
    gabim: null,
  });
  const [prova, setProva] = useState(0);
  const lexoRef = useRef(lexo);
  useEffect(() => {
    lexoRef.current = lexo;
  }, [lexo]);

  useEffect(() => {
    let aktiv = true;
    lexoRef
      .current()
      .then((data) => aktiv && setGjendja({ prova, data, gabim: null }))
      .catch((e: unknown) => {
        if (!aktiv) return;
        const mesazhi = e instanceof Error ? e.message : String(e);
        setGjendja((g) => ({ prova, data: g.data, gabim: mesazhi }));
      });
    return () => {
      aktiv = false;
    };
  }, [celesi, prova]);

  const rifresko = useCallback(() => setProva((n) => n + 1), []);
  return {
    data: gjendja.data,
    gabim: gjendja.gabim,
    /** Leximi i pare (pa te dhena ende). */
    dukeNgarkuar: gjendja.data === null && gjendja.gabim === null,
    /** Rifreskim i kerkuar qe ende nuk ka mbaruar. */
    dukeRifreskuar: gjendja.data !== null && gjendja.prova !== prova,
    rifresko,
  };
}

/** Repartet aktive te spitalit (per filtrat). */
export function useRepartet() {
  const lokacionet = useLokacionet();
  return useMemo(
    () =>
      lokacionet
        .filter((l) => l.lloji === "REPARTI")
        .sort((a, b) => a.emri.localeCompare(b.emri))
        .map((l) => ({ id: l.id, emri: l.emri })),
    [lokacionet]
  );
}

export function Cipat<T extends string | null>({
  vlera,
  opsionet,
  onNdrysho,
}: {
  vlera: T;
  opsionet: readonly { value: T; label: string }[];
  onNdrysho: (v: T) => void;
}) {
  const { s } = useStiletEKarteles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
      {opsionet.map((o) => {
        const aktiv = o.value === vlera;
        return (
          <Pressable
            key={o.value ?? "null"}
            onPress={() => onNdrysho(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: aktiv }}
            style={[s.chip, aktiv && s.chipOn]}
          >
            <Text style={[s.chipText, aktiv && s.chipTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function FiltriIRepartit({ vlera, onNdrysho }: { vlera: string | null; onNdrysho: (v: string | null) => void }) {
  const { t } = useGjuha();
  const repartet = useRepartet();
  if (repartet.length === 0) return null;
  return (
    <Cipat
      vlera={vlera}
      opsionet={[{ value: null, label: t("m23_all_wards") }, ...repartet.map((r) => ({ value: r.id, label: r.emri }))]}
      onNdrysho={onNdrysho}
    />
  );
}

export function ZgjedhesiIPeriudhes({ vlera, onNdrysho }: { vlera: Periudha; onNdrysho: (v: Periudha) => void }) {
  const { t } = useGjuha();
  const opsionet: { value: Periudha; label: string }[] = [
    { value: "sot", label: t("m23_p_today") },
    { value: "7d", label: t("m23_p_7d") },
    { value: "30d", label: t("m23_p_30d") },
    { value: "gjitha", label: t("m23_p_all") },
  ];
  return <Cipat vlera={vlera} opsionet={opsionet} onNdrysho={onNdrysho} />;
}

export type Toni = "normal" | "rrezik" | "kujdes" | "mire";

/** Karte me nje numer real nga serveri; e prekshme kur ka ekran me detaje. */
export function KartaENumrit({
  vlera,
  label,
  nen,
  toni = "normal",
  onPress,
}: {
  vlera: number | string;
  label: string;
  nen?: string;
  toni?: Toni;
  onPress?: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const ngjyra =
    toni === "rrezik" ? c.danger : toni === "kujdes" ? c.warning : toni === "mire" ? c.success : c.text;
  const permbajtja = (
    <>
      <Text style={[s.statNum, { color: ngjyra }]}>{vlera}</Text>
      <Text style={s.muted} numberOfLines={2}>
        {label}
      </Text>
      {nen ? <Text style={s.faint}>{nen}</Text> : null}
    </>
  );
  const stili = [s.stat, { flexBasis: "30%" as const, minWidth: 130 }, toni === "rrezik" && { borderColor: c.danger }];
  if (!onPress) return <View style={stili}>{permbajtja}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${vlera}`} style={stili}>
      {permbajtja}
    </Pressable>
  );
}

export function Grupi({ titulli, children }: { titulli: CelesiM5; children: React.ReactNode }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.section}>{t(titulli)}</Text>
      <View style={[s.wrap, { gap: 8 }]}>{children}</View>
    </View>
  );
}

/** "Perditesuar 10:42 · live" */
export function KohaELeximit({ iso }: { iso: string | null | undefined }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  if (!iso) return null;
  const d = new Date(iso);
  const ora = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return <Text style={s.faint}>{t("m23_updated_at", { ora })}</Text>;
}
