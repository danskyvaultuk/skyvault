import { describe, expect, it } from "vitest";
import { offersDroneSurvey, droneSurveyPath, DRONE_OFFER } from "./droneOffer";

describe("offersDroneSurvey (BL-088 / SPEC-035 A1)", () => {
  it.each(["low", "medium", " Medium "])("offers it for %j confidence on a customer's own survey", (c) => {
    expect(offersDroneSurvey(c, "self_upload")).toBe(true);
  });

  it("does not offer it for high confidence", () => {
    expect(offersDroneSurvey("high", "self_upload")).toBe(false);
  });

  it.each(["low", "medium", "high"])("never offers it on a drone survey's own report (%s)", (c) => {
    expect(offersDroneSurvey(c, "drone_capture")).toBe(false);
  });

  it("links to the property's request page and says there is no payment now", () => {
    expect(droneSurveyPath("prop-1")).toBe("/properties/prop-1/drone-survey");
    expect(DRONE_OFFER.action).toBe("Request a drone survey");
    expect(DRONE_OFFER.body).toMatch(/South Hams and Torbay/);
    expect(DRONE_OFFER.body).toMatch(/no payment/i);
  });
});
