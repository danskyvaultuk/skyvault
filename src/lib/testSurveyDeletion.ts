// Deleting a test survey (BL-089 / SPEC-038 F2). Storage first: every photo and
// every run's PDF is removed before any record goes, so a storage failure
// leaves the survey in place to try again, never records pointing at nothing
// or files nobody can find. Then the survey (with its runs and questions) and
// its test property are deleted.
type Admin = { id: string; role: string };

export type TestSurveyForDeletion = {
  id: string;
  isTest: boolean;
  property: { id: string; isTest: boolean };
  images: { s3Key: string }[];
  testRuns: { pdfS3Key: string | null }[];
};

export type TestSurveyDeletionDeps = {
  findSurvey(id: string): Promise<TestSurveyForDeletion | null>;
  deleteStoredObject(key: string): Promise<void>;
  /** Deletes the survey and, when it is a test property, its property, in one write. */
  deleteRecords(surveyId: string, testPropertyId: string | null): Promise<void>;
  reportFailure(err: unknown, surveyId: string): void;
};

export type DeletionResult = { kind: "forbidden" } | { kind: "not-found" } | { kind: "storage-failed" } | { kind: "deleted" };

/** Every stored file a test survey owns: its photos and its runs' PDFs. */
export function storedKeys(survey: Pick<TestSurveyForDeletion, "images" | "testRuns">): string[] {
  return [
    ...survey.images.map((img) => img.s3Key),
    ...survey.testRuns.flatMap((run) => (run.pdfS3Key ? [run.pdfS3Key] : [])),
  ];
}

export class TestSurveyDeletion {
  constructor(private readonly deps: TestSurveyDeletionDeps) {}

  async delete(user: Admin, surveyId: string): Promise<DeletionResult> {
    if (user.role !== "admin") return { kind: "forbidden" };
    const survey = await this.deps.findSurvey(surveyId);
    if (!survey || !survey.isTest) return { kind: "not-found" };

    try {
      for (const key of storedKeys(survey)) await this.deps.deleteStoredObject(key);
    } catch (err) {
      this.deps.reportFailure(err, survey.id);
      return { kind: "storage-failed" };
    }
    await this.deps.deleteRecords(survey.id, survey.property.isTest ? survey.property.id : null);
    return { kind: "deleted" };
  }
}
