import { supabase } from "../../../lib/supabase";
import {
  licencaLejon,
  lexoDaten,
  merrLicencenTime,
  odaERolit,
  shfaqDaten,
  vendosLicencen,
} from "./api";

jest.mock("../../../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));

const rpc = supabase.rpc as jest.Mock;

describe("M22 licencat", () => {
  beforeEach(() => rpc.mockReset());

  it("mjeku licencohet nga Oda e Mjekeve, infermieret nga Oda e Infermierise", () => {
    expect(odaERolit("DOCTOR")).toBe("ODA_E_MJEKEVE");
    expect(odaERolit("NURSE")).toBe("ODA_E_INFERMIERISE");
    expect(odaERolit("HEAD_NURSE")).toBe("ODA_E_INFERMIERISE");
    expect(odaERolit("PHARMACIST")).toBe("ODA_E_FARMACISTEVE");
    expect(odaERolit("CLEANER")).toBeNull();
    expect(odaERolit("ADMIN")).toBeNull();
    expect(odaERolit(null)).toBeNull();
  });

  it("paneli hapet vetem me licence te vlefshme ose kur nuk kerkohet", () => {
    expect(licencaLejon("E_VLEFSHME")).toBe(true);
    expect(licencaLejon("SKADON")).toBe(true);
    expect(licencaLejon("NUK_KERKOHET")).toBe(true);
    expect(licencaLejon("MUNGON")).toBe(false);
    expect(licencaLejon("SKADUAR")).toBe(false);
  });

  it("lexon daten DD.MM.YYYY dhe YYYY-MM-DD, refuzon datat qe nuk ekzistojne", () => {
    expect(lexoDaten("15.06.2027")).toBe("2027-06-15");
    expect(lexoDaten(" 1.2.2027 ")).toBe("2027-02-01");
    expect(lexoDaten("2027-06-15")).toBe("2027-06-15");
    expect(lexoDaten("31.02.2027")).toBeNull();
    expect(lexoDaten("2027/06/15")).toBeNull();
    expect(lexoDaten("")).toBeNull();
    expect(shfaqDaten("2027-06-15")).toBe("15.06.2027");
    expect(shfaqDaten(null)).toBe("");
  });

  it("merrLicencenTime kthen rreshtin e pare dhe gabimin e serverit", async () => {
    rpc.mockResolvedValueOnce({ data: [{ roli: "NURSE", statusi: "MUNGON", demo: false }], error: null });
    await expect(merrLicencenTime()).resolves.toMatchObject({ statusi: "MUNGON" });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Duhet të identifikohesh." } });
    await expect(merrLicencenTime()).rejects.toThrow("Duhet të identifikohesh.");
  });

  it("vendosLicencen dergon parametrat qe pret serveri", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await vendosLicencen("u1", "OM-123", "2027-06-15");
    expect(rpc).toHaveBeenCalledWith("vendos_licencen", {
      p_perdoruesi: "u1",
      p_numri: "OM-123",
      p_vlen_deri: "2027-06-15",
    });
  });
});
