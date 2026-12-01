// The admin cancels a drone request (BL-088 / SPEC-035 C3). Admin only. The
// survey and any photos stay; only the job is marked cancelled.
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isOpenRequest } from "@/lib/droneRequestStatus";

const bodySchema = z.object({ status: z.literal("cancelled") });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session || session.user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const { id: surveyId } = await params;
  const job = await prisma.droneJob.findUnique({ where: { surveyId }, select: { id: true, status: true } });
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!isOpenRequest(job.status)) {
    return NextResponse.json({ error: `This request is already ${job.status}` }, { status: 409 });
  }

  await prisma.droneJob.update({ where: { id: job.id }, data: { status: "cancelled" } });
  return NextResponse.json({ surveyId, status: "cancelled" });
}
