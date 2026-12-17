import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { Butoni, Etiketa, KokaEDetajit, njofto, useKonfirmim } from "../kujdesi/ui";
import {
  femijetE,
  merrStrukturen,
  niveliIFemijes,
  shtoVendin,
  vendosVendinAktiv,
  type LlojiIVendit,
  type VendiIStruktures,
} from "./api";
import { useLeximi } from "./perbashket";

export const EMRI_I_NIVELIT: Record<LlojiIVendit, CelesiM5> = {
  SPITALI: "m23_lv_hospital",
  NDERTESA: "m23_lv_building",
  KATI: "m23_lv_floor",
  REPARTI: "m23_lv_ward",
  DHOMA: "m23_lv_room",
  SHTRATI: "m23_lv_bed",
};

/**
 * M23: struktura e spitalit (Spitali → Ndertesa → Kati → Reparti → Dhoma → Shtrati)
 * nga tabela `lokacionet`, me numrin e stafit te caktuar dhe pacienteve aktive.
 * Administratori shton nje nivel poshte ose e caktivizon nje vend (pa fshirje),
 * permes RPC-ve ekzistuese te M13; serveri zbaton rendin e niveleve.
 */
export default function Struktura({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(merrStrukturen, "struktura");
  const [hapur, setHapur] = useState<Set<string>>(new Set());
  const [shtoNen, setShtoNen] = useState<VendiIStruktures | null>(null);
  const { pyet, dritarja } = useKonfirmim();

  const nderro = useCallback(
    (id: string) =>
      setHapur((h) => {
        const r = new Set(h);
        if (r.has(id)) r.delete(id);
        else r.add(id);
        return r;
      }),
    []
  );

  const ndryshoAktiv = async (v: VendiIStruktures) => {
    const po = await pyet({
      titulli: t(v.aktiv ? "m23_deactivate_place" : "m23_activate_place"),
      teksti: t(v.aktiv ? "m23_deactivate_place_body" : "m23_activate_place_body", { emri: v.emri }),
      po: t("m23_confirm"),
      jo: t("m5_cancel"),
    });
    if (!po) return;
    try {
      await vendosVendinAktiv(v.id, !v.aktiv);
      rifresko();
    } catch (e) {
      njofto(t("m5_action_failed"), e instanceof Error ? e.message : "");
    }
  };

  const lista = data ?? [];
  const nyja = (v: VendiIStruktures, thellesia: number): React.ReactNode => {
    const femijet = femijetE(lista, v.id);
    const iHapur = hapur.has(v.id) || thellesia === 0;
    const niveli = niveliIFemijes(v.lloji);
    return (
      <View key={v.id} style={{ gap: 6 }}>
        <View style={[s.card, { marginLeft: Math.min(thellesia, 5) * 14, padding: 10, gap: 6 }, !v.aktiv && s.cardDone]}>
          <Pressable
            onPress={() => nderro(v.id)}
            disabled={femijet.length === 0 || thellesia === 0}
            accessibilityRole="button"
            accessibilityState={{ expanded: iHapur }}
            style={[s.row, { justifyContent: "space-between" }]}
          >
            <Text style={[s.title, s.flex]} numberOfLines={1}>
              {femijet.length > 0 && thellesia > 0 ? (iHapur ? "▾ " : "▸ ") : ""}
              {v.emri}
            </Text>
            <Text style={s.faint}>
              {t(EMRI_I_NIVELIT[v.lloji])} · {v.kodi}
            </Text>
          </Pressable>
          <View style={s.wrap}>
            {!v.aktiv ? <Etiketa label={t("m23_inactive")} fg={c.danger} bg={c.dangerSoft} /> : null}
            {femijet.length > 0 ? <Text style={s.faint}>{t("m23_children", { n: femijet.length })}</Text> : null}
            {v.lloji === "REPARTI" ? <Text style={s.faint}>· {t("m23_staff_n", { n: v.stafi })}</Text> : null}
            {v.lloji === "DHOMA" ? <Text style={s.faint}>· {t("m23_patients_n", { n: v.pacientet })}</Text> : null}
          </View>
          <View style={[s.wrap, { gap: 14 }]}>
            {niveli && v.aktiv ? (
              <Pressable onPress={() => setShtoNen(v)} accessibilityRole="button">
                <Text style={s.link}>+ {t(EMRI_I_NIVELIT[niveli])}</Text>
              </Pressable>
            ) : null}
            {v.lloji !== "SPITALI" ? (
              <Pressable onPress={() => void ndryshoAktiv(v)} accessibilityRole="button">
                <Text style={v.aktiv ? s.danger : s.link}>{t(v.aktiv ? "m23_deactivate" : "m23_activate")}</Text>
              </Pressable>
            ) : null}
          </View>
          {shtoNen?.id === v.id && niveli ? (
            <FormaEVendit
              prindi={v}
              lloji={niveli}
              onAnulo={() => setShtoNen(null)}
              onRuajtur={() => {
                setShtoNen(null);
                setHapur((h) => new Set(h).add(v.id));
                rifresko();
              }}
            />
          ) : null}
        </View>
        {iHapur ? femijet.map((f) => nyja(f, thellesia + 1)) : null}
      </View>
    );
  };

  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m23_structure")} onKthehu={onKthehu} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
      >
        <Text style={s.faint}>{t("m23_structure_hint")}</Text>
        {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
        {!data && !gabim ? <Text style={s.muted}>{t("loading")}</Text> : null}
        {data && lista.length === 0 ? <Text style={s.muted}>{t("m17_no_wards")}</Text> : null}
        {femijetE(lista, null).map((v) => nyja(v, 0))}
      </ScrollView>
      {dritarja}
    </View>
  );
}

function FormaEVendit({
  prindi,
  lloji,
  onAnulo,
  onRuajtur,
}: {
  prindi: VendiIStruktures;
  lloji: LlojiIVendit;
  onAnulo: () => void;
  onRuajtur: () => void;
}) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [kodi, setKodi] = useState("");
  const [emri, setEmri] = useState("");
  const [duke, setDuke] = useState(false);

  const ruaj = async () => {
    if (!kodi.trim() || !emri.trim()) {
      njofto(t("m23_place_fill"));
      return;
    }
    setDuke(true);
    try {
      await shtoVendin(prindi.id, lloji, kodi.trim(), emri.trim());
      njofto(t("m23_place_added"));
      onRuajtur();
    } catch (e) {
      njofto(t("m5_action_failed"), e instanceof Error ? e.message : "");
    } finally {
      setDuke(false);
    }
  };

  return (
    <View style={{ gap: 6, paddingTop: 4 }}>
      <Text style={s.label}>{t("m23_new_place", { niveli: t(EMRI_I_NIVELIT[lloji]), prindi: prindi.emri })}</Text>
      <TextInput value={kodi} onChangeText={setKodi} placeholder={t("m23_code")} maxLength={40} style={s.input} />
      <TextInput value={emri} onChangeText={setEmri} placeholder={t("m23_name")} maxLength={80} style={s.input} />
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni titulli={t("m5_cancel")} lloji="dytesor" onPress={onAnulo} />
        </View>
        <View style={s.flex}>
          <Butoni titulli={t("m23_save")} duke={duke} onPress={() => void ruaj()} />
        </View>
      </View>
    </View>
  );
}
