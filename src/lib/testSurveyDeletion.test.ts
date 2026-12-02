import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestSurveyDeletion, storedKeys, type TestSurveyDeletionDeps, type TestSurveyForDeletion } from "./testSurveyDeletion";

// Deleting a test survey (BL-089 / SPEC-038 F2).
const SURVEY: TestSurveyForDeletion = {
  id: "survey-1", isTest: true, property: { id: "prop-1", isTest: true },
  images: [{ s3Key: "photos/a.jpg" }, { s3Key: "photos/b.jpg" }],
  testRuns: [{ pdfS3Key: "surveys/survey-1/test-runs/r1.pdf" }, { pdfS3Key: null }],
};

let deps: TestSurveyDeletionDeps & { [K in keyof TestSurveyDeletionDeps]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  deps = {
    findSurvey: vi.fn(async () => SURVEY),
    deleteStoredObject: vi.fn(async () => undefined),
    deleteRecords: vi.fn(async () => undefined),
    reportFailure: vi.fn(),
  };
});

const admin = { id: "admin-1", role: "admin" };
const deletion = () => new TestSurveyDeletion(deps);

describe("deleting a test survey (SPEC-038 F2)", () => {
  it("removes every photo and run PDF from storage, then the survey and its test property", async () => {
    expect(await deletion().delete(admin, "survey-1")).toEqual({ kind: "deleted" });
    expect(deps.deleteStoredObject.mock.calls.map((c) => c[0])).toEqual(["photos/a.jpg", "photos/b.jpg", "surveys/survey-1/test-runs/r1.pdf"]);
    expect(deps.deleteRecords).toHaveBeenCalledWith("survey-1", "prop-1");
    const lastStorage = Math.max(...deps.deleteStoredObject.mock.invocationCallOrder);
    expect(deps.deleteRecords.mock.invocationCallOrder[0]).toBeGreaterThan(lastStorage);
  });

  it("a storage failure stops the deletion and leaves the survey", async () => {
    deps.deleteStoredObject.mockRejectedValueOnce(new Error("storage down"));
    expect(await deletion().delete(admin, "survey-1")).toEqual({ kind: "storage-failed" });
    expect(deps.deleteRecords).not.toHaveBeenCalled();
    expect(deps.reportFailure).toHaveBeenCalled();
  });

  it("refuses a non-admin, and a survey that is not a test survey", async () => {
    expect(await deletion().delete({ id: "c", role: "customer" }, "survey-1")).toEqual({ kind: "forbidden" });
    deps.findSurvey.mockResolvedValueOnce({ ...SURVEY, isTest: false });
    expect(await deletion().delete(admin, "survey-1")).toEqual({ kind: "not-found" });
    deps.findSurvey.mockResolvedValueOnce(null);
    expect(await deletion().delete(admin, "survey-1")).toEqual({ kind: "not-found" });
    expect(deps.deleteStoredObject).not.toHaveBeenCalled();
    expect(deps.deleteRecords).not.toHaveBeenCalled();
  });

  it("never deletes a property that is not a test one", async () => {
    deps.findSurvey.mockResolvedValueOnce({ ...SURVEY, property: { id: "prop-real", isTest: false } });
    await deletion().delete(admin, "survey-1");
    expect(deps.deleteRecords).toHaveBeenCalledWith("survey-1", null);
  });

  it("lists the stored files a test survey owns", () => {
    expect(storedKeys(SURVEY)).toEqual(["photos/a.jpg", "photos/b.jpg", "surveys/survey-1/test-runs/r1.pdf"]);
  });
});

describe("deleting a copy of a customer's survey (SPEC-040 B2)", () => {
  it("removes only the copy's own stored files, never the original's, and only the copy's records", async () => {
    const copy: TestSurveyForDeletion = {
      id: "copy-1", isTest: true, property: { id: "copy-prop", isTest: true },
      images: [{ s3Key: "surveys/copy-1/images/new-1.jpg" }],
      testRuns: [{ pdfS3Key: "surveys/copy-1/test-runs/r1.pdf" }],
    };
    deps.findSurvey.mockResolvedValue(copy);
    await deletion().delete(admin, "copy-1");
    const deleted = deps.deleteStoredObject.mock.calls.map((c) => c[0] as string);
    expect(deleted).toEqual(["surveys/copy-1/images/new-1.jpg", "surveys/copy-1/test-runs/r1.pdf"]);
    expect(deleted.every((key) => key.startsWith("surveys/copy-1/"))).toBe(true);
    expect(deps.deleteRecords).toHaveBeenCalledWith("copy-1", "copy-prop");
  });
});
