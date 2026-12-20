import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { oraEData } from "../kujdesi/etiketat";
import { KokaEDetajit } from "../kujdesi/ui";
import { merrAuditimin, type NgjarjaEAuditimit } from "./api";
import { useLeximi } from "./perbashket";

const VEPRIMET: Record<string, CelesiM5> = {
  ROLI_NDRYSHUAR: "m23_a_role",
  LLOGARIA_CAKTIVIZUAR: "m23_a_deact",
  LLOGARIA_AKTIVIZUAR: "m23_a_act",
  LICENCA_VENDOSUR: "m23_a_lic_set",
  LICENCA_NDRYSHUAR: "m23_a_lic_upd",
  LICENCA_HEQUR: "m23_a_lic_del",
  REPARTI_NDRYSHUAR: "m23_a_ward",
  SPECIALITETI_NDRYSHUAR: "m34_a_specialty",
  LOKACIONI_SHTUAR: "m23_a_place_add",
  LOKACIONI_AKTIVIZUAR: "m23_a_place_on",
  LOKACIONI_CAKTIVIZUAR: "m23_a_place_off",
  AFATI_NDRYSHUAR: "m23_a_rule",
  CILESIMI_NDRYSHUAR: "m23_a_setting",
};

/** Detajet si tekst i shkurter (vlerat qe ruan serveri: rol, reparti, kodi, afati). */
export function detajetEAuditimit(n: Pick<NgjarjaEAuditimit, "detajet">): string {
  const d = n.detajet ?? {};
  const v = (k: string) => (d[k] === null || d[k] === undefined ? "" : String(d[k]));
  if (v("nga") || v("ne")) return `${v("nga") || "—"} → ${v("ne") || "—"}`;
  return ["kategoria", "celesi", "numri", "vlen_deri", "minuta", "kodi", "arsyeja"]
    .map(v)
    .filter(Boolean)
    .join(" · ");
}

/**
 * M23: regjistri i veprimeve administrative. Vetem lexim: serveri nuk lejon
 * ndryshim ose fshirje te rreshtave, as nga administratori.
 */
export default function Auditimi({ onKthehu }: { onKthehu: () => void }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(merrAuditimin, "auditimi");

  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m23_audit")} onKthehu={onKthehu} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
      >
        <Text style={s.faint}>{t("m23_audit_hint")}</Text>
        {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
        {!data && !gabim ? <Text style={s.muted}>{t("loading")}</Text> : null}
        {data && data.length === 0 ? <Text style={s.muted}>{t("m23_audit_empty")}</Text> : null}
        {(data ?? []).map((n) => (
          <View key={n.id} style={[s.card, { gap: 4, padding: 12 }]}>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={[s.title, s.flex]} numberOfLines={1}>
                {VEPRIMET[n.veprimi] ? t(VEPRIMET[n.veprimi]) : n.veprimi}
              </Text>
              <Text style={s.faint}>{oraEData(n.ndodhur_me)}</Text>
            </View>
            {n.objekti ? <Text style={s.body}>{n.objekti}</Text> : null}
            {detajetEAuditimit(n) ? <Text style={s.muted}>{detajetEAuditimit(n)}</Text> : null}
            <Text style={s.faint}>{t("m23_by", { emri: n.aktori ?? t("m23_system") })}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
