import { ScrollView, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";
import type { CelesiM5 } from "@/i18n/tekstiM5";

import { useStiletEKarteles } from "../kartela/stilet";
import { KokaEDetajit } from "../kujdesi/ui";

/**
 * M23: pershkrimi i roleve sic i zbaton serveri (RLS + RPC). Nuk eshte redaktues
 * lejesh: lejet jane ne migrimet e Supabase dhe ndryshojne vetem me migrim te miratuar.
 */
const ROLET: { emri: CelesiM5; mundet: CelesiM5; jo: CelesiM5 }[] = [
  { emri: "m22_rl_admin", mundet: "m23_perm_admin", jo: "m23_perm_admin_no" },
  { emri: "m17_role_doctor", mundet: "m23_perm_doctor", jo: "m23_perm_doctor_no" },
  { emri: "m17_role_head_nurse", mundet: "m23_perm_head", jo: "m23_perm_head_no" },
  { emri: "m17_role_nurse", mundet: "m23_perm_nurse", jo: "m23_perm_nurse_no" },
  { emri: "m17_role_cleaner", mundet: "m23_perm_cleaner", jo: "m23_perm_cleaner_no" },
  { emri: "m33_role", mundet: "m33_perm", jo: "m33_perm_no" },
  { emri: "m35_role", mundet: "m35_perm", jo: "m35_perm_no" },
  { emri: "m23_role_patient", mundet: "m23_perm_patient", jo: "m23_perm_patient_no" },
];

export default function RoletDheLejet({ onKthehu }: { onKthehu: () => void }) {
  const { s, c } = useStiletEKarteles();
  const { t } = useGjuha();
  return (
    <View style={s.screen}>
      <KokaEDetajit titulli={t("m23_roles")} onKthehu={onKthehu} />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.faint}>{t("m23_roles_hint")}</Text>
        {ROLET.map((r) => (
          <View key={r.emri} style={[s.card, { gap: 6 }]}>
            <Text style={s.title}>{t(r.emri)}</Text>
            <Text style={[s.body, { color: c.success }]}>✓ {t(r.mundet)}</Text>
            <Text style={[s.muted, { color: c.danger }]}>✕ {t(r.jo)}</Text>
          </View>
        ))}
        <Text style={s.faint}>{t("m23_roles_rules")}</Text>
      </ScrollView>
    </View>
  );
}
