import { beforeEach, describe, expect, it, vi } from "vitest";

// Deleting a test survey (BL-089 / SPEC-038 F2): the route answers what the deletion decided.
const mockAuth = vi.fn();
const mockDelete = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/testRunRuntime", () => ({ buildTestSurveyDeletion: () => ({ delete: (...a: unknown[]) => mockDelete(...a) }) }));

const { DELETE } = await import("./route");
const del = () => DELETE(new Request("http://localhost/api/admin/test-surveys/survey-1", { method: "DELETE" }), { params: Promise.resolve({ id: "survey-1" }) });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockDelete.mockReset().mockResolvedValue({ kind: "deleted" });
});

describe("DELETE /api/admin/test-surveys/[id] (SPEC-038 F2)", () => {
  it("deletes as the signed-in user", async () => {
    const res = await del();
    expect(res.status).toBe(200);
    expect(mockDelete).toHaveBeenCalledWith({ id: "admin-1", role: "admin" }, "survey-1");
  });

  it.each([
    ["forbidden", 403],
    ["not-found", 404],
    ["storage-failed", 502],
  ])("answers %s with %i", async (kind, status) => {
    mockDelete.mockResolvedValue({ kind });
    expect((await del()).status).toBe(status);
  });

  it("refuses no session with 401", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await del()).status).toBe(401);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
