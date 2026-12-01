import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { droneSurveyView, droneDraftLabel, REQUESTED_HEADING, CANCELLED_HEADING } from "./droneSurveyView";
import { DroneSurveyStatus } from "@/components/drone/drone-survey-status";

const JOB = { status: "posted", contactPhone: "07700 900123", preferredTimes: "Mornings", customerNote: "Side gate" };

describe("droneSurveyView (BL-088 / SPEC-035 D1, D3)", () => {
  it("D1: a requested drone survey says we'll be in touch, with the details given", () => {
    const view = droneSurveyView(JOB);
    expect(REQUESTED_HEADING).toBe("Drone survey requested — we'll contact you to arrange a visit");
    expect(view).toMatchObject({ kind: "requested", heading: REQUESTED_HEADING });
    if (view?.kind !== "requested") throw new Error("expected requested");
    const html = renderToStaticMarkup(<DroneSurveyStatus view={view} />);
    for (const text of ["07700 900123", "Mornings", "Side gate", "nothing to pay now"]) expect(html).toContain(text);
    expect(droneDraftLabel(JOB)).toBe("Drone survey requested");
  });

  it("D1: also once photos are uploaded, until the analysis starts", () => {
    expect(droneSurveyView({ ...JOB, status: "images_uploaded" })?.kind).toBe("requested");
  });

  it("D3: a cancelled request says so", () => {
    const view = droneSurveyView({ ...JOB, status: "cancelled" });
    expect(view).toMatchObject({ kind: "cancelled", heading: "Drone survey cancelled" });
    expect(CANCELLED_HEADING).toBe("Drone survey cancelled");
    expect(droneDraftLabel({ ...JOB, status: "cancelled" })).toBe("Drone survey cancelled");
    if (view?.kind !== "cancelled") throw new Error("expected cancelled");
    expect(renderToStaticMarkup(<DroneSurveyStatus view={view} />)).toContain("Drone survey cancelled");
  });

  it("leaves a marketplace job (no phone) to its old panel", () => {
    expect(droneSurveyView({ status: "posted" })).toEqual({ kind: "marketplace" });
    expect(droneSurveyView(null)).toBeNull();
  });

  it("D1: the survey page shows no upload area, checklist or analyse button for a drone survey", () => {
    const source = readFileSync("src/app/(customer)/surveys/[id]/page.tsx", "utf8");
    // The upload, checklist and analyse button sit only in the self-upload branch.
    const selfUpload = source.indexOf("{!isDrone && (");
    expect(selfUpload).toBeGreaterThan(0);
    for (const marker of ["<PhotoChecklist", "Analyse roof with AI →"]) {
      expect(source.indexOf(marker)).toBeGreaterThan(selfUpload);
    }
    expect(source).toContain("droneSurveyView(");
  });
});
