import { describe, expect, it } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { readFileSync } from "node:fs";
import { ReportDocument } from "./pdf";
import { DRONE_REPORT_LABEL, contextHeadings } from "./droneSurveyView";
import type { ReportAnalysis } from "./claude";

// A drone survey's report says so, in the PDF and on the web (BL-088 / SPEC-035 D2).
const ANALYSIS = {
  condition_score: 7, confidence: "medium", estimated_remaining_life_years: 10, urgent_action_required: false,
  defects: [], recommendations: ["Clear the gutters."], surveyor_notes: "Fair.",
} as unknown as ReportAnalysis;

type Props = { children?: ReactNode };
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) return textOf((node as ReactElement<Props>).props.children);
  return "";
}

const doc = (isDrone?: boolean) =>
  textOf(ReportDocument({ analysis: ANALYSIS, address: "1 Fore Street", postcode: "TQ9 5RP", generatedAt: "1 December 2026", imageBase64s: [], isDrone }));

describe("the drone label (BL-088 / SPEC-035 D2)", () => {
  it("is in a drone survey's PDF", () => {
    expect(DRONE_REPORT_LABEL).toBe("Photos taken by drone by SkyVault");
    expect(doc(true)).toContain(DRONE_REPORT_LABEL);
  });

  it("is not in a customer's own survey's PDF", () => {
    expect(doc(false)).not.toContain(DRONE_REPORT_LABEL);
    expect(doc()).not.toContain(DRONE_REPORT_LABEL);
  });

  it("is passed for drone surveys by the pipeline and the admin's correction, and shown on the web report", () => {
    expect(readFileSync("src/lib/pipeline.ts", "utf8")).toContain("isDroneSurvey(survey.type)\n    );");
    expect(readFileSync("src/lib/reportReview.ts", "utf8")).toContain('survey.type === "drone_capture"\n    );');
    const web = readFileSync("src/app/(customer)/surveys/[id]/report/page.tsx", "utf8");
    expect(web).toContain('survey.type === "drone_capture" && <p');
    expect(web).toContain("{DRONE_REPORT_LABEL}");
  });
});

describe("the context section's headings (BL-088 / SPEC-036 D1)", () => {
  const withNotes = (isDrone: boolean) =>
    textOf(ReportDocument({ analysis: ANALYSIS, address: "1 Fore Street", postcode: "TQ9 5RP", generatedAt: "1 December 2026", imageBase64s: [], customerNotes: "Rear valley lead split", isDrone }));

  it("are the surveyor's on a drone survey's PDF", () => {
    const text = withNotes(true);
    expect(text).toContain("From our drone survey");
    expect(text).toContain("Surveyor's site notes");
    expect(text).not.toContain("What you told us");
    expect(text).not.toContain("Concerns you mentioned");
  });

  it("stay the customer's on a customer's survey's PDF", () => {
    const text = withNotes(false);
    expect(text).toContain("What you told us");
    expect(text).toContain("Concerns you mentioned");
    expect(text).not.toContain("Surveyor's site notes");
  });

  it("follow the survey's type on the web report", () => {
    const web = readFileSync("src/app/(customer)/surveys/[id]/report/page.tsx", "utf8");
    expect(web).toContain('{contextHeadings(survey.type === "drone_capture").section}');
    expect(web).toContain('{contextHeadings(survey.type === "drone_capture").notes}');
    expect(web).not.toContain(">What you told us<");
  });
});

describe("contextHeadings, used by the web report and the PDF (BL-088 / SPEC-036 D1)", () => {
  it("gives a drone survey the surveyor's headings and a customer's survey its own", () => {
    expect(contextHeadings(true)).toEqual({ section: "From our drone survey", notes: "Surveyor's site notes" });
    expect(contextHeadings(false)).toEqual({ section: "What you told us", notes: "Concerns you mentioned" });
    expect(contextHeadings(undefined)).toEqual({ section: "What you told us", notes: "Concerns you mentioned" });
  });
});

describe("the TEST mark (BL-089 / SPEC-038 D2)", () => {
  const testDoc = (isTest?: boolean) =>
    textOf(ReportDocument({ analysis: ANALYSIS, address: "Barn roof", postcode: "", generatedAt: "2 December 2026", imageBase64s: [], isTest }));

  it("is on a test run's PDF and on no other", () => {
    expect(testDoc(true)).toContain("TEST REPORT — not sent to any customer");
    expect(testDoc(false)).not.toContain("TEST REPORT");
    expect(testDoc()).not.toContain("TEST REPORT");
  });
});
