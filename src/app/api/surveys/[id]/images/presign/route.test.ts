import { describe, expect, it, vi, beforeEach } from "vitest";

// Signing an upload: who may, how many and how large, by survey type (BL-088 / SPEC-035 C5).
const mockAuth = vi.fn();
const mockFindUnique = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/prisma", () => ({ prisma: { survey: { findUnique: (...a: unknown[]) => mockFindUnique(...a) } } }));
vi.mock("@/lib/r2", () => ({ getPresignedUploadUrl: vi.fn(async () => "https://storage.test/put") }));

const { POST } = await import("./route");
const MB = 1024 * 1024;

function sign(sizeBytes: number) {
  return POST(
    new Request("http://localhost/api/surveys/survey-1/images/presign", {
      method: "POST",
      body: JSON.stringify({ filename: "DJI_0001.JPG", contentType: "image/jpeg", sizeBytes }),
    }),
    { params: Promise.resolve({ id: "survey-1" }) }
  );
}

const survey = (type: string, images: number) => ({ id: "survey-1", type, customerId: "cust-1", droneJob: type === "drone_capture" ? { operatorId: null } : null, _count: { images } });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockFindUnique.mockReset();
});

describe("POST /api/surveys/[id]/images/presign (BL-088 / SPEC-035 C5)", () => {
  it("signs a 50 MB photo for the 20th place on a drone survey", async () => {
    mockFindUnique.mockResolvedValue(survey("drone_capture", 19));
    expect((await sign(50 * MB)).status).toBe(200);
  });

  it("refuses a drone photo over 50 MB, and a 21st", async () => {
    mockFindUnique.mockResolvedValue(survey("drone_capture", 0));
    expect((await sign(50 * MB + 1)).status).toBe(400);
    mockFindUnique.mockResolvedValue(survey("drone_capture", 20));
    expect((await sign(1 * MB)).status).toBe(400);
  });

  it("refuses a customer signing an upload to their drone survey", async () => {
    mockAuth.mockResolvedValue({ user: { id: "cust-1", role: "customer" } });
    mockFindUnique.mockResolvedValue(survey("drone_capture", 0));
    expect((await sign(1 * MB)).status).toBe(403);
  });

  it("keeps a customer's survey at 10 photos of up to 20 MB", async () => {
    mockAuth.mockResolvedValue({ user: { id: "cust-1", role: "customer" } });
    mockFindUnique.mockResolvedValue(survey("self_upload", 0));
    expect((await sign(20 * MB)).status).toBe(200);
    expect((await sign(20 * MB + 1)).status).toBe(400);
    mockFindUnique.mockResolvedValue(survey("self_upload", 10));
    expect((await sign(1 * MB)).status).toBe(400);
  });
});
