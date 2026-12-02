import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { DESCRIPTION_LIMIT, LOCATION_LIMIT, shortenedText } from "@/lib/textLimits";
import { buildRoofContextPromptBlock, type RoofContext } from "@/lib/roofContext";
import { buildPhotoLabelsBlock, type RoofPart } from "@/lib/photoTag";
import { applyScoreCaps } from "@/lib/scoringRubric";
import { ReviewFlagSchema, withLowConfidenceFlag, type ReviewFlag } from "@/lib/reviewFlags";
import { DEFECT_ZONES } from "@/lib/peripheralZones";
import { analysisModel, analysisRequestOptions } from "@/lib/analysisModel";
import { standardInstructions } from "@/lib/analysisInstructions";

export { DRONE_SYSTEM_PROMPT } from "@/lib/analysisInstructions";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── Zod schema — defines exactly what shape we expect back from Claude ────────
// Zod validates the JSON at runtime, so if Claude hallucinates a field we catch it
const DefectSchema = z.object({
  type: z.enum([
    "missing_tiles", "cracked_tiles", "moss_growth", "flashing_damage",
    "gutter_damage", "ridge_damage", "valley_damage", "other",
  ]),
  severity: z.enum(["low", "medium", "high", "critical"]),
  // BL-079: generous limits, shortened rather than refused (src/lib/textLimits.ts).
  description: shortenedText(DESCRIPTION_LIMIT),
  image_index: z.number().int().min(0),
  // BL-009: how soon to act, whether it affects how the roof works, how much of
  // the roof it covers, and where in the photo it is (never a measured slope, ADR-008).
  priority: z.enum(["low", "medium", "high", "urgent"]),
  category: z.enum(["cosmetic", "functional"]),
  extent: z.enum(["small", "moderate", "large"]),
  location: shortenedText(LOCATION_LIMIT),
  // BL-004: the peripheral zone the defect is in, or "none".
  zone: z.enum(DEFECT_ZONES),
});

export const RoofAnalysisSchema = z.object({
  condition_score: z.number().int().min(1).max(10),
  defects: z.array(DefectSchema),
  estimated_remaining_life_years: z.number().int().nullable(),
  recommendations: z.array(z.string()),
  urgent_action_required: z.boolean(),
  confidence: z.enum(["low", "medium", "high"]),
  surveyor_notes: z.string(),
  // BL-010: what needs a human look (may be empty).
  review_flags: z.array(ReviewFlagSchema),
});

export type RoofAnalysis = z.infer<typeof RoofAnalysisSchema>;

export type Defect = z.infer<typeof DefectSchema>;

/**
 * A defect as stored on a report. Reports made before BL-009 have no
 * priority, category, extent or location, so those are optional here.
 */
export type StoredDefect = Omit<Defect, "priority" | "category" | "extent" | "location" | "zone"> &
  Partial<Pick<Defect, "priority" | "category" | "extent" | "location" | "zone">>;

/** An analysis as rendered into a report or PDF: its defects may be stored ones. */
export type ReportAnalysis = Omit<RoofAnalysis, "defects" | "review_flags"> & {
  defects: StoredDefect[];
  /** Absent on reports made before BL-010. */
  review_flags?: ReviewFlag[];
};

/** A validated analysis after the safety caps; `ai_condition_score` is the AI's own score when a cap lowered it. */
export type CappedRoofAnalysis = RoofAnalysis & { ai_condition_score?: number };

