import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ROOF_PARTS, type RoofPart } from "@/lib/photoTag";
import { checkUploadedPhoto } from "@/lib/uploadCheck";
import { isIssuedPhotoKey } from "@/lib/photoKeys";
import { recordPhotoRefusal } from "@/lib/photoRefusals";
import { mayUpload, photoLimitsFor } from "@/lib/photoLimits";

const registerSchema = z.object({
  s3Key: z.string().min(1),
  originalFilename: z.string().optional(),
  mimeType: z.string().default("image/jpeg"),
  sizeBytes: z.number().optional(),
  // A photo uploaded under a checklist item arrives labelled with its roof parts (BL-021).
  roofParts: z.array(z.enum(ROOF_PARTS)).max(ROOF_PARTS.length).optional(),
});

// Only a key SkyVault issued for this survey is signed, checked or stored
// (BL-064 / SPEC-028 A1); any other is refused before anything touches storage.
function registrationSchema(surveyId: string) {
  return registerSchema.extend({
    s3Key: z.string().refine((key) => isIssuedPhotoKey(surveyId, key), {
      message: "This photo's upload address isn't valid for this survey. Please upload it again.",
    }),
  });
}

// A checklist upload is saved labelled, with the time it was labelled (BL-021).
function checklistLabel(roofParts: RoofPart[] | undefined) {
  return roofParts?.length ? { roofParts, taggedAt: new Date() } : {};
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: surveyId } = await params;
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    include: { droneJob: true },
  });

  if (!survey) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isOwner = survey.customerId === session.user.id;
  const isOperator =
    session.user.role === "drone" &&
    survey.droneJob?.operatorId === session.user.id;
  if (!isOwner && !isOperator && session.user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const images = await prisma.image.findMany({
    where: { surveyId },
    orderBy: { sortOrder: "asc" },
  });

  return NextResponse.json(images);
}

type SurveyForRegister = {
  type: string;
  customerId: string;
  droneJob: { operatorId: string | null } | null;
  _count: { images: number };
};

// Why this caller may not add a photo to this survey, or null when they may.
// Who may add photos, and how many, depend on the survey's type (BL-088 / SPEC-035 C5).
function registerRefusal(survey: SurveyForRegister, user: { id: string; role: string }): NextResponse | null {
  if (!mayUpload(survey, user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // The photo limit is enforced here too, not only when the upload is signed (BL-066 / SPEC-021 C2).
  const { maxPhotos } = photoLimitsFor(survey.type);
  if (survey._count.images >= maxPhotos) {
    return NextResponse.json({ error: `Maximum ${maxPhotos} images per survey` }, { status: 400 });
  }
  return null;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: surveyId } = await params;
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    include: { droneJob: true, _count: { select: { images: true } } },
  });

  if (!survey) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const refusal = registerRefusal(survey, session.user);
  if (refusal) return refusal;

  const body = await req.json();
  const parsed = registrationSchema(surveyId).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  // Too small or too blurry: not saved, and the customer is told how to retake it (BL-018).
  const check = await checkUploadedPhoto(surveyId, parsed.data.s3Key, photoLimitsFor(survey.type).maxBytes);
  if (check.kind === "rejected") {
    await recordPhotoRefusal(surveyId, check.reason);
    return NextResponse.json({ error: check.guidance, reason: check.reason, guidance: check.guidance }, { status: 422 });
  }

  // After a removal the count no longer matches the positions in use, so a new
  // photo goes after the highest one (BL-086 / SPEC-034 B6).
  const { _max } = await prisma.image.aggregate({ where: { surveyId }, _max: { sortOrder: true } });

  const image = await prisma.image.create({
    data: {
      surveyId,
      uploadedById: session.user.id,
      s3Key: parsed.data.s3Key,
      originalFilename: parsed.data.originalFilename,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.sizeBytes,
      sortOrder: (_max.sortOrder ?? -1) + 1,
      ...checklistLabel(parsed.data.roofParts),
      ...check.validation,
    },
  });

  // A drone survey's first photo moves its job on (BL-088 / SPEC-035 C4).
  if (survey.type === "drone_capture") {
    await prisma.droneJob.updateMany({ where: { surveyId, status: "posted" }, data: { status: "images_uploaded" } });
  }

  return NextResponse.json(image, { status: 201 });
}
