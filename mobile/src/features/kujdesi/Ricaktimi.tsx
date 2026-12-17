import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { infermieretPerRicaktim, type InfermierjaPerRicaktim } from "./api";
import { Butoni } from "./ui";

/**
 * M17 (A5): kryeinfermierja zgjedh kujt t'ia kaloje nje kerkese ose detyre.
 * Lista vjen nga serveri (vetem emri, disponueshmeria dhe reparti). `zgjidh()` kthen id-ne ose null.
 */
export function useRicaktimi() {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [hapur, setHapur] = useState(false);
  const [lista, setLista] = useState<InfermierjaPerRicaktim[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [perjashto, setPerjashto] = useState<string | null>(null);
  const zgjidhja = useRef<((id: string | null) => void) | null>(null);

  const zgjidh = useCallback(
    (aktualja?: string | null) =>
      new Promise<string | null>((resolve) => {
        zgjidhja.current = resolve;
        setPerjashto(aktualja ?? null);
        setLista(null);
        setGabim(null);
        setHapur(true);
        infermieretPerRicaktim()
          .then(setLista)
          .catch((e: unknown) =>
            setGabim(e instanceof Error ? e.message : t("m5_load_failed")),
          );
      }),
    [t],
  );

  const mbyll = (id: string | null) => {
    zgjidhja.current?.(id);
    zgjidhja.current = null;
    setHapur(false);
  };

  const dritarja = (
    <Modal
      visible={hapur}
      transparent
      animationType="fade"
      onRequestClose={() => mbyll(null)}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.45)",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <View style={[s.card, { maxHeight: "80%", gap: 10 }]}>
          <Text style={s.title}>{t("m17_reassign_to")}</Text>
          <Text style={s.faint}>{t("m17_reassign_hint")}</Text>
          {gabim ? (
            <Text style={s.danger}>{gabim}</Text>
          ) : lista === null ? (
            <ActivityIndicator color={c.accent} />
          ) : (
            <ScrollView
              style={{ maxHeight: 360 }}
              contentContainerStyle={{ gap: 8 }}
            >
              {lista
                .filter((x) => x.user_id !== perjashto)
                .map((x) => {
                  const jashte = x.disponueshmeria === "JASHTE_SHERBIMIT";
                  return (
                    <Pressable
                      key={x.user_id}
                      onPress={() => mbyll(x.user_id)}
                      accessibilityRole="button"
                      style={[s.card, { opacity: jashte ? 0.55 : 1 }]}
                    >
                      <Text style={s.title}>{x.emri}</Text>
                      <Text style={s.faint}>
                        {x.disponueshmeria
                          ? t(`m11_av_${x.disponueshmeria}` as CelesiM5)
                          : t("m11_av_unknown")}
                        {x.reparti ? ` · ${x.reparti}` : ""}
                      </Text>
                    </Pressable>
                  );
                })}
            </ScrollView>
          )}
          <Butoni
            titulli={t("m5_cancel")}
            lloji="dytesor"
            onPress={() => mbyll(null)}
          />
        </View>
      </View>
    </Modal>
  );

  return { zgjidh, dritarja };
}
