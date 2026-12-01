import { describe, it, expect, vi, beforeEach } from "vitest";

// Removing a saved photo (BL-086 / SPEC-034 B2, B3).
const mockAuth = vi.fn();
const mockFindUnique = vi.fn();
const mockDelete = vi.fn();
const mockDeleteStored = vi.fn();
const mockReportError = vi.fn();
const calls: string[] = [];

vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    image: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      delete: (...args: unknown[]) => mockDelete(...args),
    },
  },
}));
vi.mock("@/lib/r2", () => ({ deleteStoredObject: (...args: unknown[]) => mockDeleteStored(...args) }));
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => mockReportError(...args) }));

const { DELETE } = await import("./route");

const KEY = "surveys/survey-1/images/3f2b8c1e.jpg";

function image(surveyOverrides: Record<string, unknown> = {}) {
  return {
    id: "photo-1",
    s3Key: KEY,
    survey: { id: "survey-1", customerId: "cust-1", status: "draft", ...surveyOverrides },
  };
}

function remove(photoId = "photo-1") {
  return DELETE(new Request(`http://localhost/api/photos/${photoId}`, { method: "DELETE" }), {
    params: Promise.resolve({ photoId }),
  });
}

beforeEach(() => {
  calls.length = 0;
  mockAuth.mockReset().mockResolvedValue({ user: { id: "cust-1", role: "customer" } });
  mockFindUnique.mockReset().mockResolvedValue(image());
  mockDelete.mockReset().mockImplementation(async () => {
    calls.push("record");
    return {};
  });
  mockDeleteStored.mockReset().mockImplementation(async () => {
    calls.push("file");
  });
  mockReportError.mockReset();
});

describe("DELETE /api/photos/[photoId] (BL-086 / SPEC-034 B2)", () => {
  it("answers 401 with no session and deletes nothing", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await remove()).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("answers 404 for an unknown photo", async () => {
    mockFindUnique.mockResolvedValue(null);
    expect((await remove("nope")).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("answers 403 to another customer", async () => {
    mockAuth.mockResolvedValue({ user: { id: "cust-2", role: "customer" } });
    expect((await remove()).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("answers 403 to a drone user, even the survey's operator", async () => {
    mockAuth.mockResolvedValue({ user: { id: "drone-1", role: "drone" } });
    expect((await remove()).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it.each(["pending", "analysing", "complete", "failed"])("answers 409 once the survey is %s, and deletes nothing", async (status) => {
    mockFindUnique.mockResolvedValue(image({ status }));
    expect((await remove()).status).toBe(409);
    expect(calls).toEqual([]);
  });

  it("lets the owner remove a photo: the stored file, then the record", async () => {
    const res = await remove();
    expect(res.status).toBe(200);
    expect(calls).toEqual(["file", "record"]);
    expect(mockDeleteStored).toHaveBeenCalledWith(KEY);
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "photo-1" } });
  });

  it("lets an admin remove a customer's photo", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    expect((await remove()).status).toBe(200);
    expect(calls).toEqual(["file", "record"]);
  });

  it("looks the photo up by the id in the address only", async () => {
    await remove("photo-1");
    expect(mockFindUnique.mock.calls[0][0].where).toEqual({ id: "photo-1" });
  });
});

describe("DELETE /api/photos/[photoId] — a failed removal (BL-086 / SPEC-034 B3)", () => {
  it("keeps the record and answers an error when the stored file cannot be deleted", async () => {
    mockDeleteStored.mockRejectedValue(new Error("storage down"));
    const res = await remove();
    expect(res.status).toBe(502);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockReportError).toHaveBeenCalledWith(expect.any(Error), {
      what: "photo-remove-failed",
      photoId: "photo-1",
      surveyId: "survey-1",
    });
    const body = await res.json();
    expect(body.error).toMatch(/try again/i);
  });
});

describe("DELETE /api/photos/[photoId] — drone surveys (BL-088 / SPEC-035 C5)", () => {
  it("refuses the customer removing a photo from their drone survey", async () => {
    mockFindUnique.mockResolvedValue(image({ type: "drone_capture" }));
    expect((await remove()).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("lets an admin remove a drone survey's photo", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mockFindUnique.mockResolvedValue(image({ type: "drone_capture" }));
    expect((await remove()).status).toBe(200);
  });
});
