// Wires PhotoQuestionService (BL-089 / SPEC-038 Part E) to the database, the
// photo preparation, the AI and Vercel's waitUntil.
import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/prisma";
import { askAboutPhoto } from "@/lib/claude";
import { fetchSurveyPhotos } from "@/lib/surveyImages";
import { analysisModel } from "@/lib/analysisModel";
import { PhotoQuestionService } from "@/lib/photoQuestion";

export function buildPhotoQuestionService(): PhotoQuestionService {
  return new PhotoQuestionService({
    findPhoto: (id) =>
      prisma.image.findUnique({
        where: { id },
        select: {
          id: true, s3Key: true, originalFilename: true, roofParts: true,
          survey: { select: { isTest: true, notes: true, roofContext: true } },
        },
      }),
    createQuestion: (data) => prisma.photoQuestion.create({ data, select: { id: true } }),
    answerQuestion: async (id, answer) => {
      await prisma.photoQuestion.update({ where: { id }, data: { status: "complete", answer } });
    },
    failQuestion: async (id, error) => {
      await prisma.photoQuestion.update({ where: { id }, data: { status: "failed", error } });
    },
    preparePhotos: fetchSurveyPhotos,
    ask: askAboutPhoto,
    model: () => analysisModel({ SKYVAULT_ANALYSIS_MODEL: process.env.SKYVAULT_ANALYSIS_MODEL }),
    background: (work) => waitUntil(work),
    // Logged only: a test survey alerts no one; the workbench shows the failure.
    logFailure: (err, photoId) => console.error("[photo-question-failed]", { photoId }, err),
  });
}
