import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { TestCopyRemoval, type TestCopyRemovalDeps } from "./testCopyRemoval";
import type { TestSurveyForDeletion } from "./testSurveyDeletion";

// Removing test copies with the customer's data (BL-089 / SPEC-040 D1, D2).
const copy = (id: string): TestSurveyForDeletion => ({
  id,
  isTest: true,
  property: { id: `prop-${id}`, isTest: true },
  images: [{ s3Key: `surveys/${id}/images/a.jpg` }],
  testRuns: [{ pdfS3Key: `surveys/${id}/test-runs/r.pdf` }, { pdfS3Key: null }],
});

let deps: TestCopyRemovalDeps & { [K in keyof TestCopyRemovalDeps]: Mock };

beforeEach(() => {
  deps = {
    findCopies: vi.fn(async () => [copy("c1"), copy("c2")]),
    deleteStoredObject: vi.fn(async () => undefined),
    deleteRecords: vi.fn(async () => undefined),
    reportFailure: vi.fn(),
  };
});

const removal = () => new TestCopyRemoval(deps);

describe("removing copies (SPEC-040 D1)", () => {
  it.each([[{ customerId: "cust-1" }], [{ propertyId: "prop-9" }]])("finds the copies for %j and deletes their stored files, then their records", async (scope) => {
    expect(await removal().removeCopiesOf(scope)).toEqual({ ok: true, removed: 2 });
    expect(deps.findCopies).toHaveBeenCalledWith(scope);
    expect(deps.deleteStoredObject.mock.calls.map((c) => c[0])).toEqual([
      "surveys/c1/images/a.jpg", "surveys/c1/test-runs/r.pdf", "surveys/c2/images/a.jpg", "surveys/c2/test-runs/r.pdf",
    ]);
    expect(deps.deleteRecords.mock.calls).toEqual([["c1", "prop-c1"], ["c2", "prop-c2"]]);
    const lastStorage = Math.max(...deps.deleteStoredObject.mock.invocationCallOrder);
    expect(Math.min(...deps.deleteRecords.mock.invocationCallOrder)).toBeGreaterThan(lastStorage);
  });

  it("does nothing when there are no copies", async () => {
    deps.findCopies.mockResolvedValue([]);
    expect(await removal().removeCopiesOf({ customerId: "cust-1" })).toEqual({ ok: true, removed: 0 });
    expect(deps.deleteRecords).not.toHaveBeenCalled();
  });
});

describe("a storage failure (SPEC-040 D2)", () => {
  it("deletes no record and answers not ok, reporting only the copy's id", async () => {
    deps.deleteStoredObject.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("storage down"));
    expect(await removal().removeCopiesOf({ customerId: "cust-1" })).toEqual({ ok: false });
    expect(deps.deleteRecords).not.toHaveBeenCalled();
    expect(deps.reportFailure).toHaveBeenCalledWith(expect.any(Error), "c2");
  });
});
