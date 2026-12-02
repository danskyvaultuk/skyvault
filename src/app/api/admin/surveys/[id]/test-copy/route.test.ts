import { beforeEach, describe, expect, it, vi } from "vitest";

// Copying a customer's survey into a test survey (BL-089 / SPEC-040 A1, A4, A5).
const mockAuth = vi.fn();
const mockCopy = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/testSurveyCopyRuntime", () => ({ buildTestSurveyCopy: () => ({ copy: (...a: unknown[]) => mockCopy(...a) }) }));

const { POST } = await import("./route");
const copy = () =>
  POST(new Request("http://localhost/api/admin/surveys/s-1/test-copy", { method: "POST" }), { params: Promise.resolve({ id: "s-1" }) });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockCopy.mockReset().mockResolvedValue({ kind: "copied", surveyId: "copy-1" });
});

describe("POST /api/admin/surveys/[id]/test-copy (SPEC-040 A)", () => {
  it("copies the survey and answers the copy's id", async () => {
    const res = await copy();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ surveyId: "copy-1" });
    expect(mockCopy).toHaveBeenCalledWith({ id: "admin-1", role: "admin" }, "s-1");
  });

  it.each([
    ["forbidden", 403],
    ["not-found", 404],
    ["no-photos", 400],
    ["storage-failed", 502],
  ])("answers %s with %i", async (kind, status) => {
    mockCopy.mockResolvedValue({ kind });
    const res = await copy();
    expect(res.status).toBe(status);
    expect((await res.json()).error).toEqual(expect.any(String));
  });

  it("refuses no session with 401", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await copy()).status).toBe(401);
    expect(mockCopy).not.toHaveBeenCalled();
  });
});
