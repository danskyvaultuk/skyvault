import { beforeEach, describe, expect, it, vi } from "vitest";

// Running a test survey (BL-089 / SPEC-038 C4): the route answers what the run service decided.
const mockAuth = vi.fn();
const mockStart = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/testRunRuntime", () => ({ buildTestRunService: () => ({ start: (...a: unknown[]) => mockStart(...a) }) }));

const { POST } = await import("./route");
const run = (body?: string) =>
  POST(new Request("http://localhost/api/admin/test-surveys/survey-1/runs", { method: "POST", ...(body === undefined ? {} : { body }) }), {
    params: Promise.resolve({ id: "survey-1" }),
  });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockStart.mockReset().mockResolvedValue({ kind: "started", runId: "run-1" });
});

describe("POST /api/admin/test-surveys/[id]/runs (SPEC-038 C4)", () => {
  it("starts a run and answers at once", async () => {
    const res = await run();
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ runId: "run-1", status: "running" });
    expect(mockStart).toHaveBeenCalledWith({ id: "admin-1", role: "admin" }, "survey-1", {});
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

describe("a run's model and instructions (SPEC-039 A1, A2, B2, B3)", () => {
  it("passes the chosen model and edited instructions to the run", async () => {
    await run(JSON.stringify({ model: "claude-haiku-5-5", instructions: "Edited" }));
    expect(mockStart).toHaveBeenCalledWith({ id: "admin-1", role: "admin" }, "survey-1", { model: "claude-haiku-5-5", instructions: "Edited" });
  });

  it("answers a refused model or instructions with 400 and the plain message", async () => {
    mockStart.mockResolvedValue({ kind: "invalid", error: "Choose a model from the list" });
    const res = await run(JSON.stringify({ model: "gpt-4" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Choose a model from the list" });
  });

  it("refuses a body that is not the run's options, starting nothing", async () => {
    expect((await run("not json")).status).toBe(400);
    expect((await run(JSON.stringify({ model: 5 }))).status).toBe(400);
    expect(mockStart).not.toHaveBeenCalled();
  });
});
