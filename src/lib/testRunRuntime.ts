// Wires the test survey services (BL-089 / SPEC-038) to the database, storage,
// the photo preparation, the analysis, the PDF and Vercel's waitUntil.
import { waitUntil } from "@vercel/functions";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deleteStoredObject, uploadBuffer } from "@/lib/r2";
import { analyzeRoof } from "@/lib/claude";
import { standardInstructions } from "@/lib/analysisInstructions";
import { renderReportPDF } from "@/lib/pdf";
import { fetchSurveyPhotos } from "@/lib/surveyImages";
import { analysisModel } from "@/lib/analysisModel";
import { reportError } from "@/lib/monitoring";
import { TestRunService } from "@/lib/testRun";
import { TestSurveyDeletion } from "@/lib/testSurveyDeletion";

const currentModel = () => analysisModel({ SKYVAULT_ANALYSIS_MODEL: process.env.SKYVAULT_ANALYSIS_MODEL });

/** A stored JSON value: the analysis and the inputs are plain data. */
const asJson = (value: object): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export function buildTestRunService(): TestRunService {
  return new TestRunService({
    findSurvey: (id) =>
      prisma.survey.findUnique({
        where: { id },
        select: {
          id: true, isTest: true, type: true, notes: true, roofContext: true,
          property: { select: { address: true, postcode: true } },
          images: { orderBy: { sortOrder: "asc" }, select: { s3Key: true, originalFilename: true, roofParts: true } },
        },
      }),
    failStaleRuns: async (surveyId, startedBefore, error) => {
      await prisma.testRun.updateMany({
        where: { surveyId, status: "running", createdAt: { lt: startedBefore } },
        data: { status: "failed", error, completedAt: new Date() },
      });
    },
    hasRunningRun: async (surveyId) => (await prisma.testRun.count({ where: { surveyId, status: "running" } })) > 0,
    createRun: ({ inputs, ...data }) =>
      prisma.testRun.create({ data: { ...data, inputs: asJson(inputs) }, select: { id: true } }),
    completeRun: async (id, { result, pdfS3Key }) => {
      await prisma.testRun.update({
        where: { id },
        data: { status: "complete", result: asJson(result), pdfS3Key, completedAt: new Date() },
      });
    },
    failRun: async (id, error) => {
      await prisma.testRun.update({ where: { id }, data: { status: "failed", error, completedAt: new Date() } });
    },
    preparePhotos: fetchSurveyPhotos,
    analyse: analyzeRoof,
    renderPdf: renderReportPDF,
    upload: uploadBuffer,
    model: currentModel,
    standardInstructions,
    background: (work) => waitUntil(work),
    // Logged only: a test run alerts no one (SPEC-038 C3); the workbench shows the failure.
    logFailure: (err, surveyId) => console.error("[test-run-failed]", { surveyId }, err),
    now: () => new Date(),
  });
}

/** What deleting a test survey reads: its property, photos and run PDFs (SPEC-038 F2, SPEC-040 D1). */
export const TEST_SURVEY_DELETION_SELECT = {
  id: true, isTest: true,
  property: { select: { id: true, isTest: true } },
  images: { select: { s3Key: true } },
  testRuns: { select: { pdfS3Key: true } },
} as const;

/** Deleting the test property deletes its survey too; a real property is never deleted. */
export async function deleteTestSurveyRecords(surveyId: string, testPropertyId: string | null): Promise<void> {
  if (testPropertyId) await prisma.property.delete({ where: { id: testPropertyId } });
  else await prisma.survey.delete({ where: { id: surveyId } });
}

export function buildTestSurveyDeletion(): TestSurveyDeletion {
  return new TestSurveyDeletion({
    findSurvey: (id) => prisma.survey.findUnique({ where: { id }, select: TEST_SURVEY_DELETION_SELECT }),
    deleteStoredObject,
    deleteRecords: deleteTestSurveyRecords,
    reportFailure: (err, surveyId) => reportError(err, { what: "test-survey-delete-failed", surveyId }),
  });
}
