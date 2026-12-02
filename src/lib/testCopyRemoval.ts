// Removing test copies with the customer's data (BL-089 / SPEC-040 D1, D2).
// Before a customer's account or property is deleted, every test copy of their
// surveys goes: storage first for every copy, then the records. If any stored
// file cannot be deleted, no record is deleted and the caller refuses its own
// deletion, so nothing is left behind and it can be tried again.
import { storedKeys, type TestSurveyForDeletion } from "@/lib/testSurveyDeletion";

export type CopyScope = { customerId: string } | { propertyId: string };

export type TestCopyRemovalDeps = {
  /** The test copies of the customer's, or the property's, surveys. */
  findCopies(scope: CopyScope): Promise<TestSurveyForDeletion[]>;
  deleteStoredObject(key: string): Promise<void>;
  deleteRecords(surveyId: string, testPropertyId: string | null): Promise<void>;
  reportFailure(err: unknown, copyId: string): void;
};

export type RemovalResult = { ok: true; removed: number } | { ok: false };

export class TestCopyRemoval {
  constructor(private readonly deps: TestCopyRemovalDeps) {}

  async removeCopiesOf(scope: CopyScope): Promise<RemovalResult> {
    const copies = await this.deps.findCopies(scope);
    for (const copy of copies) {
      try {
        for (const key of storedKeys(copy)) await this.deps.deleteStoredObject(key);
      } catch (err) {
        this.deps.reportFailure(err, copy.id);
        return { ok: false };
      }
    }
    for (const copy of copies) await this.deps.deleteRecords(copy.id, copy.property.isTest ? copy.property.id : null);
    return { ok: true, removed: copies.length };
  }
}
