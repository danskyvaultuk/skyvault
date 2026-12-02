// The admin's test surveys (BL-089 / SPEC-038): what a test survey is made
// from, which real journey each style exercises, how test surveys are kept out
// of everything a customer sees or the figures count, what a run is given, and
// how runs compare.
import { z } from "zod";
import { formatUkPostcode } from "@/lib/ukPostcode";
import { CHECKLIST, DRONE_CHECKLIST, type ChecklistItem } from "@/lib/photoChecklist";
import type { StoredDefect } from "@/lib/claude";
import { RoofContextSchema, type RoofContext } from "@/lib/roofContext";

export const TEST_STYLES = {
  customer: {
    label: "Customer photos",
    surveyType: "self_upload",
    notesLabel: "Customer's notes",
    instructions: "customer",
  },
  drone: {
    label: "Drone survey",
    surveyType: "drone_capture",
    notesLabel: "Surveyor's site notes",
    instructions: "surveyor",
  },
} as const;

export type TestStyle = keyof typeof TEST_STYLES;
export type TestSurveyType = (typeof TEST_STYLES)[TestStyle]["surveyType"];

/** The style a test survey's type stands for: a drone survey, or a customer's own photos. */
export function styleOf(surveyType: string): TestStyle {
  return surveyType === "drone_capture" ? "drone" : "customer";
}

/** The photo checklist the matching real journey shows (SPEC-038 B1). */
export function checklistFor(surveyType: string): readonly ChecklistItem[] {
  return styleOf(surveyType) === "drone" ? DRONE_CHECKLIST : CHECKLIST;
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .optional()
    .transform((v) => (v ? v : null));

const CreateSchema = z.object({
  name: z.string({ message: "Please give the test a name." }).trim().min(1, "Please give the test a name.").max(100, "Name must be 100 characters or fewer."),
  address: optionalText(200, "Address"),
  postcode: optionalText(10, "Postcode").refine((v) => v === null || formatUkPostcode(v) !== null, "Please enter a UK postcode, or leave it empty."),
  style: z.enum(["customer", "drone"], { message: "Please choose Customer photos or Drone survey." }),
});

export type NewTestSurvey = { name: string; address: string | null; postcode: string | null; style: TestStyle };
type Field = keyof NewTestSurvey;

/** Checks the start form (SPEC-038 A2); the postcode comes back in standard form. */
export function parseNewTestSurvey(body: unknown): { ok: true; value: NewTestSurvey } | { ok: false; field: Field; message: string } {
  const parsed = CreateSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, field: issue.path[0] as Field, message: issue.message };
  }
  const { postcode, ...rest } = parsed.data;
  return { ok: true, value: { ...rest, postcode: postcode === null ? null : formatUkPostcode(postcode) } };
}

/** Marks a test run's report, on the web and in its PDF (SPEC-038 D2). */
export const TEST_REPORT_BANNER = "TEST REPORT — not sent to any customer";

// ── Kept apart (SPEC-038 F1) ──────────────────────────────────────────────────
/** Every survey a customer list, an admin list or a figure may show: never a test one. */
export const REAL_SURVEYS = { isTest: false } as const;
/** Every property a customer list may show: never a test one. */
export const REAL_PROPERTIES = { isTest: false } as const;

// ── What a run is given (SPEC-038 C1) ─────────────────────────────────────────
export type RunInputs = {
  notes: string | null;
  roofContext: RoofContext | null;
  photoLabels: string[][];
  photoCount: number;
};

type SurveyForRun = { notes: string | null; roofContext: unknown; images: { roofParts: readonly string[] }[] };

export function runInputs(survey: SurveyForRun): RunInputs {
  const roofContext = RoofContextSchema.safeParse(survey.roofContext);
  return {
    notes: survey.notes,
    roofContext: survey.roofContext !== null && roofContext.success ? roofContext.data : null,
    photoLabels: survey.images.map((img) => [...img.roofParts]),
    photoCount: survey.images.length,
  };
}

const RunInputsSchema = z.object({
  notes: z.string().nullable(),
  roofContext: RoofContextSchema.nullable(),
  photoLabels: z.array(z.array(z.string())),
  photoCount: z.number().int(),
});

