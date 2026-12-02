import { beforeEach, describe, expect, it, vi } from "vitest";
import { STALE_RUN_ERROR, STALE_RUN_MS, TestRunService, failureReason, testRunPdfKey, type SurveyForTestRun, type TestRunDeps } from "./testRun";

// A test survey's runs (BL-089 / SPEC-038 Part C).
const ANALYSIS = {
  condition_score: 6, defects: [], estimated_remaining_life_years: 12, recommendations: [], urgent_action_required: false,
  confidence: "medium" as const, surveyor_notes: "Fair", review_flags: [],
};

const NOW = new Date("2026-12-02T12:00:00Z");

function survey(overrides: Partial<SurveyForTestRun> = {}): SurveyForTestRun {
  return {
    id: "survey-1", isTest: true, type: "self_upload", notes: "Leak by the chimney", roofContext: { material: "slate" },
    property: { address: "Barn roof", postcode: "" },
    images: [
      { s3Key: "k1", originalFilename: "a.jpg", roofParts: ["chimney"] },
      { s3Key: "k2", originalFilename: "b.jpg", roofParts: [] },
    ],
    ...overrides,
  };
}

let pending: Promise<void>[];
let deps: TestRunDeps & { [K in keyof TestRunDeps]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  pending = [];
  deps = {
    findSurvey: vi.fn(async () => survey()),
    failStaleRuns: vi.fn(async () => undefined),
    hasRunningRun: vi.fn(async () => false),
    createRun: vi.fn(async () => ({ id: "run-1" })),
    completeRun: vi.fn(async () => undefined),
    failRun: vi.fn(async () => undefined),
    preparePhotos: vi.fn(async (photos: unknown[]) => photos.map((_, i) => ({ base64: `b64-${i}`, mimeType: "image/jpeg" }))),
    analyse: vi.fn(async () => ANALYSIS),
    renderPdf: vi.fn(async () => Buffer.from("pdf")),
    upload: vi.fn(async () => undefined),
    model: vi.fn(() => "claude-opus-5-5"),
    standardInstructions: vi.fn((from: string) => `standard ${from} instructions`),
    background: vi.fn((work: Promise<void>) => {
      pending.push(work);
    }),
    logFailure: vi.fn(),
    now: vi.fn(() => NOW),
  };
});

const service = () => new TestRunService(deps);
const admin = { id: "admin-1", role: "admin" };
const settle = () => Promise.all(pending);

describe("starting a run (SPEC-038 C1, C4)", () => {
  it("C1: records the model, the instructions and a copy of what the run is given", async () => {
    expect(await service().start(admin, "survey-1")).toEqual({ kind: "started", runId: "run-1" });
    expect(deps.createRun).toHaveBeenCalledWith({
      surveyId: "survey-1",
      model: "claude-opus-5-5",
      instructions: "customer",
      customInstructions: null,
      inputs: { notes: "Leak by the chimney", roofContext: { material: "slate" }, photoLabels: [["chimney"], []], photoCount: 2 },
    });
  });

  it("C4: refuses a non-admin, a survey that is not a test, a survey with no photos, and a second run while one is going", async () => {
    expect(await service().start({ id: "c", role: "customer" }, "survey-1")).toEqual({ kind: "forbidden" });
    deps.findSurvey.mockResolvedValueOnce(survey({ isTest: false }));
    expect(await service().start(admin, "survey-1")).toEqual({ kind: "not-found" });
    deps.findSurvey.mockResolvedValueOnce(null);
    expect(await service().start(admin, "survey-1")).toEqual({ kind: "not-found" });
    deps.findSurvey.mockResolvedValueOnce(survey({ images: [] }));
    expect(await service().start(admin, "survey-1")).toEqual({ kind: "no-photos" });
    deps.hasRunningRun.mockResolvedValueOnce(true);
    expect(await service().start(admin, "survey-1")).toEqual({ kind: "running" });
    expect(deps.createRun).not.toHaveBeenCalled();
  });

  it("marks a run that stopped without finishing as failed before checking for one in progress", async () => {
    await service().start(admin, "survey-1");
    expect(deps.failStaleRuns).toHaveBeenCalledWith("survey-1", new Date(NOW.getTime() - STALE_RUN_MS), STALE_RUN_ERROR);
    expect(deps.failStaleRuns.mock.invocationCallOrder[0]).toBeLessThan(deps.hasRunningRun.mock.invocationCallOrder[0]);
  });
});

