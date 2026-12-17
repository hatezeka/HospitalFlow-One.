import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";
import { useTema } from "@/tema/tema";

import { eshteIZene } from "../kartela/api";
import { useStiletEKarteles } from "../kartela/stilet";
import { Butoni, Etiketa, KokaEDetajit, njofto, useKonfirmim } from "../kujdesi/ui";
import StafiDheRepartet from "../stafi/StafiDheRepartet";
import {
  aktivizoLlogarine,
  caktivizoLlogarine,
  merrNgarkesen,
  ndryshoRolin,
  perputhetMeKerkimin,
  ROLET_E_STAFIT,
  type AnetariINgarkeses,
  type RoliIStafit,
} from "./api";
import { Cipat, FiltriIRepartit, useLeximi } from "./perbashket";

export const EMRI_I_ROLIT: Record<RoliIStafit, CelesiM5> = {
  DOCTOR: "m17_role_doctor",
  NURSE: "m17_role_nurse",
  HEAD_NURSE: "m17_role_head_nurse",
  CLEANER: "m17_role_cleaner",
};

const LICENCA: Record<string, CelesiM5> = {
  E_VLEFSHME: "m22_st_valid",
  SKADON: "m22_st_expiring",
  SKADUAR: "m22_st_expired",
  MUNGON: "m22_st_missing",
};

/**
 * M23: stafi sipas rolit, me ngarkesen aktuale (numra nga serveri, jo vleresim
 * performance), licencen, repartin dhe disponueshmerine. Administratori ndryshon
 * rolin midis roleve te stafit dhe caktivizon/aktivizon llogari, gjithmone me
 * konfirmim; serveri refuzon ndryshimin e vetes dhe dhenien e rolit ADMIN.
 */
export default function StafiIAdminit({
  roliFillestar = null,
  onLicencat,
}: {
  roliFillestar?: RoliIStafit | null;
  onLicencat: () => void;
}) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [roli, setRoli] = useState<RoliIStafit | null>(roliFillestar);
  const [reparti, setReparti] = useState<string | null>(null);
  const [kerkimi, setKerkimi] = useState("");
  const [zgjedhur, setZgjedhur] = useState<AnetariINgarkeses | null>(null);
  const [repartet, setRepartet] = useState(false);

  const lexo = useCallback(() => merrNgarkesen(reparti), [reparti]);
  const { data, gabim, dukeRifreskuar, rifresko } = useLeximi(lexo, String(reparti));

  const lista = useMemo(
    () => (data ?? []).filter((a) => (roli === null || a.roli === roli) && perputhetMeKerkimin(a.emri, kerkimi)),
    [data, roli, kerkimi]
  );

  if (repartet) return <StafiDheRepartet admin onKthehu={() => setRepartet(false)} />;

  const opsionet: { value: RoliIStafit | null; label: string }[] = [
    { value: null, label: t("m23_all_roles") },
    ...ROLET_E_STAFIT.map((r) => ({
      value: r,
      label: `${t(EMRI_I_ROLIT[r])} (${(data ?? []).filter((a) => a.roli === r).length})`,
    })),
  ];

  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m17_staff")} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={dukeRifreskuar} onRefresh={rifresko} />}
      >
        <Text style={s.faint}>{t("m23_staff_hint")}</Text>
        <Cipat vlera={roli} opsionet={opsionet} onNdrysho={setRoli} />
        <FiltriIRepartit vlera={reparti} onNdrysho={setReparti} />
        <TextInput
          value={kerkimi}
          onChangeText={setKerkimi}
          placeholder={t("m23_search_name")}
          style={s.input}
          accessibilityLabel={t("m23_search_name")}
        />
        <View style={[s.wrap, { gap: 8 }]}>
          <Pressable onPress={() => setRepartet(true)} accessibilityRole="button">
            <Text style={s.link}>{t("m23_assign_wards")} ›</Text>
          </Pressable>
          <Pressable onPress={onLicencat} accessibilityRole="button">
            <Text style={s.link}>{t("m22_licenses")} ›</Text>
          </Pressable>
        </View>
        {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
        {!data && !gabim ? <Text style={s.muted}>{t("loading")}</Text> : null}
        {data && lista.length === 0 ? <Text style={s.muted}>{t("m22_no_staff")}</Text> : null}
        {lista.map((a) => (
          <RreshtiIStafit key={a.user_id} a={a} onPress={() => setZgjedhur(a)} />
        ))}
      </ScrollView>
      <MenaxhimiILlogarise
        anetari={zgjedhur}
        onMbyll={() => setZgjedhur(null)}
        onNdryshim={() => {
          setZgjedhur(null);
          rifresko();
        }}
      />
    </View>
  );
}

