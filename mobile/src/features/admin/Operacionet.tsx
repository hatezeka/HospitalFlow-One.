import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";
import { useTema } from "@/tema/tema";

import { useStiletEKarteles } from "../kartela/stilet";
import { oraEData, useEtiketat } from "../kujdesi/etiketat";
import { Butoni, Etiketa, KokaEDetajit } from "../kujdesi/ui";
import { useNdryshimeLive, type BurimiLive } from "../kujdesi/useNdryshimeLive";
import { merrHistorine, merrOperacionet, type HapIHistorise, type Operacioni } from "./api";
import { Cipat, FiltriIRepartit, KohaELeximit, useLeximi } from "./perbashket";

export type FiltriIOperacioneve = "hapur" | "pa_caktuar" | "vonese" | "urgjente" | "mjeku" | "pastrim" | "mbyllur";

const LIVE: readonly BurimiLive[] = [
  { tabela: "service_requests" },
  { tabela: "kerkesat_pastrimit" },
  { tabela: "task_escalations" },
];

const MBYLLUR = new Set(["COMPLETED", "CANCELLED", "VERIFIKUAR"]);

export function filtroOperacionet(lista: readonly Operacioni[], f: FiltriIOperacioneve): Operacioni[] {
  return lista.filter((o) => {
    const hapur = !MBYLLUR.has(o.statusi);
    switch (f) {
      case "hapur":
        return hapur;
      case "pa_caktuar":
        return o.lloji === "KUJDES" && o.statusi === "PENDING";
      case "vonese":
        return o.me_vonese;
      case "urgjente":
        return hapur && o.prioriteti === "larte";
      case "mjeku":
        return o.statusi === "ESCALATED" || o.statusi === "DOCTOR_RESPONDED";
      case "pastrim":
        return o.lloji === "PASTRIM" && hapur;
      case "mbyllur":
        return !hapur;
    }
  });
}

const STATUSI_I_PASTRIMIT: Partial<Record<string, CelesiM5>> = {
  PENDING: "m5_st_pending",
  ACCEPTED: "m23_taken",
  IN_PROGRESS: "m16_st_cleaning",
  PER_INSPEKTIM: "m18_st_inspect",
  VERIFIKUAR: "m23_verified",
  COMPLETED: "m5_st_completed",
};

/**
 * M23: qendra e operacioneve. Kerkesat e kujdesit dhe radha e pastrimit, live.
 * Administratori sheh kush, ku dhe ne cfare statusi, por jo pershkrimin, pacientin
 * apo bisedat: keto nuk i kthen serveri. Nuk ka veprime klinike ketu.
 */
export default function Operacionet({ filtriFillestar = "hapur" }: { filtriFillestar?: FiltriIOperacioneve }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [reparti, setReparti] = useState<string | null>(null);
  const [filtri, setFiltri] = useState<FiltriIOperacioneve>(filtriFillestar);
  const [historia, setHistoria] = useState<Operacioni | null>(null);

  const lexo = useCallback(() => merrOperacionet(reparti), [reparti]);
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(lexo, String(reparti));
  const [koha, setKoha] = useState<string | null>(null);
  const rifreskoLive = useCallback(() => {
    rifresko();
    setKoha(new Date().toISOString());
  }, [rifresko]);
  useNdryshimeLive(LIVE, rifreskoLive);

  const lista = useMemo(() => (data ? filtroOperacionet(data, filtri) : []), [data, filtri]);

  const opsionet: { value: FiltriIOperacioneve; label: string }[] = [
    { value: "hapur", label: t("m23_f_open") },
    { value: "pa_caktuar", label: t("m23_unassigned") },
    { value: "vonese", label: t("m23_late") },
    { value: "urgjente", label: t("m20_ov_urgent") },
    { value: "mjeku", label: t("m20_ov_escalated") },
    { value: "pastrim", label: t("m23_g_cleaning") },
    { value: "mbyllur", label: t("m23_f_closed") },
  ];

  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m23_ops_title")} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifreskoLive} />}
      >
        <FiltriIRepartit vlera={reparti} onNdrysho={setReparti} />
        <Cipat vlera={filtri} opsionet={opsionet} onNdrysho={setFiltri} />
        <KohaELeximit iso={koha} />
        {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
        {!data && !gabim ? <Text style={s.muted}>{t("loading")}</Text> : null}
        {data && lista.length === 0 ? <Text style={s.muted}>{t("m23_ops_empty")}</Text> : null}
        {lista.map((o) => (
          <RreshtiIOperacionit key={`${o.lloji}-${o.id}`} o={o} onPress={o.lloji === "KUJDES" ? () => setHistoria(o) : undefined} />
        ))}
      </ScrollView>
      <HistoriaEKerkeses operacioni={historia} onMbyll={() => setHistoria(null)} />
    </View>
  );
}

