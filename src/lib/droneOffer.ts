// When a report offers the customer a drone survey, and what it says
// (BL-088 / SPEC-035 A1). Offered for low and medium confidence, never for
// high, and never on a drone survey's own report.

export const DRONE_OFFER = {
  title: "Want a closer look?",
  body: "We'll photograph your roof by drone for a more detailed report. Available in South Hams and Torbay, with no payment now.",
  action: "Request a drone survey",
} as const;

export function offersDroneSurvey(confidence: string, surveyType: string): boolean {
  if (surveyType === "drone_capture") return false;
  const level = confidence.trim().toLowerCase();
  return level === "low" || level === "medium";
}

/** The request page for a property. */
export function droneSurveyPath(propertyId: string): string {
  return `/properties/${propertyId}/drone-survey`;
}

/** The new-survey page's way in, for a customer who cannot photograph their roof (SPEC-035 A1). */
export const DRONE_START_LINK = "Can't safely photograph your roof? Request a drone survey";
