import { beforeEach, describe, expect, it, vi } from "vitest";

// Deleting a customer's account removes their test copies first (BL-089 / SPEC-040 D1, D2).
const mockAuth = vi.fn();
const mockRemove = vi.fn();
const mockUserDelete = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { delete: (a: unknown) => mockUserDelete(a), update: vi.fn() } } }));
vi.mock("@/lib/testSurveyCopyRuntime", () => ({ buildTestCopyRemoval: () => ({ removeCopiesOf: (...a: unknown[]) => mockRemove(...a) }) }));

const { DELETE } = await import("./route");
const del = (id = "cust-1") => DELETE(new Request(`http://localhost/api/admin/users/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockRemove.mockReset().mockResolvedValue({ ok: true, removed: 1 });
  mockUserDelete.mockReset().mockResolvedValue({});
});

describe("DELETE /api/admin/users/[id] (SPEC-040 D1, D2)", () => {
  it("removes the customer's test copies, then the account", async () => {
    expect((await del()).status).toBe(200);
    expect(mockRemove).toHaveBeenCalledWith({ customerId: "cust-1" });
    expect(mockUserDelete).toHaveBeenCalledWith({ where: { id: "cust-1" } });
    expect(mockRemove.mock.invocationCallOrder[0]).toBeLessThan(mockUserDelete.mock.invocationCallOrder[0]);
  });

  it("refuses with 502 and deletes nothing when the copies' stored files cannot be removed", async () => {
    mockRemove.mockResolvedValue({ ok: false });
    const res = await del();
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/Nothing was deleted/);
    expect(mockUserDelete).not.toHaveBeenCalled();
  });

  it("still refuses a non-admin and the admin's own account, removing nothing", async () => {
    expect((await del("admin-1")).status).toBe(400);
    mockAuth.mockResolvedValue({ user: { id: "c", role: "customer" } });
    expect((await del()).status).toBe(403);
    expect(mockRemove).not.toHaveBeenCalled();
  });
});
