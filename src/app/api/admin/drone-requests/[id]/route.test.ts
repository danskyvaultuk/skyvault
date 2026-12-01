import { describe, expect, it, vi, beforeEach } from "vitest";

// Cancelling a drone request (BL-088 / SPEC-035 C3).
const mockAuth = vi.fn();
const mockFind = vi.fn();
const mockUpdate = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { droneJob: { findUnique: (...a: unknown[]) => mockFind(...a), update: (...a: unknown[]) => mockUpdate(...a) } },
}));

const { PATCH } = await import("./route");

function cancel(body: unknown = { status: "cancelled" }) {
  return PATCH(new Request("http://localhost/api/admin/drone-requests/survey-9", { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "survey-9" }),
  });
}

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockFind.mockReset().mockResolvedValue({ id: "job-1", status: "posted" });
  mockUpdate.mockReset().mockResolvedValue({});
});

describe("PATCH /api/admin/drone-requests/[id] (BL-088 / SPEC-035 C3)", () => {
  it.each([null, { user: { id: "cust-1", role: "customer" } }])("refuses a non-admin (%j)", async (session) => {
    mockAuth.mockResolvedValue(session);
    expect((await cancel()).status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("marks an open request cancelled", async () => {
    const res = await cancel();
    expect(res.status).toBe(200);
    expect(mockFind).toHaveBeenCalledWith({ where: { surveyId: "survey-9" }, select: { id: true, status: true } });
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "job-1" }, data: { status: "cancelled" } });
  });

  it("refuses to cancel a complete or cancelled request", async () => {
    for (const status of ["complete", "cancelled"]) {
      mockFind.mockResolvedValue({ id: "job-1", status });
      expect((await cancel()).status).toBe(409);
    }
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("answers 404 for no request, and 400 for anything but cancelling", async () => {
    mockFind.mockResolvedValue(null);
    expect((await cancel()).status).toBe(404);
    expect((await cancel({ status: "complete" })).status).toBe(400);
  });
});
