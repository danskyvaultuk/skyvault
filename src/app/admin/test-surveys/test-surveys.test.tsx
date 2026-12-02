import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

// The admin's test surveys pages (BL-089 / SPEC-038 A1, B, C6, D, E).
const mockAuth = vi.fn();
const mockSurveyFindMany = vi.fn();
const mockSurveyFindUnique = vi.fn();
const mockRunFindUnique = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    survey: { findMany: (a: unknown) => mockSurveyFindMany(a), findUnique: (a: unknown) => mockSurveyFindUnique(a) },
    testRun: { findUnique: (a: unknown) => mockRunFindUnique(a) },
  },
}));
vi.mock("@/lib/r2", () => ({ getPresignedReadUrl: vi.fn(async (key: string) => `https://storage.test/${key}`) }));

const { default: AdminLayout } = await import("../layout");
const { default: ListPage } = await import("./page");
const { default: WorkbenchPage } = await import("./[id]/page");
const { default: RunReportPage } = await import("./[id]/runs/[runId]/page");
const { RUNNING_MESSAGE, runRequestBody } = await import("./[id]/workbench");
const { RUN_SETTINGS_NOTE, RESET_INSTRUCTIONS } = await import("./[id]/run-settings");
const { SYSTEM_PROMPT, DRONE_SYSTEM_PROMPT } = await import("@/lib/analysisInstructions");

const html = async (page: Promise<unknown>) => renderToStaticMarkup((await page) as ReactElement);
const workbench = () => html(WorkbenchPage({ params: Promise.resolve({ id: "survey-1" }) }));
const runReport = () => html(RunReportPage({ params: Promise.resolve({ id: "survey-1", runId: "run-2" }) }));

const RESULT = {
  condition_score: 6, confidence: "medium", estimated_remaining_life_years: 12, urgent_action_required: false,
  defects: [
    { type: "valley_damage", severity: "high", description: "Split lead in the rear valley", image_index: 0, priority: "high", category: "functional", extent: "small", location: "lower left", zone: "none" },
  ],
  recommendations: ["Reline the valley"], surveyor_notes: "Fair overall", review_flags: [{ reason: "unassessable_area", description: "The rear slope is not in any photo", image_index: null }],
};
const INPUTS = { notes: "Rear valley lead split", roofContext: { material: "slate" }, photoLabels: [["valley"]], photoCount: 1 };

const RUNS = [
  { id: "run-3", status: "failed", model: "claude-opus-5-5", customInstructions: null, inputs: INPUTS, result: null, error: "Claude declined", pdfS3Key: null, createdAt: new Date("2026-12-02T10:30:00Z") },
  { id: "run-2", status: "complete", model: "claude-opus-5-5", customInstructions: null, inputs: { ...INPUTS, notes: "changed" }, result: { ...RESULT, condition_score: 5 }, error: null, pdfS3Key: "surveys/survey-1/test-runs/run-2.pdf", createdAt: new Date("2026-12-02T10:20:00Z") },
  { id: "run-1", status: "complete", model: "claude-opus-5-5", customInstructions: null, inputs: INPUTS, result: RESULT, error: null, pdfS3Key: "surveys/survey-1/test-runs/run-1.pdf", createdAt: new Date("2026-12-02T10:10:00Z") },
];

function testSurvey(over: Record<string, unknown> = {}) {
  return {
    id: "survey-1", isTest: true, type: "self_upload", testName: "Barn roof", notes: "Leak by the chimney",
    roofContext: { material: "slate" }, property: { address: "Barn roof", postcode: "TQ9 5RP" },
    images: [
      {
        id: "img-1", s3Key: "k1", roofParts: ["chimney"], aspect: null,
        questions: [
          { id: "q-2", question: "Is the flashing lifting?", answer: null, status: "running", error: null, model: "claude-opus-5-5", createdAt: new Date("2026-12-02T11:00:00Z") },
          { id: "q-1", question: "Crack in tile or mortar?", answer: "In the mortar, lower left.", status: "complete", error: null, model: "claude-opus-5-5", createdAt: new Date("2026-12-02T10:50:00Z") },
          { id: "q-0", question: "Moss?", answer: null, status: "failed", error: "Claude's answer was cut short", model: "claude-opus-5-5", createdAt: new Date("2026-12-02T10:40:00Z") },
        ],
      },
    ],
    testRuns: [],
    ...over,
  };
}

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin", email: "admin@skyvaultuk.com" } });
  mockSurveyFindMany.mockReset().mockResolvedValue([
    { id: "survey-1", type: "drone_capture", testName: "Barn roof", createdAt: new Date("2026-12-02"), property: { address: "Barn roof", postcode: "" }, _count: { images: 4, testRuns: 2 } },
  ]);
  mockSurveyFindUnique.mockReset().mockResolvedValue(testSurvey());
  mockRunFindUnique.mockReset().mockResolvedValue({
    ...RUNS[1], surveyId: "survey-1",
    survey: { id: "survey-1", isTest: true, type: "self_upload", testName: "Barn roof", property: { address: "Barn roof", postcode: "TQ9 5RP" }, images: [{ s3Key: "k1" }] },
  });
});

