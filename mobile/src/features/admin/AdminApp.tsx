import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Ikona, type EmriIkones } from "@/components/Ikona";
import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";
import { TemaERolit, useTema } from "@/tema/tema";

import DhomatMeStatus from "../dhomat/DhomatMeStatus";
import { RregullatEEskalimit } from "../kartela/Eskalimi";
import { useStiletEKarteles } from "../kartela/stilet";
import { FaqjaEProfilit, ShiritiPoshte, type SkedaEShiritit } from "../kujdesi/FaqetEPasqyres";
import { inicialetE } from "../kujdesi/Pasqyra";
import { KokaEDetajit } from "../kujdesi/ui";
import LicencatEStafit from "../licencat/LicencatEStafit";
import NdertuesiIHartes from "../harta/NdertuesiIHartes";
import EtiketatQR from "../lokacionet/EtiketatQR";
import type { RoliIStafit } from "./api";
import Auditimi from "./Auditimi";
import KreuIAdminit from "./KreuIAdminit";
import Operacionet, { type FiltriIOperacioneve } from "./Operacionet";
import Raportet from "./Raportet";
import RoletDheLejet from "./RoletDheLejet";
import StafiIAdminit from "./StafiIAdminit";
import Struktura from "./Struktura";

type Skeda = "kreu" | "live" | "dhomat" | "stafi" | "spitali";
type Pamja =
  | "home"
  | "licencat"
  | "rregullat"
  | "etiketat"
  | "struktura"
  | "harta"
  | "raportet"
  | "auditimi"
  | "rolet"
  | "profili";

/**
 * M22–M23: qendra e administrimit. Administratori koordinon strukturen, stafin,
 * licencat dhe rrjedhen operative te te gjitha moduleve (kujdesi, pastrimi,
 * dhomat, pajisjet). Nuk sheh kartela, raporte mjekesore, pershkrime kerkesash
 * apo bisedat dhe nuk merr vendime klinike: serveri nuk ia lejon dhe aplikacioni
 * nuk i ofron.
 */
export default function AdminApp({
  emri,
  onDil,
  kodiQR,
  hapDhomat = false,
}: {
  emri: string;
  onDil: () => void;
  kodiQR?: string;
  hapDhomat?: boolean;
}) {
  const { c } = useTema();
  const { t } = useGjuha();
  const [skeda, setSkeda] = useState<Skeda>(() => (kodiQR || hapDhomat ? "dhomat" : "kreu"));
  const [pamja, setPamja] = useState<Pamja>("home");
  // Filtrat qe i dergon kryefaqja te skedat e tjera; celesi e rihap ekranin me filtrin e ri.
  const [filtriOps, setFiltriOps] = useState<{ f: FiltriIOperacioneve; n: number }>({ f: "hapur", n: 0 });
  const [roliStafit, setRoliStafit] = useState<{ r: RoliIStafit | null; n: number }>({ r: null, n: 0 });
  const home = () => setPamja("home");

  const skedat: SkedaEShiritit[] = [
    { celesi: "kreu", label: t("m6_tab_home"), ikona: "shtepi" },
    { celesi: "live", label: t("m23_tab_live"), ikona: "proces" },
    { celesi: "dhomat", label: t("m16_tab_rooms"), ikona: "carcafe" },
    { celesi: "stafi", label: t("m17_staff_tab"), ikona: "staf" },
    { celesi: "spitali", label: t("m22_tab_hospital"), ikona: "rregullime" },
  ];

  const ekrani = (() => {
    if (pamja === "licencat") return <LicencatEStafit onKthehu={home} />;
    if (pamja === "rregullat") return <RregullatEEskalimit onKthehu={home} />;
    if (pamja === "etiketat") return <EtiketatQR onKthehu={home} />;
    if (pamja === "struktura") return <Struktura onKthehu={home} />;
    if (pamja === "harta") return <NdertuesiIHartes onKthehu={home} />;
    if (pamja === "raportet") return <Raportet onKthehu={home} />;
    if (pamja === "auditimi") return <Auditimi onKthehu={home} />;
    if (pamja === "rolet") return <RoletDheLejet onKthehu={home} />;
    if (pamja === "profili") {
      return <FaqjaEProfilit emri={emri} roli={t("m22_rl_admin")} inicialet={inicialetE(emri, "AD")} onDil={onDil} />;
    }

    if (skeda === "live") return <Operacionet key={filtriOps.n} filtriFillestar={filtriOps.f} />;
    if (skeda === "dhomat") return <DhomatMeStatus inspektues menaxher adminIoT kodiQR={kodiQR} />;
    if (skeda === "stafi") {
      return <StafiIAdminit key={roliStafit.n} roliFillestar={roliStafit.r} onLicencat={() => setPamja("licencat")} />;
    }
    if (skeda === "spitali") return <MeShume onHap={setPamja} />;
    return (
      <KreuIAdminit
        emri={emri}
        onDil={onDil}
        onStafi={(r) => {
          setRoliStafit((x) => ({ r, n: x.n + 1 }));
          setSkeda("stafi");
        }}
        onOperacionet={(f) => {
          setFiltriOps((x) => ({ f, n: x.n + 1 }));
          setSkeda("live");
        }}
        onDhomat={() => setSkeda("dhomat")}
        onLicencat={() => setPamja("licencat")}
        onRregullat={() => setPamja("rregullat")}
      />
    );
  })();

  return (
    <TemaERolit roli="infermiere">
      <View style={{ flex: 1, backgroundColor: c.background, alignItems: "center" }}>
        <View style={{ flex: 1, width: "100%", maxWidth: 980 }}>
          <View style={{ flex: 1 }}>{ekrani}</View>
          {pamja === "home" || pamja === "profili" ? (
            <ShiritiPoshte
              skedat={skedat}
              aktive={pamja === "profili" ? "spitali" : skeda}
              onZgjidh={(k) => {
                setPamja("home");
                setSkeda(k as Skeda);
              }}
            />
          ) : null}
        </View>
      </View>
    </TemaERolit>
  );
}

