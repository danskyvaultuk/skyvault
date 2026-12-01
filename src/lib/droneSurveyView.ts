// What the customer sees on a drone survey's page (BL-088 / SPEC-035 D1, D3).
// A request the owner flies carries the customer's phone; a marketplace job
// (switched off, BL-058) does not, and keeps its old panel.

type Job = { status: string; contactPhone?: string | null; preferredTimes?: string | null; customerNote?: string | null };

export const REQUESTED_HEADING = "Drone survey requested — we'll contact you to arrange a visit";
export const CANCELLED_HEADING = "Drone survey cancelled";

export type DroneSurveyView =
  | { kind: "requested"; heading: string; details: [string, string][] }
  | { kind: "cancelled"; heading: string; body: string }
  | { kind: "marketplace" };

export function droneSurveyView(job: Job | null): DroneSurveyView | null {
  if (!job) return null;
  if (job.status === "cancelled") {
    return {
      kind: "cancelled",
      heading: CANCELLED_HEADING,
      body: "This drone survey request was cancelled. If you still want one, contact us or request a new one from your property.",
    };
  }
  if (!job.contactPhone) return { kind: "marketplace" };
  return {
    kind: "requested",
    heading: REQUESTED_HEADING,
    details: [
      ["Phone", job.contactPhone],
      ["Best days or times", job.preferredTimes ?? "—"],
      ["Your note", job.customerNote ?? "—"],
    ],
  };
}

/** The status badge on a drone survey's draft page. */
export function droneDraftLabel(job: Job | null): string {
  const view = droneSurveyView(job);
  if (view?.kind === "cancelled") return CANCELLED_HEADING;
  if (view?.kind === "requested") return "Drone survey requested";
  return "Awaiting drone operator";
}

/** The label on a drone survey's report, web and PDF (SPEC-035 D2). */
export const DRONE_REPORT_LABEL = "Photos taken by drone by SkyVault";

/**
 * The report's headings for the context given before analysis (SPEC-036 D1):
 * on a drone survey it came from SkyVault's surveyor, not from the customer.
 */
export function contextHeadings(isDrone: boolean | undefined): { section: string; notes: string } {
  return isDrone
    ? { section: "From our drone survey", notes: "Surveyor's site notes" }
    : { section: "What you told us", notes: "Concerns you mentioned" };
}
