import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";

import { useStiletEKarteles } from "../kartela/stilet";
import { useEtiketat } from "../kujdesi/etiketat";
import { KokaEDetajit } from "../kujdesi/ui";
import { fillimiIPeriudhes, kohezgjatja, merrRaportin, type Periudha } from "./api";
import { FiltriIRepartit, Grupi, KartaENumrit, useLeximi, ZgjedhesiIPeriudhes } from "./perbashket";

/**
 * M23: raportet operative per periudhen dhe repartin. Numrat dhe kohet mesatare
 * llogariten ne server nga historia reale e statuseve. Nuk ka renditje te
 * personave dhe nuk ka vleresim te performances individuale.
 */
export default function Raportet({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const e = useEtiketat();
  const [periudha, setPeriudha] = useState<Periudha>("7d");
  const [reparti, setReparti] = useState<string | null>(null);
  const lexo = useCallback(() => merrRaportin(fillimiIPeriudhes(periudha), reparti), [periudha, reparti]);
  const { data: r, gabim, dukeRifreskuar, rifresko } = useLeximi(lexo, `${periudha}|${reparti}`);

  const shirit = (label: string, n: number, kryer: number, max: number) => (
    <View key={label} style={{ gap: 4 }}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Text style={[s.body, s.flex]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={s.muted}>
          {kryer}/{n}
        </Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.borderSoft, overflow: "hidden" }}>
        <View style={{ width: `${max ? (n / max) * 100 : 0}%`, height: 8, backgroundColor: c.accentSoft }}>
          <View style={{ width: `${n ? (kryer / n) * 100 : 0}%`, height: 8, backgroundColor: c.accent }} />
        </View>
      </View>
    </View>
  );

  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m23_reports")} onKthehu={onKthehu} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
      >
        <Text style={s.faint}>{t("m23_reports_hint")}</Text>
        <ZgjedhesiIPeriudhes vlera={periudha} onNdrysho={setPeriudha} />
        <FiltriIRepartit vlera={reparti} onNdrysho={setReparti} />
        {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
        {!r && !gabim ? <Text style={s.muted}>{t("loading")}</Text> : null}
        {r ? (
          <>
            <Grupi titulli="m23_g_requests">
              <KartaENumrit vlera={r.kerkesat.gjithsej} label={t("m23_new")} />
              <KartaENumrit vlera={r.kerkesat.perfunduar} label={t("m5_st_completed")} toni="mire" />
              <KartaENumrit vlera={r.kerkesat.hapur} label={t("m23_f_open")} />
              <KartaENumrit vlera={r.kerkesat.anuluar} label={t("m5_st_cancelled")} />
              <KartaENumrit vlera={kohezgjatja(r.kerkesat.pranimi_min)} label={t("m23_avg_accept")} />
              <KartaENumrit vlera={kohezgjatja(r.kerkesat.perfundimi_min)} label={t("m23_avg_complete")} />
            </Grupi>

            {r.kerkesat.sipas_kategorise.length > 0 ? (
              <View style={[s.card, { gap: 10 }]}>
                <Text style={s.title}>{t("m23_by_category")}</Text>
                <Text style={s.faint}>{t("m23_bar_hint")}</Text>
                {r.kerkesat.sipas_kategorise.map((k) =>
                  shirit(e.emriIKategorise(k.kategoria), k.gjithsej, k.perfunduar, r.kerkesat.sipas_kategorise[0].gjithsej)
                )}
              </View>
            ) : null}

            {reparti === null && r.kerkesat.sipas_repartit.length > 0 ? (
              <View style={[s.card, { gap: 10 }]}>
                <Text style={s.title}>{t("m23_by_ward")}</Text>
                {r.kerkesat.sipas_repartit.map((k) =>
                  shirit(k.reparti === "—" ? t("m17_no_ward") : k.reparti, k.gjithsej, k.perfunduar, r.kerkesat.sipas_repartit[0].gjithsej)
                )}
              </View>
            ) : null}

            <Grupi titulli="m23_g_cleaning">
              <KartaENumrit vlera={r.pastrimi.gjithsej} label={t("m23_new")} />
              <KartaENumrit vlera={r.pastrimi.perfunduar} label={t("m5_st_completed")} toni="mire" />
              <KartaENumrit vlera={kohezgjatja(r.pastrimi.koha_min)} label={t("m23_avg_clean")} />
              <KartaENumrit vlera={r.pastrimi.inspektuar_ok} label={t("m23_verified")} toni="mire" />
              <KartaENumrit vlera={r.pastrimi.kthyer} label={t("m23_returned")} toni={r.pastrimi.kthyer > 0 ? "kujdes" : "normal"} />
            </Grupi>

            <Grupi titulli="m23_g_devices">
              <KartaENumrit vlera={r.iot.sinjale} label={t("m20_ov_signals")} />
              <KartaENumrit vlera={r.iot.trajtuar} label={t("m23_handled")} />
            </Grupi>
            <Text style={s.faint}>{t("m23_reports_note")}</Text>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
