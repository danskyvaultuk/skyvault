import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPresignedUploadUrl } from "@/lib/r2";
import { issuePhotoKey } from "@/lib/photoKeys";
import { mayUpload, photoLimitsFor } from "@/lib/photoLimits";

const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

const schema = z.object({
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: surveyId } = await params;
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    include: { droneJob: true, _count: { select: { images: true } } },
  });

  if (!survey) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Who may add photos, how many and how large, by survey type (BL-088 / SPEC-035 C5).
  if (!mayUpload(survey, session.user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const limits = photoLimitsFor(survey.type);
  if (survey._count.images >= limits.maxPhotos) {
    return NextResponse.json({ error: `Maximum ${limits.maxPhotos} images per survey` }, { status: 400 });
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { filename, contentType, sizeBytes } = parsed.data;
  if (sizeBytes > limits.maxBytes) {
    return NextResponse.json({ error: `Photos must be ${Math.round(limits.maxBytes / (1024 * 1024))} MB or smaller` }, { status: 400 });
  }

  if (!ALLOWED_TYPES.includes(contentType)) {
    return NextResponse.json({ error: "Only JPEG, PNG and WebP images are allowed" }, { status: 400 });
  }

  const s3Key = issuePhotoKey(surveyId, filename);
  const uploadUrl = await getPresignedUploadUrl(s3Key, contentType);

  return NextResponse.json({ s3Key, uploadUrl, sizeBytes });
}
