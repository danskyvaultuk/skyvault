import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const { DroneRequestForm, requestErrors, NO_PAYMENT_NOTE } = await import("@/components/drone/drone-request-form");
const { DroneOfferCard, DroneStartLink } = await import("@/components/drone/drone-offer-card");

describe("The drone survey request form (BL-088 / SPEC-035 A2, A5)", () => {
  const html = renderToStaticMarkup(<DroneRequestForm propertyId="prop-1" />);

  it("asks for a required phone, and optional times and note within their limits", () => {
    expect(html).toMatch(/<input[^>]*id="contactPhone"[^>]*type="tel"[^>]*required/);
    expect(html).toMatch(/<input[^>]*id="preferredTimes"[^>]*maxLength="300"/);
    expect(html).toMatch(/<textarea[^>]*id="customerNote"[^>]*maxLength="500"/);
  });

  it("says there is no payment now", () => {
    expect(NO_PAYMENT_NOTE).toMatch(/nothing to pay now/i);
    expect(html).toContain("There&#x27;s nothing to pay now.");
  });

  it("shows a field's error beside that field, and anything else at the top", () => {
    expect(requestErrors(400, { error: "Please enter a UK phone number.", field: "contactPhone" })).toEqual({ contactPhone: "Please enter a UK phone number." });
    expect(requestErrors(422, { error: "Sorry, drone surveys are only available in South Hams and Torbay at the moment." })).toEqual({
      form: "Sorry, drone surveys are only available in South Hams and Torbay at the moment.",
    });
    expect(requestErrors(500, {})).toEqual({ form: "Something went wrong. Please try again." });
  });
});

describe("The ways in to a drone survey request (BL-088 / SPEC-035 A1)", () => {
  it("the report's offer links to the property's request page", () => {
    const html = renderToStaticMarkup(<DroneOfferCard propertyId="prop-1" />);
    expect(html).toContain('href="/properties/prop-1/drone-survey"');
    expect(html).toContain("Request a drone survey");
  });

  it("the new-survey page links a customer who can't photograph their roof to the request page", () => {
    const html = renderToStaticMarkup(<DroneStartLink propertyId="prop-2" />);
    expect(html).toContain('href="/properties/prop-2/drone-survey"');
    expect(html).toContain("Can&#x27;t safely photograph your roof? Request a drone survey");
  });
});