function RreshtiIOperacionit({ o, onPress }: { o: Operacioni; onPress?: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const e = useEtiketat();
  const pastrim = o.lloji === "PASTRIM";
  const statusi = pastrim
    ? { label: t(STATUSI_I_PASTRIMIT[o.statusi] ?? "m5_st_completed"), fg: c.accent, bg: c.accentSoft }
    : e.statusiKerkeses(c)[o.statusi as keyof ReturnType<typeof e.statusiKerkeses>] ?? {
        label: o.statusi,
        fg: c.textMuted,
        bg: c.background,
      };
  const urgjente = o.prioriteti === "larte" && !MBYLLUR.has(o.statusi);

  const permbajtja = (
    <>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Text style={[s.title, s.flex]} numberOfLines={1}>
          {pastrim ? t("m23_cleaning_req") : e.emriIKategorise(o.kategoria)} · {t("m23_room", { dhoma: o.dhoma })}
        </Text>
        <Text style={s.faint}>{e.kohaMePare(o.krijuar_me)}</Text>
      </View>
      <View style={s.wrap}>
        <Etiketa label={statusi.label} fg={statusi.fg} bg={statusi.bg} />
        {urgjente ? <Etiketa label={t("prio_larte")} fg={c.danger} bg={c.dangerSoft} /> : null}
        {o.me_vonese ? <Etiketa label={t("m23_late")} fg={c.danger} bg={c.dangerSoft} /> : null}
        {o.burimi === "PACIENT" ? <Etiketa label={t("m23_from_patient")} fg={c.textMuted} bg={c.background} /> : null}
      </View>
      <Text style={s.muted} numberOfLines={1}>
        {[o.reparti ?? t("m17_no_ward"), o.pergjegjesi ? t("m23_handled_by", { emri: o.pergjegjesi }) : t("m23_nobody_yet")].join(" · ")}
      </Text>
    </>
  );
  const stili = [s.card, urgjente && s.cardUrgent, MBYLLUR.has(o.statusi) && s.cardDone];
  if (!onPress) return <View style={stili}>{permbajtja}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={stili}>
      {permbajtja}
    </Pressable>
  );
}

/** Historia e statuseve: kush e beri, me cilin rol dhe kur. Pa shenime dhe pa pershkrim. */
function HistoriaEKerkeses({ operacioni, onMbyll }: { operacioni: Operacioni | null; onMbyll: () => void }) {
  const { c } = useTema();
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const e = useEtiketat();
  const id = operacioni?.id ?? null;
  const lexo = useCallback(() => (id ? merrHistorine(id) : Promise.resolve([] as HapIHistorise[])), [id]);
  const { data, gabim } = useLeximi(lexo, String(id));
  const roli = (r: string | null) =>
    r === "DOCTOR"
      ? t("m17_role_doctor")
      : r === "NURSE"
        ? t("m17_role_nurse")
        : r === "HEAD_NURSE"
          ? t("m17_role_head_nurse")
          : r === "PATIENT"
            ? t("m23_role_patient")
            : r === "ADMIN"
              ? t("m22_rl_admin")
              : r === "CLEANER"
                ? t("m17_role_cleaner")
                : r === "RECEPTIONIST"
                  ? t("m33_role")
                  : r === "PHARMACIST"
                    ? t("m35_role")
                    : "";

  return (
    <Modal visible={operacioni !== null} transparent animationType="fade" onRequestClose={onMbyll}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 16 }}>
        <View style={[s.card, { maxWidth: 560, width: "100%", alignSelf: "center", maxHeight: "85%", backgroundColor: c.surface }]}>
          <Text style={s.bigTitle}>{t("m23_history")}</Text>
          {operacioni ? (
            <Text style={s.muted}>
              {e.emriIKategorise(operacioni.kategoria)} · {t("m23_room", { dhoma: operacioni.dhoma })}
              {operacioni.reparti ? ` · ${operacioni.reparti}` : ""}
            </Text>
          ) : null}
          <Text style={s.faint}>{t("m23_history_hint")}</Text>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8, paddingVertical: 6 }}>
            {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
            {data && data.length === 0 ? <Text style={s.muted}>{t("m5_no_history")}</Text> : null}
            {(data ?? []).map((h, i) => (
              <View key={i} style={{ borderLeftWidth: 3, borderColor: c.accent, paddingLeft: 10, gap: 2 }}>
                <Text style={s.title}>{e.emriIStatusit(h.statusi_ri)}</Text>
                <Text style={s.muted}>
                  {[h.aktori ?? t("m23_unknown_actor"), roli(h.roli)].filter(Boolean).join(" · ")}
                </Text>
                <Text style={s.faint}>{oraEData(h.ndodhur_me)}</Text>
              </View>
            ))}
          </ScrollView>
          <Butoni titulli={t("m23_close")} lloji="dytesor" onPress={onMbyll} />
        </View>
      </View>
    </Modal>
  );
}
