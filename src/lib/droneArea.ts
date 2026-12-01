// Is a property in the area the owner flies drone surveys? (BL-088 / SPEC-035
// Part B.) The council district of the postcode decides, never its prefix:
// postcode districts such as TQ9 and PL21 cross council boundaries. When the
// district cannot be found the request is let through as "not checked" and
// flagged to the owner, so an outage never turns a customer away.
import type { LookupOutcome } from "@/lib/idealPostcodes";

export const COVERED_DISTRICTS = ["South Hams", "Torbay"] as const;
export type CoveredDistrict = (typeof COVERED_DISTRICTS)[number];

export const OUT_OF_AREA_MESSAGE = "Sorry, drone surveys are only available in South Hams and Torbay at the moment.";

export type AreaResult =
  | { kind: "in-area"; district: CoveredDistrict }
  | { kind: "out-of-area"; district: string }
  | { kind: "not-checked" };

/** The covered district this name is, ignoring case and surrounding spaces, or null. */
export function coveredDistrict(name: string): CoveredDistrict | null {
  const wanted = name.trim().toLowerCase();
  return COVERED_DISTRICTS.find((d) => d.toLowerCase() === wanted) ?? null;
}

type Lookup = (postcode: string) => Promise<LookupOutcome>;

export class DroneAreaCheck {
  constructor(private readonly lookup: Lookup) {}

  async check(postcode: string): Promise<AreaResult> {
    let outcome: LookupOutcome;
    try {
      outcome = await this.lookup(postcode);
    } catch {
      return { kind: "not-checked" };
    }
    if (outcome.kind !== "found") return { kind: "not-checked" };
    const district = outcome.addresses.map((a) => (a.district ?? "").trim()).find((d) => d !== "");
    if (!district) return { kind: "not-checked" };
    const covered = coveredDistrict(district);
    return covered ? { kind: "in-area", district: covered } : { kind: "out-of-area", district };
  }
}
