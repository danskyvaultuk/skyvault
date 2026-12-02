// The admin runs a test survey's analysis (BL-089 / SPEC-038 C1–C4). The run
// carries on in the background; the workbench shows it until it ends.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { buildTestRunService } from "@/lib/testRunRuntime";

const REFUSAL = {
  forbidden: { status: 403, error: "Forbidden" },
  "not-found": { status: 404, error: "Test survey not found" },
  "no-photos": { status: 400, error: "Upload at least 1 photo before running the analysis" },
  running: { status: 409, error: "A run is already in progress" },
} as const;

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const result = await buildTestRunService().start(session.user, id);
  if (result.kind === "started") return NextResponse.json({ runId: result.runId, status: "running" }, { status: 202 });
  const { status, error } = REFUSAL[result.kind];
  return NextResponse.json({ error }, { status });
}
