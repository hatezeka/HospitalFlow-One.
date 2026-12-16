import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useState } from "react";
import { Image, Text, View } from "react-native";

import { useGjuha } from "@/i18n/gjuha";

import { supabase } from "../../../lib/supabase";
import { useStiletEKarteles } from "../kartela/stilet";
import { celesIRi } from "../kujdesi/api";
import { Butoni, njofto } from "../kujdesi/ui";

/**
 * M20 (MF-04): foto opsionale e dhomes pas pastrimit, ne bucket-in privat `evidenca`.
 * Vetem pastruesi i pastrimit e shton (serveri e kontrollon); stafi e sheh me link te perkohshem.
 * Pa EXIF/vendndodhje; mos fotografo pacientë.
 */
const BUCKET = "evidenca";
export const MAKS_FOTO = 3;

export function rrugaEFotos(pastrimiId: string, emri: string = celesIRi()): string {
  return `pastrimi/${pastrimiId}/${emri}.jpg`;
}

async function shtoFoto(pastrimiId: string): Promise<boolean> {
  const leja = await ImagePicker.requestCameraPermissionsAsync();
  if (!leja.granted) throw new Error("Pa leje kamere.");
  const r = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    quality: 0.5,
    exif: false,
    allowsEditing: false,
  });
  if (r.canceled || !r.assets?.[0]) return false;
  const a = r.assets[0];
  if (a.mimeType && a.mimeType !== "image/jpeg") throw new Error("Lejohet vetëm foto JPEG.");
  const trupi = await (await fetch(a.uri)).arrayBuffer();
  const rruga = rrugaEFotos(pastrimiId);
  const ngarkimi = await supabase.storage.from(BUCKET).upload(rruga, trupi, { contentType: "image/jpeg", upsert: false });
  if (ngarkimi.error) throw new Error(ngarkimi.error.message || "Foto nuk u ngarkua.");
  const { error } = await supabase.rpc("regjistro_evidencen", { p_pastrimi: pastrimiId, p_rruga: rruga });
  if (error) throw new Error(error.message || "Foto nuk u regjistrua.");
  return true;
}

async function merrFotot(pastrimiId: string): Promise<{ id: string; url: string }[]> {
  const { data, error } = await supabase.rpc("evidencat_e_pastrimit_lista", { p_pastrimi: pastrimiId });
  if (error) throw new Error(error.message || "Fotot nuk u lexuan.");
  const rreshtat = (data ?? []) as { id: string; rruga: string }[];
  if (rreshtat.length === 0) return [];
  const linket = await supabase.storage.from(BUCKET).createSignedUrls(
    rreshtat.map((x) => x.rruga),
    600,
  );
  if (linket.error) throw new Error(linket.error.message);
  return rreshtat
    .map((x, i) => ({ id: x.id, url: linket.data?.[i]?.signedUrl ?? "" }))
    .filter((x) => x.url);
}

/** Fotot e nje pastrimi; `mundTeShtoje` per pastruesin qe po e pastron dhomen. */
export function FotoEPastrimit({ pastrimiId, mundTeShtoje = false }: { pastrimiId: string; mundTeShtoje?: boolean }) {
  const { s } = useStiletEKarteles();
  const { t } = useGjuha();
  const [fotot, setFotot] = useState<{ id: string; url: string }[]>([]);
  const [zene, setZene] = useState(false);

  const ngarko = useCallback(() => {
    merrFotot(pastrimiId)
      .then(setFotot)
      .catch(() => setFotot([]));
  }, [pastrimiId]);

  useEffect(() => {
    ngarko();
  }, [ngarko]);

  if (!mundTeShtoje && fotot.length === 0) return null;

  return (
    <View style={{ gap: 6 }}>
      {fotot.length > 0 ? (
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {fotot.map((f) => (
            <Image
              key={f.id}
              source={{ uri: f.url }}
              style={{ width: 84, height: 84, borderRadius: 8 }}
              accessibilityLabel={t("m20_photo")}
            />
          ))}
        </View>
      ) : null}
      {mundTeShtoje && fotot.length < MAKS_FOTO ? (
        <>
          <Butoni
            titulli={t("m20_photo_add")}
            lloji="dytesor"
            kerkonLidhje
            duke={zene}
            onPress={async () => {
              setZene(true);
              try {
                if (await shtoFoto(pastrimiId)) ngarko();
              } catch (e) {
                njofto(t("m5_something_wrong"), e instanceof Error ? e.message : "");
              } finally {
                setZene(false);
              }
            }}
          />
          <Text style={s.faint}>{t("m20_photo_hint")}</Text>
        </>
      ) : null}
    </View>
  );
}
