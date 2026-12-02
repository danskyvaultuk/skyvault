import { beforeEach, describe, expect, it, vi } from "vitest";

// Asking about one photo (BL-089 / SPEC-038 E2): the route answers what the question service decided.
const mockAuth = vi.fn();
const mockAsk = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/photoQuestionRuntime", () => ({ buildPhotoQuestionService: () => ({ ask: (...a: unknown[]) => mockAsk(...a) }) }));

const { POST } = await import("./route");
const ask = (body: unknown = { question: "Why?" }) =>
  POST(new Request("http://localhost/api/admin/photos/img-1/questions", { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ photoId: "img-1" }),
  });

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockAsk.mockReset().mockResolvedValue({ kind: "asked", questionId: "q-1" });
});

describe("POST /api/admin/photos/[photoId]/questions (SPEC-038 E1, E2)", () => {
  it("asks as the signed-in user and answers at once", async () => {
    const res = await ask();
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ questionId: "q-1", status: "running" });
    expect(mockAsk).toHaveBeenCalledWith({ id: "admin-1", role: "admin" }, "img-1", { question: "Why?" });
  });

  it("answers an invalid question with 400 and its message, a non-admin with 403 and another photo with 404", async () => {
    mockAsk.mockResolvedValueOnce({ kind: "invalid", message: "Please type a question." });
    const invalid = await ask({ question: "" });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toBe("Please type a question.");
    mockAsk.mockResolvedValueOnce({ kind: "forbidden" });
    expect((await ask()).status).toBe(403);
    mockAsk.mockResolvedValueOnce({ kind: "not-found" });
    expect((await ask()).status).toBe(404);
  });

  it("refuses no session with 401", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await ask()).status).toBe(401);
    expect(mockAsk).not.toHaveBeenCalled();
  });
});
