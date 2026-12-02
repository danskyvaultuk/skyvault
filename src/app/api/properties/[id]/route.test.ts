import { beforeEach, describe, expect, it, vi } from "vitest";

// Deleting a property removes the test copies of its surveys first (BL-089 / SPEC-040 D1, D2).
const mockAuth = vi.fn();
const mockRemove = vi.fn();
const db = { findUnique: vi.fn(), count: vi.fn(), delete: vi.fn() };
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    property: { findUnique: (a: unknown) => db.findUnique(a), delete: (a: unknown) => db.delete(a), update: vi.fn() },
    survey: { count: (a: unknown) => db.count(a) },
  },
}));
vi.mock("@/lib/testSurveyCopyRuntime", () => ({ buildTestCopyRemoval: () => ({ removeCopiesOf: (...a: unknown[]) => mockRemove(...a) }) }));

const { DELETE } = await import("./route");
const del = () => DELETE(new Request("http://localhost/api/properties/prop-1", { method: "DELETE" }), { params: Promise.resolve({ id: "prop-1" }) });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "cust-1", role: "customer" } });
  mockRemove.mockReset().mockResolvedValue({ ok: true, removed: 2 });
  db.findUnique.mockReset().mockResolvedValue({ id: "prop-1", ownerId: "cust-1" });
  db.count.mockReset().mockResolvedValue(0);
  db.delete.mockReset().mockResolvedValue({});
});

describe("DELETE /api/properties/[id] (SPEC-040 D1, D2)", () => {
  it("removes the test copies of the property's surveys, then the property", async () => {
    expect((await del()).status).toBe(200);
    expect(mockRemove).toHaveBeenCalledWith({ propertyId: "prop-1" });
    expect(mockRemove.mock.invocationCallOrder[0]).toBeLessThan(db.delete.mock.invocationCallOrder[0]);
  });

  it("refuses with 502 and deletes nothing when the copies' stored files cannot be removed", async () => {
    mockRemove.mockResolvedValue({ ok: false });
    expect((await del()).status).toBe(502);
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("removes nothing for a property that is not the customer's, or that has active surveys", async () => {
    db.findUnique.mockResolvedValueOnce({ id: "prop-1", ownerId: "someone-else" });
    expect((await del()).status).toBe(404);
    db.count.mockResolvedValueOnce(1);
    expect((await del()).status).toBe(409);
    expect(mockRemove).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });
});
