import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { Butoni, DukeNgarkuar, Etiketa, Gabim, KokaEDetajit, njofto } from "../kujdesi/ui";
import {
  hiqLicencen,
  lexoDaten,
  merrLicencatEStafit,
  shfaqDaten,
  vendosLicencen,
  type LicencaEStafit,
  type StatusiILicences,
} from "./api";

const ROLET: Record<string, CelesiM5> = {
  NURSE: "m17_role_nurse",
  HEAD_NURSE: "m17_role_head_nurse",
  DOCTOR: "m17_role_doctor",
  PHARMACIST: "m35_role",
};

const STATUSET: Record<StatusiILicences, CelesiM5> = {
  E_VLEFSHME: "m22_st_valid",
  SKADON: "m22_st_expiring",
  SKADUAR: "m22_st_expired",
  MUNGON: "m22_st_missing",
  NUK_KERKOHET: "m22_st_valid",
};

/**
 * M22: administratori fut licencen e mjekut ose te infermieres pasi e ka
 * kontrolluar me Oden. Aplikacioni nuk e verifikon vete numrin; serveri vetem
 * e ruan, kontrollon afatin dhe nuk lejon te njejtin numer te dy persona.
 */
export default function LicencatEStafit({ onKthehu }: { onKthehu?: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [lista, setLista] = useState<LicencaEStafit[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);
  const [zgjedhur, setZgjedhur] = useState<LicencaEStafit | null>(null);
  const [numri, setNumri] = useState("");
  const [data, setData] = useState("");
  const [gabimForme, setGabimForme] = useState<string | null>(null);
  const [heqja, setHeqja] = useState(false);
  const [zene, setZene] = useState(false);

  const ngarko = useCallback(async () => {
    try {
      setLista(await merrLicencatEStafit());
      setGabim(null);
    } catch (e) {
      setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
    } finally {
      setRifreskim(false);
    }
  }, [t]);

  useEffect(() => {
    let aktiv = true;
    merrLicencatEStafit()
      .then((x) => {
        if (aktiv) setLista(x);
      })
      .catch((e: unknown) => {
        if (aktiv) setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
      });
    return () => {
      aktiv = false;
    };
  }, [t]);

  const hap = (l: LicencaEStafit) => {
    setZgjedhur(l);
    setNumri(l.demo ? "" : (l.numri ?? ""));
    setData(l.demo ? "" : shfaqDaten(l.vlen_deri));
    setGabimForme(null);
    setHeqja(false);
  };

  const ruaj = async () => {
    if (!zgjedhur) return;
    const n = numri.trim();
    if (n.length < 3 || n.length > 40) return setGabimForme(t("m22_bad_number"));
    const d = lexoDaten(data);
    if (!d) return setGabimForme(t("m22_bad_date"));
    setZene(true);
    try {
      await vendosLicencen(zgjedhur.user_id, n, d);
      setZgjedhur(null);
      njofto(t("m22_saved"));
      await ngarko();
    } catch (e) {
      setGabimForme(e instanceof Error ? e.message : t("m5_something_wrong"));
    } finally {
      setZene(false);
    }
  };

  const hiq = async () => {
    if (!zgjedhur) return;
    if (!heqja) return setHeqja(true);
    setZene(true);
    try {
      await hiqLicencen(zgjedhur.user_id);
      setZgjedhur(null);
      njofto(t("m22_removed"));
      await ngarko();
    } catch (e) {
      setGabimForme(e instanceof Error ? e.message : t("m5_something_wrong"));
    } finally {
      setZene(false);
    }
  };

  const ngjyra = (st: StatusiILicences) =>
    st === "E_VLEFSHME"
      ? { fg: c.success, bg: c.successSoft }
      : st === "SKADON"
        ? { fg: c.warning, bg: c.warningSoft }
        : { fg: c.danger, bg: c.dangerSoft };

  const emri = (l: LicencaEStafit) => l.emri?.trim() || t("m17_no_name");
  const grupet: { titulli: CelesiM5; anetaret: LicencaEStafit[] }[] = [
    { titulli: "m22_oda_doctors", anetaret: (lista ?? []).filter((l) => l.oda === "ODA_E_MJEKEVE") },
    { titulli: "m22_oda_nurses", anetaret: (lista ?? []).filter((l) => l.oda === "ODA_E_INFERMIERISE") },
    { titulli: "m35_oda_pharmacists", anetaret: (lista ?? []).filter((l) => l.oda === "ODA_E_FARMACISTEVE") },
  ];

  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={s.screen}>
      <KokaEDetajit titulli={t("m22_licenses")} onKthehu={onKthehu} />
      {gabim ? (
        <Gabim mesazhi={gabim} onProvo={() => void ngarko()} />
      ) : lista === null ? (
        <DukeNgarkuar />
      ) : (
        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={
            <RefreshControl
              refreshing={rifreskim}
              onRefresh={() => {
                setRifreskim(true);
                void ngarko();
              }}
            />
          }
        >
          {lista.length === 0 ? <Text style={s.muted}>{t("m22_no_staff")}</Text> : null}
          {grupet
            .filter((g) => g.anetaret.length > 0)
            .map((g) => (
              <View key={g.titulli} style={{ gap: 8 }}>
                <Text style={s.title}>
                  {t(g.titulli)} · {g.anetaret.length}
                </Text>
                {g.anetaret.map((l) => {
                  const n = ngjyra(l.statusi);
                  return (
                    <Pressable
                      key={l.user_id}
                      onPress={() => hap(l)}
                      accessibilityRole="button"
                      accessibilityHint={t("m22_license_for", { emri: emri(l) })}
                      style={s.card}
                    >
                      <Text style={s.title}>{emri(l)}</Text>
                      <View style={s.wrap}>
                        <Etiketa label={ROLET[l.roli] ? t(ROLET[l.roli]) : l.roli} fg={c.accent} bg={c.accentSoft} />
                        <Etiketa label={t(STATUSET[l.statusi])} fg={n.fg} bg={n.bg} />
                        {l.demo ? <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} /> : null}
                      </View>
                      {l.numri ? (
                        <Text style={s.muted}>
                          {l.numri} · {t("m22_valid_until_short", { data: shfaqDaten(l.vlen_deri) })}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
        </ScrollView>
      )}

      <Modal visible={zgjedhur !== null} transparent animationType="fade" onRequestClose={() => setZgjedhur(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={[s.card, { gap: 10, width: "100%", maxWidth: 460, alignSelf: "center" }]}>
            <Text style={s.title}>{zgjedhur ? t("m22_license_for", { emri: emri(zgjedhur) }) : ""}</Text>
            <Text style={s.muted}>
              {zgjedhur?.oda === "ODA_E_MJEKEVE"
                ? t("m22_oda_doctors")
                : zgjedhur?.oda === "ODA_E_FARMACISTEVE"
                  ? t("m35_oda_pharmacists")
                  : t("m22_oda_nurses")}
            </Text>
            {zgjedhur?.demo ? <Text style={[s.muted, { color: c.warning }]}>{t("m22_demo_note")}</Text> : null}
            <Text style={s.label}>{t("m22_number")}</Text>
            <TextInput
              style={s.input}
              value={numri}
              onChangeText={setNumri}
              autoCapitalize="characters"
              maxLength={40}
              placeholder="OM-0000"
              placeholderTextColor={c.placeholder}
              accessibilityLabel={t("m22_number")}
            />
            <Text style={s.label}>{t("m22_valid_until")}</Text>
            <TextInput
              style={s.input}
              value={data}
              onChangeText={setData}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              placeholder="31.12.2027"
              placeholderTextColor={c.placeholder}
              accessibilityLabel={t("m22_valid_until")}
            />
            {gabimForme ? <Text style={[s.muted, { color: c.danger }]}>{gabimForme}</Text> : null}
            <Butoni titulli={t("m22_save")} duke={zene} onPress={() => void ruaj()} />
            {zgjedhur?.numri ? (
              <Butoni
                titulli={t(heqja ? "m22_remove_confirm" : "m22_remove")}
                lloji="rrezik"
                duke={zene}
                onPress={() => void hiq()}
              />
            ) : null}
            <Butoni titulli={t("m5_cancel")} lloji="dytesor" onPress={() => setZgjedhur(null)} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/** Karta te "Stafi" per administratorin: sa licenca mungojne ose kane skaduar. */
export function KartaELicencave({ onHap }: { onHap: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [pa, setPa] = useState<number | null>(null);
  const [gabim, setGabim] = useState(false);
  useEffect(() => {
    let aktiv = true;
    merrLicencatEStafit()
      .then((l) => {
        if (aktiv) setPa(l.filter((x) => x.statusi === "MUNGON" || x.statusi === "SKADUAR").length);
      })
      // UX-S0 (R-01): gabimi shfaqet; ekrani i licencave ka "Provo perseri".
      .catch(() => {
        if (aktiv) setGabim(true);
      });
    return () => {
      aktiv = false;
    };
  }, []);
  return (
    <Pressable onPress={onHap} accessibilityRole="button" style={[s.card, s.row]}>
      <View style={s.flex}>
        <Text style={s.title}>{t("m22_licenses")}</Text>
        {pa !== null ? (
          <Text style={[s.muted, pa > 0 ? { color: c.danger } : null]}>
            {pa > 0 ? t("m22_card_missing", { n: pa }) : t("m22_card_ok")}
          </Text>
        ) : gabim ? (
          <Text style={[s.muted, { color: c.danger }]}>{t("m5_load_failed")}</Text>
        ) : null}
      </View>
      <Text style={{ color: c.accent, fontWeight: "700" }}>›</Text>
    </Pressable>
  );
}