// What the comparison and the run report read from a stored result. The full
// analysis is stored; anything else in it (flags, the AI's own score) passes through.
const StoredDefectSchema = z
  .object({
    type: z.string(),
    severity: z.enum(["low", "medium", "high", "critical"]),
    description: z.string(),
    image_index: z.number().int(),
  })
  .passthrough();

const RunResultSchema = z
  .object({
    condition_score: z.number().int(),
    confidence: z.enum(["low", "medium", "high"]),
    estimated_remaining_life_years: z.number().int().nullable(),
    urgent_action_required: z.boolean(),
    defects: z.array(StoredDefectSchema),
    recommendations: z.array(z.string()),
    surveyor_notes: z.string(),
  })
  .passthrough();

export type RunResult = z.infer<typeof RunResultSchema> & { defects: StoredDefect[] };

/** A stored run's inputs, read back safely; null when the stored value is not one. */
export function storedRunInputs(value: unknown): RunInputs | null {
  const parsed = RunInputsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A stored run's result, read back safely; null when the stored value is not one. */
export function storedRunResult(value: unknown): RunResult | null {
  const parsed = RunResultSchema.safeParse(value);
  return parsed.success ? (parsed.data as RunResult) : null;
}

// ── Comparing runs (SPEC-038 D1) ──────────────────────────────────────────────
export type StoredRun = {
  id: string;
  status: "running" | "complete" | "failed";
  model: string;
  /** Edited instructions, or null for the standard ones (SPEC-039 B2); null on every stage 1 run. */
  customInstructions: string | null;
  inputs: unknown;
  result: unknown;
  error: string | null;
  createdAt: Date;
};

export type Differences = { model: boolean; instructions: boolean; notes: boolean; labels: boolean; roofAnswers: boolean };

export type ComparisonRow = {
  id: string;
  status: StoredRun["status"];
  model: string;
  customInstructions: string | null;
  createdAt: Date;
  error: string | null;
  /** What was given differently from the run before; null for the first run. */
  differed: Differences | null;
  result: RunResult | null;
};

function differences(earlierRun: StoredRun, laterRun: StoredRun): Differences | null {
  const earlier = storedRunInputs(earlierRun.inputs);
  const later = storedRunInputs(laterRun.inputs);
  if (!earlier || !later) return null;
  return {
    model: earlierRun.model !== laterRun.model,
    instructions: earlierRun.customInstructions !== laterRun.customInstructions,
    notes: (earlier.notes ?? "") !== (later.notes ?? ""),
    labels: JSON.stringify(earlier.photoLabels) !== JSON.stringify(later.photoLabels),
    roofAnswers: JSON.stringify(earlier.roofContext) !== JSON.stringify(later.roofContext),
  };
}

/** The runs newest first, each with what changed since the run before it. */
export function comparisonRows(runs: readonly StoredRun[]): ComparisonRow[] {
  const oldestFirst = [...runs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const rows = oldestFirst.map((run, i) => ({
    id: run.id,
    status: run.status,
    model: run.model,
    customInstructions: run.customInstructions,
    createdAt: run.createdAt,
    error: run.error,
    differed: i === 0 ? null : differences(oldestFirst[i - 1], run),
    result: run.status === "complete" ? storedRunResult(run.result) : null,
  }));
  return rows.reverse();
}

/** Plain words for what changed, e.g. "Notes and labels changed". */
export function differedLabel(differed: Differences | null): string {
  if (!differed) return "First run";
  const changed = [
    differed.model && "model",
    differed.instructions && "instructions",
    differed.notes && "notes", differed.labels && "labels", differed.roofAnswers && "roof answers"].filter(
    (x): x is string => typeof x === "string"
  );
  if (changed.length === 0) return "Same as the run before";
  const words = changed.length === 1 ? changed[0] : `${changed.slice(0, -1).join(", ")} and ${changed[changed.length - 1]}`;
  return `${words[0].toUpperCase()}${words.slice(1)} changed`;
}

/** Says a test survey is a copy of a customer's, and when it was copied (BL-089 / SPEC-040 C1). */
export function copyNote(copiedAt: Date): string {
  const when = copiedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  return `A copy of a customer's survey, made ${when}. The customer's survey is unchanged.`;
}
