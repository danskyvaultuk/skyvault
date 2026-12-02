import { beforeEach, describe, expect, it, vi } from "vitest";

// A test run, wired to the real runtime with every outside service watched
// (BL-089 / SPEC-038 C3): whether it completes or fails, it makes no report,
// leaves the survey as it was, and emails, alerts and reports to no one.
const db = {
  surveyFindUnique: vi.fn(),
  surveyUpdate: vi.fn(),
  surveyUpdateMany: vi.fn(),
  reportCreate: vi.fn(),
  reportUpdate: vi.fn(),
  runUpdateMany: vi.fn(),
  runCount: vi.fn(),
  runCreate: vi.fn(),
  runUpdate: vi.fn(),
};
const watched = {
  alertNewUser: vi.fn(), alertReportWaiting: vi.fn(), alertDroneRequest: vi.fn(),
  notifyRooferNewLead: vi.fn(), notifyCustomerReportReady: vi.fn(), notifyAdminRooferRequest: vi.fn(),
  notifyAdminNewUser: vi.fn(), notifyAdminReportWaiting: vi.fn(), notifyAdminDroneRequest: vi.fn(),
  reportError: vi.fn(),
};
const analyzeRoof = vi.fn();
const background: Promise<unknown>[] = [];

vi.mock("@/lib/prisma", () => ({
  prisma: {
    survey: { findUnique: (a: unknown) => db.surveyFindUnique(a), update: (a: unknown) => db.surveyUpdate(a), updateMany: (a: unknown) => db.surveyUpdateMany(a) },
    report: { create: (a: unknown) => db.reportCreate(a), update: (a: unknown) => db.reportUpdate(a) },
    testRun: {
      updateMany: (a: unknown) => db.runUpdateMany(a), count: (a: unknown) => db.runCount(a),
      create: (a: unknown) => db.runCreate(a), update: (a: unknown) => db.runUpdate(a),
    },
  },
}));
vi.mock("@/lib/adminAlerts", () => ({
  alertNewUser: watched.alertNewUser, alertReportWaiting: watched.alertReportWaiting, alertDroneRequest: watched.alertDroneRequest,
}));
vi.mock("@/lib/resend", () => ({
  notifyRooferNewLead: watched.notifyRooferNewLead, notifyCustomerReportReady: watched.notifyCustomerReportReady,
  notifyAdminRooferRequest: watched.notifyAdminRooferRequest, notifyAdminNewUser: watched.notifyAdminNewUser,
  notifyAdminReportWaiting: watched.notifyAdminReportWaiting, notifyAdminDroneRequest: watched.notifyAdminDroneRequest,
}));
vi.mock("@/lib/monitoring", () => ({ reportError: watched.reportError }));
vi.mock("@/lib/claude", () => ({ analyzeRoof: (...a: unknown[]) => analyzeRoof(...a) }));
vi.mock("@/lib/pdf", () => ({ renderReportPDF: async () => Buffer.from("pdf") }));
vi.mock("@/lib/surveyImages", () => ({ fetchSurveyPhotos: async (p: unknown[]) => p.map(() => ({ base64: "b64", mimeType: "image/jpeg" })) }));
vi.mock("@/lib/r2", () => ({ uploadBuffer: vi.fn(async () => undefined), deleteStoredObject: vi.fn(async () => undefined) }));
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => background.push(p) }));

const { buildTestRunService } = await import("./testRunRuntime");

const ANALYSIS = {
  condition_score: 6, defects: [], estimated_remaining_life_years: 12, recommendations: [], urgent_action_required: true,
  confidence: "low", surveyor_notes: "", review_flags: [],
};

beforeEach(() => {
  background.length = 0;
  for (const fn of [...Object.values(db), ...Object.values(watched), analyzeRoof]) fn.mockReset();
  db.surveyFindUnique.mockResolvedValue({
    id: "survey-1", isTest: true, type: "self_upload", notes: null, roofContext: null,
    property: { address: "Barn roof", postcode: "" }, images: [{ s3Key: "k1", originalFilename: "a.jpg", roofParts: [] }],
  });
  db.runUpdateMany.mockResolvedValue({ count: 0 });
  db.runCount.mockResolvedValue(0);
  db.runCreate.mockResolvedValue({ id: "run-1" });
  db.runUpdate.mockResolvedValue({});
  analyzeRoof.mockResolvedValue(ANALYSIS);
});

async function runToTheEnd() {
  const started = await buildTestRunService().start({ id: "admin-1", role: "admin" }, "survey-1");
  expect(started).toEqual({ kind: "started", runId: "run-1" });
  await Promise.all(background);
}

function expectNothingReachedAnyone() {
  expect(db.reportCreate).not.toHaveBeenCalled();
  expect(db.reportUpdate).not.toHaveBeenCalled();
  expect(db.surveyUpdate).not.toHaveBeenCalled();
  expect(db.surveyUpdateMany).not.toHaveBeenCalled();
  for (const [name, fn] of Object.entries(watched)) expect(fn, name).not.toHaveBeenCalled();
}

describe("a test run through the real runtime (SPEC-038 C3)", () => {
  it("a complete run, even an urgent one, is kept on the run alone", async () => {
    await runToTheEnd();
    expect(db.runUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "run-1" }, data: expect.objectContaining({ status: "complete" }) }));
    expectNothingReachedAnyone();
  });

  it("a failed run is kept on the run alone, logged but never reported or alerted", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    analyzeRoof.mockRejectedValueOnce(new Error("Claude declined"));
    await runToTheEnd();
    expect(db.runUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "run-1" }, data: expect.objectContaining({ status: "failed", error: "Claude declined" }) }));
    expect(log).toHaveBeenCalled();
    expectNothingReachedAnyone();
    log.mockRestore();
  });
});
