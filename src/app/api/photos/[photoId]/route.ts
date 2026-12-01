import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deleteStoredObject } from "@/lib/r2";
import { reportError } from "@/lib/monitoring";
import { photoLimitsFor } from "@/lib/photoLimits";

// Removes one saved photo (BL-086 / SPEC-034 B2, B3). Only the survey's owner
// or an admin may, and only while the survey is a draft: once it has been sent
// for analysis, its photos are the report's evidence.
// The stored file goes first. If that fails the record stays, so the photo is
// still listed and the customer can try again; a retry after the file has gone
// succeeds, because storage answers success for a missing key.
export async function DELETE(_req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { photoId } = await params;
  const image = await prisma.image.findUnique({
    where: { id: photoId },
    include: { survey: { select: { id: true, customerId: true, status: true, type: true } } },
  });
  if (!image) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isOwner = image.survey.customerId === session.user.id;
  // A drone survey's photos are the owner-operator's: only an admin removes them (BL-088).
  const ownerMayRemove = isOwner && photoLimitsFor(image.survey.type).uploader === "owner-or-admin";
  if (!ownerMayRemove && session.user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (image.survey.status !== "draft") {
    return NextResponse.json({ error: "Photos can only be removed before the survey is sent for analysis." }, { status: 409 });
  }

  try {
    await deleteStoredObject(image.s3Key);
  } catch (error) {
    reportError(error, { what: "photo-remove-failed", photoId: image.id, surveyId: image.survey.id });
    return NextResponse.json({ error: "We couldn't remove this photo. Please try again." }, { status: 502 });
  }

  await prisma.image.delete({ where: { id: image.id } });
  return NextResponse.json({ removed: image.id });
}
