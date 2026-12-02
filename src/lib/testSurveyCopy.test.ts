import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { storedRoofContext } from "./roofContext";
import { TestSurveyCopy, copyName, type SurveyToCopy, type TestSurveyCopyDeps } from "./testSurveyCopy";

// Copying a customer's survey into a test survey (BL-089 / SPEC-040 A2–A5, B1).
const NOW = new Date("2026-12-02T15:00:00Z");

function original(over: Partial<SurveyToCopy> = {}): SurveyToCopy {
  return {
    id: "cust-survey-abc123",
    isTest: false,
    type: "drone_capture",
    notes: "Leak above the back bedroom",
    roofContext: { material: "slate", problemAreas: "Back valley" },
    images: [
      { s3Key: "surveys/cust-survey-abc123/images/one.jpg", mimeType: "image/jpeg", sizeBytes: 100, validationStatus: "valid", sortOrder: 0, roofParts: ["front"], aspect: "south", captureMethod: "upload", taggedAt: NOW },
      { s3Key: "surveys/cust-survey-abc123/images/two.png", mimeType: "image/png", sizeBytes: 200, validationStatus: "valid", sortOrder: 1, roofParts: ["chimney", "flashing"], aspect: null, captureMethod: null, taggedAt: null },
    ],
    ...over,
  };
}

let deps: TestSurveyCopyDeps & { [K in keyof TestSurveyCopyDeps]: Mock };
let keys: number;

beforeEach(() => {
  keys = 0;
  deps = {
    findSurvey: vi.fn(async () => original()),
    createCopy: vi.fn(async () => ({ surveyId: "copy-1", propertyId: "prop-1" })),
    addPhotos: vi.fn(async () => undefined),
    copyStoredObject: vi.fn(async () => undefined),
    deleteStoredObject: vi.fn(async () => undefined),
    deleteCopy: vi.fn(async () => undefined),
    newPhotoKey: vi.fn((surveyId: string) => `surveys/${surveyId}/images/new-${++keys}.jpg`),
    reportFailure: vi.fn(),
    now: vi.fn(() => NOW),
  };
});

const admin = { id: "admin-1", role: "admin" };
const service = () => new TestSurveyCopy(deps);

describe("copying (SPEC-040 A2, A3)", () => {
  it("A2: makes a test survey of the same style with the notes and roof answers, and a stored copy of every photo in order with its labels", async () => {
    expect(await service().copy(admin, "cust-survey-abc123")).toEqual({ kind: "copied", surveyId: "copy-1" });
    expect(deps.createCopy).toHaveBeenCalledWith({
      adminId: "admin-1",
      name: "Copy of customer survey abc123 · 2 Dec 2026",
      address: "Copy of customer survey abc123 · 2 Dec 2026",
      postcode: "",
      type: "drone_capture",
      notes: "Leak above the back bedroom",
      roofContext: { material: "slate", problemAreas: "Back valley" },
      copiedFromId: "cust-survey-abc123",
    });
    expect(deps.copyStoredObject.mock.calls).toEqual([
      ["surveys/cust-survey-abc123/images/one.jpg", "surveys/copy-1/images/new-1.jpg"],
      ["surveys/cust-survey-abc123/images/two.png", "surveys/copy-1/images/new-2.jpg"],
    ]);
    const [surveyId, photos] = deps.addPhotos.mock.calls[0];
    expect(surveyId).toBe("copy-1");
    expect(photos.map((p: { s3Key: string }) => p.s3Key)).toEqual(["surveys/copy-1/images/new-1.jpg", "surveys/copy-1/images/new-2.jpg"]);
    expect(photos.map((p: { roofParts: string[] }) => p.roofParts)).toEqual([["front"], ["chimney", "flashing"]]);
    expect(photos.map((p: { aspect: string | null }) => p.aspect)).toEqual(["south", null]);
    expect(photos.map((p: { sortOrder: number }) => p.sortOrder)).toEqual([0, 1]);
    expect(photos.every((p: { uploadedById: string }) => p.uploadedById === "admin-1")).toBe(true);
  });

  it("A2, A3: the name says it is a copy, with a reference and the date, and nothing about the customer; no file name or report is copied", async () => {
    await service().copy(admin, "cust-survey-abc123");
    const created = deps.createCopy.mock.calls[0][0];
    expect(Object.keys(created).sort()).toEqual(["address", "adminId", "copiedFromId", "name", "notes", "postcode", "roofContext", "type"]);
    // The test property holds the copy's name and no postcode: never the customer's name, address or postcode.
    expect(created.address).toBe(created.name);
    expect(created.postcode).toBe("");
    for (const value of [created.name, created.address, created.postcode]) {
      expect(value).not.toMatch(/Fore Street|TQ9|Pat|pat@example\.com/);
    }
    const [, photos] = deps.addPhotos.mock.calls[0];
    for (const p of photos) expect(p).not.toHaveProperty("originalFilename");
    expect(copyName("xyz-987654", NOW)).toBe("Copy of customer survey 987654 · 2 Dec 2026");
  });
});