describe("the list and the start form (SPEC-038 A1, A2)", () => {
  it("A1: admin navigation has Test surveys", async () => {
    expect(await html(AdminLayout({ children: null }))).toContain('href="/admin/test-surveys"');
  });

  it("A1: lists test surveys only, with name, style, photos and runs, each linking to its workbench, and offers the start form", async () => {
    const page = await html(ListPage());
    expect(mockSurveyFindMany.mock.calls[0][0].where).toEqual({ isTest: true });
    expect(page).toContain('href="/admin/test-surveys/survey-1"');
    expect(page).toContain(">Barn roof<");
    expect(page).toContain(">Drone survey<");
    expect(page).toMatch(/>4<\/td><td[^>]*>2<\/td>/);
    expect(page).toContain("Start a test survey");
    expect(page).toContain("Customer photos");
  });

  it("A1: a non-admin is sent away from every test survey page", async () => {
    mockAuth.mockResolvedValue({ user: { id: "c", role: "customer" } });
    await expect(ListPage()).rejects.toThrow("redirect /login");
    await expect(workbench()).rejects.toThrow("redirect /login");
    await expect(runReport()).rejects.toThrow("redirect /login");
  });
});

describe("the workbench's photos and details (SPEC-038 B1, B2)", () => {
  it("B1: customer photos get the customer checklist, the customer limits and Customer's notes", async () => {
    const page = await workbench();
    expect(page).toContain("of 7 done");
    expect(page).toContain("up to 10 photos in total");
    expect(page).toContain("Customer&#x27;s notes");
    expect(page).toContain("tap a photo to label what it shows");
    expect(page).toContain("Run analysis (1 photo)");
  });

  it("B1: a drone survey gets the drone checklist, the drone limits and Surveyor's site notes", async () => {
    mockSurveyFindUnique.mockResolvedValue(testSurvey({ type: "drone_capture" }));
    const page = await workbench();
    expect(page).toContain("of 8 done");
    expect(page).toContain("Whole roof from above");
    expect(page).toContain("up to 20 photos in total");
    expect(page).toContain("Surveyor&#x27;s site notes");
  });

  it("B2: the saved notes and roof answers are shown again", async () => {
    const page = await workbench();
    expect(page).toContain(">Leak by the chimney</textarea>");
    expect(page).toContain("Roof details added");
  });

  it("only a test survey opens here", async () => {
    mockSurveyFindUnique.mockResolvedValue(testSurvey({ isTest: false }));
    await expect(workbench()).rejects.toThrow("not found");
  });
});

describe("a run in progress (SPEC-038 C6)", () => {
  it("says so, hides the tools and disables Run analysis", async () => {
    mockSurveyFindUnique.mockResolvedValue(testSurvey({ testRuns: [{ ...RUNS[2], status: "running", result: null, pdfS3Key: null }] }));
    const page = await workbench();
    expect(page).toContain(RUNNING_MESSAGE);
    expect(page).not.toContain("of 7 done");
    expect(page).not.toContain("Customer&#x27;s notes");
    expect(page).toMatch(/<button[^>]*disabled=""[^>]*>Run analysis/);
  });
});

