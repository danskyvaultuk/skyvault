// The admin runs a test survey's analysis (BL-089 / SPEC-038 C1–C4), with an
// optional model and edited instructions for this run only (SPEC-039 A1, B2).
// The run carries on in the background; the workbench shows it until it ends.
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { buildTestRunService } from "@/lib/testRunRuntime";

const REFUSAL = {
  forbidden: { status: 403, error: "Forbidden" },
  "not-found": { status: 404, error: "Test survey not found" },
  "no-photos": { status: 400, error: "Upload at least 1 photo before running the analysis" },
  running: { status: 409, error: "A run is already in progress" },
} as const;

const RunOptionsSchema = z.object({
  model: z.string().max(100).optional(),
  instructions: z.string().optional(),
});

/** The run's options; an empty body means none. */
async function runOptions(req: Request): Promise<z.infer<typeof RunOptionsSchema> | null> {
  const text = await req.text();
  if (!text.trim()) return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = RunOptionsSchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const options = await runOptions(req);
  if (!options) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await buildTestRunService().start(session.user, id, options);
  if (result.kind === "started") return NextResponse.json({ runId: result.runId, status: "running" }, { status: 202 });
  if (result.kind === "invalid") return NextResponse.json({ error: result.error }, { status: 400 });
  const { status, error } = REFUSAL[result.kind];
  return NextResponse.json({ error }, { status });
}
