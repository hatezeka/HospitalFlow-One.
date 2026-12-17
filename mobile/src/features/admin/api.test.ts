import { femijetE, fillimiIPeriudhes, kohezgjatja, niveliIFemijes, perputhetMeKerkimin, type VendiIStruktures } from "./api";
import { filtroOperacionet } from "./Operacionet";
import { detajetEAuditimit } from "./Auditimi";

jest.mock("../../../lib/supabase", () => ({ supabase: { rpc: jest.fn() }, konfigurimiSupabase: { ok: false } }));

describe("M23 qendra e administrimit", () => {
  test("fillimi i periudhes: sot nga mesnata, 7 dite perfshin sot, gjitha pa kufi", () => {
    const tani = new Date(2026, 11, 17, 15, 30);
    expect(new Date(fillimiIPeriudhes("sot", tani)!).getTime()).toBe(new Date(2026, 11, 17).getTime());
    expect(new Date(fillimiIPeriudhes("7d", tani)!).getTime()).toBe(new Date(2026, 11, 11).getTime());
    expect(new Date(fillimiIPeriudhes("30d", tani)!).getTime()).toBe(new Date(2026, 10, 18).getTime());
    expect(fillimiIPeriudhes("gjitha", tani)).toBeNull();
  });

  test("niveli i femijes ndjek rendin e serverit; shtrati nuk ka nen-nivel", () => {
    expect(niveliIFemijes("SPITALI")).toBe("NDERTESA");
    expect(niveliIFemijes("REPARTI")).toBe("DHOMA");
    expect(niveliIFemijes("SHTRATI")).toBeNull();
  });

  test("femijet renditen sipas kodit numerik", () => {
    const v = (id: string, prind: string | null, kodi: string): VendiIStruktures => ({
      id, prind_id: prind, kodi, lloji: "DHOMA", emri: kodi, aktiv: true, femijet: 0, stafi: 0, pacientet: 0,
    });
    const lista = [v("a", "r", "110"), v("b", "r", "12"), v("c", "x", "1"), v("d", "r", "9")];
    expect(femijetE(lista, "r").map((x) => x.kodi)).toEqual(["9", "12", "110"]);
  });

  test("kerkimi sipas emrit nuk varet nga shkronjat e medha dhe theksat", () => {
    expect(perputhetMeKerkimin("Arbërie Krasniqi", "arberie")).toBe(true);
    expect(perputhetMeKerkimin("Arbërie Krasniqi", "  KRAS ")).toBe(true);
    expect(perputhetMeKerkimin(null, "x")).toBe(false);
    expect(perputhetMeKerkimin(null, "")).toBe(true);
  });

  test("kohezgjatja", () => {
    expect(kohezgjatja(null)).toBe("—");
    expect(kohezgjatja(44.6)).toBe("45 min");
    expect(kohezgjatja(120)).toBe("2 h");
    expect(kohezgjatja(130)).toBe("2 h 10 min");
  });

  test("filtrat e operacioneve", () => {
    const o = (id: string, lloji: "KUJDES" | "PASTRIM", statusi: string, extra: object = {}) =>
      ({
        id, lloji, statusi, kategoria: "asistence", dhoma: "1", reparti: null, prioriteti: "normal", burimi: "STAF",
        krijuar_me: "", perditesuar_me: "", pergjegjesi: null, me_vonese: false, ...extra,
      }) as Parameters<typeof filtroOperacionet>[0][number];
    const lista = [
      o("1", "KUJDES", "PENDING", { me_vonese: true }),
      o("2", "KUJDES", "ESCALATED", { prioriteti: "larte" }),
      o("3", "KUJDES", "COMPLETED", { prioriteti: "larte" }),
      o("4", "PASTRIM", "PENDING"),
      o("5", "PASTRIM", "VERIFIKUAR"),
    ];
    const ids = (f: Parameters<typeof filtroOperacionet>[1]) => filtroOperacionet(lista, f).map((x) => x.id);
    expect(ids("hapur")).toEqual(["1", "2", "4"]);
    expect(ids("pa_caktuar")).toEqual(["1"]);
    expect(ids("vonese")).toEqual(["1"]);
    expect(ids("urgjente")).toEqual(["2"]);
    expect(ids("mjeku")).toEqual(["2"]);
    expect(ids("pastrim")).toEqual(["4"]);
    expect(ids("mbyllur")).toEqual(["3", "5"]);
  });

  test("detajet e auditimit", () => {
    expect(detajetEAuditimit({ detajet: { nga: "NURSE", ne: "HEAD_NURSE" } })).toBe("NURSE → HEAD_NURSE");
    expect(detajetEAuditimit({ detajet: { kategoria: "levizje", minuta: 30 } })).toBe("levizje · 30");
    expect(detajetEAuditimit({ detajet: {} })).toBe("");
  });
});
