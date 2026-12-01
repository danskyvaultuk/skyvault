import { describe, expect, it, vi } from "vitest";
import { DroneAreaCheck, coveredDistrict, OUT_OF_AREA_MESSAGE } from "./droneArea";
import type { LookupOutcome } from "./idealPostcodes";

const found = (district: string): LookupOutcome => ({
  kind: "found",
  addresses: [{ address: "1 Fore Street", town: "TOTNES", postcode: "TQ9 5RP", district }],
});

describe("coveredDistrict (BL-088 / SPEC-035 B1)", () => {
  it.each(["South Hams", "south hams", "  SOUTH HAMS ", "Torbay", "torbay "])("accepts %j", (d) => {
    expect(coveredDistrict(d)).not.toBeNull();
  });

  it.each(["Teignbridge", "Plymouth", "West Devon", "", "South Hamsworth"])("refuses %j", (d) => {
    expect(coveredDistrict(d)).toBeNull();
  });
});

describe("DroneAreaCheck (BL-088 / SPEC-035 B1–B3)", () => {
  it("answers in area, naming the district, for South Hams and Torbay", async () => {
    expect(await new DroneAreaCheck(async () => found("South Hams")).check("TQ9 5RP")).toEqual({ kind: "in-area", district: "South Hams" });
    expect(await new DroneAreaCheck(async () => found(" torbay")).check("TQ1 1AA")).toEqual({ kind: "in-area", district: "Torbay" });
  });

  it("answers out of area, with the refusal wording, for a neighbouring district", async () => {
    const result = await new DroneAreaCheck(async () => found("Teignbridge")).check("TQ12 1AA");
    expect(result).toEqual({ kind: "out-of-area", district: "Teignbridge" });
    expect(OUT_OF_AREA_MESSAGE).toBe("Sorry, drone surveys are only available in South Hams and Torbay at the moment.");
  });

  it("decides by district, not by postcode: a TQ9 postcode in another district is out of area", async () => {
    const result = await new DroneAreaCheck(async () => found("Teignbridge")).check("TQ9 9ZZ");
    expect(result.kind).toBe("out-of-area");
  });

  it("answers not checked when the lookup fails, throws, or does not know the postcode", async () => {
    expect(await new DroneAreaCheck(async () => ({ kind: "failed", reason: "status 500" })).check("TQ9 5RP")).toEqual({ kind: "not-checked" });
    expect(await new DroneAreaCheck(async () => { throw new Error("offline"); }).check("TQ9 5RP")).toEqual({ kind: "not-checked" });
    expect(await new DroneAreaCheck(async () => ({ kind: "not-found" })).check("TQ9 5RP")).toEqual({ kind: "not-checked" });
  });

  it("answers not checked when the provider gives no district", async () => {
    expect(await new DroneAreaCheck(async () => found("")).check("TQ9 5RP")).toEqual({ kind: "not-checked" });
  });

  it("looks the postcode up once", async () => {
    const lookup = vi.fn(async () => found("Torbay"));
    await new DroneAreaCheck(lookup).check("TQ1 1AA");
    expect(lookup).toHaveBeenCalledWith("TQ1 1AA");
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
