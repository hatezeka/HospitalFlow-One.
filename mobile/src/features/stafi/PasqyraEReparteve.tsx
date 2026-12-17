import { useEffect, useState } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { supabase } from "../../../lib/supabase";
import { useStiletEKarteles } from "../kartela/stilet";

/**
 * A9: ngarkesa sipas repartit per kryeinfermieren dhe administratorin (vetem numra,
 * pa emra ose kode pacientesh). Ne ekran te gjere shfaqet si tabele; ne telefon si karta.
 */
export type RreshtiIPasqyres = {
  reparti_id: string;
  reparti: string;
  kati: string | null;
  dhomat: number;
  per_pastrim: number;
  ne_pastrim: number;
  per_inspektim: number;
  e_zene: number;
  e_gatshme: number;
  pacientet: number;
  kerkesat_hapura: number;
  kerkesat_urgjente: number;
  te_eskaluara: number;
  sinjale_iot: number;
  stafi: number;
  stafi_i_lire: number;
  stafi_jashte: number;
};

export async function merrPasqyren(): Promise<RreshtiIPasqyres[]> {
  const { data, error } = await supabase.rpc("pasqyra_e_reparteve");
  if (error) throw new Error(error.message || "Pasqyra nuk u lexua.");
  return (data ?? []) as RreshtiIPasqyres[];
}

/** Totali i spitalit (rreshti i fundit i tabeles). */
export function totaliIPasqyres(rreshtat: readonly RreshtiIPasqyres[]): Omit<RreshtiIPasqyres, "reparti_id" | "reparti" | "kati"> {
  const z = {
    dhomat: 0, per_pastrim: 0, ne_pastrim: 0, per_inspektim: 0, e_zene: 0, e_gatshme: 0, pacientet: 0,
    kerkesat_hapura: 0, kerkesat_urgjente: 0, te_eskaluara: 0, sinjale_iot: 0, stafi: 0, stafi_i_lire: 0, stafi_jashte: 0,
  };
  for (const r of rreshtat) for (const k of Object.keys(z) as (keyof typeof z)[]) z[k] += r[k];
  return z;
}

const KOLONAT: { k: keyof Omit<RreshtiIPasqyres, "reparti_id" | "reparti" | "kati">; l: CelesiM5; theks?: boolean }[] = [
  { k: "pacientet", l: "m20_ov_patients" },
  { k: "kerkesat_hapura", l: "m20_ov_open" },
  { k: "kerkesat_urgjente", l: "m20_ov_urgent", theks: true },
  { k: "te_eskaluara", l: "m20_ov_escalated", theks: true },
  { k: "per_pastrim", l: "m16_st_to_clean" },
  { k: "ne_pastrim", l: "m16_st_cleaning" },
  { k: "per_inspektim", l: "m18_st_inspect" },
  { k: "e_gatshme", l: "m16_st_ready" },
  { k: "sinjale_iot", l: "m20_ov_signals" },
  { k: "stafi_i_lire", l: "m20_ov_staff_free" },
];

export function PasqyraEReparteve() {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { width } = useWindowDimensions();
  const [rreshtat, setRreshtat] = useState<RreshtiIPasqyres[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  useEffect(() => {
    let aktiv = true;
    merrPasqyren()
      .then((r) => aktiv && setRreshtat(r))
      .catch((e: unknown) => aktiv && setGabim(e instanceof Error ? e.message : t("m5_load_failed")));
    return () => {
      aktiv = false;
    };
  }, [t]);

  if (gabim) return <Text style={s.danger}>{gabim}</Text>;
  if (!rreshtat) return null;

  const qeliza = (v: number, theks?: boolean) => (
    <Text style={[s.body, { width: 78, textAlign: "center", fontWeight: theks && v > 0 ? "800" : "400", color: theks && v > 0 ? c.danger : c.text }]}>
      {v}
    </Text>
  );

  const total = totaliIPasqyres(rreshtat);

  return (
    <View style={[s.card, { gap: 8 }]}>
      <Text style={s.title}>{t("m20_overview")}</Text>
      <Text style={s.faint}>{t("m20_overview_hint")}</Text>
      {rreshtat.length === 0 ? <Text style={s.muted}>{t("m17_no_wards")}</Text> : null}
      {width >= 900 ? (
        <ScrollView horizontal>
          <View>
            <View style={{ flexDirection: "row", paddingVertical: 6, borderBottomWidth: 1, borderColor: c.border }}>
              <Text style={[s.label, { width: 200 }]}>{t("m17_set_ward")}</Text>
              {KOLONAT.map((k) => (
                <Text key={k.k} style={[s.label, { width: 78, textAlign: "center" }]} numberOfLines={2}>
                  {t(k.l)}
                </Text>
              ))}
            </View>
            {rreshtat.map((r) => (
              <View key={r.reparti_id} style={{ flexDirection: "row", paddingVertical: 6, borderBottomWidth: 1, borderColor: c.borderSoft }}>
                <Text style={[s.body, { width: 200 }]} numberOfLines={1}>
                  {r.reparti}
                  {r.kati ? ` · ${r.kati}` : ""}
                </Text>
                {KOLONAT.map((k) => (
                  <View key={k.k}>{qeliza(r[k.k], k.theks)}</View>
                ))}
              </View>
            ))}
            <View style={{ flexDirection: "row", paddingVertical: 6 }}>
              <Text style={[s.title, { width: 200 }]}>{t("m20_ov_total")}</Text>
              {KOLONAT.map((k) => (
                <View key={k.k}>{qeliza(total[k.k], k.theks)}</View>
              ))}
            </View>
          </View>
        </ScrollView>
      ) : (
        rreshtat.map((r) => (
          <View key={r.reparti_id} style={{ gap: 2, paddingTop: 6, borderTopWidth: 1, borderColor: c.borderSoft }}>
            <Text style={s.title}>
              {r.reparti}
              {r.kati ? ` · ${r.kati}` : ""}
            </Text>
            <Text style={s.muted}>
              {KOLONAT.filter((k) => r[k.k] > 0)
                .map((k) => `${t(k.l)}: ${r[k.k]}`)
                .join(" · ") || t("m20_ov_quiet")}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}
