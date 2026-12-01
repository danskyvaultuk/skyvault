import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPresignedReadUrl } from "@/lib/r2";
import { roofContextSummaryLines, type RoofContext } from "@/lib/roofContext";
import { isReportReleased } from "@/lib/reportRelease";
import { customerDefectSections } from "@/lib/defectDisplay";
import { customerAssessmentGaps, storedReviewFlags } from "@/lib/reviewFlags";
import { AssessmentGapsCard, DefectCard } from "@/components/reports/report-sections";
import { AdminViewBar } from "@/components/reports/admin-view-bar";
import type { StoredDefect } from "@/lib/claude";
import { RooferRequestSection } from "./roofer-request";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ReportDisclaimer } from "@/components/legal/report-disclaimer";
import { DroneOfferCard } from "@/components/drone/drone-offer-card";
import { offersDroneSurvey } from "@/lib/droneOffer";
import { DRONE_REPORT_LABEL, contextHeadings } from "@/lib/droneSurveyView";

function ScoreGauge({ score }: { score: number }) {
  const colour =
    score <= 3 ? "text-red-600" :
    score <= 6 ? "text-amber-500" :
    score <= 9 ? "text-blue-600" : "text-green-600";

  const label =
    score <= 3 ? "Replace soon" :
    score <= 6 ? "Repair needed" :
    score <= 9 ? "Maintenance recommended" : "Excellent condition";

  return (
    <div className="flex items-center gap-6">
      <div className={`text-6xl font-bold ${colour}`}>{score}<span className="text-2xl text-gray-400">/10</span></div>
      <div>
        <p className={`text-lg font-semibold ${colour}`}>{label}</p>
        <p className="text-sm text-gray-500">Roof condition score</p>
      </div>
    </div>
  );
}