function RreshtiIStafit({ a, onPress }: { a: AnetariINgarkeses; onPress: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const disp = a.disponueshmeria
    ? t(`m11_av_${a.disponueshmeria}` as CelesiM5)
    : t("m11_av_unknown");
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.card, !a.aktive && s.cardDone]}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Text style={[s.title, s.flex]} numberOfLines={1}>
          {a.emri ?? t("m23_no_profile")}
        </Text>
        <Text style={s.faint}>{t(EMRI_I_ROLIT[a.roli])}</Text>
      </View>
      <View style={s.wrap}>
        {!a.aktive ? <Etiketa label={t("m23_deactivated")} fg={c.danger} bg={c.dangerSoft} /> : null}
        <Etiketa
          label={disp}
          fg={a.disponueshmeria === "I_LIRE" ? c.success : eshteIZene(a.disponueshmeria) ? c.warning : c.textMuted}
          bg={a.disponueshmeria === "I_LIRE" ? c.successSoft : eshteIZene(a.disponueshmeria) ? c.warningSoft : c.background}
        />
        {a.licenca ? (
          <Etiketa
            label={t("m22_license_for", { emri: t(LICENCA[a.licenca]) })}
            fg={a.licenca === "E_VLEFSHME" ? c.success : a.licenca === "SKADON" ? c.warning : c.danger}
            bg={a.licenca === "E_VLEFSHME" ? c.successSoft : a.licenca === "SKADON" ? c.warningSoft : c.dangerSoft}
          />
        ) : null}
      </View>
      <Text style={s.muted}>
        {[a.reparti ?? t("m17_no_ward"), t("m23_load_now", { n: a.ne_pune }), t("m23_done_7d", { n: a.kryer_7d })].join(" · ")}
      </Text>
    </Pressable>
  );
}

function MenaxhimiILlogarise({
  anetari,
  onMbyll,
  onNdryshim,
}: {
  anetari: AnetariINgarkeses | null;
  onMbyll: () => void;
  onNdryshim: () => void;
}) {
  const { c } = useTema();
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const { pyet, dritarja } = useKonfirmim();
  const [arsyeja, setArsyeja] = useState("");
  const [duke, setDuke] = useState(false);

  const kryej = async (veprimi: () => Promise<void>, mesazhi: CelesiM5) => {
    setDuke(true);
    try {
      await veprimi();
      njofto(t(mesazhi));
      setArsyeja("");
      onNdryshim();
    } catch (e) {
      njofto(t("m5_action_failed"), e instanceof Error ? e.message : "");
    } finally {
      setDuke(false);
    }
  };

  const a = anetari;
  const emri = a?.emri ?? t("m23_no_profile");

  const ndryshoRolinMeKonfirmim = async (r: RoliIStafit) => {
    if (!a || r === a.roli) return;
    const po = await pyet({
      titulli: t("m23_role_confirm_title"),
      teksti: t("m23_role_confirm_body", { emri, nga: t(EMRI_I_ROLIT[a.roli]), ne: t(EMRI_I_ROLIT[r]) }),
      po: t("m23_confirm"),
      jo: t("m5_cancel"),
    });
    if (po) await kryej(() => ndryshoRolin(a.user_id, r), "m23_role_changed");
  };

  const caktivizo = async () => {
    if (!a) return;
    if (arsyeja.trim().length < 3) {
      njofto(t("m23_reason_needed"));
      return;
    }
    const po = await pyet({
      titulli: t("m23_deactivate_title"),
      teksti: t("m23_deactivate_body", { emri }),
      po: t("m23_deactivate"),
      jo: t("m5_cancel"),
    });
    if (po) await kryej(() => caktivizoLlogarine(a.user_id, arsyeja.trim()), "m23_deactivated_ok");
  };

  const aktivizo = async () => {
    if (!a) return;
    const po = await pyet({
      titulli: t("m23_activate_title"),
      teksti: t("m23_activate_body", { emri }),
      po: t("m23_activate"),
      jo: t("m5_cancel"),
    });
    if (po) await kryej(() => aktivizoLlogarine(a.user_id), "m23_activated_ok");
  };

  return (
    <Modal visible={a !== null} transparent animationType="fade" onRequestClose={onMbyll}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 16 }}>
        <ScrollView
          style={{ maxHeight: "90%", width: "100%", maxWidth: 560, alignSelf: "center" }}
          contentContainerStyle={[s.card, { backgroundColor: c.surface, gap: 10 }]}
        >
          {a ? (
            <>
              <Text style={s.bigTitle}>{emri}</Text>
              <Text style={s.muted}>
                {t(EMRI_I_ROLIT[a.roli])} · {a.reparti ?? t("m17_no_ward")}
              </Text>
              <Text style={s.muted}>
                {t("m23_load_now", { n: a.ne_pune })} · {t("m23_done_7d", { n: a.kryer_7d })}
              </Text>
              <Text style={s.faint}>{t("m23_load_hint")}</Text>
              {!a.aktive && a.arsyeja ? (
                <Text style={s.danger}>{t("m23_deactivated_reason", { arsyeja: a.arsyeja })}</Text>
              ) : null}

              <Text style={s.section}>{t("m23_change_role")}</Text>
              <Text style={s.faint}>{t("m23_change_role_hint")}</Text>
              <Cipat
                vlera={a.roli}
                opsionet={ROLET_E_STAFIT.map((r) => ({ value: r, label: t(EMRI_I_ROLIT[r]) }))}
                onNdrysho={(r) => void ndryshoRolinMeKonfirmim(r)}
              />

              <Text style={s.section}>{t("m23_account")}</Text>
              {a.aktive ? (
                <>
                  <Text style={s.faint}>{t("m23_deactivate_hint")}</Text>
                  <TextInput
                    value={arsyeja}
                    onChangeText={setArsyeja}
                    placeholder={t("m23_reason")}
                    maxLength={200}
                    style={s.input}
                    accessibilityLabel={t("m23_reason")}
                  />
                  <Butoni titulli={t("m23_deactivate")} lloji="rrezik" duke={duke} onPress={() => void caktivizo()} />
                </>
              ) : (
                <Butoni titulli={t("m23_activate")} duke={duke} onPress={() => void aktivizo()} />
              )}
              <Butoni titulli={t("m23_close")} lloji="dytesor" onPress={onMbyll} />
            </>
          ) : null}
        </ScrollView>
      </View>
      {dritarja}
    </Modal>
  );
}
