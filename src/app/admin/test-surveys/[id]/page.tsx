import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPresignedReadUrl } from "@/lib/r2";
import type { RoofContext } from "@/lib/roofContext";
import { TEST_STYLES, comparisonRows, copyNote, styleOf } from "@/lib/testSurvey";
import { analysisModel } from "@/lib/analysisModel";
import { standardInstructions } from "@/lib/analysisInstructions";
import { modelChoices } from "@/lib/testRunOptions";
import { Workbench } from "./workbench";
import { RunComparison } from "./run-comparison";
import { PhotoQuestions } from "./photo-questions";

// One test survey's workbench (BL-089 / SPEC-038 B, C, D1, E, F2). Admin only,
// and only a test survey.
export default async function TestSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session || session.user.role !== "admin") redirect("/login");

  const { id } = await params;
  const survey = await prisma.survey.findUnique({
    where: { id },
    include: {
      property: { select: { address: true, postcode: true } },
      images: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true, s3Key: true, roofParts: true, aspect: true,
          questions: { orderBy: { createdAt: "desc" }, select: { id: true, question: true, answer: true, status: true, error: true, model: true, createdAt: true } },
        },
      },
      testRuns: { orderBy: { createdAt: "desc" } },
      copiedFrom: { select: { report: { select: { id: true } } } },
    },
  });
  if (!survey || !survey.isTest) notFound();

  const style = TEST_STYLES[styleOf(survey.type)];
  const name = survey.testName ?? "Test survey";
  const thumbs = await Promise.all(survey.images.map((img) => getPresignedReadUrl(img.s3Key, 3600)));
  const pdfUrls = Object.fromEntries(
    await Promise.all(
      survey.testRuns.flatMap((run) => (run.pdfS3Key ? [getPresignedReadUrl(run.pdfS3Key, 3600).then((url) => [run.id, url] as const)] : []))
    )
  );
  const running = survey.testRuns.some((run) => run.status === "running");
  const asking = survey.images.some((img) => img.questions.some((q) => q.status === "running"));
  const address = survey.property.address === name ? "" : [survey.property.address, survey.property.postcode].filter(Boolean).join(", ");

  return (
    <div className="p-4 md:p-8 max-w-4xl space-y-6">
      <div>
        <Link href="/admin/test-surveys" className="text-sm text-blue-600 hover:underline mb-4 inline-block">← Test surveys</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{name}</h1>
          <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-purple-100 text-purple-800">TEST · {style.label}</span>
        </div>
        {address && <p className="text-gray-500">{address}</p>}
        {survey.copiedFrom && (
          <p className="text-sm text-gray-600 mt-1">
            {copyNote(survey.createdAt)}
            {survey.copiedFrom.report && (
              <>
                {" "}
                <Link href={`/admin/reports/${survey.copiedFrom.report.id}`} className="text-blue-600 hover:underline">
                  See the customer&apos;s report
                </Link>
              </>
            )}
          </p>
        )}
      </div>

      <Workbench
        surveyId={survey.id}
        surveyType={survey.type}
        postcode={survey.property.postcode}
        photos={survey.images.map((img, i) => ({ id: img.id, url: thumbs[i], roofParts: img.roofParts, aspect: img.aspect }))}
        roofContext={survey.roofContext as RoofContext | null}
        notes={survey.notes}
        running={running}
        waiting={running || asking}
        modelChoices={modelChoices(analysisModel({ SKYVAULT_ANALYSIS_MODEL: process.env.SKYVAULT_ANALYSIS_MODEL }))}
        standardInstructions={standardInstructions(style.instructions)}
      />

      <RunComparison rows={comparisonRows(survey.testRuns)} surveyId={survey.id} pdfUrls={pdfUrls} />

      <PhotoQuestions
        photos={survey.images.map((img, i) => ({
          id: img.id,
          url: thumbs[i],
          number: i + 1,
          questions: img.questions.map((q) => ({ ...q, createdAt: q.createdAt.toISOString() })),
        }))}
      />
    </div>
  );
}
