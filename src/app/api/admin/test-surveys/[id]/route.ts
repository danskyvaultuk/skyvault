// The admin deletes a test survey (BL-089 / SPEC-038 F2): its photos and run
// PDFs from storage first, then its records and test property.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { buildTestSurveyDeletion } from "@/lib/testRunRuntime";

const STATUS = { forbidden: 403, "not-found": 404, "storage-failed": 502, deleted: 200 } as const;
const MESSAGE = {
  forbidden: "Forbidden",
  "not-found": "Test survey not found",
  "storage-failed": "Couldn't delete the stored photos. Nothing was deleted; please try again.",
  deleted: "Deleted",
} as const;

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const result = await buildTestSurveyDeletion().delete(session.user, id);
  const body = result.kind === "deleted" ? { deleted: id } : { error: MESSAGE[result.kind] };
  return NextResponse.json(body, { status: STATUS[result.kind] });
}