function BeingCheckedNotice({ surveyId }: { surveyId: string }) {
  return (
    <div className="p-4 md:p-8 max-w-3xl">
      <Link href={`/surveys/${surveyId}`} className="text-sm text-blue-600 hover:underline mb-6 inline-block">
        ← Back to survey
      </Link>
      <div className="bg-blue-50 border border-blue-200 rounded-xl px-6 py-6">
        <h1 className="text-xl font-bold text-blue-900 mb-2">Your report is being checked</h1>
        <p className="text-sm text-blue-800">
          Our team checks every roof report before it is released. We&apos;ll email you as soon as yours is ready.
        </p>
      </div>
    </div>
  );
}

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: surveyId } = await params;
  const session = await auth();
  if (!session) redirect("/login");

  // Load survey + report + property + images together
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    include: {
      property: true,
      report: true,
      images: { orderBy: { sortOrder: "asc" } },
      lead: { select: { status: true, createdAt: true } },
    },
  });

  if (!survey) notFound();
  if (survey.customerId !== session.user.id && session.user.role !== "admin") notFound();
  if (!survey.report) redirect(`/surveys/${surveyId}`);

  const report = survey.report;
  const isAdmin = session.user.role === "admin";
  const released = isReportReleased(report.status);

  // Held for admin review (BL-061): the customer sees only that it is being
  // checked, and no signed photo or PDF URL is made for them.
  if (!released && !isAdmin) return <BeingCheckedNotice surveyId={surveyId} />;

  // Parse JSON fields from the database
  // Priority-labelled, most urgent first, located by photo (BL-009 / ADR-008);
  // peripheral zones in their own section (BL-004).
  const defects = customerDefectSections(
    (report.defectsJson as StoredDefect[] | null) ?? [],
    survey.images.map((img) => img.roofParts)
  );
  const recommendations = report.recommendations as string[];
  // Only areas that couldn't be assessed reach the customer (SPEC-013 D1).
  const assessmentGaps = customerAssessmentGaps(storedReviewFlags(report.rawAiResponse));
  const roofContextLines = roofContextSummaryLines(survey.roofContext as RoofContext | null);

  // Generate presigned URLs for all survey images (valid 1 hour)
  const imageUrls = await Promise.all(
    survey.images.map((img) => getPresignedReadUrl(img.s3Key, 3600))
  );

  // Generate a presigned URL for the PDF download (valid 1 hour)
  const pdfUrl = report.pdfS3Key
    ? await getPresignedReadUrl(report.pdfS3Key, 3600)
    : null;

  return (
    <div className="p-4 md:p-8 max-w-3xl">
      {/* An admin always sees it is the customer's view, with a way back (BL-070). */}
      {isAdmin && <AdminViewBar reportId={report.id} held={!released} />}

      {/* Back link */}
      <Link href={`/surveys/${surveyId}`} className="text-sm text-blue-600 hover:underline mb-6 inline-block">
        ← Back to survey
      </Link>

      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Roof Health Report</h1>
        <p className="text-gray-500">{survey.property.address}, {survey.property.postcode}</p>
        {/* A drone survey's report says so (BL-088 / SPEC-035 D2). */}
        {survey.type === "drone_capture" && <p className="text-sm text-sky-700 font-medium mt-1">🚁 {DRONE_REPORT_LABEL}</p>}
        <p className="text-xs text-gray-400 mt-1">
          Generated {new Date(report.createdAt).toLocaleDateString("en-GB", {
            day: "numeric", month: "long", year: "numeric",
          })}
        </p>
      </div>

      {/* Urgent banner */}
      {(report.defectsJson as { urgent_action_required?: boolean }[] | { urgent_action_required?: boolean })
        && (report.rawAiResponse as { urgent_action_required?: boolean })?.urgent_action_required && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-4 mb-6">
          <p className="text-red-700 font-semibold">⚠ Urgent action required</p>
          <p className="text-red-600 text-sm mt-1">
            This roof has critical defects. Please contact a qualified roofer as soon as possible.
          </p>
        </div>
      )}

      {/* Score card */}
      <div className="bg-white border rounded-xl px-6 py-6 mb-6">
        <ScoreGauge score={report.conditionScore} />
        <div className="mt-4 grid grid-cols-2 gap-4 pt-4 border-t">
          {report.estimatedRemainingLife !== null && (
            <div>
              <p className="text-sm text-gray-500">Estimated remaining life</p>
              <p className="text-xl font-semibold text-gray-900">{report.estimatedRemainingLife} years</p>
            </div>
          )}
          <div>
            <p className="text-sm text-gray-500">AI confidence</p>
            <p className="text-xl font-semibold text-gray-900 capitalize">{report.confidence}</p>
          </div>
        </div>
      </div>

      {/* Low and medium reports offer a drone survey (BL-088 / SPEC-035 A1). */}
      {offersDroneSurvey(report.confidence, survey.type) && <DroneOfferCard propertyId={survey.propertyId} />}

      {/* Surveyor notes */}
      {(report.rawAiResponse as { surveyor_notes?: string })?.surveyor_notes && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl px-5 py-4 mb-6">
          <p className="text-sm font-medium text-blue-800 mb-1">Surveyor notes</p>
          <p className="text-sm text-blue-700">
            {(report.rawAiResponse as { surveyor_notes: string }).surveyor_notes}
          </p>
        </div>
      )}

      {/* What you told us — customer concerns + roof Q&A, both optional and
          shown only when the customer actually filled something in */}
      {(survey.notes || roofContextLines.length > 0) && (
        <div className="bg-white border rounded-xl px-5 py-4 mb-6">
          <h2 className="font-semibold text-gray-900 mb-3">{contextHeadings(survey.type === "drone_capture").section}</h2>
          {survey.notes && (
            <div className="mb-3">
              <p className="text-xs font-medium text-gray-500 mb-1">{contextHeadings(survey.type === "drone_capture").notes}</p>
              <p className="text-sm text-gray-700">{survey.notes}</p>
            </div>
          )}
          {roofContextLines.length > 0 && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
              {roofContextLines.map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-xs font-medium text-gray-500">{label}</dt>
                  <dd className="text-sm text-gray-700">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {/* Photo gallery */}
      {imageUrls.length > 0 && (
        <div className="bg-white border rounded-xl mb-6 overflow-hidden">
          <div className="px-5 py-4 border-b">
            <h2 className="font-semibold text-gray-900">Survey photos ({imageUrls.length})</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-4">
            {imageUrls.map((url, i) => (
              <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="relative group block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Survey image ${i + 1}`}
                  className="w-full aspect-square object-cover rounded-lg border group-hover:opacity-90 transition"
                />
                <span className="absolute bottom-1.5 left-1.5 bg-black/50 text-white text-xs px-1.5 py-0.5 rounded">
                  {i + 1}
                </span>
              </a>
            ))}
          </div>
          <p className="text-xs text-gray-400 px-5 pb-4">
            Image numbers match the references in the defects section below. Click to view full size.
          </p>
        </div>
      )}

      {/* Areas not assessed (BL-010), peripheral concerns (BL-004), other defects */}
      <AssessmentGapsCard gaps={assessmentGaps} />
      <DefectCard
        title="Peripheral concerns"
        intro="Edges and joins that are easy to miss: eaves, wall junctions, fascia, upstands, drainage points and fixtures."
        defects={defects.peripheral}
      />
      <DefectCard title="Defects found" defects={defects.other} />

      {/* Recommendations */}
      {recommendations && recommendations.length > 0 && (
        <div className="bg-white border rounded-xl mb-6 overflow-hidden">
          <div className="px-5 py-4 border-b">
            <h2 className="font-semibold text-gray-900">Recommendations</h2>
          </div>
          <ul className="divide-y">
            {recommendations.map((r, i) => (
              <li key={i} className="px-5 py-3 flex items-start gap-3 text-sm text-gray-700">
                <span className="text-blue-600 font-bold mt-0.5">•</span>
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* PDF download */}
      {pdfUrl && (
        <a
          href={pdfUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 bg-blue-700 text-white px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-blue-800"
        >
          Download PDF report
        </a>
      )}

      {/* Roofer request (BL-060): the owner of a released report only */}
      {released && survey.customerId === session.user.id && (
        <div className="mt-6">
          <RooferRequestSection
            surveyId={surveyId}
            existing={survey.lead ? { status: survey.lead.status, createdAt: survey.lead.createdAt.toISOString() } : null}
          />
        </div>
      )}

      {/* Disclaimer (BL-057 / SPEC-024 C1) */}
      <ReportDisclaimer />
    </div>
  );
}
