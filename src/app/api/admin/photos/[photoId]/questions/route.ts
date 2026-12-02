// The admin asks the AI about one photo of a test survey (BL-089 / SPEC-038 E1, E2).
// The answer arrives in the background; the workbench shows it when it does.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { buildPhotoQuestionService } from "@/lib/photoQuestionRuntime";

export async function POST(req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { photoId } = await params;
  const result = await buildPhotoQuestionService().ask(session.user, photoId, await req.json().catch(() => null));
  switch (result.kind) {
    case "asked":
      return NextResponse.json({ questionId: result.questionId, status: "running" }, { status: 202 });
    case "invalid":
      return NextResponse.json({ error: result.message }, { status: 400 });
    case "forbidden":
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    case "not-found":
      return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  }
}