// ── The answer's text ─────────────────────────────────────────────────────────
// Current models think before answering; only the text blocks are the answer.
// A declined or cut-short response is refused by name (SPEC-015 A3).
function answerText(response: Anthropic.Message): string {
  if (response.stop_reason === "refusal") throw new Error("Claude declined to analyse these photos (refusal)");
  if (response.stop_reason === "max_tokens") throw new Error("Claude's answer was cut short (max_tokens)");
  return response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/** A test run's chosen model and edited instructions (BL-089 / SPEC-039); each absent means the standard one. */
export type AnalysisOverrides = { model?: string; instructions?: string };

/** A surveyor's site notes reach the AI in full: the 2,000 characters a survey's notes may hold. */
const SURVEYOR_NOTES_LIMIT = 2000;

/** The request's text: the ask, then the notes, roof answers and photo labels each in their own tags. */
function analysisPromptText(
  photoCount: number,
  customerNotes: string | undefined,
  roofContext: RoofContext | null | undefined,
  photoLabels: readonly (readonly RoofPart[])[] | null | undefined,
  notesFrom: "customer" | "surveyor"
): string {
  let promptText = `Please analyse these ${photoCount} roof image(s) and return the JSON assessment.`;
  if (customerNotes) {
    promptText +=
      notesFrom === "surveyor"
        ? `\n\n<surveyor_site_notes>\n${customerNotes.slice(0, SURVEYOR_NOTES_LIMIT)}\n</surveyor_site_notes>`
        : `\n\n<customer_notes>\n${customerNotes.slice(0, 500)}\n</customer_notes>`;
  }
  const roofContextBlock = buildRoofContextPromptBlock(roofContext);
  if (roofContextBlock) {
    promptText += `\n\n<roof_context>\n${roofContextBlock}\n</roof_context>`;
  }
  const photoLabelsBlock = buildPhotoLabelsBlock(photoLabels);
  if (photoLabelsBlock) {
    promptText += `\n\n<photo_labels>\n${photoLabelsBlock}\n</photo_labels>`;
  }
  return promptText;
}

// ── Main export ────────────────────────────────────────────────────────────────
// base64Images: array of base64-encoded image strings (no data: prefix needed)
// mimeTypes: matching array of MIME types e.g. "image/jpeg"
export async function analyzeRoof(
  base64Images: string[],
  mimeTypes: string[],
  customerNotes?: string,
  roofContext?: RoofContext | null,
  photoLabels?: readonly (readonly RoofPart[])[] | null,
  /** Who wrote the notes: a customer, or SkyVault's surveyor on a drone survey (BL-088 / SPEC-036 C1). */
  notesFrom: "customer" | "surveyor" = "customer",
  /** A test run's own model or instructions (BL-089 / SPEC-039); a customer's survey never gives them. */
  overrides: AnalysisOverrides = {}
): Promise<CappedRoofAnalysis> {
  // Build the content array — one image block per photo
  // Claude Vision accepts up to 20 images per request
  const imageBlocks: Anthropic.ImageBlockParam[] = base64Images.map((data, i) => ({
    type: "image",
    source: {
      type: "base64",
      media_type: mimeTypes[i] as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
      data,
    },
  }));

  const promptText = analysisPromptText(base64Images.length, customerNotes, roofContext, photoLabels, notesFrom);

  // The model is a setting (BL-067), Opus 5.5 by default, with the request shaped for it.
  const model = overrides.model ?? analysisModel({ SKYVAULT_ANALYSIS_MODEL: process.env.SKYVAULT_ANALYSIS_MODEL });
  const response = await client.messages.create({
    model,
    ...analysisRequestOptions(model),
    system: overrides.instructions ?? standardInstructions(notesFrom),
    messages: [
      {
        role: "user",
        content: [
          ...imageBlocks,
          {
            type: "text",
            text: promptText,
          },
        ],
      },
    ],
  });

  const text = answerText(response);

  // Strip markdown code fences if Claude ignored the "no markdown" instruction
  // e.g. ```json { ... } ``` → { ... }
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

  // Parse and validate with Zod — throws if Claude returns unexpected shape
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error(`Claude returned non-JSON response: ${cleaned.slice(0, 200)}`);
  }

  const result = RoofAnalysisSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`Claude response failed validation: ${JSON.stringify(result.error.flatten())}`);
  }

  // Safety caps (SPEC-010): a serious functional defect limits the score; the AI's own score is kept.
  // Low confidence always shows as a review flag (SPEC-013 A3).
  return withLowConfidenceFlag(applyScoreCaps(result.data));
}

// ── Asking about one photo (BL-089 / SPEC-038 E1) ──────────────────────────────
// An admin's question about one photo of a test survey. The answer is plain
// text for the admin; it never becomes part of a report.
export const PHOTO_QUESTION_PROMPT = `You are SkyVault's roofing surveyor AI, with 20 years of experience.
An admin is checking your work and asks a question about one roof photo. Answer in plain English, in a few short
paragraphs at most. Say what you can see that answers the question, where in the photo it is, and how sure you are.
If the photo cannot answer the question, say so and say what photo would. Background may follow the question:
notes inside <notes> tags (from the customer, or from SkyVault's surveyor on a drone survey), roof answers inside
<roof_context> tags, and this photo's labels inside <photo_labels> tags. Use them as background only: answer from
what the photo shows. Do not return JSON.`;

export const PHOTO_QUESTION_LIMIT = 500;

export type PhotoQuestionInput = {
  image: { base64: string; mimeType: string };
  question: string;
  notes: string | null;
  roofContext: RoofContext | null;
  photoLabels: readonly RoofPart[];
};

export async function askAboutPhoto(input: PhotoQuestionInput): Promise<string> {
  let text = `<question>\n${input.question.slice(0, PHOTO_QUESTION_LIMIT)}\n</question>`;
  if (input.notes) text += `\n\n<notes>\n${input.notes.slice(0, SURVEYOR_NOTES_LIMIT)}\n</notes>`;
  const roofContextBlock = buildRoofContextPromptBlock(input.roofContext);
  if (roofContextBlock) text += `\n\n<roof_context>\n${roofContextBlock}\n</roof_context>`;
  const labelsBlock = buildPhotoLabelsBlock([input.photoLabels]);
  if (labelsBlock) text += `\n\n<photo_labels>\n${labelsBlock}\n</photo_labels>`;

  const model = analysisModel({ SKYVAULT_ANALYSIS_MODEL: process.env.SKYVAULT_ANALYSIS_MODEL });
  const response = await client.messages.create({
    model,
    ...analysisRequestOptions(model),
    system: PHOTO_QUESTION_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: input.image.mimeType as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
              data: input.image.base64,
            },
          },
          { type: "text", text },
        ],
      },
    ],
  });
  const answer = answerText(response).trim();
  if (!answer) throw new Error("Claude gave an empty answer");
  return answer;
}