/** Skeda "Spitali": struktura, raportet, auditimi, rolet, licencat dhe cilesimet. */
function MeShume({ onHap }: { onHap: (p: Pamja) => void }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m22_admin_settings")} />
      <ScrollView contentContainerStyle={[s.content, { gap: 10 }]}>
        <Lidhja ikona="shtepi" titulli="m23_structure" pershkrimi="m23_structure_d" onPress={() => onHap("struktura")} />
        <Lidhja ikona="harta" titulli="m30_builder" pershkrimi="m30_builder_d" onPress={() => onHap("harta")} />
        <Lidhja ikona="grafik" titulli="m23_reports" pershkrimi="m23_reports_d" onPress={() => onHap("raportet")} />
        <Lidhja ikona="historia" titulli="m23_audit" pershkrimi="m23_audit_d" onPress={() => onHap("auditimi")} />
        <Lidhja ikona="info" titulli="m23_roles" pershkrimi="m23_roles_d" onPress={() => onHap("rolet")} />
        <Lidhja ikona="staf" titulli="m22_licenses" pershkrimi="m22_admin_licenses_d" onPress={() => onHap("licencat")} />
        <Lidhja ikona="pritje" titulli="m22_admin_rules" pershkrimi="m22_admin_rules_d" onPress={() => onHap("rregullat")} />
        <Lidhja ikona="qr" titulli="m14_labels_tab" pershkrimi="m22_admin_labels_d" onPress={() => onHap("etiketat")} />
        <Lidhja ikona="pacient" titulli="m6_tab_profile" pershkrimi="m23_profile_d" onPress={() => onHap("profili")} />
      </ScrollView>
    </View>
  );
}

function Lidhja({
  ikona,
  titulli,
  pershkrimi,
  onPress,
}: {
  ikona: EmriIkones;
  titulli: CelesiM5;
  pershkrimi: CelesiM5;
  onPress: () => void;
}) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.card, s.row]}>
      <View style={s.icon}>
        <Ikona emri={ikona} ngjyra={c.accent} madhesia={20} />
      </View>
      <View style={s.flex}>
        <Text style={s.title}>{t(titulli)}</Text>
        <Text style={s.muted}>{t(pershkrimi)}</Text>
      </View>
      <Text style={{ color: c.accent, fontWeight: "700" }}>›</Text>
    </Pressable>
  );
}
