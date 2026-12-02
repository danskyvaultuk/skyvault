import { describe, expect, it } from "vitest";
import {
  REAL_PROPERTIES, REAL_SURVEYS, TEST_STYLES, checklistFor, comparisonRows, differedLabel, parseNewTestSurvey,
  runInputs, storedRunResult, styleOf, type StoredRun,
} from "./testSurvey";
import { CHECKLIST, DRONE_CHECKLIST } from "./photoChecklist";

describe("starting a test survey (BL-089 / SPEC-038 A2)", () => {
  it("accepts a name and style, with the address and postcode optional, and tidies the postcode", () => {
    expect(parseNewTestSurvey({ name: " Barn roof ", style: "drone", postcode: "tq95rp" })).toEqual({
      ok: true,
      value: { name: "Barn roof", address: null, postcode: "TQ9 5RP", style: "drone" },
    });
    expect(parseNewTestSurvey({ name: "Bungalow", address: "1 Fore Street", style: "customer" })).toEqual({
      ok: true,
      value: { name: "Bungalow", address: "1 Fore Street", postcode: null, style: "customer" },
    });
  });

  it("refuses a missing name, a malformed postcode, an over-long field and an unknown style, naming the field", () => {
    expect(parseNewTestSurvey({ style: "customer" })).toMatchObject({ ok: false, field: "name" });
    expect(parseNewTestSurvey({ name: "  ", style: "customer" })).toMatchObject({ ok: false, field: "name" });
    expect(parseNewTestSurvey({ name: "x", style: "customer", postcode: "NOTAPOST" })).toMatchObject({ ok: false, field: "postcode" });
    expect(parseNewTestSurvey({ name: "x".repeat(101), style: "customer" })).toMatchObject({ ok: false, field: "name" });
    expect(parseNewTestSurvey({ name: "x", style: "customer", address: "a".repeat(201) })).toMatchObject({ ok: false, field: "address" });
    expect(parseNewTestSurvey({ name: "x", style: "roofer" })).toMatchObject({ ok: false, field: "style" });
    expect(parseNewTestSurvey(null)).toMatchObject({ ok: false });
  });
});

describe("the two styles (SPEC-038 A2, B1, C2)", () => {
  it("maps each style to the real journey's survey type, notes label and instructions", () => {
    expect(TEST_STYLES.customer).toMatchObject({ label: "Customer photos", surveyType: "self_upload", notesLabel: "Customer's notes", instructions: "customer" });
    expect(TEST_STYLES.drone).toMatchObject({ label: "Drone survey", surveyType: "drone_capture", notesLabel: "Surveyor's site notes", instructions: "surveyor" });
    expect(styleOf("drone_capture")).toBe("drone");
    expect(styleOf("self_upload")).toBe("customer");
  });

  it("uses the customer checklist for customer photos and the drone checklist for a drone survey", () => {
    expect(checklistFor("self_upload")).toBe(CHECKLIST);
    expect(checklistFor("drone_capture")).toBe(DRONE_CHECKLIST);
  });
});

describe("kept apart (SPEC-038 F1)", () => {
  it("the real-survey and real-property filters leave test ones out", () => {
    expect(REAL_SURVEYS).toEqual({ isTest: false });
    expect(REAL_PROPERTIES).toEqual({ isTest: false });
  });
});

describe("what a run is given (SPEC-038 C1)", () => {
  it("copies the notes, the roof answers, each photo's labels and the photo count", () => {
    const inputs = runInputs({
      notes: "Valley lead split",
      roofContext: { material: "slate" },
      images: [{ roofParts: ["valley"] }, { roofParts: [] }],
    });
    expect(inputs).toEqual({ notes: "Valley lead split", roofContext: { material: "slate" }, photoLabels: [["valley"], []], photoCount: 2 });
  });

  it("drops roof answers that are not valid", () => {
    expect(runInputs({ notes: null, roofContext: { material: 42 }, images: [] }).roofContext).toBeNull();
    expect(runInputs({ notes: null, roofContext: null, images: [] }).roofContext).toBeNull();
  });
});

