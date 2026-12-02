import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoQuestionService, QUESTION_LIMIT, type PhotoForQuestion, type PhotoQuestionDeps } from "./photoQuestion";

// Asking about one photo of a test survey (BL-089 / SPEC-038 Part E).
const PHOTO: PhotoForQuestion = {
  id: "img-1", s3Key: "k1", originalFilename: "ridge.jpg", roofParts: ["ridge"],
  survey: { isTest: true, notes: "Ridge looked loose", roofContext: { material: "slate" } },
};

let pending: Promise<void>[];
let deps: PhotoQuestionDeps & { [K in keyof PhotoQuestionDeps]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  pending = [];
  deps = {
    findPhoto: vi.fn(async () => PHOTO),
    createQuestion: vi.fn(async () => ({ id: "q-1" })),
    answerQuestion: vi.fn(async () => undefined),
    failQuestion: vi.fn(async () => undefined),
    preparePhotos: vi.fn(async () => [{ base64: "PHOTO", mimeType: "image/jpeg" }]),
    ask: vi.fn(async () => "In the mortar."),
    model: vi.fn(() => "claude-opus-5-5"),
    background: vi.fn((work: Promise<void>) => {
      pending.push(work);
    }),
    reportFailure: vi.fn(),
  };
});

const admin = { id: "admin-1", role: "admin" };
const service = () => new PhotoQuestionService(deps);
const settle = () => Promise.all(pending);

describe("asking (SPEC-038 E1)", () => {
  it("keeps the question with its model, then sends this photo alone with the survey's background and keeps the answer", async () => {
    expect(await service().ask(admin, "img-1", { question: "  Crack in tile or mortar?  " })).toEqual({ kind: "asked", questionId: "q-1" });
    expect(deps.createQuestion).toHaveBeenCalledWith({ imageId: "img-1", question: "Crack in tile or mortar?", model: "claude-opus-5-5" });
    await settle();
    expect(deps.preparePhotos).toHaveBeenCalledWith([PHOTO]);
    expect(deps.ask).toHaveBeenCalledWith({
      image: { base64: "PHOTO", mimeType: "image/jpeg" },
      question: "Crack in tile or mortar?",
      notes: "Ridge looked loose",
      roofContext: { material: "slate" },
      photoLabels: ["ridge"],
    });
    expect(deps.answerQuestion).toHaveBeenCalledWith("q-1", "In the mortar.");
  });

  it("E3: a failed answer is kept as failed with a reason", async () => {
    deps.ask.mockRejectedValueOnce(new Error("Claude's answer was cut short (max_tokens)"));
    await service().ask(admin, "img-1", { question: "Why?" });
    await settle();
    expect(deps.failQuestion).toHaveBeenCalledWith("q-1", "Claude's answer was cut short (max_tokens)");
    expect(deps.answerQuestion).not.toHaveBeenCalled();
  });
});

describe("refusals (SPEC-038 E2)", () => {
  it("refuses a non-admin, a photo of a real survey, a missing photo, and an empty or over-long question", async () => {
    expect(await service().ask({ id: "c", role: "customer" }, "img-1", { question: "Why?" })).toEqual({ kind: "forbidden" });
    deps.findPhoto.mockResolvedValueOnce({ ...PHOTO, survey: { ...PHOTO.survey, isTest: false } });
    expect(await service().ask(admin, "img-1", { question: "Why?" })).toEqual({ kind: "not-found" });
    deps.findPhoto.mockResolvedValueOnce(null);
    expect(await service().ask(admin, "img-1", { question: "Why?" })).toEqual({ kind: "not-found" });
    expect(await service().ask(admin, "img-1", { question: "   " })).toMatchObject({ kind: "invalid" });
    expect(await service().ask(admin, "img-1", { question: "x".repeat(QUESTION_LIMIT + 1) })).toMatchObject({ kind: "invalid" });
    expect(await service().ask(admin, "img-1", null)).toMatchObject({ kind: "invalid" });
    expect(deps.createQuestion).not.toHaveBeenCalled();
  });

  it("has no way to change a run or a report", () => {
    // Its only writes are to the question itself (reportFailure sends an error to monitoring).
    const writes = Object.keys(deps).filter((n) => /^(create|update|answer|fail|complete|delete)/.test(n));
    expect(writes.sort()).toEqual(["answerQuestion", "createQuestion", "failQuestion"]);
  });
});
