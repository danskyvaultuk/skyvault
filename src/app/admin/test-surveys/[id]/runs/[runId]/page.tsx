import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPresignedReadUrl } from "@/lib/r2";
import { roofContextSummaryLines } from "@/lib/roofContext";
import { customerDefectSections } from "@/lib/defectDisplay";
import { customerAssessmentGaps, storedReviewFlags } from "@/lib/reviewFlags";
import { contextHeadings, DRONE_REPORT_LABEL } from "@/lib/droneSurveyView";
import { TEST_REPORT_BANNER, storedRunInputs, storedRunResult } from "@/lib/testSurvey";
import { modelName } from "@/lib/testRunOptions";
import { AssessmentGapsCard, DefectCard, RecommendationsCard } from "@/components/reports/report-sections";
import { ScoreGauge } from "@/components/reports/score-gauge";
import { ReportDisclaimer } from "@/components/legal/report-disclaimer";

// One test run's report (BL-089 / SPEC-038 D2): the run's result shown as the
// customer report shows a report, under a TEST banner, with its PDF. Admin only.
export default async function TestRunReportPage({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const session = await auth();
  if (!session || session.user.role !== "admin") redirect("/login");

  const { id, runId } = await params;
  const run = await prisma.testRun.findUnique({
    where: { id: runId },
    include: {
      survey: {
        select: {
          id: true, isTest: true, type: true, testName: true,
          property: { select: { address: true, postcode: true } },
          images: { orderBy: { sortOrder: "asc" }, select: { s3Key: true } },
        },
      },
    },
  });
  if (!run || run.surveyId !== id || !run.survey.isTest) notFound();
  const result = storedRunResult(run.result);
  const inputs = storedRunInputs(run.inputs);
  if (!result || !inputs) notFound();

  const isDrone = run.survey.type === "drone_capture";
  const headings = contextHeadings(isDrone);
  const defects = customerDefectSections(result.defects, inputs.photoLabels);
  const gaps = customerAssessmentGaps(storedReviewFlags(run.result));
  const roofLines = roofContextSummaryLines(inputs.roofContext);
  const imageUrls = await Promise.all(run.survey.images.map((img) => getPresignedReadUrl(img.s3Key, 3600)));
  const pdfUrl = run.pdfS3Key ? await getPresignedReadUrl(run.pdfS3Key, 3600) : null;
  const name = run.survey.testName ?? "Test survey";

  return (
    <div className="p-4 md:p-8 max-w-3xl">
      <p role="note" className="bg-purple-100 border border-purple-300 text-purple-900 font-semibold rounded-xl px-5 py-3 mb-6">{TEST_REPORT_BANNER}</p>
      <Link href={`/admin/test-surveys/${id}`} className="text-sm text-blue-600 hover:underline mb-6 inline-block">← Back to the workbench</Link>

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Roof Health Report</h1>
        <p className="text-gray-500">{name} · {[run.survey.property.address, run.survey.property.postcode].filter(Boolean).join(", ")}</p>
        {isDrone && <p className="text-sm text-sky-700 font-medium mt-1">🚁 {DRONE_REPORT_LABEL}</p>}
        <p className="text-xs text-gray-400 mt-1">
          Run {new Date(run.createdAt).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} · {modelName(run.model)}
          {run.customInstructions !== null && " · Edited instructions"}
        </p>
      </div>

      {result.urgent_action_required && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-4 mb-6">
          <p className="text-red-700 font-semibold">⚠ Urgent action required</p>
        </div>
      )}

      <div className="bg-white border rounded-xl px-6 py-6 mb-6">
        <ScoreGauge score={result.condition_score} />
        <div className="mt-4 grid grid-cols-2 gap-4 pt-4 border-t">
          {result.estimated_remaining_life_years !== null && (
            <div>
              <p className="text-sm text-gray-500">Estimated remaining life</p>
              <p className="text-xl font-semibold text-gray-900">{result.estimated_remaining_life_years} years</p>
            </div>
          )}
          <div>
            <p className="text-sm text-gray-500">AI confidence</p>
            <p className="text-xl font-semibold text-gray-900 capitalize">{result.confidence}</p>
          </div>
        </div>
      </div>

      {result.surveyor_notes && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl px-5 py-4 mb-6">
          <p className="text-sm font-medium text-blue-800 mb-1">Surveyor notes</p>
          <p className="text-sm text-blue-700">{result.surveyor_notes}</p>
        </div>
      )}

      {(inputs.notes || roofLines.length > 0) && (
        <div className="bg-white border rounded-xl px-5 py-4 mb-6">
          <h2 className="font-semibold text-gray-900 mb-3">{headings.section}</h2>
          {inputs.notes && (
            <div className="mb-3">
              <p className="text-xs font-medium text-gray-500 mb-1">{headings.notes}</p>
              <p className="text-sm text-gray-700">{inputs.notes}</p>
            </div>
          )}
          {roofLines.length > 0 && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
              {roofLines.map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-xs font-medium text-gray-500">{label}</dt>
                  <dd className="text-sm text-gray-700">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {imageUrls.length > 0 && (
        <div className="bg-white border rounded-xl mb-6 overflow-hidden">
          <div className="px-5 py-4 border-b">
            <h2 className="font-semibold text-gray-900">Survey photos ({imageUrls.length})</h2>
            <p className="text-xs text-gray-400">The survey&apos;s photos as they are now; this run was given {inputs.photoCount}.</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-4">
            {imageUrls.map((url, i) => (
              <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="relative block">
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL */}
                <img src={url} alt={`Survey image ${i + 1}`} className="w-full aspect-square object-cover rounded-lg border" />
                <span className="absolute bottom-1.5 left-1.5 bg-black/50 text-white text-xs px-1.5 py-0.5 rounded">{i + 1}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      <AssessmentGapsCard gaps={gaps} />
      <DefectCard
        title="Peripheral concerns"
        intro="Edges and joins that are easy to miss: eaves, wall junctions, fascia, upstands, drainage points and fixtures."
        defects={defects.peripheral}
      />
      <DefectCard title="Defects found" defects={defects.other} />

      <RecommendationsCard recommendations={result.recommendations} />

      {pdfUrl && (
        <a href={pdfUrl} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-2 bg-blue-700 text-white px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-blue-800">
          Download PDF report
        </a>
      )}

      <ReportDisclaimer />
    </div>
  );
}
