import { prisma } from "@/lib/prisma";
import { alertReportWaiting } from "@/lib/adminAlerts";
import { generatePdfKey, uploadBuffer } from "@/lib/r2";
import { analyzeRoof } from "@/lib/claude";
import { renderReportPDF } from "@/lib/pdf";
import { distributeLeads } from "@/lib/leads";
import { journeys } from "@/lib/journeys";
import { RoofContextSchema } from "@/lib/roofContext";
import { fetchSurveyPhotos } from "@/lib/surveyImages";
import { analysisModel } from "@/lib/analysisModel";
import type { AnalysisMeta } from "@/lib/analysisTiming";
import { reportError } from "@/lib/monitoring";

/** The model and times of one analysis, logged and kept with the AI's answer for the admin (SPEC-015 C). */
function recordTiming(surveyId: string, aiMs: number, startedAt: number): AnalysisMeta {
  const meta: AnalysisMeta = {
    model: analysisModel({ SKYVAULT_ANALYSIS_MODEL: process.env.SKYVAULT_ANALYSIS_MODEL }),
    ai_ms: aiMs,
    total_ms: Date.now() - startedAt,
  };
  console.log(`[pipeline] timing survey=${surveyId} model=${meta.model} ai_ms=${meta.ai_ms} total_ms=${meta.total_ms}`);
  return meta;
}

function isDroneSurvey(type: string): boolean {
  return type === "drone_capture";
}

/** Whose notes the AI is given (BL-088 / SPEC-036 C1). */
function notesFromFor(type: string): "customer" | "surveyor" {
  return isDroneSurvey(type) ? "surveyor" : "customer";
}

type DroneJobWriter = { droneJob: { updateMany(args: { where: object; data: object }): Promise<unknown> } };

/** A drone survey's job is complete with it, in the same transaction (BL-088 / SPEC-035 C4). */
async function completeDroneJob(tx: DroneJobWriter, surveyId: string, type: string): Promise<void> {
  if (!isDroneSurvey(type)) return;
  await tx.droneJob.updateMany({
    where: { surveyId, status: { not: "cancelled" } },
    data: { status: "complete", completedAt: new Date() },
  });
}

/**
 * Runs the full AI analysis pipeline for a survey.
 *
 * Can be called from:
 *  - POST /api/surveys/[id]/analyse  (customer or admin triggers manually)
 *  - PATCH /api/drone-jobs/[id]      (automatically when operator marks job complete)
 *
 * Assumes the survey is already in "analysing" or "pending" status when called.
 * Sets status → "analysing" at the start, then → "complete" or "failed".
 *
 * Returns the created Report record.
 */
