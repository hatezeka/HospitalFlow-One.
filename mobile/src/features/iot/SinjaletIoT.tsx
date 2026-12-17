import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import { useGjuha } from "@/i18n/gjuha";

import { useStiletEKarteles } from "../kartela/stilet";
import { useEtiketat } from "../kujdesi/etiketat";
import { Butoni, Etiketa, njofto, useKontrolliILidhjes, GabimIKartes } from "../kujdesi/ui";
import {
  caktivizoPajisjen,
  dergoSinjalDemo,
  regjistroPajisjenReale,
  grupoSipasDhomes,
  llojetQeMungojne,
  merrPajisjet,
  merrSinjaletEHapura,
  regjistroPajisjenDemo,
  trajtoSinjalin,
  type LlojiIPajisjes,
  type PajisjaIoT,
  type SinjaliIoT,
} from "./api";

type DhomaPerPajisje = { id: string; kodi: string; emri: string; reparti: string | null };

const EMRI_I_PAJISJES = {
  SAPUNI: "m19_dev_SAPUNI",
  KOSHI: "m19_dev_KOSHI",
  PESHQIRET: "m19_dev_PESHQIRET",
} as const;

const SINJALI = {
  SAPUNI: "m19_sig_SAPUNI",
  KOSHI: "m19_sig_KOSHI",
  PESHQIRET: "m19_sig_PESHQIRET",
} as const;

/**
 * M19 — IoT DEMO te ekrani "Dhomat". Sinjalet e hapura i sheh stafi qe i trajton;
 * "Krijo pastrim" e con dhomen ne radhe (veprim i konfirmuar), "Injoro" kerkon arsye.
 * Sinjali vete nuk e ndryshon statusin e dhomes. Administratori menaxhon pajisjet DEMO.
 */
