import { beforeEach, describe, expect, it, vi } from "vitest";

// Starting a test survey (BL-089 / SPEC-038 A2).
const mockAuth = vi.fn();
const mockCreate = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/prisma", () => ({ prisma: { property: { create: (...a: unknown[]) => mockCreate(...a) } } }));

const { POST } = await import("./route");

const start = (body: unknown) =>
  POST(new Request("http://localhost/api/admin/test-surveys", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockCreate.mockReset().mockResolvedValue({ surveys: [{ id: "survey-1" }] });
});

describe("POST /api/admin/test-surveys (SPEC-038 A2)", () => {
  it("creates a test property and a draft test survey of the chosen type for the admin", async () => {
    const res = await start({ name: "Barn roof", postcode: "tq9 5rp", style: "drone" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ surveyId: "survey-1" });
    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        ownerId: "admin-1", address: "Barn roof", postcode: "TQ9 5RP", isTest: true,
        surveys: { create: { customerId: "admin-1", type: "drone_capture", isTest: true, testName: "Barn roof" } },
      },
      select: { surveys: { select: { id: true } } },
    });
  });

  it("makes a customer-photos test a self-upload survey, with the address when given", async () => {
    await start({ name: "Bungalow", address: "1 Fore Street", style: "customer" });
    const data = mockCreate.mock.calls[0][0].data;
    expect(data.address).toBe("1 Fore Street");
    expect(data.postcode).toBe("");
    expect(data.surveys.create.type).toBe("self_upload");
  });

  it.each([null, { user: { id: "cust-1", role: "customer" } }])("refuses a non-admin (%j) with 403, creating nothing", async (session) => {
    mockAuth.mockResolvedValue(session);
    expect((await start({ name: "x", style: "customer" })).status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("refuses a missing name or a malformed postcode with 400 naming the field, creating nothing", async () => {
    const noName = await start({ style: "customer" });
    expect(noName.status).toBe(400);
    expect((await noName.json()).field).toBe("name");
    const badPostcode = await start({ name: "x", style: "customer", postcode: "NOPE" });
    expect(badPostcode.status).toBe(400);
    expect((await badPostcode.json()).field).toBe("postcode");
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
