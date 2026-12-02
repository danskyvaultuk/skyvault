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
  it.each([[{ customerId: "cust-1" }], [{ propertyId: "prop-9" }]])("finds the copies for %j and deletes each copy's stored files, then its records", async (scope) => {
    expect(await removal().removeCopiesOf(scope)).toEqual({ ok: true, removed: 2 });
    expect(deps.findCopies).toHaveBeenCalledWith(scope);
    expect(deps.deleteStoredObject.mock.calls.map((c) => c[0])).toEqual([
      "surveys/c1/images/a.jpg", "surveys/c1/test-runs/r.pdf", "surveys/c2/images/a.jpg", "surveys/c2/test-runs/r.pdf",
    ]);
    expect(deps.deleteRecords.mock.calls).toEqual([["c1", "prop-c1"], ["c2", "prop-c2"]]);
    // Each copy's records go only after all of that copy's stored files.
    const order = deps.deleteStoredObject.mock.invocationCallOrder;
    const records = deps.deleteRecords.mock.invocationCallOrder;
    expect(records[0]).toBeGreaterThan(order[1]);
    expect(records[0]).toBeLessThan(order[2]);
    expect(records[1]).toBeGreaterThan(order[3]);
  });

  it("does nothing when there are no copies", async () => {
    deps.findCopies.mockResolvedValue([]);
    expect(await removal().removeCopiesOf({ customerId: "cust-1" })).toEqual({ ok: true, removed: 0 });
    expect(deps.deleteRecords).not.toHaveBeenCalled();
  });
});

describe("a storage failure (SPEC-040 D2)", () => {
  it("keeps the failing copy's records, so no file is left without one, and answers not ok, reporting only the copy's id", async () => {
    deps.deleteStoredObject.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("storage down"));
    expect(await removal().removeCopiesOf({ customerId: "cust-1" })).toEqual({ ok: false });
    // The copy before it was fully removed; the failing copy keeps its records to be tried again.
    expect(deps.deleteRecords.mock.calls).toEqual([["c1", "prop-c1"]]);
    expect(deps.reportFailure).toHaveBeenCalledWith(expect.any(Error), "c2");
  });

  it("a failure on the first copy deletes no record at all", async () => {
    deps.deleteStoredObject.mockRejectedValueOnce(new Error("storage down"));
    expect(await removal().removeCopiesOf({ customerId: "cust-1" })).toEqual({ ok: false });
    expect(deps.deleteRecords).not.toHaveBeenCalled();
  });
});
