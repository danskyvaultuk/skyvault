import { beforeEach, describe, expect, it, vi } from "vitest";

// Running a test survey (BL-089 / SPEC-038 C4): the route answers what the run service decided.
const mockAuth = vi.fn();
const mockStart = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/testRunRuntime", () => ({ buildTestRunService: () => ({ start: (...a: unknown[]) => mockStart(...a) }) }));

const { POST } = await import("./route");
const run = () => POST(new Request("http://localhost/api/admin/test-surveys/survey-1/runs", { method: "POST" }), { params: Promise.resolve({ id: "survey-1" }) });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockStart.mockReset().mockResolvedValue({ kind: "started", runId: "run-1" });
});

describe("POST /api/admin/test-surveys/[id]/runs (SPEC-038 C4)", () => {
  it("starts a run and answers at once", async () => {
    const res = await run();
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ runId: "run-1", status: "running" });
    expect(mockStart).toHaveBeenCalledWith({ id: "admin-1", role: "admin" }, "survey-1");
  });

  it.each([
    ["forbidden", 403],
    ["not-found", 404],
    ["no-photos", 400],
    ["running", 409],
  ])("answers %s with %i", async (kind, status) => {
    mockStart.mockResolvedValue({ kind });
    expect((await run()).status).toBe(status);
  });

  it("refuses no session with 401", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await run()).status).toBe(401);
    expect(mockStart).not.toHaveBeenCalled();
  });
});