describe("comparing runs (SPEC-038 D1)", () => {
  it("shows every run newest first with its result, what changed, its report and PDF, and a failed run's reason", async () => {
    mockSurveyFindUnique.mockResolvedValue(testSurvey({ testRuns: RUNS }));
    const page = await workbench();
    expect(page).toContain("Runs (3)");
    const order = ["run-3", "run-2", "run-1"].map((id) => page.indexOf(`data-run="${id}"`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // One run's card: from its marker to the next card's.
    const card = (id: string) => {
      const start = page.indexOf(`data-run="${id}"`);
      const next = page.indexOf("data-run=", start + 1);
      return page.slice(start, next === -1 ? undefined : next);
    };
    expect(card("run-1")).toContain("First run");
    expect(card("run-1")).toContain("6/10");
    expect(card("run-2")).toContain("Notes changed");
    expect(card("run-2")).toContain("5/10");
    expect(card("run-2")).toContain("12 years");
    expect(card("run-2")).toContain("Valley damage");
    expect(card("run-2")).toContain("Split lead in the rear valley");
    expect(card("run-2")).toContain('href="/admin/test-surveys/survey-1/runs/run-2"');
    expect(card("run-2")).toContain("https://storage.test/surveys/survey-1/test-runs/run-2.pdf");
    expect(card("run-3")).toContain("Failed");
    expect(card("run-3")).toContain("Claude declined");
    expect(card("run-3")).not.toContain("View report");
  });
});

describe("a run's report (SPEC-038 D2)", () => {
  it("shows the run's result as the customer report does, under the TEST banner, with its PDF", async () => {
    const page = await runReport();
    expect(page).toContain("TEST REPORT — not sent to any customer");
    expect(page).toContain("5<span");
    expect(page).toMatch(/Estimated remaining life<\/p><p[^>]*>12(<!-- -->)? years/);
    expect(page).toContain("Fair overall");
    expect(page).toContain("What you told us");
    expect(page).toContain("changed");
    expect(page).toContain("Areas we couldn&#x27;t assess");
    expect(page).toContain("Defects found (1)");
    expect(page).toContain("Reline the valley");
    expect(page).toContain("https://storage.test/surveys/survey-1/test-runs/run-2.pdf");
  });

  it("is only for a run of this test survey", async () => {
    mockRunFindUnique.mockResolvedValueOnce({ ...(await mockRunFindUnique()), surveyId: "other" });
    await expect(runReport()).rejects.toThrow("not found");
    mockRunFindUnique.mockResolvedValueOnce(null);
    await expect(runReport()).rejects.toThrow("not found");
  });
});

describe("asking about a photo (SPEC-038 E1, E3)", () => {
  it("offers a question box per photo and shows earlier questions newest first, waiting, answered and failed", async () => {
    const page = await workbench();
    expect(page).toContain("Ask about this photo");
    expect(page).toMatch(/<textarea[^>]*id="question-img-1"[^>]*maxLength="500"/);
    const at = (text: string) => page.indexOf(text);
    expect(at("Is the flashing lifting?")).toBeLessThan(at("Crack in tile or mortar?"));
    expect(page).toContain("Waiting for the answer…");
    expect(page).toContain("In the mortar, lower left.");
    expect(page).toContain("No answer: Claude&#x27;s answer was cut short");
  });
});

// SPEC-039: a run's model and instructions.
const escaped = (text: string) => renderToStaticMarkup(<>{text}</>);

describe("choosing a run's model and instructions (SPEC-039 A4, B1)", () => {
  it("A4: offers the models with the customers' model first, chosen and marked, and says it is this run only and costs more on a larger model", async () => {
    delete process.env.SKYVAULT_ANALYSIS_MODEL;
    const page = await workbench();
    expect(page).toContain('<option value="claude-opus-5-5" selected="">Claude Opus 5.5 (customers&#x27; model)</option>');
    for (const name of ["Claude Sonnet 5.5", "Claude Haiku 5.5", "Claude Fable 5.2"]) expect(page).toContain(`>${name}</option>`);
    expect(page.indexOf("Claude Opus 5.5")).toBeLessThan(page.indexOf("Claude Sonnet 5.5"));
    expect(page).toContain(escaped(RUN_SETTINGS_NOTE));
    expect(RUN_SETTINGS_NOTE).toMatch(/next run only/);
    expect(RUN_SETTINGS_NOTE).toMatch(/larger model costs more/);
  });

  it("B1: shows the style's standard instructions in an editable box, with the way back to them", async () => {
    const customer = await workbench();
    expect(customer).toContain("AI instructions (standard)");
    expect(customer).toContain(escaped(SYSTEM_PROMPT));
    expect(customer).toContain(RESET_INSTRUCTIONS);
    mockSurveyFindUnique.mockResolvedValue(testSurvey({ type: "drone_capture" }));
    expect(await workbench()).toContain(escaped(DRONE_SYSTEM_PROMPT));
  });

  it("B2: a run request sends the instructions only when they were edited", () => {
    expect(JSON.parse(runRequestBody("claude-haiku-5-5", "std", "std"))).toEqual({ model: "claude-haiku-5-5" });
    expect(JSON.parse(runRequestBody("claude-opus-5-5", "edited", "std"))).toEqual({ model: "claude-opus-5-5", instructions: "edited" });
  });
});

describe("a run's model and instructions shown (SPEC-039 C1, C3)", () => {
  it("C1: each run card names its model and standard or edited instructions, and an edited run's text can be read", async () => {
    mockSurveyFindUnique.mockResolvedValue(
      testSurvey({ testRuns: [{ ...RUNS[1], model: "claude-haiku-5-5", customInstructions: "Be strict about moss" }, RUNS[2]] })
    );
    const page = await workbench();
    const edited = page.slice(page.indexOf('data-run="run-2"'), page.indexOf('data-run="run-1"'));
    const standard = page.slice(page.indexOf('data-run="run-1"'));
    expect(edited).toContain("Claude Haiku 5.5");
    expect(edited).toContain("Model, instructions and notes changed");
    expect(edited).toContain("Edited instructions");
    expect(edited).toContain("Be strict about moss");
    expect(standard).toContain("Claude Opus 5.5");
    expect(standard).toContain("Standard instructions");
  });

  it("C3: a run's report shows its model, and says when its instructions were edited", async () => {
    expect(await runReport()).toContain("Claude Opus 5.5");
    expect(await runReport()).not.toContain("Edited instructions");
    mockRunFindUnique.mockResolvedValue({ ...(await mockRunFindUnique()), model: "claude-fable-5-2", customInstructions: "Edited" });
    const page = await runReport();
    expect(page).toContain("Claude Fable 5.2");
    expect(page).toContain("Edited instructions");
  });
});
