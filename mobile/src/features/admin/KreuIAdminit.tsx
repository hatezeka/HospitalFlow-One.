import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";

import { KerkesatEVonuara } from "../kartela/Eskalimi";
import { useStiletEKarteles } from "../kartela/stilet";
import { inicialetE } from "../kujdesi/Pasqyra";
import { Hero } from "../kujdesi/ui";
import { useNdryshimeLive, type BurimiLive } from "../kujdesi/useNdryshimeLive";
import { KartaELicencave } from "../licencat/LicencatEStafit";
import { PasqyraEReparteve } from "../stafi/PasqyraEReparteve";
import { fillimiIPeriudhes, merrPasqyren, type Periudha, type RoliIStafit } from "./api";
import { FiltriIRepartit, Grupi, KartaENumrit, KohaELeximit, useLeximi, ZgjedhesiIPeriudhes } from "./perbashket";
import type { FiltriIOperacioneve } from "./Operacionet";

const LIVE: readonly BurimiLive[] = [
  { tabela: "service_requests" },
  { tabela: "kerkesat_pastrimit" },
  { tabela: "task_escalations" },
  { tabela: "hospitalizimet" },
];

/**
 * M23: kryefaqja e administratorit. Cdo numer vjen nga `admin_pasqyra` ne server
 * (asnje statistike e shkruar ne kod) dhe rifreskohet live. Pa emra pacientesh,
 * pa pershkrime kerkesash, pa te dhena klinike.
 */