describe("processing a run (SPEC-038 C2, C3)", () => {
  it("C2: a customer-photos run sends every photo, the notes as customer notes, the roof answers and the labels", async () => {
    await service().start(admin, "survey-1");
    await settle();
    expect(deps.preparePhotos).toHaveBeenCalledWith(survey().images);
    expect(deps.analyse).toHaveBeenCalledWith(
      ["b64-0", "b64-1"], ["image/jpeg", "image/jpeg"], "Leak by the chimney", { material: "slate" }, [["chimney"], []], "customer",
      { model: "claude-opus-5-5" }
    );
  });

  it("C2: a drone run sends the notes as surveyor's site notes, and its PDF is a drone and test one", async () => {
    deps.findSurvey.mockResolvedValue(survey({ type: "drone_capture" }));
    await service().start(admin, "survey-1");
    await settle();
    expect(deps.createRun.mock.calls[0][0].instructions).toBe("surveyor");
    expect(deps.analyse.mock.calls[0][5]).toBe("surveyor");
    expect(deps.renderPdf.mock.calls[0].slice(7)).toEqual([true, true]);
  });

  it("C2: a complete run keeps the result and its own PDF", async () => {
    await service().start(admin, "survey-1");
    await settle();
    expect(deps.renderPdf.mock.calls[0][8]).toBe(true);
    expect(deps.upload).toHaveBeenCalledWith("surveys/survey-1/test-runs/run-1.pdf", Buffer.from("pdf"), "application/pdf");
    expect(deps.completeRun).toHaveBeenCalledWith("run-1", { result: ANALYSIS, pdfS3Key: "surveys/survey-1/test-runs/run-1.pdf" });
    expect(deps.failRun).not.toHaveBeenCalled();
  });

  it("C2: a failing analysis marks the run failed with a short reason and reports it", async () => {
    deps.analyse.mockRejectedValueOnce(new Error("Claude declined to analyse these photos (refusal)"));
    await service().start(admin, "survey-1");
    await settle();
    expect(deps.failRun).toHaveBeenCalledWith("run-1", "Claude declined to analyse these photos (refusal)");
    expect(deps.completeRun).not.toHaveBeenCalled();
    expect(deps.logFailure).toHaveBeenCalledWith(expect.any(Error), "survey-1");
  });

  it("C3: the service has no way to make a report, change the survey's status or send an email", () => {
    const names = Object.keys(deps);
    for (const forbidden of ["createReport", "updateSurvey", "alert", "email", "notify"]) {
      expect(names.some((n) => n.toLowerCase().includes(forbidden.toLowerCase()))).toBe(false);
    }
  });
});

describe("run helpers", () => {
  it("keeps run PDFs apart from a real report's and shortens a failure reason", () => {
    expect(testRunPdfKey("s", "r")).toBe("surveys/s/test-runs/r.pdf");
    expect(failureReason(new Error("x".repeat(400)))).toHaveLength(300);
    expect(failureReason("plain")).toBe("plain");
  });
});

describe("a run's model and instructions (SPEC-039 A1–A3, B2–B5)", () => {
  it.each(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"])(
    "records %s and passes it to the analysis",
    async (model) => {
      expect(await service().start(admin, "survey-1", { model })).toEqual({ kind: "started", runId: "run-1" });
      await settle();
      expect(deps.createRun.mock.calls[0][0].model).toBe(model);
      expect(deps.analyse.mock.calls[0][6]).toEqual({ model });
    }
  );

  it("uses and records the customers' model when none is chosen", async () => {
    deps.model.mockReturnValue("claude-sonnet-4-5");
    await service().start(admin, "survey-1");
    await settle();
    expect(deps.createRun.mock.calls[0][0].model).toBe("claude-sonnet-4-5");
    expect(deps.analyse.mock.calls[0][6]).toEqual({ model: "claude-sonnet-4-5" });
  });

  it("refuses a model off the list, creating no run and making no analysis", async () => {
    const result = await service().start(admin, "survey-1", { model: "gpt-4" });
    expect(result).toEqual({ kind: "invalid", error: "Choose a model from the list" });
    expect(deps.createRun).not.toHaveBeenCalled();
    expect(deps.analyse).not.toHaveBeenCalled();
  });

  it("sends edited instructions to the analysis and keeps them on the run, with the style still recorded", async () => {
    deps.findSurvey.mockResolvedValue(survey({ type: "drone_capture" }));
    await service().start(admin, "survey-1", { instructions: "Edited drone instructions" });
    await settle();
    expect(deps.standardInstructions).toHaveBeenCalledWith("surveyor");
    expect(deps.createRun.mock.calls[0][0]).toMatchObject({ instructions: "surveyor", customInstructions: "Edited drone instructions" });
    expect(deps.analyse.mock.calls[0][5]).toBe("surveyor");
    expect(deps.analyse.mock.calls[0][6]).toEqual({ model: "claude-opus-5-5", instructions: "Edited drone instructions" });
  });

  it("runs the standard instructions, keeping no text, when the given ones equal them", async () => {
    await service().start(admin, "survey-1", { instructions: "standard customer instructions" });
    await settle();
    expect(deps.createRun.mock.calls[0][0].customInstructions).toBeNull();
    expect(deps.analyse.mock.calls[0][6]).toEqual({ model: "claude-opus-5-5" });
  });

  it("refuses empty and over-long instructions, creating no run", async () => {
    expect(await service().start(admin, "survey-1", { instructions: "  " })).toEqual({ kind: "invalid", error: "The instructions can't be empty" });
    expect((await service().start(admin, "survey-1", { instructions: "x".repeat(30001) })).kind).toBe("invalid");
    expect(deps.createRun).not.toHaveBeenCalled();
  });

  it("fails the run with its reason when an edited run's answer does not match", async () => {
    deps.analyse.mockRejectedValueOnce(new Error("Claude response failed validation: {}"));
    await service().start(admin, "survey-1", { instructions: "Reply briefly" });
    await settle();
    expect(deps.failRun).toHaveBeenCalledWith("run-1", "Claude response failed validation: {}");
    expect(deps.completeRun).not.toHaveBeenCalled();
  });
});