const RESULT = {
  condition_score: 6, confidence: "medium", estimated_remaining_life_years: 12, urgent_action_required: false,
  defects: [{ type: "valley_damage", severity: "high", description: "Split lead in the rear valley", image_index: 0 }],
  recommendations: ["Reline the valley"], surveyor_notes: "Fair", review_flags: [],
};

function run(id: string, minute: number, inputs: object, extra: Partial<StoredRun> = {}): StoredRun {
  return {
    id, status: "complete", model: "claude-opus-5-5", customInstructions: null, inputs, result: RESULT, error: null,
    createdAt: new Date(`2026-12-02T10:${String(minute).padStart(2, "0")}:00Z`), ...extra,
  };
}

const base = { notes: "a", roofContext: null, photoLabels: [["front"]], photoCount: 1 };

describe("comparing runs (SPEC-038 D1)", () => {
  it("lists runs newest first, saying what changed since the run before", () => {
    const rows = comparisonRows([
      run("r1", 1, base),
      run("r3", 3, { ...base, notes: "b", photoLabels: [["back"]] }),
      run("r2", 2, base, { status: "failed", result: null, error: "Claude declined" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["r3", "r2", "r1"]);
    expect(rows[2].differed).toBeNull();
    expect(rows[1].differed).toEqual({ model: false, instructions: false, notes: false, labels: false, roofAnswers: false });
    expect(rows[0].differed).toEqual({ model: false, instructions: false, notes: true, labels: true, roofAnswers: false });
    expect(rows[0].result?.condition_score).toBe(6);
    expect(rows[1].result).toBeNull();
    expect(rows[1].error).toBe("Claude declined");
  });

  it("says in plain words what changed", () => {
    expect(differedLabel(null)).toBe("First run");
    const none = { model: false, instructions: false, notes: false, labels: false, roofAnswers: false };
    expect(differedLabel(none)).toBe("Same as the run before");
    expect(differedLabel({ ...none, notes: true })).toBe("Notes changed");
    expect(differedLabel({ ...none, notes: true, labels: true, roofAnswers: true })).toBe("Notes, labels and roof answers changed");
  });

  it("reads a stored result safely", () => {
    expect(storedRunResult(RESULT)?.defects[0].severity).toBe("high");
    expect(storedRunResult({ condition_score: "high" })).toBeNull();
    expect(storedRunResult(null)).toBeNull();
  });
});

describe("comparing models and instructions (SPEC-039 C2, C4)", () => {
  it("names a changed model and changed instructions: standard to edited, one text to another, and back", () => {
    const rows = comparisonRows([
      run("r1", 1, base),
      run("r2", 2, base, { model: "claude-haiku-5-5" }),
      run("r3", 3, base, { model: "claude-haiku-5-5", customInstructions: "Edited A" }),
      run("r4", 4, base, { model: "claude-haiku-5-5", customInstructions: "Edited B" }),
      run("r5", 5, base, { model: "claude-opus-5-5", customInstructions: null }),
    ]).reverse();
    expect(rows.map((r) => differedLabel(r.differed))).toEqual([
      "First run",
      "Model changed",
      "Instructions changed",
      "Instructions changed",
      "Model and instructions changed",
    ]);
    expect(rows[2].customInstructions).toBe("Edited A");
  });

  it("reads a stage 1 run, with no kept text, as standard instructions", () => {
    const [row] = comparisonRows([run("r1", 1, base)]);
    expect(row.customInstructions).toBeNull();
  });

  it("puts the model and instructions first in the plain words", () => {
    const all = { model: true, instructions: true, notes: true, labels: true, roofAnswers: true };
    expect(differedLabel(all)).toBe("Model, instructions, notes, labels and roof answers changed");
  });
});