export async function runAnalysisPipeline(surveyId: string) {
  // Timing (BL-023): the whole run to the saved report, and the AI call within it.
  const startedAt = Date.now();
  // ── Step 1: Load survey ────────────────────────────────────────────────────
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    include: {
      images: { orderBy: { sortOrder: "asc" } },
      property: true,
      customer: { select: { email: true, name: true } },
    },
  });

  if (!survey) throw new Error(`Survey ${surveyId} not found`);
  if (survey.images.length < 1) throw new Error("Survey has no images to analyse");

  // ── Step 2: Mark as analysing ──────────────────────────────────────────────
  await prisma.survey.update({
    where: { id: surveyId },
    data: { status: "analysing" },
  });

  try {
    // ── Step 3: Fetch images from S3, resize, convert to base64 ───────────
    console.log(`[pipeline] Fetching ${survey.images.length} images for survey ${surveyId}…`);

    const imageData = await fetchSurveyPhotos(survey.images);

    // ── Step 4: Call Claude Vision ─────────────────────────────────────────
    console.log("[pipeline] Sending images to Claude…");
    // survey.roofContext is untyped JSON from the DB — validate before use so a
    // malformed/legacy value can never reach the prompt builder or crash the pipeline.
    const roofContext = RoofContextSchema.safeParse(survey.roofContext).success
      ? RoofContextSchema.parse(survey.roofContext)
      : null;

    const aiStartedAt = Date.now();
    const analysis = await analyzeRoof(
      imageData.map((d) => d.base64),
      imageData.map((d) => d.mimeType),
      survey.notes ?? undefined,
      roofContext,
      // Which part of the roof each photo shows, in photo order (BL-021).
      survey.images.map((img) => img.roofParts),
      // A drone survey's notes are the surveyor's site notes (BL-088 / SPEC-036 C1).
      notesFromFor(survey.type)
    );
    const aiMs = Date.now() - aiStartedAt;
    console.log(`[pipeline] Got score: ${analysis.condition_score}/10`);

    // ── Step 5: Generate PDF report ────────────────────────────────────────
    console.log("[pipeline] Generating PDF…");
    const pdfBuffer = await renderReportPDF(
      analysis,
      survey.property.address,
      survey.property.postcode,
      imageData.map((d) => d.base64),
      survey.notes,
      roofContext,
      survey.images.map((img) => img.roofParts),
      isDroneSurvey(survey.type)
    );

    // ── Step 6: Upload PDF to S3 ───────────────────────────────────────────
    const pdfKey = generatePdfKey(surveyId);
    await uploadBuffer(pdfKey, pdfBuffer, "application/pdf");
    console.log(`[pipeline] PDF uploaded: ${pdfKey}`);

    // ── Steps 7–8: Save the report and mark the survey complete, together ──
    // One transaction (BL-066 / SPEC-021 E1): a survey can never end up
    // "failed" with a report attached, which no retry could then clear.
    const analysisMeta = recordTiming(surveyId, aiMs, startedAt);
    const report = await prisma.$transaction(async (tx) => {
      const created = await tx.report.create({
        data: {
          surveyId,
          conditionScore: analysis.condition_score,
          // The checked analysis, with any over-long text already shortened (BL-079), never the raw answer.
          defectsJson: analysis.defects,
          estimatedRemainingLife: analysis.estimated_remaining_life_years,
          recommendations: analysis.recommendations,
          confidence: analysis.confidence,
          rawAiResponse: { ...analysis, analysis_meta: analysisMeta },
          pdfS3Key: pdfKey,
          // Held until an admin approves it (BL-061).
          status: "draft",
        },
      });
      await tx.survey.update({
        where: { id: surveyId },
        data: { status: "complete" },
      });
      await completeDroneJob(tx, surveyId, survey.type);
      return created;
    });

    // ── Tell the admin a report is waiting for approval (BL-084 / SPEC-032 B1) ─
    // After the transaction, so only a saved report is announced. Never throws.
    await alertReportWaiting({
      reportId: report.id,
      address: survey.property.address,
      postcode: survey.property.postcode,
      customer: survey.customer.name?.trim() || survey.customer.email,
      conditionScore: analysis.condition_score,
      urgent: analysis.urgent_action_required,
    });

    // ── Step 9: Distribute leads (only while the roofer journey is on, BL-058) ─
    if (journeys.rooferEnabled) {
      try {
        await distributeLeads(surveyId, report.id, survey.property.postcode);
      } catch (err) {
        reportError(err, { what: "lead-distribution-failed", surveyId });
      }
    }

    // ── Step 10: No customer email here ────────────────────────────────────
    // The report is held for admin review; the customer is emailed when an
    // admin approves it (ReportReview.approve, BL-061).

    console.log(`[pipeline] Complete! reportId: ${report.id}`);
    return report;

  } catch (err) {
    // ── On any error: mark as failed ──────────────────────────────────────
    reportError(err, { what: "pipeline-failed", surveyId });

    await prisma.survey.update({
      where: { id: surveyId },
      data: { status: "failed" },
    }).catch(() => {});

    throw err; // re-throw so callers know it failed
  }
}
