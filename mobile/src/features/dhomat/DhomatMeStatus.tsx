import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Ikona, type EmriIkones } from "@/components/Ikona";
import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";
import type { Ngjyrat } from "@/tema/tema";

import {
  filloPastrimin,
  merrPastrimin,
  perfundoPastrimin,
} from "../dokumentimi/api";
import { useStiletEKarteles } from "../kartela/stilet";
import { useEtiketat } from "../kujdesi/etiketat";
import {
  Butoni,
  DukeNgarkuar,
  Etiketa,
  Gabim,
  KokaEDetajit,
  njofto,
  useKonfirmim,
  useKontrolliILidhjes,
  GabimIKartes,
} from "../kujdesi/ui";
import { useNdryshimeLive } from "../kujdesi/useNdryshimeLive";
import { kodiIVendit } from "../lokacionet/api";
import { LexuesiIQR } from "../lokacionet/SkaneriIVendit";
import { useLokacionet } from "../lokacionet/useLokacionet";
import {
  dhomaNgaQr,
  dhomatERepartit,
  eshtePastrimIHapur,
  inspektoDhomen,
  leshoPastrimin,
  merrCilesimet,
  merrDhomat,
  merrRepartinIm,
  numeroStatuset,
  renditDhomat,
  STATUSET_E_DHOMES,
  type DhomaMeStatus,
  type RezultatiIDhomesQR,
  type Cilesimi,
  type StatusiIDhomes,
  vendosCilesimin,
} from "./api";
import { KartaESinjaleve } from "../iot/SinjaletIoT";
import { FotoEPastrimit } from "./FotoEPastrimit";
import { SkemaEKatit } from "./SkemaEKatit";
import { PengesatEDhomes } from "./Pengesat";

export const PAMJA_E_STATUSIT: Record<
  StatusiIDhomes,
  {
    celesi: CelesiM5;
    ikona: EmriIkones;
    ngjyra: (c: Ngjyrat) => [string, string];
  }
> = {
  PER_PASTRIM: {
    celesi: "m16_st_to_clean",
    ikona: "pastrim",
    ngjyra: (c) => [c.warning, c.warningSoft],
  },
  NE_PASTRIM: {
    celesi: "m16_st_cleaning",
    ikona: "proces",
    ngjyra: (c) => [c.info, c.infoSoft],
  },
  PER_INSPEKTIM: {
    celesi: "m18_st_inspect",
    ikona: "kerko",
    ngjyra: (c) => [c.danger, c.dangerSoft],
  },
  ME_PENGESE: {
    celesi: "m29_st_blocked",
    ikona: "urgjent",
    ngjyra: (c) => [c.danger, c.dangerSoft],
  },
  E_ZENE: {
    celesi: "m16_st_occupied",
    ikona: "carcafe",
    ngjyra: (c) => [c.accent, c.accentSoft],
  },
  E_GATSHME: {
    celesi: "m16_st_ready",
    ikona: "kryer",
    ngjyra: (c) => [c.success, c.successSoft],
  },
};

type Filtri = StatusiIDhomes | "te_gjitha";

/**
 * Statusi i dhomave (M16, A3): kush punon ne repart sheh cilat dhoma presin pastrim,
 * cilat jane ne pastrim, te zena ose te gatshme. Pastruesi i merr dhe i kryen nga ketu
 * (Merre → Fillo pastrimin → U krye, ose Lësho). Pa emra pacientesh: vetem numri i tyre.
 * M17: skanimi i QR-se ne dere (A4), rifreskim live (A6) dhe filtri "Reparti im" (A8).
 */
