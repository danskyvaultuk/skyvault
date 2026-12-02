// A test survey's analysis runs (BL-089 / SPEC-038 Part C). A run analyses
// every photo exactly as a real survey of the same type is analysed, then keeps
// the result and a PDF on the run itself. It never goes through the customer
// pipeline, so it makes no report, changes no survey status, and sends no email
// or alert (C3). The survey stays a draft and can be run again.
import type { AnalysisOverrides, CappedRoofAnalysis } from "@/lib/claude";
import type { RoofContext } from "@/lib/roofContext";
import type { RoofPart } from "@/lib/photoTag";
import type { PreparedPhoto, SurveyPhoto } from "@/lib/surveyImages";
import { TEST_STYLES, runInputs, styleOf, type RunInputs } from "@/lib/testSurvey";
import { checkRunOptions, type RunOptionsInput } from "@/lib/testRunOptions";

/** A run still marked running after this long stopped without finishing (its function ended). */
export const STALE_RUN_MS = 15 * 60 * 1000;
export const STALE_RUN_ERROR = "Stopped without finishing";

type Admin = { id: string; role: string };

export type SurveyForTestRun = {
  id: string;
  isTest: boolean;
  type: string;
  notes: string | null;
  roofContext: unknown;
  property: { address: string; postcode: string };
  images: (SurveyPhoto & { roofParts: RoofPart[] })[];
};

export type AnalyseFn = (
  base64Images: string[],
  mimeTypes: string[],
  notes: string | undefined,
  roofContext: RoofContext | null,
  photoLabels: readonly (readonly RoofPart[])[],
  notesFrom: "customer" | "surveyor",
  overrides: AnalysisOverrides
) => Promise<CappedRoofAnalysis>;

export type RenderPdfFn = (
  analysis: CappedRoofAnalysis,
  address: string,
  postcode: string,
  base64Images: string[],
  notes: string | null,
  roofContext: RoofContext | null,
  photoLabels: RoofPart[][],
  isDrone: boolean,
  isTest: boolean
) => Promise<Buffer>;

export type TestRunDeps = {
  findSurvey(id: string): Promise<SurveyForTestRun | null>;
  failStaleRuns(surveyId: string, startedBefore: Date, error: string): Promise<void>;
  hasRunningRun(surveyId: string): Promise<boolean>;
  createRun(data: {
    surveyId: string;
    model: string;
    instructions: "customer" | "surveyor";
    /** The run's edited instructions, or null for the standard ones (SPEC-039 B2). */
    customInstructions: string | null;
    inputs: RunInputs;
  }): Promise<{ id: string }>;
  completeRun(id: string, data: { result: CappedRoofAnalysis; pdfS3Key: string }): Promise<void>;
  failRun(id: string, error: string): Promise<void>;
  preparePhotos(photos: SurveyPhoto[]): Promise<PreparedPhoto[]>;
  analyse: AnalyseFn;
  renderPdf: RenderPdfFn;
  upload(key: string, body: Buffer, contentType: string): Promise<void>;
  /** The model customers get (the analysis model setting). */
  model(): string;
  /** The standard instructions for the survey's notes (SPEC-039 B1). */
  standardInstructions(notesFrom: "customer" | "surveyor"): string;
  /** Keeps the work going after the request is answered (waitUntil on Vercel). */
  background(work: Promise<void>): void;
  /** Logs a failed run for the admin; never an alert or error report (SPEC-038 C3): the workbench shows it. */
  logFailure(err: unknown, surveyId: string): void;
  now(): Date;
};

export type StartRunResult =
  | { kind: "forbidden" }
  | { kind: "not-found" }
  | { kind: "no-photos" }
  | { kind: "invalid"; error: string }
  | { kind: "running" }
  | { kind: "started"; runId: string };

/** Where a run's PDF is stored, apart from any real report's. */
export function testRunPdfKey(surveyId: string, runId: string): string {
  return `surveys/${surveyId}/test-runs/${runId}.pdf`;
}

/** A short reason for a failed run, kept on the run. */
export function failureReason(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.slice(0, 300) || "The analysis failed";
}

export class TestRunService {
  constructor(private readonly deps: TestRunDeps) {}

  async start(user: Admin, surveyId: string, options: RunOptionsInput = {}): Promise<StartRunResult> {
    if (user.role !== "admin") return { kind: "forbidden" };
    const survey = await this.deps.findSurvey(surveyId);
    if (!survey || !survey.isTest) return { kind: "not-found" };
    if (survey.images.length < 1) return { kind: "no-photos" };
    const { instructions } = TEST_STYLES[styleOf(survey.type)];
    const checked = checkRunOptions(options, this.deps.model(), this.deps.standardInstructions(instructions));
    if (!checked.ok) return { kind: "invalid", error: checked.error };

    const staleBefore = new Date(this.deps.now().getTime() - STALE_RUN_MS);
    await this.deps.failStaleRuns(survey.id, staleBefore, STALE_RUN_ERROR);
    if (await this.deps.hasRunningRun(survey.id)) return { kind: "running" };

    const inputs = runInputs(survey);
    const { model, customInstructions } = checked;
    const run = await this.deps.createRun({ surveyId: survey.id, model, instructions, customInstructions, inputs });
    const overrides: AnalysisOverrides = customInstructions === null ? { model } : { model, instructions: customInstructions };
    this.deps.background(this.process(run.id, survey, inputs, instructions, overrides));
    return { kind: "started", runId: run.id };
  }

  /** Analyses, makes the PDF and keeps both on the run; never throws. */
  private async process(
    runId: string,
    survey: SurveyForTestRun,
    inputs: RunInputs,
    notesFrom: "customer" | "surveyor",
    overrides: AnalysisOverrides
  ): Promise<void> {
    try {
      const photos = await this.deps.preparePhotos(survey.images);
      const base64 = photos.map((p) => p.base64);
      const labels = survey.images.map((img) => img.roofParts);
      const analysis = await this.deps.analyse(
        base64,
        photos.map((p) => p.mimeType),
        inputs.notes ?? undefined,
        inputs.roofContext,
        labels,
        notesFrom,
        overrides
      );
      const pdf = await this.deps.renderPdf(
        analysis, survey.property.address, survey.property.postcode, base64, inputs.notes, inputs.roofContext, labels,
        notesFrom === "surveyor", true
      );
      const pdfS3Key = testRunPdfKey(survey.id, runId);
      await this.deps.upload(pdfS3Key, pdf, "application/pdf");
      await this.deps.completeRun(runId, { result: analysis, pdfS3Key });
    } catch (err) {
      this.deps.logFailure(err, survey.id);
      await this.deps.failRun(runId, failureReason(err)).catch(() => undefined);
    }
  }
}
