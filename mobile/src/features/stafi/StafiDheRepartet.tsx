import { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { PasqyraEReparteve } from "./PasqyraEReparteve";
import LicencatEStafit, { KartaELicencave } from "../licencat/LicencatEStafit";
import {
  Butoni,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  KokaEDetajit,
  njofto,
  useKontrolliILidhjes,
} from "../kujdesi/ui";
import { useLokacionet } from "../lokacionet/useLokacionet";
import {
  caktoRepartin,
  grupoSipasRepartit,
  merrStafin,
  type AnetariIStafit,
} from "./api";

const ROLET: Record<string, CelesiM5> = {
  NURSE: "m17_role_nurse",
  HEAD_NURSE: "m17_role_head_nurse",
  DOCTOR: "m17_role_doctor",
  CLEANER: "m17_role_cleaner",
};

/**
 * M17 (A8): kryeinfermierja ose administratori sheh stafin sipas repartit dhe e cakton repartin.
 * Disponueshmeria (i lire, i zene, ne pushim, jashte sherbimit) e vendos vete personi; ketu vetem shfaqet.
 */
export default function StafiDheRepartet({
  onKthehu,
  admin = false,
}: {
  onKthehu?: () => void;
  /** M22: administratori sheh edhe licencat nga Oda. */
  admin?: boolean;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const repartet = useLokacionet().filter(
    (l) => l.lloji === "REPARTI" && l.aktiv,
  );
  const [stafi, setStafi] = useState<AnetariIStafit[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);
  const [zgjedhur, setZgjedhur] = useState<AnetariIStafit | null>(null);
  const [zene, setZene] = useState(false);
  const [licencat, setLicencat] = useState(false);

  const ngarko = useCallback(
    async (heshtur = false) => {
      try {
        setStafi(await merrStafin());
        setGabim(null);
      } catch (e) {
        if (!heshtur)
          setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
      } finally {
        setRifreskim(false);
      }
    },
    [t],
  );

  useEffect(() => {
    let aktiv = true;
    merrStafin()
      .then((x) => {
        if (aktiv) setStafi(x);
      })
      .catch((e: unknown) => {
        if (aktiv)
          setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
      });
    return () => {
      aktiv = false;
    };
  }, [t]);

  const kaLidhje = useKontrolliILidhjes();
  const cakto = async (reparti: string | null) => {
    if (!kaLidhje()) return; // UX-S0 (R-03)
    if (!zgjedhur) return;
    setZene(true);
    try {
      await caktoRepartin(zgjedhur.user_id, reparti);
      setZgjedhur(null);
      await ngarko(true);
    } catch (e) {
      njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
    } finally {
      setZene(false);
    }
  };

  const emri = (a: AnetariIStafit) =>
    `${a.emri ?? ""} ${a.mbiemri ?? ""}`.trim() || t("m17_no_name");

  if (admin && licencat) return <LicencatEStafit onKthehu={() => setLicencat(false)} />;

  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={s.screen}>
      <KokaEDetajit titulli={t("m17_staff")} onKthehu={onKthehu} />
      {gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : stafi === null ? (
        <DukeNgarkuar />
      ) : (
        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={
            <RefreshControl
              refreshing={rifreskim}
              onRefresh={() => {
                setRifreskim(true);
                void ngarko(true);
              }}
            />
          }
        >
          {admin ? <KartaELicencave onHap={() => setLicencat(true)} /> : null}
          <PasqyraEReparteve />
          <Text style={s.muted}>{t("m17_staff_hint")}</Text>
          {grupoSipasRepartit(stafi).map((g) => (
            <View key={g.reparti ?? "-"} style={{ gap: 8 }}>
              <Text style={s.title}>
                {g.reparti ?? t("m17_no_ward")} · {g.anetaret.length}
              </Text>
              {g.anetaret.map((a) => {
                const jashte = a.disponueshmeria === "JASHTE_SHERBIMIT";
                return (
                  <Pressable
                    key={a.user_id}
                    onPress={() => setZgjedhur(a)}
                    accessibilityRole="button"
                    accessibilityHint={t("m17_set_ward")}
                    style={[s.card, { opacity: jashte ? 0.6 : 1 }]}
                  >
                    <Text style={s.title}>{emri(a)}</Text>
                    <View style={s.wrap}>
                      <Etiketa
                        label={ROLET[a.roli] ? t(ROLET[a.roli]) : a.roli}
                        fg={c.accent}
                        bg={c.accentSoft}
                      />
                      <Etiketa
                        label={
                          a.disponueshmeria
                            ? t(`m11_av_${a.disponueshmeria}` as CelesiM5)
                            : t("m11_av_unknown")
                        }
                        fg={c.textMuted}
                        bg={c.background}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
      )}

      <Modal
        visible={zgjedhur !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setZgjedhur(null)}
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
            <Text style={s.title}>
              {zgjedhur ? t("m17_ward_for", { emri: emri(zgjedhur) }) : ""}
            </Text>
            {repartet.length === 0 ? (
              <Text style={s.muted}>{t("m17_no_wards")}</Text>
            ) : null}
            <ScrollView
              style={{ maxHeight: 360 }}
              contentContainerStyle={{ gap: 8 }}
            >
              {repartet.map((r) => {
                const aktiv = zgjedhur?.reparti_id === r.id;
                return (
                  <Pressable
                    key={r.id}
                    disabled={zene}
                    onPress={() => void cakto(r.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: aktiv, busy: zene }}
                    style={[s.chip, aktiv && s.chipOn]}
                  >
                    <Text style={[s.chipText, aktiv && s.chipTextOn]}>
                      {r.emri}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {zgjedhur?.reparti_id ? (
              <Butoni
                titulli={t("m17_clear_ward")}
                lloji="dytesor" kerkonLidhje
                duke={zene}
                onPress={() => void cakto(null)}
              />
            ) : null}
            <Butoni
              titulli={t("m5_cancel")}
              lloji="dytesor"
              onPress={() => setZgjedhur(null)}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/** Karta e kryefaqes per kryeinfermieren. */
export function KartaEStafit({ onHap }: { onHap: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <Pressable
      onPress={onHap}
      accessibilityRole="button"
      style={[s.card, s.row, { marginHorizontal: 16, marginTop: 6 }]}
    >
      <Text style={[s.title, s.flex]}>{t("m17_staff")}</Text>
      <Text style={{ color: c.accent, fontWeight: "700" }}>›</Text>
    </Pressable>
  );
}