export default function KreuIAdminit({
  emri,
  onDil,
  onStafi,
  onOperacionet,
  onDhomat,
  onLicencat,
  onRregullat,
}: {
  emri: string;
  onDil: () => void;
  onStafi: (roli: RoliIStafit | null) => void;
  onOperacionet: (f: FiltriIOperacioneve) => void;
  onDhomat: () => void;
  onLicencat: () => void;
  onRregullat: () => void;
}) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [reparti, setReparti] = useState<string | null>(null);
  const [periudha, setPeriudha] = useState<Periudha>("sot");

  const lexo = useCallback(() => merrPasqyren(reparti, fillimiIPeriudhes(periudha)), [reparti, periudha]);
  const { data: p, gabim, dukeRifreskuar, rifresko } = useLeximi(lexo, `${reparti}|${periudha}`);
  useNdryshimeLive(LIVE, rifresko);

  const ePeriudhes = t(
    periudha === "sot" ? "m23_p_today" : periudha === "7d" ? "m23_p_7d" : periudha === "30d" ? "m23_p_30d" : "m23_p_all"
  );

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 110 }}
      refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
    >
      <Hero
        nentitulli={`${t("m22_rl_admin")} · HospitalFlow One`}
        titulli={emri}
        inicialet={inicialetE(emri, "AD")}
        onDil={onDil}
      />
      <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
        <Text style={s.bigTitle}>{t("m22_admin_overview")}</Text>
        <FiltriIRepartit vlera={reparti} onNdrysho={setReparti} />
        <ZgjedhesiIPeriudhes vlera={periudha} onNdrysho={setPeriudha} />
        {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
        {!p && !gabim ? <Text style={s.muted}>{t("loading")}</Text> : null}

        {p ? (
          <>
            <KohaELeximit iso={p.perditesuar_me} />

            {p.kerkesat.me_vonese + p.kerkesat.urgjente + p.stafi.licenca_pa_vlere + p.pastrimi.per_inspektim + p.sinjale_iot > 0 ? (
              <Grupi titulli="m23_g_attention">
                {p.kerkesat.me_vonese > 0 ? (
                  <KartaENumrit vlera={p.kerkesat.me_vonese} label={t("m23_late")} toni="rrezik" onPress={() => onOperacionet("vonese")} />
                ) : null}
                {p.kerkesat.urgjente > 0 ? (
                  <KartaENumrit vlera={p.kerkesat.urgjente} label={t("m20_ov_urgent")} toni="rrezik" onPress={() => onOperacionet("urgjente")} />
                ) : null}
                {p.stafi.licenca_pa_vlere > 0 ? (
                  <KartaENumrit vlera={p.stafi.licenca_pa_vlere} label={t("m23_lic_invalid")} toni="kujdes" onPress={onLicencat} />
                ) : null}
                {p.pastrimi.per_inspektim > 0 ? (
                  <KartaENumrit vlera={p.pastrimi.per_inspektim} label={t("m18_st_inspect")} toni="kujdes" onPress={onDhomat} />
                ) : null}
                {p.sinjale_iot > 0 ? (
                  <KartaENumrit vlera={p.sinjale_iot} label={t("m20_ov_signals")} toni="kujdes" onPress={onDhomat} />
                ) : null}
              </Grupi>
            ) : null}

            <Grupi titulli="m23_g_staff">
              <KartaENumrit
                vlera={p.stafi.mjeket_aktive}
                label={t("m23_doctors")}
                nen={t("m23_of_total", { n: p.stafi.mjeket })}
                onPress={() => onStafi("DOCTOR")}
              />
              <KartaENumrit
                vlera={p.stafi.infermieret_aktive}
                label={t("m23_nurses")}
                nen={t("m23_of_total", { n: p.stafi.infermieret })}
                onPress={() => onStafi("NURSE")}
              />
              <KartaENumrit
                vlera={p.stafi.kryeinfermieret_aktive}
                label={t("m23_head_nurses")}
                nen={t("m23_of_total", { n: p.stafi.kryeinfermieret })}
                onPress={() => onStafi("HEAD_NURSE")}
              />
              <KartaENumrit
                vlera={p.stafi.pastruesit_aktive}
                label={t("m23_cleaners")}
                nen={t("m23_of_total", { n: p.stafi.pastruesit })}
                onPress={() => onStafi("CLEANER")}
              />
              {p.stafi.recepsionistet !== undefined ? (
                <KartaENumrit
                  vlera={p.stafi.recepsionistet_aktive ?? 0}
                  label={t("m33_receptionists")}
                  nen={t("m23_of_total", { n: p.stafi.recepsionistet })}
                  onPress={() => onStafi("RECEPTIONIST")}
                />
              ) : null}
              {p.stafi.barnatoret !== undefined ? (
                <KartaENumrit
                  vlera={p.stafi.barnatoret_aktive ?? 0}
                  label={t("m35_pharmacists")}
                  nen={t("m23_of_total", { n: p.stafi.barnatoret })}
                  onPress={() => onStafi("PHARMACIST")}
                />
              ) : null}
              <KartaENumrit vlera={p.stafi.te_lire} label={t("m20_ov_staff_free")} toni="mire" onPress={() => onStafi(null)} />
              <KartaENumrit vlera={p.stafi.te_zene} label={t("m11_av_I_ZENE")} onPress={() => onStafi(null)} />
              <KartaENumrit vlera={p.stafi.jashte_sherbimit} label={t("m11_av_JASHTE_SHERBIMIT")} onPress={() => onStafi(null)} />
              <KartaENumrit
                vlera={p.stafi.caktivizuar}
                label={t("m23_deactivated")}
                toni={p.stafi.caktivizuar > 0 ? "kujdes" : "normal"}
                onPress={() => onStafi(null)}
              />
            </Grupi>

            <Grupi titulli="m23_g_requests">
              <KartaENumrit
                vlera={p.kerkesat.pa_caktuar}
                label={t("m23_unassigned")}
                toni={p.kerkesat.pa_caktuar > 0 ? "kujdes" : "normal"}
                onPress={() => onOperacionet("pa_caktuar")}
              />
              <KartaENumrit vlera={p.kerkesat.pranuar} label={t("m5_st_accepted")} onPress={() => onOperacionet("hapur")} />
              <KartaENumrit vlera={p.kerkesat.ne_proces} label={t("m5_st_in_progress")} onPress={() => onOperacionet("hapur")} />
              <KartaENumrit vlera={p.kerkesat.te_eskaluara} label={t("m20_ov_escalated")} onPress={() => onOperacionet("mjeku")} />
              <KartaENumrit vlera={p.kerkesat.te_reja} label={t("m23_new")} nen={ePeriudhes} />
              <KartaENumrit vlera={p.kerkesat.perfunduar} label={t("m5_st_completed")} nen={ePeriudhes} toni="mire" />
              <KartaENumrit vlera={p.kerkesat.anuluar} label={t("m5_st_cancelled")} nen={ePeriudhes} />
            </Grupi>

            <Grupi titulli="m23_g_cleaning">
              <KartaENumrit vlera={p.pastrimi.ne_pritje} label={t("m5_st_pending")} onPress={() => onOperacionet("pastrim")} />
              <KartaENumrit vlera={p.pastrimi.marre} label={t("m23_taken")} onPress={() => onOperacionet("pastrim")} />
              <KartaENumrit vlera={p.pastrimi.ne_pastrim} label={t("m16_st_cleaning")} onPress={() => onOperacionet("pastrim")} />
              <KartaENumrit vlera={p.pastrimi.per_inspektim} label={t("m18_st_inspect")} onPress={onDhomat} />
              <KartaENumrit vlera={p.pastrimi.verifikuar} label={t("m23_verified")} nen={ePeriudhes} toni="mire" />
              <KartaENumrit vlera={p.pastrimi.perfunduar} label={t("m5_st_completed")} nen={ePeriudhes} toni="mire" />
            </Grupi>

            {p.barnatorja ? (
              <Grupi titulli="m35_role">
                <KartaENumrit
                  vlera={p.barnatorja.ne_pritje}
                  label={t("m35_st_KERKUAR")}
                  toni={p.barnatorja.ne_pritje > 0 ? "kujdes" : "normal"}
                />
                <KartaENumrit vlera={p.barnatorja.ne_pergatitje} label={t("m35_st_NE_PERGATITJE")} />
                <KartaENumrit vlera={p.barnatorja.derguar} label={t("m35_st_DERGUAR")} />
                <KartaENumrit
                  vlera={p.barnatorja.nuk_ka}
                  label={t("m35_st_NUK_KA")}
                  nen={ePeriudhes}
                  toni={p.barnatorja.nuk_ka > 0 ? "kujdes" : "normal"}
                />
              </Grupi>
            ) : null}

            <Grupi titulli="m23_g_rooms">
              <KartaENumrit vlera={p.dhomat.gjithsej} label={t("m23_rooms_total")} onPress={onDhomat} />
              <KartaENumrit vlera={p.dhomat.e_zene} label={t("m16_st_occupied")} onPress={onDhomat} />
              <KartaENumrit vlera={p.dhomat.e_gatshme} label={t("m16_st_ready")} toni="mire" onPress={onDhomat} />
              <KartaENumrit vlera={p.dhomat.per_pastrim} label={t("m16_st_to_clean")} onPress={onDhomat} />
              <KartaENumrit vlera={p.dhomat.ne_pastrim} label={t("m16_st_cleaning")} onPress={onDhomat} />
              <KartaENumrit vlera={p.pacientet_aktive} label={t("m23_patients_active")} />
            </Grupi>
            <Text style={s.faint}>{t("m23_patients_hint")}</Text>
          </>
        ) : null}

        {reparti === null ? <PasqyraEReparteve /> : null}
        <KartaELicencave onHap={onLicencat} />
      </View>
      <KerkesatEVonuara onRregullat={onRregullat} />
    </ScrollView>
  );
}