export default function DhomatMeStatus({
  pastruesi = false,
  inspektues = false,
  menaxher = false,
  adminIoT = false,
  onKthehu,
  kodiQR,
}: {
  pastruesi?: boolean;
  /** M18: infermierja konfirmon pastrimin kur inspektimi eshte ndezur. */
  inspektues?: boolean;
  /** M18: kryeinfermierja ose administratori ndez/fik inspektimin. */
  menaxher?: boolean;
  /** M19: administratori menaxhon pajisjet IoT DEMO dhe dergon sinjal me dore. */
  adminIoT?: boolean;
  onKthehu?: () => void;
  /** Kodi nga link-u `hospitalflow://vend/<kodi>` (QR e hapur me kameren e telefonit). */
  kodiQR?: string;
}) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const lokacionet = useLokacionet();
  const [dhomat, setDhomat] = useState<DhomaMeStatus[] | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [rifreskim, setRifreskim] = useState(false);
  const [filtri, setFiltri] = useState<Filtri>("te_gjitha");
  const [reparti, setReparti] = useState<{ id: string; emri: string } | null>(
    null,
  );
  const [vetemReparti, setVetemReparti] = useState(false);
  const [skanon, setSkanon] = useState(false);
  const [qr, setQr] = useState<RezultatiIDhomesQR | null>(null);
  const [dukeQR, setDukeQR] = useState(false);
  const [pamja, setPamja] = useState<"lista" | "skema">("lista");
  const [ngaSkema, setNgaSkema] = useState<string | null>(null);
  const [inspektimi, setInspektimi] = useState<Cilesimi | null>(null);
  // M19: sinjalet IoT rilexohen sa here rilexohen dhomat.
  const [versioniISinjaleve, setVersioniISinjaleve] = useState(0);

  const ngarko = useCallback(
    async (heshtur = false) => {
      try {
        setDhomat(await merrDhomat());
        setVersioniISinjaleve((v) => v + 1);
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

  // Leximi i pare (rilexim: terheqje poshte, pas veprimeve, live dhe "Provo perseri").
  useEffect(() => {
    let aktiv = true;
    merrDhomat()
      .then((d) => {
        if (aktiv) setDhomat(d);
      })
      .catch((e: unknown) => {
        if (aktiv)
          setGabim(e instanceof Error ? e.message : t("m5_load_failed"));
      });
    merrRepartinIm()
      .then((r) => {
        if (aktiv) setReparti(r);
      })
      .catch(() => undefined);
    merrCilesimet()
      .then((c) => {
        if (aktiv)
          setInspektimi(
            c.find((x) => x.celesi === "inspektimi_pas_pastrimit") ?? null,
          );
      })
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, [t]);

  // A6: pastrimi ose pranimi/shkarkimi ndryshon diku: lista rilexohet vete.
  useNdryshimeLive(
    [{ tabela: "kerkesat_pastrimit" }, { tabela: "hospitalizimet" }],
    () => void ngarko(true),
  );

  const skano = useCallback(
    async (teksti: string) => {
      const kodi = kodiIVendit(teksti);
      if (!kodi) {
        njofto(t("m14_bad_code"));
        return;
      }
      setDukeQR(true);
      try {
        setQr(await dhomaNgaQr(kodi));
      } catch (e) {
        njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
      } finally {
        setDukeQR(false);
      }
    },
    [t],
  );

  // QR nga link-u: kontrollohet nje here kur hapet ekrani.
  const fillestar = useRef(kodiQR);
  useEffect(() => {
    const kodi = fillestar.current;
    fillestar.current = undefined;
    if (!kodi) return;
    let aktiv = true;
    dhomaNgaQr(kodiIVendit(kodi) ?? "")
      .then((r) => {
        if (aktiv) setQr(r);
      })
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, []);

  const numrat = dhomat ? numeroStatuset(dhomat) : null;
  const neRepart =
    dhomat && reparti && vetemReparti
      ? dhomatERepartit(dhomat, lokacionet, reparti.id)
      : dhomat;
  const shfaqura = neRepart
    ? renditDhomat(
        filtri === "te_gjitha"
          ? neRepart
          : neRepart.filter((d) => d.statusi === filtri),
      )
    : [];
  // Pas nje veprimi nga karta e skanuar, karta merr statusin e ri nga lista.
  const dhomaESkanuar =
    qr?.ok && qr.dhoma
      ? (dhomat?.find((d) => d.id === qr.dhoma?.id) ?? qr.dhoma)
      : null;

  const pjesaEQR = (
    <>
      {skanon && !qr ? (
        <LexuesiIQR
          duke={dukeQR}
          onKod={(k) => void skano(k)}
          udhezimi={t("m17_scan_room_hint")}
        />
      ) : null}
      {qr ? (
        <View style={{ gap: 8 }}>
          {dhomaESkanuar ? (
            <KartaEDhomes
              d={dhomaESkanuar}
              pastruesi={pastruesi}
              inspektues={inspektues}
              menaxher={menaxher}
              onNdryshim={() => void ngarko(true)}
              theksuar
            />
          ) : (
            <View style={s.card}>
              <Text style={s.title}>
                {!qr.ok && qr.arsyeja === "jo_dhome"
                  ? t("m17_not_a_room", { vendi: qr.vendi ?? "" })
                  : t(
                      !qr.ok && qr.arsyeja === "shume_tentativa"
                        ? "m14_too_many"
                        : "m14_unknown",
                    )}
              </Text>
            </View>
          )}
          <Butoni
            titulli={t("m14_again")}
            lloji="dytesor"
            onPress={() => {
              setQr(null);
              setSkanon(true);
            }}
          />
        </View>
      ) : null}
    </>
  );

  const permbajtja = gabim ? (
    <Gabim
      mesazhi={gabim}
      onProvo={() => {
        setGabim(null);
        setDhomat(null);
        void ngarko();
      }}
    />
  ) : dhomat === null || numrat === null ? (
    <DukeNgarkuar />
  ) : (
    <ScrollView
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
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
      <Text style={s.muted}>
        {t(pastruesi ? "m16_sub_cleaner" : "m16_sub_staff")}
      </Text>
      <Butoni
        titulli={skanon || qr ? t("m17_scan_close") : t("m17_scan_room")}
        lloji="dytesor"
        onPress={() => {
          const hapur = skanon || qr !== null;
          setQr(null);
          setSkanon(!hapur);
        }}
      />
      {pjesaEQR}

      <KartaESinjaleve
        menaxher={adminIoT}
        dhomat={dhomat}
        versioni={versioniISinjaleve}
        onNdryshim={() => void ngarko(true)}
      />

      {menaxher || inspektimi?.aktiv ? (
        <KartaEInspektimit
          cilesimi={inspektimi}
          menaxher={menaxher}
          onNdryshim={(aktiv) =>
            vendosCilesimin("inspektimi_pas_pastrimit", aktiv)
              .then(() =>
                setInspektimi({
                  celesi: "inspektimi_pas_pastrimit",
                  aktiv,
                  demo: false,
                  perditesuar_me: new Date().toISOString(),
                }),
              )
              .then(() => ngarko(true))
              .catch((e: unknown) =>
                njofto(
                  t("m5_something_wrong"),
                  e instanceof Error ? e.message : "",
                ),
              )
          }
        />
      ) : null}

      <View style={s.wrap}>
        {(["lista", "skema"] as const).map((v) => (
          <Pressable
            key={v}
            style={[s.chip, pamja === v && s.chipOn]}
            onPress={() => {
              setPamja(v);
              setNgaSkema(null);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: pamja === v }}
          >
            <Text style={[s.chipText, pamja === v && s.chipTextOn]}>
              {t(v === "lista" ? "m18_view_list" : "m18_view_plan")}
            </Text>
          </Pressable>
        ))}
      </View>

      {pamja === "skema" ? (
        <>
          {ngaSkema && dhomat.find((d) => d.id === ngaSkema) ? (
            <KartaEDhomes
              d={dhomat.find((d) => d.id === ngaSkema) as DhomaMeStatus}
              pastruesi={pastruesi}
              inspektues={inspektues}
              menaxher={menaxher}
              onNdryshim={() => void ngarko(true)}
              theksuar
            />
          ) : (
            <Text style={s.faint}>{t("m18_plan_tap")}</Text>
          )}
          <SkemaEKatit dhomat={dhomat} onZgjidh={setNgaSkema} redaktues={adminIoT} />
        </>
      ) : (
        <>
          <View style={s.wrap}>
            {reparti ? (
              <Pressable
                style={[s.chip, vetemReparti && s.chipOn]}
                onPress={() => setVetemReparti((x) => !x)}
                accessibilityRole="button"
                accessibilityState={{ selected: vetemReparti }}
              >
                <Text style={[s.chipText, vetemReparti && s.chipTextOn]}>
                  {t("m17_my_ward", { reparti: reparti.emri })}
                </Text>
              </Pressable>
            ) : null}
            {(["te_gjitha", ...STATUSET_E_DHOMES] as const).map((v) => (
              <Pressable
                key={v}
                style={[s.chip, filtri === v && s.chipOn]}
                onPress={() => setFiltri(v)}
                accessibilityRole="button"
                accessibilityState={{ selected: filtri === v }}
              >
                <Text style={[s.chipText, filtri === v && s.chipTextOn]}>
                  {v === "te_gjitha"
                    ? t("m16_all", { n: dhomat.length })
                    : `${t(PAMJA_E_STATUSIT[v].celesi)} · ${numrat[v]}`}
                </Text>
              </Pressable>
            ))}
          </View>

          {dhomat.length === 0 ? (
            <View style={s.card}>
              <Text style={s.title}>{t("m16_none")}</Text>
              <Text style={s.muted}>{t("m16_none_body")}</Text>
            </View>
          ) : shfaqura.length === 0 ? (
            <Text style={s.muted}>{t("m16_none_filter")}</Text>
          ) : (
            shfaqura.map((d) => (
              <KartaEDhomes
                key={d.id}
                d={d}
                pastruesi={pastruesi}
                inspektues={inspektues}
                menaxher={menaxher}
                onNdryshim={() => void ngarko(true)}
              />
            ))
          )}
        </>
      )}
      <Text style={s.faint}>{t("m16_how")}</Text>
    </ScrollView>
  );

  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={s.screen}>
      <KokaEDetajit titulli={t("m16_rooms")} onKthehu={onKthehu} />
      {permbajtja}
    </SafeAreaView>
  );
}

/** Nje dhome: statusi, numri i pacienteve dhe (per pastruesin) veprimet e pastrimit. */
function KartaEDhomes({
  d,
  pastruesi,
  inspektues = false,
  menaxher = false,
  onNdryshim,
  theksuar = false,
}: {
  d: DhomaMeStatus;
  pastruesi: boolean;
  inspektues?: boolean;
  menaxher?: boolean;
  onNdryshim: () => void;
  theksuar?: boolean;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const { kohaMePare } = useEtiketat();
  const { pyet, dritarja } = useKonfirmim();
  const [zene, setZene] = useState<string | null>(null);
  const [ripastrim, setRipastrim] = useState(false);
  const [shenimi, setShenimi] = useState("");
  const p = PAMJA_E_STATUSIT[d.statusi];
  const [fg, bg] = p.ngjyra(c);

  const kaLidhje = useKontrolliILidhjes();
  const veprim = async (emri: string, fn: () => Promise<unknown>) => {
    if (!kaLidhje()) return; // UX-S0 (R-03): pa internet veprimi nuk nis
    setZene(emri);
    try {
      await fn();
    } catch (e) {
      njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
    } finally {
      setZene(null);
      onNdryshim();
    }
  };

  const kryeje = async (id: string) => {
    const po = await pyet({
      titulli: t("m16_done_q", { dhoma: d.kodi }),
      teksti: t("m16_done_q_body"),
      po: t("m16_done"),
      jo: t("m5_cancel"),
    });
    if (po) await veprim("kryeje", () => perfundoPastrimin(id));
  };

  const lesho = async (id: string) => {
    const po = await pyet({
      titulli: t("m17_release_q", { dhoma: d.kodi }),
      teksti: t("m17_release_q_body"),
      po: t("m17_release"),
      jo: t("m5_cancel"),
    });
    if (po) await veprim("lesho", () => leshoPastrimin(id));
  };

  const inspekto = async (id: string, ok: boolean) => {
    if (!ok && shenimi.trim().length < 3) {
      njofto(t("m18_reclean_note"), t("m18_reclean_min"));
      return;
    }
    await veprim(ok ? "ok" : "ripastro", () =>
      inspektoDhomen(id, ok, ok ? undefined : shenimi.trim()),
    );
    setRipastrim(false);
    setShenimi("");
  };

  const veprimetEInspektimit = () => {
    if (!inspektues || d.statusi !== "PER_INSPEKTIM" || !d.pastrimi_id)
      return null;
    const id = d.pastrimi_id;
    if (ripastrim) {
      return (
        <View style={{ gap: 8 }}>
          <TextInput
            style={s.input}
            value={shenimi}
            onChangeText={setShenimi}
            placeholder={t("m18_reclean_ph")}
            placeholderTextColor={c.placeholder}
            maxLength={300}
          />
          <View style={s.actions}>
            <View style={s.flex}>
              <Butoni
                titulli={t("m5_cancel")}
                lloji="dytesor"
                onPress={() => setRipastrim(false)}
              />
            </View>
            <View style={s.flex}>
              <Butoni
                titulli={t("m18_reclean")}
                lloji="rrezik"
                duke={zene === "ripastro"}
                onPress={() => void inspekto(id, false)}
              />
            </View>
          </View>
        </View>
      );
    }
    return (
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni
            titulli={t("m18_reclean")}
            lloji="dytesor"
            onPress={() => setRipastrim(true)}
          />
        </View>
        <View style={s.flex}>
          <Butoni
            titulli={t("m18_inspect_ok")}
            duke={zene === "ok"}
            onPress={() => void inspekto(id, true)}
          />
        </View>
      </View>
    );
  };

  const veprimet = () => {
    if (!pastruesi || !d.pastrimi_id || !eshtePastrimIHapur(d)) return null;
    const id = d.pastrimi_id;
    if (!d.marre) {
      return (
        <Butoni
          titulli={t("m15_take")}
          duke={zene === "merre"}
          onPress={() => veprim("merre", () => merrPastrimin(id))}
        />
      );
    }
    if (!d.imja) return null;
    return (
      <View style={s.actions}>
        <View style={s.flex}>
          <Butoni
            titulli={t("m17_release")}
            lloji="dytesor" kerkonLidhje
            duke={zene === "lesho"}
            onPress={() => lesho(id)}
          />
        </View>
        <View style={s.flex}>
          {d.filluar_me ? (
            <Butoni
              titulli={t("m16_done")}
              duke={zene === "kryeje"}
              onPress={() => kryeje(id)}
            />
          ) : (
            <Butoni
              titulli={t("m16_start")}
              duke={zene === "fillo"}
              onPress={() => veprim("fillo", () => filloPastrimin(id))}
            />
          )}
        </View>
      </View>
    );
  };

  return (
    <View
      style={[
        s.card,
        d.prioriteti === "larte" && d.pastrimi_id ? s.cardUrgent : null,
        theksuar ? { borderColor: c.accent, borderWidth: 2 } : null,
      ]}
    >
      <View style={s.row}>
        <View style={[s.icon, { backgroundColor: bg }]}>
          <Ikona emri={p.ikona} ngjyra={fg} madhesia={20} />
        </View>
        <View style={s.flex}>
          <Text style={s.title}>{d.emri}</Text>
          {d.reparti ? <Text style={s.faint}>{d.reparti}</Text> : null}
        </View>
        <Etiketa label={t(p.celesi)} fg={fg} bg={bg} />
      </View>
      <Text style={s.muted}>
        {d.pacientet > 0
          ? t("m16_patients", { n: d.pacientet })
          : t("m16_no_patients")}
        {d.statusi === "PER_INSPEKTIM" && d.kerkuar_me
          ? ` · ${t("m18_cleaned_at", { koha: kohaMePare(d.kerkuar_me) })}`
          : d.pastrimi_id && d.kerkuar_me
            ? ` · ${t("m16_requested", { koha: kohaMePare(d.kerkuar_me) })}`
            : ""}
        {d.pastrimi_id && d.prioriteti === "larte"
          ? ` · ${t("m16_urgent")}`
          : ""}
      </Text>
      {d.pastrimi_id && d.marre ? (
        <Text style={s.faint}>
          {d.imja ? t("m16_yours") : t("m15_taken_other")}
          {d.filluar_me
            ? ` · ${t("m16_started", { koha: kohaMePare(d.filluar_me) })}`
            : ""}
        </Text>
      ) : null}
      {veprimet()}
      {d.pastrimi_id && ((pastruesi && d.imja && d.filluar_me) || (inspektues && d.statusi === "PER_INSPEKTIM")) ? (
        <FotoEPastrimit
          key={d.pastrimi_id}
          pastrimiId={d.pastrimi_id}
          mundTeShtoje={pastruesi && !!d.imja && !!d.filluar_me}
        />
      ) : null}
      {veprimetEInspektimit()}
      <PengesatEDhomes
        dhomaId={d.id}
        hapur={d.statusi === "ME_PENGESE"}
        raportues={pastruesi || inspektues || menaxher}
        menaxher={menaxher}
        onNdryshim={onNdryshim}
      />
      {dritarja}
    </View>
  );
}

/** D-8 (M18): inspektimi pas pastrimit; DEMO derisa spitali ta vendose vete. */
function KartaEInspektimit({
  cilesimi,
  menaxher,
  onNdryshim,
}: {
  cilesimi: Cilesimi | null;
  menaxher: boolean;
  onNdryshim: (aktiv: boolean) => Promise<unknown>;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [zene, setZene] = useState(false);
  const kaLidhje = useKontrolliILidhjes();
  const aktiv = cilesimi?.aktiv ?? false;
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Text style={[s.title, s.flex]}>{t("m18_inspection")}</Text>
        {cilesimi?.demo ? (
          <Etiketa label="DEMO" fg={c.warning} bg={c.warningSoft} />
        ) : null}
        {menaxher ? (
          <Switch
            value={aktiv}
            disabled={zene}
            onValueChange={(v) => {
              if (!kaLidhje()) return; // UX-S0 (R-03)
              setZene(true);
              void onNdryshim(v).finally(() => setZene(false));
            }}
            accessibilityLabel={t("m18_inspection")}
          />
        ) : null}
      </View>
      <Text style={s.muted}>
        {t(aktiv ? "m18_inspection_on" : "m18_inspection_off")}
      </Text>
      {cilesimi?.demo ? (
        <Text style={s.faint}>{t("m18_inspection_demo")}</Text>
      ) : null}
    </View>
  );
}

/** Karta ne kryefaqen e infermieres: sa dhoma presin pastrim ose jane ne pastrim. */
export function KartaEDhomave({ onHap }: { onHap: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  const [numrat, setNumrat] = useState<ReturnType<
    typeof numeroStatuset
  > | null>(null);
  const [gabim, setGabim] = useState<string | null>(null);
  const [provo, setProvo] = useState(0);

  useEffect(() => {
    let aktiv = true;
    merrDhomat()
      .then((d) => {
        if (!aktiv) return;
        setNumrat(numeroStatuset(d));
        setGabim(null);
      })
      .catch((e: unknown) => {
        // UX-S0 (R-01): karta nuk zhduket kur leximi deshton.
        if (aktiv) setGabim(e instanceof Error ? e.message : "");
      });
    return () => {
      aktiv = false;
    };
  }, [provo]);

  if (gabim !== null) {
    return (
      <View style={[s.card, { marginHorizontal: 16, marginTop: 6 }]}>
        <View style={s.row}>
          <Ikona emri="pastrim" ngjyra={c.textMuted} madhesia={18} />
          <Text style={[s.title, s.flex]}>{t("m16_tab_rooms")}</Text>
        </View>
        <GabimIKartes mesazhi={gabim} onProvo={() => setProvo((x) => x + 1)} />
      </View>
    );
  }
  if (!numrat) return null;
  const neRadhe = numrat.PER_PASTRIM + numrat.NE_PASTRIM;
  return (
    <Pressable
      onPress={onHap}
      accessibilityRole="button"
      style={[s.card, s.row, { marginHorizontal: 16, marginTop: 6 }]}
    >
      <Ikona
        emri="pastrim"
        ngjyra={neRadhe > 0 ? c.warning : c.success}
        madhesia={18}
      />
      <Text style={[s.title, s.flex]}>
        {neRadhe > 0
          ? t("m16_card_busy", { n: numrat.PER_PASTRIM, m: numrat.NE_PASTRIM })
          : t("m16_card_ready", { n: numrat.E_GATSHME })}
      </Text>
      <Ikona emri="perpara" ngjyra={c.accent} madhesia={18} />
    </Pressable>
  );
}
