// The admin copies a customer's survey into a test survey (BL-089 / SPEC-040 A).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { buildTestSurveyCopy } from "@/lib/testSurveyCopyRuntime";

const REFUSAL = {
  forbidden: { status: 403, error: "Forbidden" },
  "not-found": { status: 404, error: "Survey not found" },
  "no-photos": { status: 400, error: "This survey has no photos to copy" },
  "storage-failed": { status: 502, error: "The copy didn't work, and nothing was kept. Please try again." },
} as const;

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const result = await buildTestSurveyCopy().copy(session.user, id);
  if (result.kind === "copied") return NextResponse.json({ surveyId: result.surveyId }, { status: 201 });
  const { status, error } = REFUSAL[result.kind];
  return NextResponse.json({ error }, { status });
}