export function KartaESinjaleve({
  menaxher = false,
  dhomat,
  versioni,
  onNdryshim,
}: {
  /** Administratori: shton pajisje DEMO dhe dergon sinjal me dore. */
  menaxher?: boolean;
  /** Dhomat aktive (per shtimin e pajisjeve). */
  dhomat: readonly DhomaPerPajisje[];
  /** Rritet kur ekrani i dhomave rilexohet: sinjalet rilexohen bashke me to. */
  versioni: number;
  onNdryshim: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const [sinjalet, setSinjalet] = useState<SinjaliIoT[] | null>(null);
  const [hapurPajisjet, setHapurPajisjet] = useState(false);
  const [injoron, setInjoron] = useState<string | null>(null);
  const [shenimi, setShenimi] = useState("");
  const [zene, setZene] = useState<string | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);

  const ngarko = useCallback(() => {
    merrSinjaletEHapura()
      .then((x) => {
        setSinjalet(x);
        setGabim(null);
      })
      // UX-S0 (R-01): gabimi nuk fshihet si "asnje sinjal".
      .catch((e: unknown) => setGabim(e instanceof Error ? e.message : ""));
  }, []);

  useEffect(() => {
    ngarko();
  }, [ngarko, versioni]);

  const trajto = async (sinjali: SinjaliIoT, pastrim: boolean) => {
    if (!pastrim && shenimi.trim().length < 3) {
      njofto(t("m19_ignore_min"));
      return;
    }
    setZene(sinjali.id);
    try {
      const r = await trajtoSinjalin(sinjali.id, pastrim, pastrim ? undefined : shenimi.trim());
      njofto(
        r.ishte
          ? t("m19_already")
          : r.statusi === "INJORUAR"
            ? t("m19_ignored")
            : r.ekzistonte
              ? t("m19_cleaning_linked")
              : t("m19_cleaning_created"),
      );
      setInjoron(null);
      setShenimi("");
      ngarko();
      onNdryshim();
    } catch (e) {
      njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
    } finally {
      setZene(null);
    }
  };

  if (gabim !== null) {
    return (
      <View style={s.card}>
        <Text style={s.title}>{t("m19_signals")}</Text>
        <GabimIKartes mesazhi={gabim} onProvo={ngarko} />
      </View>
    );
  }
  if (sinjalet === null || (sinjalet.length === 0 && !menaxher)) return null;

  return (
    <View style={s.card}>
      <View style={s.row}>
        <Text style={[s.title, s.flex]}>{t("m19_signals")}</Text>
        {sinjalet.some((x) => x.demo) || menaxher ? (
          <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} />
        ) : null}
      </View>
      <Text style={s.faint}>{t("m19_signals_demo")}</Text>

      {sinjalet.length === 0 ? <Text style={s.muted}>{t("m19_none_signals")}</Text> : null}
      {sinjalet.map((x) => (
        <View key={x.id} style={{ gap: 6, paddingTop: 8 }}>
          <Text style={s.title}>
            {x.dhoma_kodi} · {t(SINJALI[x.lloji])}
          </Text>
          <Text style={s.faint}>
            {[x.reparti, kohaMePare(x.krijuar_me)].filter(Boolean).join(" · ")}
          </Text>
          {injoron === x.id ? (
            <>
              <TextInput
                style={s.input}
                value={shenimi}
                onChangeText={setShenimi}
                placeholder={t("m19_ignore_ph")}
                placeholderTextColor={c.placeholder}
                maxLength={300}
              />
              <View style={s.actions}>
                <Butoni
                  titulli={t("m19_ignore")}
                  lloji="rrezik"
                  duke={zene === x.id}
                  onPress={() => trajto(x, false)}
                />
                <Butoni
                  titulli={t("m5_cancel")}
                  lloji="dytesor"
                  onPress={() => {
                    setInjoron(null);
                    setShenimi("");
                  }}
                />
              </View>
            </>
          ) : (
            <View style={s.actions}>
              <Butoni titulli={t("m19_create_cleaning")} duke={zene === x.id} onPress={() => trajto(x, true)} />
              <Butoni
                titulli={t("m19_ignore")}
                lloji="dytesor"
                onPress={() => {
                  setInjoron(x.id);
                  setShenimi("");
                }}
              />
            </View>
          )}
        </View>
      ))}

      {menaxher ? (
        <Butoni titulli={t("m19_devices")} lloji="dytesor" onPress={() => setHapurPajisjet(true)} />
      ) : null}
      {menaxher ? (
        <Modal
          visible={hapurPajisjet}
          transparent
          animationType="fade"
          onRequestClose={() => setHapurPajisjet(false)}
        >
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
            <View style={[s.card, { maxHeight: "85%", gap: 10 }]}>
              <PajisjetDemo
                dhomat={dhomat}
                onNdryshim={() => {
                  ngarko();
                }}
              />
              <Butoni titulli={t("m19_close")} lloji="dytesor" onPress={() => setHapurPajisjet(false)} />
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/** Administratori: pajisjet DEMO sipas dhomes, shtimi/caktivizimi dhe "Dergo sinjal DEMO". */
function PajisjetDemo({ dhomat, onNdryshim }: { dhomat: readonly DhomaPerPajisje[]; onNdryshim: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [pajisjet, setPajisjet] = useState<PajisjaIoT[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [zene, setZene] = useState<string | null>(null);
  const [celesiIRi, setCelesiIRi] = useState<{ pajisja_id: string; celesi: string } | null>(null);

  const ngarko = useCallback(() => {
    merrPajisjet()
      .then((p) => {
        setPajisjet(p);
        setGabim(null);
      })
      .catch((e: unknown) => setGabim(e instanceof Error ? e.message : t("m5_load_failed")));
  }, [t]);

  useEffect(() => {
    ngarko();
  }, [ngarko]);

  const kaLidhje = useKontrolliILidhjes();
  const bej = async (celesi: string, veprimi: () => Promise<unknown>, mesazhi?: string) => {
    if (!kaLidhje()) return; // UX-S0 (R-03): pa internet veprimi nuk nis
    setZene(celesi);
    try {
      await veprimi();
      if (mesazhi) njofto(mesazhi);
      ngarko();
      onNdryshim();
    } catch (e) {
      njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
    } finally {
      setZene(null);
    }
  };

  const grupet = pajisjet ? grupoSipasDhomes(pajisjet) : [];
  const sipasDhomes = new Map(grupet.map((g) => [g.dhoma_id, g.pajisjet]));

  return (
    <>
      <View style={s.row}>
        <Text style={[s.title, s.flex]}>{t("m19_devices")}</Text>
        <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} />
      </View>
      <Text style={s.faint}>{t("m19_devices_hint")}</Text>
      {gabim ? <Text style={s.danger}>{gabim}</Text> : null}
      {celesiIRi ? (
        <View style={[s.card, { gap: 4, backgroundColor: c.warningSoft, borderColor: c.warning }]}>
          <Text style={[s.title, { color: c.warning }]}>{t("m20_iot_key_title")}</Text>
          <Text style={s.faint}>{t("m20_iot_key_hint")}</Text>
          <Text selectable style={s.body}>x-pajisja-id: {celesiIRi.pajisja_id}</Text>
          <Text selectable style={s.body}>x-pajisja-celesi: {celesiIRi.celesi}</Text>
          <Butoni titulli={t("m20_iot_key_done")} lloji="dytesor" onPress={() => setCelesiIRi(null)} />
        </View>
      ) : null}
      {pajisjet === null && !gabim ? <ActivityIndicator color={c.accent} /> : null}
      {pajisjet !== null ? (
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 12 }}>
          {dhomat.map((d) => {
            const teDhomes = sipasDhomes.get(d.id) ?? [];
            return (
              <View key={d.id} style={{ gap: 6 }}>
                <Text style={s.title}>
                  {d.kodi} · {d.emri}
                  {d.reparti ? ` · ${d.reparti}` : ""}
                </Text>
                {teDhomes.map((p) => (
                  <View key={p.id} style={[s.row, { opacity: p.aktive ? 1 : 0.55, flexWrap: "wrap", gap: 6 }]}>
                    <Text style={[s.muted, s.flex]}>
                      {t(EMRI_I_PAJISJES[p.lloji])}
                      {p.aktive ? "" : ` · ${t("m19_inactive")}`}
                    </Text>
                    {p.demo ? <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} /> : null}
                    {p.aktive && p.sinjali_hapur ? (
                      <Etiketa label={t("m19_signal_open")} fg={c.danger} bg={c.dangerSoft} />
                    ) : null}
                    {p.aktive && p.demo && !p.sinjali_hapur ? (
                      <Butoni
                        titulli={t("m19_send_signal")}
                        duke={zene === `s-${p.id}`}
                        onPress={() => bej(`s-${p.id}`, () => dergoSinjalDemo(p.id), t("m19_signal_sent"))}
                      />
                    ) : null}
                    <Butoni
                      titulli={t(p.demo ? "m20_iot_make_real" : "m20_iot_new_key")}
                      lloji="dytesor" kerkonLidhje
                      duke={zene === `k-${p.id}`}
                      onPress={() =>
                        bej(`k-${p.id}`, async () => setCelesiIRi(await regjistroPajisjenReale(d.id, p.lloji)))
                      }
                    />
                    {p.aktive ? (
                      <Butoni
                        titulli={t("m19_deactivate")}
                        lloji="dytesor" kerkonLidhje
                        duke={zene === `c-${p.id}`}
                        onPress={() => bej(`c-${p.id}`, () => caktivizoPajisjen(p.id))}
                      />
                    ) : null}
                  </View>
                ))}
                <View style={s.wrap}>
                  {llojetQeMungojne(teDhomes).map((l: LlojiIPajisjes) => (
                    <Pressable
                      key={l}
                      style={s.chip}
                      disabled={zene !== null}
                      onPress={() => void bej(`r-${d.id}-${l}`, () => regjistroPajisjenDemo(d.id, l))}
                      accessibilityRole="button"
                    >
                      <Text style={s.chipText}>{t("m19_add", { pajisja: t(EMRI_I_PAJISJES[l]) })}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            );
          })}
        </ScrollView>
      ) : null}
    </>
  );
}