describe("refusals (SPEC-040 A4)", () => {
  it.each([
    ["a non-admin", { id: "c", role: "customer" }, null, "forbidden"],
    ["a missing survey", admin, null, "not-found"],
    ["a test survey", admin, original({ isTest: true }), "not-found"],
    ["a survey with no photos", admin, original({ images: [] }), "no-photos"],
  ] as const)("refuses %s, creating and storing nothing", async (_label, user, found, kind) => {
    deps.findSurvey.mockResolvedValue(found);
    expect(await service().copy(user, "cust-survey-abc123")).toEqual({ kind });
    expect(deps.createCopy).not.toHaveBeenCalled();
    expect(deps.copyStoredObject).not.toHaveBeenCalled();
    expect(deps.addPhotos).not.toHaveBeenCalled();
  });
});

describe("a storage failure (SPEC-040 A5)", () => {
  it("deletes the photo copies already stored and the new test survey, and answers storage-failed", async () => {
    deps.copyStoredObject.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("storage down"));
    expect(await service().copy(admin, "cust-survey-abc123")).toEqual({ kind: "storage-failed" });
    expect(deps.deleteStoredObject.mock.calls).toEqual([["surveys/copy-1/images/new-1.jpg"]]);
    expect(deps.deleteCopy).toHaveBeenCalledWith("prop-1");
    expect(deps.addPhotos).not.toHaveBeenCalled();
    expect(deps.reportFailure).toHaveBeenCalledWith(expect.any(Error), "cust-survey-abc123");
  });
});

describe("the original untouched (SPEC-040 B1)", () => {
  it("only ever copies from an original key: never deletes or writes one, and no write names the original's photos", async () => {
    deps.copyStoredObject.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("storage down"));
    await service().copy(admin, "cust-survey-abc123");
    const originalKeys = original().images.map((i) => i.s3Key);
    for (const [key] of deps.deleteStoredObject.mock.calls) expect(originalKeys).not.toContain(key);
    for (const [, to] of deps.copyStoredObject.mock.calls) expect(originalKeys).not.toContain(to);
    expect(deps.deleteCopy).not.toHaveBeenCalledWith("cust-survey-abc123");
  });
});

describe("the roof answers read back (SPEC-040 invariant)", () => {
  it("copies roof answers that match their schema, and none when they do not", () => {
    expect(storedRoofContext({ material: "tile", slopeCount: 2 })).toEqual({ material: "tile", slopeCount: 2 });
    expect(storedRoofContext({ material: "thatch" })).toBeNull();
    expect(storedRoofContext(null)).toBeNull();
  });
});

describe("no write to the original (SPEC-040 B1)", () => {
  it("writes only the new copy: its own records, its own photos and, on failure, its own test property", async () => {
    deps.copyStoredObject.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("storage down"));
    await service().copy(admin, "cust-survey-abc123");
    deps.copyStoredObject.mockReset().mockResolvedValue(undefined);
    await service().copy(admin, "cust-survey-abc123");
    for (const [surveyId] of deps.addPhotos.mock.calls) expect(surveyId).toBe("copy-1");
    for (const [propertyId] of deps.deleteCopy.mock.calls) expect(propertyId).toBe("prop-1");
    // The one place the original is named is the copy's own link to it.
    for (const [created] of deps.createCopy.mock.calls) {
      const { copiedFromId, ...rest } = created;
      expect(copiedFromId).toBe("cust-survey-abc123");
      expect(JSON.stringify(rest)).not.toContain("cust-survey-abc123");
    }
  });
});
